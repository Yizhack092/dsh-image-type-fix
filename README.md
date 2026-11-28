# dsh-image-type-fix

> 图片明明是 PNG/JPG，上传却被拒成 **「仅支持 PNG、JPG、WebP、GIF 格式的图片」**？
> 多半是**扩展名在说谎**，而不是格式不支持。这个 DSH 插件在上传前读文件自己的字节，按真实类型声明，文件名一并改对。

个人遇到的问题是这样的 对于qq发送的图片拖动到dsh上却是错误的 打开文件夹的照片后缀也是png 于是乎就做了这个插件
| | |
|---|---|
| 影响面 | 聊天输入框上传 · 无限画布文件节点 |
| 改什么 | 只改「声明给宿主的类型」和文件名后缀；**不重编码**（除非宿主根本不收该格式） |
| 依赖 | 无第三方依赖；**不限 DSH 版本** |
| 回归 | `node --test` 9 项离线用例，全绿 |

## 先自查：你是不是命中这个坑

拿不准就跑一行（PowerShell 5.1 / 7 都可用）：

```powershell
[BitConverter]::ToString([IO.File]::ReadAllBytes("C:\path\to\a.png")[0..7])
```

| 开头字节（空格分隔） | 真实格式 | 文件名叫 `.png` 时会被拒吗 |
|---|---|---|
| `89-50-4E-47` | PNG | 不会 |
| `FF-D8-FF-E0`、`FF-D8-FF-E1` | JPEG | **会** ← 就是这个坑 |
| `52-49-46-46` | WebP | 会 |
| `47-49-46-38` | GIF | 会 |
| `42-4D` | BMP | 会（本插件转成 PNG） |
| 第 5–8 字节是 `66-74-79-70`（`ftyp`），后接 `61-76-69-66` / `68-65-69-63` | AVIF / HEIC | 会（AVIF 转 PNG，HEIC 给准确提示） |

## 为什么那句报错会骗人

```mermaid
flowchart TD
  A["拖入 a.png，字节其实是 JPEG"] --> B{"两边声明对得上吗"}
  B -->|"不装本插件：按扩展名声明 image/png"| C["宿主用 sharp 解码<br/>detected = image/jpeg"]
  C --> D["IMAGE_TYPE_MISMATCH<br/>界面只显示「仅支持 PNG、JPG、WebP、GIF 格式的图片」"]
  B -->|"装了本插件：声明 image/jpeg<br/>文件名 a.jpg"| E["detected = declared<br/>正常入列"]
```

判定发生在宿主，三处源码可以对照（`@deepseek-ai/dsh` 安装目录内）：

| 位置 | 做什么 |
|---|---|
| `@deepseek-ai/dsh-attachment-local` `src/store.ts:63` | `if (detected.mediaType !== declaredMediaType) throw new AttachmentError(…, 'IMAGE_TYPE_MISMATCH')` —— 比的是「声明」和「字节」 |
| `@deepseek-ai/dsh-attachment-local` `src/image.ts` | 用 sharp 解码，`MEDIA_TYPES` 只认 png / jpeg / webp / gif 四种 |
| `@deepseek-ai/dsh-client-ui-conversation` `src/client/image-labels.ts` | 把 `IMAGE_TYPE_MISMATCH` 折成一句 `image.unsupportedType`；中文文案在 `locales.ts:53`，就是那句「仅支持 PNG、JPG、WebP、GIF 格式的图片」 |

也就是说：**错误提示只说了「不支持」，实际原因是「你说你是 PNG，字节说你是 JPEG」**。字节完全受支持，只是声明错了。

## 修好之后，同一个文件走哪条路

| 真实字节 | 文件名叫 | 本插件声明成 | 文件名改成 | 结果 |
|---|---|---|---|---|
| JPEG | `a.png` | `image/jpeg` | `a.jpg` | 直接通过，不重编码 |
| PNG / WebP / GIF | 对的 | 原样 | 不动 | 原样透传 |
| BMP / TIFF / AVIF / ICO | 任意 | 先 canvas 转 PNG | `.png` | 通过（会重新编码像素） |
| HEIC 等宿主不收、浏览器也解不了 | 任意 | — | — | 附件上直接给出准确错误，不再是「格式不支持」 |
| 完全无法识别 | 任意 | 原样 | 不动 | 交给宿主原有判定 |
| — | 无限画布 | 只改 `content-type` 与扩展名 | 同步 | 画布只接受 png/jpeg/webp/gif/bmp/tiff，故不转码 |

## 安装

### 从 GitHub（推荐）

**插件（Plugins）→ Add plugin**，粘贴仓库地址回车：

```
https://github.com/Yizhack092/dsh-image-type-fix
```

安装器用 `parseInstallSpec` 先判输入形态，再交给 pnpm 拉取、打包、装进 profile。实测它的判定：

| 写法 | 结果 |
|---|---|
| `https://github.com/Yizhack092/dsh-image-type-fix` | 收（git） |
| `https://github.com/Yizhack092/dsh-image-type-fix.git` | 收 |
| `github:Yizhack092/dsh-image-type-fix` | 收 |
| `git+https://github.com/Yizhack092/dsh-image-type-fix.git`、`git@github.com:Yizhack092/dsh-image-type-fix.git` | 收 |
| `https://github.com/Yizhack092/dsh-image-type-fix#<40位提交>` | 收，且可一键更新 |
| `https://github.com/Yizhack092/dsh-image-type-fix/`（尾斜杠） | **拒**：URL 既不是 git 仓库也不是 tarball |
| `https://github.com/Yizhack092/dsh-image-type-fix/tree/main` | **拒**：同上 |
| `github.com/…`（无协议头） | **拒**：not a package name the registry accepts |

装完默认启用：有 HMR 时当场生效；没有 HMR 时结果是 `restart-required`，重启一次应用。宿主半边不热加载，客户端半边会。

### 从本地目录（改代码时）

```
插件 → Add plugin → 选本目录
```

本地目录是 `link:` 依赖，不经过打包与 `files` 过滤，改完刷新页面即可；宿主半边仍需重启。

### 命令行

```powershell
dsh plugin --profile desktop add "https://github.com/Yizhack092/dsh-image-type-fix"
```

### 更新

Git 依赖不能凭分支一键更新（插件页会标 `not-updatable`：拉起新版前要先删旧版，失败无法回滚）。两种做法：

```powershell
# A. 先卸再装（简单）
dsh plugin --profile desktop remove "@local/dsh-image-type-fix"
dsh plugin --profile desktop add "https://github.com/Yizhack092/dsh-image-type-fix"

# B. 固定到完整 40 位提交（可被插件页识别为可更新）
dsh plugin --profile desktop add "https://github.com/Yizhack092/dsh-image-type-fix#<40位提交>"
```

包名是 `@local/dsh-image-type-fix`：它同时写在 `client.js` 的模块注册 id 和 `cordis.patch.yml` 的行名里，三处必须一致，所以别只改 `package.json`。

## 确认它真的生效

浏览器半边会把状态报给宿主，宿主挂在**只读、仅本机**的环回路由上。端口不用猜，就是你打开 Web 界面时地址栏里 `127.0.0.1:` 后面那一串（本机当前是 `20741`）：

```powershell
curl.exe http://127.0.0.1:20741/api/dsh-image-type-fix/state
```

```json
{ "ok": true, "patched": true, "outcome": "patched",
  "corrections": 1, "rejections": 0,
  "events": [
    { "event": "patched",    "outcome": "patched" },
    { "event": "selftest",   "declared": "image/png", "sent": "image/jpeg", "format": "jpeg" },
    { "event": "corrected",  "declared": "image/png", "sent": "image/jpeg", "name": "8ef8….jpg" }
  ] }
```

| 字段 / 事件 | 含义 |
|---|---|
| `patched: true` | 当前页面已把补丁装到 `fileUpload.uploadImage` 上 |
| `selftest` | 每次页面加载跑一次：拿 JPEG 头按 `image/png` 声明，`sent` 应为 `image/jpeg`，证明真实运行时里的嗅探生效 |
| `corrected` | 真上传过一张类型不符的图，`declared → sent` 就是这次修正 |
| `canvas` | 画布文件节点上传改过声明 |
| `rejections` | 可识别但不支持、且浏览器也解不了的格式被准确拦下的次数 |

离线自测（不需要浏览器）：

```powershell
git clone https://github.com/Yizhack092/dsh-image-type-fix
cd dsh-image-type-fix
node --test test/client.test.mjs   # 9 pass
```

## 边界

- **只改声明，不修内容**：文件的真实格式不变，已有资产也不转换。
- **画布侧不转码**：画布白名单外的格式（AVIF / HEIC / ICO）仍会被画布自己拒绝。
- **不改变限额**：大小、数量、像素上限仍按声明类型在 intake 阶段判定。
- **转码有代价**：只有宿主不收、浏览器能解的格式才转 PNG，会重新编码像素并丢掉 EXIF / ICC。
- **服务端二次编码**：DSH 自己把图片再压成存储副本时按 DSH 策略走，本插件不介入。
- **离线用例范围**：覆盖嗅探、改名、`planUpload` / `planCanvasUpload`、包装幂等、画布请求改写；canvas 转码与真实浏览器行为需要页面，不在离线用例内。

## 许可

MIT。

