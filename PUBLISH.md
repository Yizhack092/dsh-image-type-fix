# 发布与维护（npm 路线）

这份文件只给仓库维护者看，不会进入 npm 包（`files` 白名单里没有它）。

## 为什么改成 npm 发布

DSH 把 GitHub 仓库链接当 git 依赖安装：pnpm 解析 `github:owner/repo` 时会调
`git ls-remote` 拿 HEAD commit。新装的 DSH 若本机没有可用的 git，这一步直接失败：

    [ERR_PNPM_GIT_RESOLVE_FAILED] git ls-remote failed: 'git' 不是内部或外部命令

这与插件本身无关，是 pnpm 的 git resolver 行为，改仓库里的代码或 URL 写法都绕不开。
发布到 npm 后，catalog 条目带 `npm` 字段，DSH 的 `installTargetFor` 直接返回包名，
pnpm 走 registry 下载 tarball，**全程不调用 git**。已用 DSH 自身的 `installTargetFor`
对本仓库的 `catalog.json` 实测：返回 `dsh-image-type-fix`，无 `github:` / `git+` 前缀。

## 三处同名（改名要一起改）

1. `package.json` 的 `name`（当前 `dsh-image-type-fix`）
2. `cordis.patch.yml` 里 insert 行的 `name`
3. `client.js` 里 `window.__ModuleLoader__.load({ id: … })` 的 `id`

发布名就是 `package.json` 的 `name`，必须与 `catalog.json` 的 `npm` 字段一致。
包名 `dsh-image-type-fix` 在 npm 上实测 404（未占用），可以直接注册。

## 首次发布到 npm

前置：本机有 Node.js 与 npm（`node -v` / `npm -v`），并已 `npm login`。
仓库根目录已带 `publishConfig.access=public` 与 `prepublishOnly` 自测钩子。

```powershell
cd D:\Ai\Project\dsh-image-type-fix

# 1. 发布前自检（prepublishOnly 也会跑一次）
node --test test/client.test.mjs
npm pack --dry-run

# 2. 登录并发布（包名未占用，public scope 直接发）
npm login
npm publish

# 3. 验证已发布
npm view dsh-image-type-fix version
```

`npm pack --dry-run` 里必须出现：`package.json`、`index.js`、`client.js`、
`cordis.patch.yml`、`locale/en.json`、`locale/zh.json`、`icon.svg`。少一个，
装出来的插件就是残的。

## 把 catalog 提供给用户

仓库根目录的 `catalog.json` 已配好：`npm: "dsh-image-type-fix"`、`install: "dsh-image-type-fix"`，
`url` 仍指向 GitHub 主页（用于展示与来源绑定）。两种分发方式：

1. **直接给 RAW 链接**：让用户把这个文件 URL 加到 DSH 的 catalog 源：
   `https://raw.githubusercontent.com/Yizhack092/dsh-image-type-fix/main/catalog.json`
   DSH「插件市场 → 添加目录 / Add catalog」粘贴该 URL 即可。
2. **托管到自己的静态站点**：任何能被 DSH 以 HTTP(S) 读到的 JSON 地址都行。

catalog 条目的关键字段（缺 `npm` 就会退回 git 安装）：

| 字段 | 值 | 作用 |
|---|---|---|
| `npm` | `dsh-image-type-fix` | **免 git 的关键**：installTargetFor 优先返回它 |
| `install` | `dsh-image-type-fix` | 安装对话框显示的 spec |
| `url` | `https://github.com/Yizhack092/dsh-image-type-fix` | 来源绑定与展示，必须是 http(s) 且匹配 repo |
| `category` | `["utility"]` | 非空分类，缺了条目会被跳过 |

## 新用户怎么装（零 git）

1. 加一次目录：插件市场 → Add catalog → 粘贴上面的 RAW 链接。
2. 在市场里搜 `dsh-image-type-fix`，点安装；或聊天里：
   `dsh plugin --profile desktop add dsh-image-type-fix`
3. 重启一次 DSH（宿主半边不热加载）。拖图进输入框即可，无需任何配置。

用户粘贴 GitHub 仓库 URL 而未命中 catalog 时，DSH 仍按 git 依赖处理，必须本机有 git；
要免 git 就必须走上面带 `npm` 字段的 catalog 条目。

## 兼容范围（全版本）

清单里故意不写 `engines.dsh`，也没有 `@deepseek-ai/dsh*` 的 peerDependencies。
DSH 的 `evaluatePluginCompatibility` 在这两项都缺席时返回「无要求」，不会出现
`incompatible-version` 回滚，也不需要 `allow-version` 豁免。

代价：以后 DSH 若在某个大版本改了宿主 API（`webServer.register`、客户端模块加载），
插件不会被提前拦下，症状是加载报错或插槽不生效。真遇到就改代码再发一版。

## 改版本

```powershell
npm version patch --no-git-tag-version   # 1.0.0 → 1.0.1
git add package.json
git commit -m "1.0.1"
git push
npm publish
```

catalog.json 的 `npm` 字段不带版本号，DSH 每次从 registry 取最新。若要把用户钉在
固定版本，把 `npm` 写成 `dsh-image-type-fix@1.0.1` 即可（仍是 registry 安装，不碰 git）。

## 发布前自检

```powershell
node --test test/client.test.mjs          # 离线自测
npm pack --dry-run                        # 打印真正会装进包的文件清单
```
