# dsh-image-type-fix

> 拖图片进 DSH 被拒，提示 **「仅支持 PNG、JPG、WebP、GIF 格式的图片」**，
> 可你打开文件夹一看，后缀明明是 `.png`。
> 这个插件解决的就是这个：**装上，直接把图拖进来，不用改任何设置。**

## 来由

QQ 发来的图片存到本地，后缀是 `.png`，拖进 DSH 就报格式不支持。打开文件夹看，确实是 png；
只有把文件扔进十六进制工具才发现——**字节是 JPEG，扩展名是骗人的**。

DSH 宿主按扩展名认格式、按字节解码，两边不一致就拒绝，而界面只会说「格式不支持」。
于是有了这个插件：上传前先读文件自己的字节，按真实类型声明，文件名一并改对。

## 用法：装上，拖图，完事

1. **装插件**：见下面「安装」——从 GitHub Release 的预构建包装，**不需要本机 git、不需要 npm 账号**。
2. 重启一次 DSH（宿主半边不热加载）。
3. 像往常一样把图片拖进输入框。**没有第四步**——不用配置、不用开关、不用验证。

之后「扩展名是 .png、字节是 JPEG」的图片会正常入列，文件名自动变成 `.jpg`。

## 它做了什么

| 真实字节 | 文件名叫 | 声明成 | 文件名 | 结果 |
|---|---|---|---|---|
| JPEG | `a.png` | `image/jpeg` | `a.jpg` | 直接通过，图片内容一个字节都不动 |
| PNG / WebP / GIF | 对的 | 原样 | 不动 | 原样透传，行为与没装一样 |
| BMP / TIFF / AVIF / ICO | 任意 | 先转 PNG | `.png` | 通过（这一类会重新编码像素） |
| HEIC 等宿主不收、浏览器也解不了 | 任意 | — | — | 附件上给出准确错误，不再是「格式不支持」 |
| 完全无法识别 | 任意 | 原样 | 不动 | 交给宿主原有判定 |
| 无限画布文件节点 | — | 只改 `content-type` 与扩展名 | 同步 | 画布只收 png/jpeg/webp/gif/bmp/tiff，故不转码 |

两处生效：**聊天输入框上传**、**无限画布文件节点**。

### 为什么那句报错会骗人

```mermaid
flowchart TD
  A["拖入 a.png，字节其实是 JPEG"] --> B{"声明和字节对得上吗"}
  B -->|"没装：按扩展名声明 image/png"| C["宿主用 sharp 解码, detected = image/jpeg"]
  C --> D["IMAGE_TYPE_MISMATCH, 界面只说格式不支持"]
  B -->|"装了：声明 image/jpeg，改名 a.jpg"| E["detected = declared, 正常入列"]
```

判定点在源码里可以核对（`@deepseek-ai/dsh` 安装目录内）：

| 位置 | 做什么 |
|---|---|
| `@deepseek-ai/dsh-attachment-local` `src/store.ts:63` | 只在 `detected.mediaType !== declaredMediaType` 时抛 `IMAGE_TYPE_MISMATCH` —— 比的是「声明」和「字节」 |
| `@deepseek-ai/dsh-attachment-local` `src/image.ts` | sharp 解码，`MEDIA_TYPES` 只认 png / jpeg / webp / gif |
| `@deepseek-ai/dsh-client-ui-conversation` `src/client/locales.ts:53` | 错误码折成那句「仅支持 PNG、JPG、WebP、GIF 格式的图片」 |

## 安装（新用户零 git）

插件以**预构建 tarball** 放在 GitHub Release。DSH 从 Release 走 HTTP 下载，
**不调用 git**，所以刚装好的 DSH（本机没有 git）也能直接装成功。

### 方式一：加目录（推荐）

1. 插件市场 → **Add catalog / 添加目录**，粘贴：

   ```
   https://raw.githubusercontent.com/Yizhack092/dsh-image-type-fix/main/catalog.json
   ```

2. 在市场里搜 `dsh-image-type-fix`，点安装。
3. 重启 DSH，拖图进输入框即可。

目录条目已带 `tarball` 字段，DSH 的 `installTargetFor` 返回 Release 的 tgz URL，
pnpm 走 HTTP 下载，全程不碰 git。

### 方式二：命令行（直接给 tarball）

```powershell
dsh plugin --profile desktop add "https://github.com/Yizhack092/dsh-image-type-fix/releases/download/v1.0.0/dsh-image-type-fix-1.0.0.tgz"
```

这条会同时装包**并**把 bundle 注册进 `dsh.profile.bundles`——**别用裸 `pnpm add`**，
它只装包不注册，DSH 不会加载。

### 关于直接粘贴 GitHub 仓库链接

把 `https://github.com/Yizhack092/dsh-image-type-fix` 粘进 Add plugin，DSH 会当 **git 依赖**
处理，pnpm 解析时调 `git ls-remote`。本机没有可用 git 的新用户会失败：

    [ERR_PNPM_GIT_RESOLVE_FAILED] git ls-remote failed: 'git' 不是内部或外部命令

要让这种情况也成功，需要本机有 git 并配置 TLS 后端；**免 git 请走上面的目录/tarball 方式**。

## 更新

新版本会重发 Release tarball 并更新 catalog 的 tarball URL。先移除再装：

```powershell
dsh plugin --profile desktop remove "dsh-image-type-fix"
dsh plugin --profile desktop add "https://github.com/Yizhack092/dsh-image-type-fix/releases/download/v1.0.0/dsh-image-type-fix-1.0.0.tgz"
```

## 装不上时先看这几条

| 现象 | 原因 | 处理 |
|---|---|---|
| `ERR_PNPM_GIT_RESOLVE_FAILED` / `'git' 不是内部或外部命令` | 用了 GitHub 仓库 URL，走 git 依赖 | 改用目录/tarball 方式；或给本机装 git 并配 `http.sslBackend=openssl` |
| `fetch-404` / tarball 下载失败 | Release 未发布，或 tag/文件名与 catalog 不一致 | 确认 release v1.0.0 已发布、asset 文件名完全一致 |
| 依赖有了，但插件页看不到、拖图仍报错 | 用了裸 `pnpm add`，没注册 bundle | 用 `dsh plugin ... add` 或插件页 Add plugin |
| 市场里搜不到插件 | 没加目录，或目录 URL 不可达 | 先加 catalog，确认 RAW 链接能打开 |

确认装没装成（读清单，不启动应用）：

```powershell
$p = "$env:USERPROFILE/.dsh/profiles/desktop/package.json"
$m = Get-Content $p -Raw | ConvertFrom-Json
$m.dependencies.'dsh-image-type-fix'
$m.dsh.profile.bundles -contains 'dsh-image-type-fix'
```

应输出 tarball URL 和 `True`。

想确认当前页面走的是修正路（可选，端口用地址栏里那个）：

```powershell
curl.exe http://127.0.0.1:56854/api/dsh-image-type-fix/state
```

`patched: true` 表示补丁装上了；`corrected` 计数 > 0 表示真修正过一次。

## 开发与自测

```powershell
git clone https://github.com/Yizhack092/dsh-image-type-fix
cd dsh-image-type-fix
node --test test/client.test.mjs
npm pack --dry-run
```

## 边界

- **只改声明，不修内容**：文件真实格式不变，已有资产不转换。
- **画布侧不转码**：白名单外的格式（AVIF / HEIC / ICO）仍会被画布自己拒绝。
- **不改变限额**：大小、数量、像素上限仍按声明类型判定。
- **转码有代价**：只有宿主不收、浏览器能解的格式才转 PNG，会重新编码像素并丢 EXIF / ICC。
- **服务端二次编码**：DSH 自己压存储副本时按 DSH 策略走，本插件不介入。

## 许可

MIT。
