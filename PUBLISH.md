# 发布与维护（npm 路线）

这份文件只给仓库维护者看，不会进入 npm 包（`files` 白名单里没有它）。

## 为什么发 npm

DSH 把 GitHub 仓库链接当 git 依赖安装：pnpm 解析 `github:owner/repo` 时调
`git ls-remote`。刚装好的 DSH 若本机没有可用 git，直接失败：

    [ERR_PNPM_GIT_RESOLVE_FAILED] git ls-remote failed: 'git' 不是内部或外部命令

发布到 npm 后，catalog 的 `npm` 字段让 `installTargetFor` 返回裸包名 `dsh-image-type-fix`，
pnpm 从 registry 下载 tarball，**全程不调用 git**。已用 DSH 自身 `installTargetFor`
实测：返回 `dsh-image-type-fix`，无 `github:` / `git+` 前缀。

## 三处同名（改名要一起改）

1. `package.json` 的 `name`（当前 `dsh-image-type-fix`）
2. `cordis.patch.yml` 里 insert 行的 `name`
3. `client.js` 里 `window.__ModuleLoader__.load({ id: … })` 的 `id`

CI 的 `scripts/check-identity.mjs` 会校验三者一致。

## 首次发布到 npm

前置：有 npm 账号（npmjs.com 免费注册）、本机 Node.js + npm、已 `npm login`。
`publishConfig.access=public` 与 `prepublishOnly` 自测钩子已配好。

```powershell
cd D:\Ai\Project\dsh-image-type-fix

# 1. 发布前自检（prepublishOnly 也会跑）
node --test test/client.test.mjs
node scripts/check-identity.mjs
node scripts/check-catalog.mjs
npm pack --dry-run

# 2. 登录并发布
npm login
npm publish

# 3. 验证已发布（关键：看产物，不看提示）
npm view dsh-image-type-fix version
curl.exe https://registry.npmjs.org/dsh-image-type-fix
```

⚠️ 新包发布后 `npm publish` 返回那一刻不一定装得上：registry 可能先给 `0.0.0-stage`
占位，或 tarball 几分钟内返回 Not Found。判断标准：`dist-tags.latest` 等于你的版本
**且** `dist.tarball` 能下载。国内用户走镜像，必要时：

```powershell
curl.exe -X PUT https://registry.npmmirror.com/dsh-image-type-fix/sync
```

`npm pack --dry-run` 必须含：`package.json`、`index.js`、`client.js`、
`cordis.patch.yml`、`locale/en.json`、`locale/zh.json`、`icon.svg`、`README.md`、`LICENSE`。

## catalog

仓库根目录 `catalog.json` 的 `npm` 字段已指向包名，让用户加到 DSH 目录源：

    https://raw.githubusercontent.com/Yizhack092/dsh-image-type-fix/main/catalog.json

字段含义：

| 字段 | 值 | 作用 |
|---|---|---|
| `npm` | `dsh-image-type-fix` | installTargetFor 优先返回它 → registry 安装，免 git |
| `install` | `dsh-image-type-fix` | 市场卡片显示的 spec |
| `url` | GitHub 仓库地址 | 来源与展示 |
| `category` | `["utility"]` | 非空分类 |

**不要加 `tarball` 字段**：npm 字段优先,两者并存时 tarball 会干扰。

## 新用户怎么装

```powershell
dsh plugin --profile desktop add dsh-image-type-fix
```

或加目录后在市场里点装。两者都免 git、免本机仓库。

## 兼容范围（全版本）

清单故意不写 `engines.dsh`，也没有 `@deepseek-ai/dsh*` peerDependencies。
DSH 的判定在两项缺席时返回「无要求」，不会出现 `incompatible-version` 回滚。

代价：DSH 大版本改宿主 API 时插件不会被提前拦下，症状是加载报错或插槽不生效。

## 改版本

```powershell
npm version patch --no-git-tag-version   # 1.0.0 → 1.0.1
git add package.json
git commit -m "1.0.1"
git push
npm publish
```

catalog 的 `npm` 字段不带版本号，每次取 registry 最新。要钉版本写
`dsh-image-type-fix@1.0.1`（仍是 registry 安装）。

## 发布前自检

```powershell
node --test test/client.test.mjs
node scripts/check-identity.mjs
node scripts/check-catalog.mjs
npm pack --dry-run
```
