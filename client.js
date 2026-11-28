/**
 * dsh-image-type-fix — browser half.
 *
 * Why the upload fails: the composer declares an image's media type from the
 * file name (Chromium maps `.png` → image/png), while the host decodes the real
 * container with sharp and refuses a mismatch (`IMAGE_TYPE_MISMATCH`). The
 * composer then shows the generic "仅支持 PNG、JPG、WebP、GIF 格式的图片" message,
 * so a JPEG that was saved as `.png` looks like an unsupported format.
 *
 * What this half changes: it wraps the browser `fileUpload.uploadImage` service
 * — the single place that hands an image and its declared media type to the
 * host — reads the file's own signature bytes, and sends the truthful type.
 * The display name follows the real format, and formats the host does not
 * accept but this browser can decode (BMP/TIFF/AVIF/ICO) are re-encoded to PNG.
 * Anything unrecognised is passed through untouched, so behaviour for ordinary
 * uploads is unchanged.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-image-type-fix',
  factory(require) {
    'use strict'

    const REPORT_ROUTE = '/api/dsh-image-type-fix/report'
    const CLIENT_REV = '2'
    const HEAD_BYTES = 64
    const MAX_CANVAS_PIXELS = 40 * 1000 * 1000
    const FETCH_GUARD = Symbol.for('dsh-image-type-fix.fetch')

    /** Formats the host accepts, keyed by detected container. */
    const SUPPORTED = Object.freeze({
      png: 'image/png',
      jpeg: 'image/jpeg',
      webp: 'image/webp',
      gif: 'image/gif',
    })

    /** Extra image types the canvas file store accepts verbatim (no PNG transcode). */
    const CANVAS_IMAGES = Object.freeze({
      bmp: 'image/bmp',
      tiff: 'image/tiff',
    })

    /** The canvas file-node upload route; the only other place a declared type is trusted. */
    const CANVAS_UPLOAD_PATH = '/api/dsh-imagegen/canvas/file/upload'

    /** File extension that tells the truth about a detected container. */
    const EXTENSION = Object.freeze({
      png: 'png',
      jpeg: 'jpg',
      webp: 'webp',
      gif: 'gif',
      bmp: 'bmp',
      tiff: 'tif',
      avif: 'avif',
      heic: 'heic',
      ico: 'ico',
      jxl: 'jxl',
      jp2: 'jp2',
    })

    /** Extensions this plugin may replace when the bytes disagree. */
    const IMAGE_EXTENSIONS = new Set([
      'png', 'jpg', 'jpeg', 'jpe', 'jfif', 'pjpeg', 'pjp', 'webp', 'gif',
      'avif', 'heic', 'heif', 'bmp', 'dib', 'tif', 'tiff', 'ico', 'jxl', 'jp2', 'j2k',
    ])

    /** Spellings that already tell the truth for one container; renaming them is churn. */
    const ACCEPTABLE = Object.freeze({
      jpeg: new Set(['jpg', 'jpeg', 'jpe', 'jfif']),
      tiff: new Set(['tif', 'tiff']),
      jp2: new Set(['jp2', 'j2k']),
    })

    /**
     * Latin-1 window over the head bytes.
     * @param {Uint8Array} bytes - head bytes.
     * @param {number} start - window start.
     * @param {number} length - window length.
     * @returns {string} window text, or '' when it falls outside the buffer.
     */
    function ascii(bytes, start, length) {
      if (start < 0 || start + length > bytes.length) return ''
      let text = ''
      for (let index = 0; index < length; index += 1) text += String.fromCharCode(bytes[start + index])
      return text
    }

    /**
     * Real container format of an encoded image, derived from its signature.
     * @param {Uint8Array} bytes - at least the first bytes of the file.
     * @returns {string|null} format id, or null when no known signature matches.
     */
    function sniffFormat(bytes) {
      if (!bytes || bytes.length < 4) return null
      const b0 = bytes[0]
      const b1 = bytes[1]
      const b2 = bytes[2]
      const b3 = bytes[3]
      if (b0 === 0x89 && b1 === 0x50 && b2 === 0x4e && b3 === 0x47) return 'png'
      if (b0 === 0xff && b1 === 0xd8 && b2 === 0xff) return 'jpeg'
      if (ascii(bytes, 0, 4) === 'GIF8') return 'gif'
      if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'webp'
      if (b0 === 0x42 && b1 === 0x4d
        && bytes[6] === 0 && bytes[7] === 0 && bytes[8] === 0 && bytes[9] === 0) return 'bmp'
      if ((b0 === 0x49 && b1 === 0x49 && b2 === 0x2a && b3 === 0x00)
        || (b0 === 0x4d && b1 === 0x4d && b2 === 0x00 && b3 === 0x2a)) return 'tiff'
      if (b0 === 0x00 && b1 === 0x00 && (b2 === 0x01 || b2 === 0x02) && b3 === 0x00) return 'ico'
      if (b0 === 0xff && b1 === 0x0a) return 'jxl'
      if (b0 === 0x00 && b1 === 0x00 && b2 === 0x00 && b3 === 0x0c && ascii(bytes, 4, 4) === 'jP  ') return 'jp2'
      if (ascii(bytes, 4, 4) === 'ftyp') {
        const brand = ascii(bytes, 8, 4)
        if (brand === 'avif' || brand === 'avis') return 'avif'
        if (brand === 'jxl ') return 'jxl'
        if (brand === 'heic' || brand === 'heix' || brand === 'hevc' || brand === 'hevx'
          || brand === 'heim' || brand === 'heis' || brand === 'mif1' || brand === 'msf1') return 'heic'
      }
      return null
    }

    /**
     * Read the leading bytes of a blob without loading the whole file.
     * @param {Blob} blob - source bytes.
     * @param {number} length - how many leading bytes to read.
     * @returns {Promise<Uint8Array>} the head bytes.
     */
    async function readHead(blob, length) {
      const buffer = await blob.slice(0, length).arrayBuffer()
      return new Uint8Array(buffer)
    }

    /**
     * Rename a file to the extension its bytes actually have.
     * @param {string|undefined} name - declared file name.
     * @param {string} format - detected container.
     * @returns {string|undefined} corrected name; unchanged when no rewrite applies.
     */
    function correctedName(name, format) {
      const extension = EXTENSION[format]
      if (typeof name !== 'string' || name === '' || extension === undefined) return name
      const dot = name.lastIndexOf('.')
      const stem = dot > 0 ? name.slice(0, dot) : name
      const current = dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
      if (current === extension) return name
      const acceptable = ACCEPTABLE[format]
      if (acceptable !== undefined && acceptable.has(current)) return name
      if (current === '' || IMAGE_EXTENSIONS.has(current)) return stem + '.' + extension
      return name
    }

    /**
     * Decode a blob into something drawable, preferring the cheap async decoder.
     * @param {Blob} blob - encoded image bytes.
     * @returns {Promise<{source: CanvasImageSource, width: number, height: number, release: () => void}|null>} drawable, or null when this browser cannot decode it.
     */
    async function decodeDrawable(blob) {
      if (typeof createImageBitmap === 'function') {
        try {
          const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' })
          return {
            source: bitmap,
            width: bitmap.width,
            height: bitmap.height,
            release: () => { if (typeof bitmap.close === 'function') bitmap.close() },
          }
        } catch {
          // Fall through to an <img> decode, which some formats/browsers prefer.
        }
      }
      if (typeof document === 'undefined' || typeof Image !== 'function') return null
      const url = URL.createObjectURL(blob)
      try {
        const image = new Image()
        image.src = url
        await image.decode()
        return {
          source: image,
          width: image.naturalWidth,
          height: image.naturalHeight,
          release: () => URL.revokeObjectURL(url),
        }
      } catch {
        URL.revokeObjectURL(url)
        return null
      }
    }

    /**
     * Re-encode a browser-decodable image as PNG, the format the host accepts.
     * @param {Blob} blob - encoded image bytes.
     * @returns {Promise<Blob|null>} PNG bytes, or null when decoding or encoding fails.
     */
    async function toPngBlob(blob) {
      const drawable = await decodeDrawable(blob)
      if (drawable === null) return null
      try {
        if (drawable.width <= 0 || drawable.height <= 0) return null
        if (drawable.width * drawable.height > MAX_CANVAS_PIXELS) return null
        const canvas = typeof OffscreenCanvas === 'function'
          ? new OffscreenCanvas(drawable.width, drawable.height)
          : Object.assign(document.createElement('canvas'), {
            width: drawable.width,
            height: drawable.height,
          })
        const context = canvas.getContext('2d')
        if (context === null) return null
        context.drawImage(drawable.source, 0, 0)
        if (typeof canvas.convertToBlob === 'function') {
          const converted = await canvas.convertToBlob({ type: 'image/png' })
          return converted instanceof Blob ? converted : null
        }
        return await new Promise((resolve) => {
          canvas.toBlob((result) => resolve(result instanceof Blob ? result : null), 'image/png')
        })
      } catch {
        return null
      } finally {
        drawable.release()
      }
    }

    /**
     * Decide what to send for one image upload.
     * @param {Blob} blob - the bytes the composer is about to upload.
     * @param {string} declaredMediaType - media type the composer declared from the file name.
     * @returns {Promise<null|{blob: Blob, mediaType: string, format: string}>} null means "send exactly as declared".
     * @throws {Error} when the real format is one the host cannot accept and this browser cannot convert.
     */
    async function planUpload(blob, declaredMediaType) {
      if (typeof Blob === 'undefined' || !(blob instanceof Blob) || blob.size < 8) return null
      const head = await readHead(blob, HEAD_BYTES)
      const format = sniffFormat(head)
      if (format === null) return null
      const accepted = SUPPORTED[format]
      if (accepted === undefined) {
        const converted = await toPngBlob(blob)
        if (converted === null) {
          const error = new Error(
            '这张图片的实际格式是 ' + format.toUpperCase()
            + '，DSH 只接受 PNG / JPG / WebP / GIF，当前浏览器无法在本机转换它。'
            + '请先用看图工具另存为 PNG 或 JPG 再上传。',
          )
          error.code = 'IMAGE_TYPE_FIX_UNSUPPORTED'
          error.format = format
          throw error
        }
        return { blob: converted, mediaType: 'image/png', format: 'png' }
      }
      if (accepted === declaredMediaType) return null
      return { blob, mediaType: accepted, format }
    }

    /**
     * Decide whether one canvas file-node upload needs a truthful content type.
     * The canvas stores files by the browser's declared type, so a PNG-named
     * JPEG becomes an `image/png` asset whose bytes are JPEG. Only requests to
     * that exact route, carrying a Blob and an image-ish or absent declared
     * type, are rewritten; everything else passes through untouched.
     * @param {unknown} input - fetch input.
     * @param {RequestInit|undefined} init - fetch init.
     * @returns {Promise<null|{url: string, init: RequestInit}>} rewrite plan, or null.
     */
    async function planCanvasUpload(input, init) {
      if (typeof input !== 'string' || typeof init !== 'object' || init === null) return null
      const body = init.body
      if (typeof Blob === 'undefined' || !(body instanceof Blob) || body.size < 8) return null
      if (typeof location === 'undefined') return null
      let url
      try {
        url = new URL(input, location.href)
      } catch {
        return null
      }
      if (url.pathname !== CANVAS_UPLOAD_PATH) return null
      const headers = new Headers(init.headers)
      const declared = (headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
      if (declared !== '' && declared !== 'application/octet-stream' && !declared.startsWith('image/')) return null
      const format = sniffFormat(await readHead(body, HEAD_BYTES))
      if (format === null) return null
      const mime = SUPPORTED[format] ?? CANVAS_IMAGES[format]
      if (mime === undefined) return null
      const declaredName = url.searchParams.get('name') ?? ''
      const fixedName = correctedName(declaredName, format)
      if (declared === mime && fixedName === declaredName) return null
      headers.set('content-type', mime)
      if (fixedName !== declaredName) url.searchParams.set('name', fixedName)
      return { url: url.toString(), init: { ...init, headers } }
    }

    /**
     * Wrap `window.fetch` so canvas file-node uploads declare the real type.
     * The guard only rewrites the canvas upload route; any failure in the
     * analysis falls back to the untouched request.
     * @param {(payload: object) => void} report - host-half reporter.
     * @returns {() => void} cleanup restoring the original fetch.
     */
    function installFetchGuard(report) {
      if (typeof fetch !== 'function') return () => {}
      const original = window.fetch
      if (typeof original !== 'function' || original[FETCH_GUARD] === true) return () => {}
      const guarded = async function guardedFetch(input, init) {
        let plan = null
        try {
          plan = await planCanvasUpload(input, init)
        } catch {
          plan = null
        }
        if (plan === null) return original.call(this, input, init)
        report({ event: 'canvas', sent: plan.init.headers.get('content-type'), url: CANVAS_UPLOAD_PATH })
        return original.call(this, plan.url, plan.init)
      }
      guarded[FETCH_GUARD] = true
      window.fetch = guarded
      return () => {
        if (window.fetch === guarded) window.fetch = original
      }
    }

    /**
     * Exercise the real browser code path once per page load against a
     * throwaway PNG-named JPEG header, so the host state proves the sniffing
     * works in this runtime (no upload, no storage, no network beyond the report).
     * @param {(payload: object) => void} report - host-half reporter.
     * @returns {Promise<void>} settles once the probe is reported.
     */
    async function selfTest(report) {
      try {
        const probe = new File(
          [new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01])],
          'probe.png',
          { type: 'image/png' },
        )
        const plan = await planUpload(probe, 'image/png')
        report({
          event: 'selftest',
          declared: 'image/png',
          sent: plan === null ? 'image/png' : plan.mediaType,
          format: plan === null ? '' : plan.format,
        })
      } catch (error) {
        report({ event: 'selftest', message: error instanceof Error ? error.message : String(error) })
      }
    }

    /**
     * Best-effort reporter to the host half; diagnostics never break an upload.
     * @returns {(payload: object) => void} reporter.
     */
    function makeReporter() {
      return (payload) => {
        try {
          const body = JSON.stringify({
            ...payload,
            page: typeof location === 'undefined' ? '' : location.pathname,
          })
          void fetch(REPORT_ROUTE, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body,
            keepalive: true,
          }).catch(() => {})
        } catch {
          // Reporting is optional; the upload path must not depend on it.
        }
      }
    }

    /** Current installation, so a second apply cannot double-wrap the service. */
    let patch = null

    /**
     * Wrap `fileUpload.uploadImage` on the live service instance, which every
     * composer call resolves through. The cleanup restores the prototype method.
     * @param {import('@deepseek-ai/cordis').Context} ctx - guarded plugin context.
     * @param {(payload: object) => void} report - host-half reporter.
     * @returns {string} installation outcome.
     */
    function install(ctx, report) {
      if (patch !== null) return 'already-patched'
      const service = ctx.get('fileUpload')
      if (service === undefined || service === null) return 'missing-service'
      const original = service.uploadImage
      if (typeof original !== 'function') return 'missing-uploadImage'
      const wrapped = function patchedUploadImage(sessionId, data, mediaType, name, signal, onProgress) {
        const run = async () => {
          let plan = null
          try {
            plan = await planUpload(data, mediaType)
          } catch (error) {
            report({
              event: 'rejected',
              declared: mediaType,
              format: error && error.format,
              message: error instanceof Error ? error.message : String(error),
            })
            throw error
          }
          if (plan === null) return original.call(this, sessionId, data, mediaType, name, signal, onProgress)
          const declaredName = name === undefined
            ? (data && typeof data.name === 'string' && data.name !== '' ? data.name : undefined)
            : name
          const finalName = correctedName(declaredName, plan.format)
          report({
            event: 'corrected',
            declared: mediaType,
            sent: plan.mediaType,
            format: plan.format,
            name: finalName,
          })
          return original.call(this, sessionId, plan.blob, plan.mediaType, finalName, signal, onProgress)
        }
        return run()
      }
      try {
        service.uploadImage = wrapped
      } catch {
        return 'patch-refused'
      }
      patch = {
        service,
        original,
        wrapped,
        // The live service keeps uploadImage on its prototype; a test double may own it.
        hadOwn: Object.prototype.hasOwnProperty.call(service, 'uploadImage'),
      }
      ctx.effect(() => () => {
        const current = patch
        patch = null
        if (current === null) return
        try {
          // A newer generation may already own the property after an HMR reload;
          // restoring then would silently remove the fix.
          const own = Object.getOwnPropertyDescriptor(current.service, 'uploadImage')
          if (own !== undefined && own.value !== current.wrapped) return
          if (own === undefined && !current.hadOwn) return
          if (current.hadOwn) current.service.uploadImage = current.original
          else delete current.service.uploadImage
        } catch {
          try {
            current.service.uploadImage = current.original
          } catch {
            // The service is already gone; nothing left to restore.
          }
        }
      }, 'image-type-fix: restore fileUpload.uploadImage')
      return 'patched'
    }

    return {
      // Cordis parks this plugin until the browser upload service exists.
      inject: ['fileUpload'],
      apply(ctx) {
        const report = makeReporter()
        const outcome = install(ctx, report)
        const restoreFetch = installFetchGuard(report)
        ctx.effect(() => restoreFetch, 'image-type-fix: restore window.fetch')
        report({
          event: 'patched',
          rev: CLIENT_REV,
          outcome,
          userAgent: typeof navigator === 'undefined' ? '' : String(navigator.userAgent),
        })
        void selfTest(report)
      },
      // Exposed for the offline test harness; the Cordis loader ignores extra keys.
      internals: { sniffFormat, planUpload, planCanvasUpload, correctedName, readHead },
    }
  },
})
