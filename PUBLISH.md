# 发布与维护（GitHub Release 路线）

这份文件只给仓库维护者看，不会进入安装包（`files` 白名单里没有它）。

## 为什么用 Release tarball

DSH 把 GitHub 仓库链接当 git 依赖安装：pnpm 解析 `github:owner/repo` 时调
`git ls-remote`。刚装好的 DSH 若本机没有可用 git，直接失败：

    [ERR_PNPM_GIT_RESOLVE_FAILED] git ls-remote failed: 'git' 不是内部或外部命令

改用 GitHub Release 的预构建 tarball 后，catalog 条目的 `tarball` 字段指向
`https://github.com/owner/repo/releases/download/.../x.tgz`，DSH 的 `installTargetFor`
把它原样交给 pnpm，pnpm 当普通 tarball **走 HTTP 下载，不调用 git**。
已用 DSH 自身 `installTargetFor` 实测 catalog.json：返回该 tgz URL，
`is git spec: false`。

前提：URL 必须是 `https://github.com/` 开头、路径含 `/releases/`、以 `.tgz` 或
`.tar.gz` 结尾，且 owner/repo 与 catalog 的 `url` 仓库一致（防冒名校验）。

## 三处同名（改名要一起改）

1. `package.json` 的 `name`（当前 `dsh-image-type-fix`）
2. `cordis.patch.yml` 里 insert 行的 `name`
3. `client.js` 里 `window.__ModuleLoader__.load({ id: … })` 的 `id`

tarball 内的 package.json 的 `name` 决定安装目录名，必须与上面三处一致，
也与 catalog 的 `name` 一致。

## 首次发布（不需要 npm 账号）

前置：本机有 Node.js + npm（用 `npm pack` 生成 tarball），已推送代码到 GitHub。
GitHub Release 用你现有的 GitHub 账号，无需 npm 账号。

```powershell
cd D:\Ai\Project\dsh-image-type-fix

# 1. 自测 + 打包
node --test test/client.test.mjs
npm pack                      # 产出 dsh-image-type-fix-1.0.0.tgz

# 2. 提交并推送源码（tgz 被 .gitignore 忽略，不进仓库）
git add -A
git commit -m "release tarball install path"
git push origin main
```

`npm pack` 产物 `dsh-image-type-fix-1.0.0.tgz` 必须含 9 个文件：
`package.json`、`index.js`、`client.js`、`cordis.patch.yml`、
`locale/en.json`、`locale/zh.json`、`icon.svg`、`README.md`、`LICENSE`。
少一个，装出来的插件就是残的。

## 上传 GitHub Release

1. 打开 `https://github.com/Yizhack092/dsh-image-type-fix/releases`
2. 点 **Draft a new release**
3. Tag 填 `v1.0.0`，标题随意
4. 在 **Attachments** 上传刚才的 `dsh-image-type-fix-1.0.0.tgz`
5. 点 **Publish release**

发布后 asset 的下载地址就是：

    https://github.com/Yizhack092/dsh-image-type-fix/releases/download/v1.0.0/dsh-image-type-fix-1.0.0.tgz

这正是 `catalog.json` 里 `tarball` 与 `install` 的值——**tag 与文件名必须完全一致**。
改版本时两者一起改（见下）。

## 把 catalog 提供给用户

仓库根目录 `catalog.json` 已配好。让用户把它加到 DSH 的目录源：

    https://raw.githubusercontent.com/Yizhack092/dsh-image-type-fix/main/catalog.json

DSH「插件市场 → 添加目录 / Add catalog」粘贴该 URL；或在聊天里让 DSH 导入。

catalog 条目关键字段：

| 字段 | 值 | 作用 |
|---|---|---|
| `tarball` | `https://github.com/Yizhack092/dsh-image-type-fix/releases/download/v1.0.0/dsh-image-type-fix-1.0.0.tgz` | DSH 交给 pnpm 走 HTTP，免 git |
| `install` | 同 `tarball` | 安装对话框显示的 spec |
| `url` | `https://github.com/Yizhack092/dsh-image-type-fix` | 来源绑定，必须与 tarball 的 owner/repo 一致 |
| `category` | `["utility"]` | 非空分类，缺了条目会被跳过 |

**不要加 `npm` 字段**：`installTargetFor` 会优先返回 npm 名，那样需要 npm 发布。

## 新用户怎么装（零 git）

1. 加一次目录：插件市场 → Add catalog → 粘贴上面的 RAW 链接。
2. 在市场里搜 `dsh-image-type-fix`，点安装；或命令行：
   `dsh plugin --profile desktop add <tarball URL>`
3. 重启一次 DSH（宿主半边不热加载）。拖图进输入框即可，无需配置。

## 兼容范围（全版本）

清单里故意不写 `engines.dsh`，也没有 `@deepseek-ai/dsh*` 的 peerDependencies。
DSH 的 `evaluatePluginCompatibility` 在这两项都缺席时返回「无要求」，不会出现
`incompatible-version` 回滚，也不需要 `allow-version` 豁免。

代价：以后 DSH 若在某个大版本改了宿主 API（`webServer.register`、客户端模块加载），
插件不会被提前拦下，症状是加载报错或插槽不生效。真遇到就改代码再发一版。

## 改版本

```powershell
npm version patch --no-git-tag-version   # 1.0.0 → 1.0.1
npm pack                                  # 新 tgz：dsh-image-type-fix-1.0.1.tgz
# 同步改 catalog.json 的 tarball / install 里的版本号与文件名
git add -A
git commit -m "1.0.1"
git push
# 在 GitHub 建 v1.0.1 Release，上传新的 tgz
```

catalog 的 tarball URL 是固定版本，不会自动更新；每次发版要改 catalog 里的版本号。

## 发布前自检

```powershell
node --test test/client.test.mjs          # 离线自测
npm pack --dry-run                        # 打印真正会放进 tarball 的文件清单
```
