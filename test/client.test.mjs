/**
 * Offline tests for the browser half of dsh-image-type-fix.
 *
 * Run: node --test test/client.test.mjs
 *
 * The browser artifact is a plain script that hands a plugin object to
 * `window.__ModuleLoader__`, so the harness evaluates it against a stub window
 * and drives the exported internals directly — no browser required.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const clientSource = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8')

let captured = null
const windowStub = { __ModuleLoader__: { load: (entry) => { captured = entry } } }
new Function('window', clientSource)(windowStub)

assert.ok(captured !== null, 'client.js must register itself with the module loader')
assert.equal(captured.id, '@local/dsh-image-type-fix')

const plugin = captured.factory(() => { throw new Error('the client half must not require modules') })
const { sniffFormat, planUpload, planCanvasUpload, correctedName } = plugin.internals

globalThis.location = { href: 'http://127.0.0.1:64163/' }

/** Reports posted through fetch during a test. */
const reports = []
globalThis.fetch = async (url, init) => {
  reports.push({ url: String(url), body: JSON.parse(init.body) })
  return { ok: true, status: 200, text: async () => '{"ok":true}' }
}

/** Bytes with a given header, padded so every reader sees a plausible file. */
function bytesOf(prefix, total = 64) {
  const buffer = new Uint8Array(total)
  buffer.set(prefix, 0)
  return buffer
}

const PNG = bytesOf([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const GIF = bytesOf([...Buffer.from('GIF89a')])
const WEBP = bytesOf([...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBPVP8 ')])
const BMP = bytesOf([0x42, 0x4d])
const TIFF = bytesOf([0x49, 0x49, 0x2a, 0x00])
const AVIF = bytesOf([0, 0, 0, 0x20, ...Buffer.from('ftypavif')])
const HEIC = bytesOf([0, 0, 0, 0x18, ...Buffer.from('ftypheic')])
const ICO = bytesOf([0, 0, 1, 0, 1, 0])
const JP2 = bytesOf([0, 0, 0, 0x0c, ...Buffer.from('jP  ')])
const JXL = bytesOf([0xff, 0x0a])

/** A real JPEG whose file name claims PNG — the exact case this plugin exists for. */
const JPEG_FIXTURE = path.join(here, 'fixtures', 'screenshot-saved-as-png.png')
const jpegBytes = fs.readFileSync(JPEG_FIXTURE)

test('JPEG fixture really is a PNG-named JPEG', () => {
  assert.equal(jpegBytes[0], 0xff)
  assert.equal(jpegBytes[1], 0xd8)
  assert.ok(jpegBytes.length > 1000)
})

test('sniffFormat recognises the signatures it must correct', () => {
  assert.equal(sniffFormat(PNG), 'png')
  assert.equal(sniffFormat(jpegBytes), 'jpeg')
  assert.equal(sniffFormat(GIF), 'gif')
  assert.equal(sniffFormat(WEBP), 'webp')
  assert.equal(sniffFormat(BMP), 'bmp')
  assert.equal(sniffFormat(TIFF), 'tiff')
  assert.equal(sniffFormat(AVIF), 'avif')
  assert.equal(sniffFormat(HEIC), 'heic')
  assert.equal(sniffFormat(ICO), 'ico')
  assert.equal(sniffFormat(JP2), 'jp2')
  assert.equal(sniffFormat(JXL), 'jxl')
  assert.equal(sniffFormat(new Uint8Array([1, 2, 3])), null)
  assert.equal(sniffFormat(new Uint8Array(0)), null)
})

test('correctedName rewrites only a lying image extension', () => {
  assert.equal(correctedName('8ef8491f.png', 'jpeg'), '8ef8491f.jpg')
  assert.equal(correctedName('shot.PNG', 'jpeg'), 'shot.jpg')
  assert.equal(correctedName('noext', 'jpeg'), 'noext.jpg')
  assert.equal(correctedName('already.jpg', 'jpeg'), 'already.jpg')
  assert.equal(correctedName('already.jpeg', 'jpeg'), 'already.jpeg')
  assert.equal(correctedName('archive.zip', 'jpeg'), 'archive.zip')
  assert.equal(correctedName('', 'jpeg'), '')
  assert.equal(correctedName(undefined, 'jpeg'), undefined)
})

test('planUpload leaves truthful and unrecognised uploads untouched', async () => {
  assert.equal(await planUpload(new File([PNG], 'a.png', { type: 'image/png' }), 'image/png'), null)
  assert.equal(await planUpload(new File([GIF], 'a.gif', { type: 'image/gif' }), 'image/gif'), null)
  assert.equal(await planUpload(new File([Buffer.from('hello world')], 'a.png', { type: 'image/png' }), 'image/png'), null)
})

test('planUpload declares the real type for a PNG-named JPEG', async () => {
  const file = new File([jpegBytes], '8ef8491f93ce99a41aa0d4e758225409.png', { type: 'image/png' })
  const plan = await planUpload(file, 'image/png')
  assert.equal(plan.mediaType, 'image/jpeg')
  assert.equal(plan.format, 'jpeg')
  assert.equal(plan.blob, file, 'the bytes must not be re-encoded when only the type is wrong')
})

test('planUpload reports an accurate error for a format the host cannot take', async () => {
  const file = new File([HEIC], 'iphone.heic', { type: 'image/heic' })
  await assert.rejects(planUpload(file, 'image/heic'), (error) => {
    assert.equal(error.code, 'IMAGE_TYPE_FIX_UNSUPPORTED')
    assert.match(error.message, /HEIC/)
    return true
  })
})

test('the wrapper sends the corrected media type and file name', async () => {
  const calls = []
  const service = {
    async uploadImage(sessionId, data, mediaType, name, signal, onProgress) {
      calls.push({ sessionId, data, mediaType, name, signal, onProgress })
      return { ok: true }
    },
  }
  const disposers = []
  const ctx = {
    get: (name) => (name === 'fileUpload' ? service : undefined),
    effect: (callback) => { disposers.push(callback()) },
  }
  reports.length = 0
  plugin.apply(ctx)
  assert.equal(service.uploadImage.name, 'patchedUploadImage')
  assert.equal(reports.length, 1)
  assert.equal(reports[0].body.event, 'patched')
  assert.equal(reports[0].body.outcome, 'patched')

  const file = new File([jpegBytes], '8ef8491f93ce99a41aa0d4e758225409.png', { type: 'image/png' })
  const result = await service.uploadImage('session-1', file, 'image/png', file.name)
  assert.equal(result.ok, true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].mediaType, 'image/jpeg')
  assert.equal(calls[0].name, '8ef8491f93ce99a41aa0d4e758225409.jpg')
  assert.equal(calls[0].data, file)

  // A truthful PNG keeps its declared type and name.
  const png = new File([PNG], 'clean.png', { type: 'image/png' })
  await service.uploadImage('session-1', png, 'image/png', png.name)
  assert.equal(calls[1].mediaType, 'image/png')
  assert.equal(calls[1].name, 'clean.png')

  // A HEIC file fails with the precise message instead of the generic toast.
  await assert.rejects(
    service.uploadImage('session-1', new File([HEIC], 'x.heic', { type: 'image/heic' }), 'image/heic', 'x.heic'),
    /HEIC/,
  )

  const corrected = reports.filter((entry) => entry.body.event === 'corrected')
  assert.equal(corrected.length, 1)
  assert.equal(corrected[0].body.declared, 'image/png')
  assert.equal(corrected[0].body.sent, 'image/jpeg')

  assert.equal(disposers.length, 2, 'uploadImage patch and fetch guard each own a cleanup')
  for (const dispose of disposers) dispose()
  assert.equal(service.uploadImage.name, 'uploadImage', 'cleanup must restore the original method')
})

test('a second apply does not double-wrap an already patched service', () => {
  const service = { async uploadImage() { return { ok: true } } }
  const ctx = { get: () => service, effect: () => () => {} }
  plugin.apply(ctx)
  const once = service.uploadImage
  plugin.apply(ctx)
  assert.equal(service.uploadImage, once)
})

test('canvas uploads get the real type and extension; other requests are left alone', async () => {
  const jpeg = new File([jpegBytes], '8ef8491f.png', { type: 'image/png' })
  const plan = await planCanvasUpload(
    '/api/dsh-imagegen/canvas/file/upload?name=8ef8491f.png',
    { method: 'POST', headers: { 'content-type': 'image/png' }, body: jpeg },
  )
  assert.ok(plan !== null)
  assert.equal(plan.init.headers.get('content-type'), 'image/jpeg')
  assert.match(plan.url, /name=8ef8491f\.jpg/)

  const png = new File([PNG], 'clean.png', { type: 'image/png' })
  assert.equal(await planCanvasUpload(
    '/api/dsh-imagegen/canvas/file/upload?name=clean.png',
    { method: 'POST', headers: { 'content-type': 'image/png' }, body: png },
  ), null)

  // A different route, a non-Blob body, or a non-image declared type is untouched.
  assert.equal(await planCanvasUpload(
    '/api/other/upload',
    { method: 'POST', headers: { 'content-type': 'image/png' }, body: jpeg },
  ), null)
  assert.equal(await planCanvasUpload(
    '/api/dsh-imagegen/canvas/file/upload?name=a.png',
    { method: 'POST', headers: { 'content-type': 'image/png' }, body: 'not a blob' },
  ), null)
  assert.equal(await planCanvasUpload(
    '/api/dsh-imagegen/canvas/file/upload?name=notes.txt',
    { method: 'POST', headers: { 'content-type': 'text/plain' }, body: new File([jpegBytes], 'notes.txt', { type: 'text/plain' }) },
  ), null)
})
