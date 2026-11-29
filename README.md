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

1. **插件（Plugins）→ Add plugin**，粘贴：

   ```
   https://github.com/Yizhack092/dsh-image-type-fix
   ```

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

## 安装方式

**不限 DSH 版本**：清单里没有 `engines.dsh`，也没有 `@deepseek-ai/dsh*` 的 peer 依赖，宿主的兼容性判定直接返回「无要求」。

### 从 GitHub（推荐）

见上面「用法」第 1 步。安装器接受的写法：

| 写法 | 结果 |
|---|---|
| `https://github.com/Yizhack092/dsh-image-type-fix` | 收 |
| `https://github.com/Yizhack092/dsh-image-type-fix.git` | 收 |
| `github:Yizhack092/dsh-image-type-fix` | 收 |
| `git+https://...`、`git@github.com:...` | 收 |
| `.../dsh-image-type-fix/`（尾斜杠）、`.../tree/main` | **拒**：URL 既不是 git 仓库也不是 tarball |
| `github.com/...`（无协议头） | **拒**：not a package name the registry accepts |

### 从本地目录（改代码时）

```
插件 → Add plugin → 选本目录
```

本地目录是 `link:` 依赖，不经过打包，改完刷新页面即可；宿主半边仍需重启。

### 命令行

```powershell
dsh plugin --profile desktop add "https://github.com/Yizhack092/dsh-image-type-fix"
```

这条会同时装包**并**把 bundle 注册进 `dsh.profile.bundles`——**别用裸 `pnpm add`**，它只装包不注册，DSH 不会加载。

### 更新

```powershell
dsh plugin --profile desktop remove "@local/dsh-image-type-fix"
dsh plugin --profile desktop add "https://github.com/Yizhack092/dsh-image-type-fix"
```

## 装不上时先看这三条

| 现象 | 原因 | 处理 |
|---|---|---|
| `Packages: +1 -32`、`Moving ..._tmp_... to node_modules/.ignored/...`，插件没进 profile | 之前用本地目录装过，`node_modules/@local/dsh-image-type-fix` 是**指向已删目录的断链**，占着 pnpm 要写的位置 | 删断链再装：`Remove-Item -LiteralPath "$env:USERPROFILE/.dsh/profiles/desktop/node_modules/@local/dsh-image-type-fix" -Force -Recurse` |
| 依赖有了，但插件页看不到、拖图仍报错 | 用了裸 `pnpm add`，没注册 bundle | 改用 `dsh plugin ... add` 或插件页 Add plugin |
| `ERR_PNPM_TARBALL_URL_MISMATCH` 或一批依赖消失 | 带 `--registry` 换了源，pnpm 按新源重算整棵树 | 不要带 `--registry`；必要时用备份的 `package.json`、`pnpm-lock.yaml` 还原 |

确认装没装成（读清单，不启动应用）：

```powershell
$p = "$env:USERPROFILE/.dsh/profiles/desktop/package.json"
$m = Get-Content $p -Raw | ConvertFrom-Json
$m.dependencies.'@local/dsh-image-type-fix'
$m.dsh.profile.bundles -contains '@local/dsh-image-type-fix'
```

应输出 `github:Yizhack092/dsh-image-type-fix` 和 `True`。

想确认当前页面走的是修正路而不是原路（可选，端口用地址栏里那个）：

```powershell
curl.exe http://127.0.0.1:56854/api/dsh-image-type-fix/state
```

`patched: true` 表示补丁装上了；`corrected` 计数 > 0 表示真修正过一次。

## 开发与自测

```powershell
git clone https://github.com/Yizhack092/dsh-image-type-fix
cd dsh-image-type-fix
node --test test/client.test.mjs
```

## 边界

- **只改声明，不修内容**：文件真实格式不变，已有资产不转换。
- **画布侧不转码**：白名单外的格式（AVIF / HEIC / ICO）仍会被画布自己拒绝。
- **不改变限额**：大小、数量、像素上限仍按声明类型判定。
- **转码有代价**：只有宿主不收、浏览器能解的格式才转 PNG，会重新编码像素并丢 EXIF / ICC。
- **服务端二次编码**：DSH 自己压存储副本时按 DSH 策略走，本插件不介入。

## 许可

MIT。
