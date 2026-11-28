# 发布与维护

这份文件只给仓库维护者看，不会进入安装包（`files` 白名单里没有它）。

## 包名为什么叫 @local/dsh-image-type-fix

三处必须同名，改名要一起改：

1. `package.json` 的 `name`
2. `cordis.patch.yml` 里 insert 行的 `name`
3. `client.js` 里 `window.__ModuleLoader__.load({ id: … })` 的 `id`

保留原名还有个好处：早先用 `link:` 装过的 profile 里已有同名依赖，从 GitHub 装一次就把它原地替换掉，不会留下两条 patch 行抢同一个 `id: image-type-fix`。

## 首次发布

```powershell
cd C:\Users\Administrator\Desktop\dsh-image-type-fix

# 1. 把清单里的 OWNER 换成你的 GitHub 账号（同时改 repository / homepage / bugs）
$Owner = '你的GitHub用户名'
npm pkg set repository.url="git+https://github.com/$Owner/dsh-image-type-fix.git" homepage="https://github.com/$Owner/dsh-image-type-fix#readme" bugs.url="https://github.com/$Owner/dsh-image-type-fix/issues"

# 2. 本地仓库与提交
git init -b main
git add -A
git commit -m "dsh-image-type-fix 1.0.0"

# 3. 建远端并推（先在 GitHub 网页建一个同名空仓库，不要勾 README / license / gitignore）
git remote add origin "https://github.com/$Owner/dsh-image-type-fix.git"
git push -u origin main
```

推完把 `https://github.com/$Owner/dsh-image-type-fix` 粘进 插件 → Add plugin 即可。

## 兼容范围（全版本）

清单里**故意不写** `engines.dsh`，也没有 `@deepseek-ai/dsh*` 的 `peerDependencies`。
DSH 的判定函数 `evaluatePluginCompatibility`（`@deepseek-ai/dsh-app-boot`）在这两项都缺席时直接返回
「无要求」，所以不会出现 `incompatible-version` 回滚，也不需要 `allow-version` 豁免。

拿 DSH 自己的这段实现逐条跑（运行时版本每次换一个）：

| 运行时版本 | 结果 |
|---|---|
| `0.1.0` / `0.2.0` / `0.2.2-rc.4` | ok（无要求） |
| `0.2.2-rc.5` / `0.2.2` / `0.2.3-rc.1` | ok（无要求） |
| `0.3.0` / `1.0.0` / `9.9.9` | ok（无要求） |

一个容易搞错的实现细节：DSH 的判定是
`semver.satisfies(runtimeVersion, range, { includePrerelease: true })`，**预发布参与范围比较**。
所以真要重新加限制，`engines.dsh` 写 `">=0.2.2 <0.4.0"` 时 `0.3.0-rc.1` 也是放行的，
不会像标准 semver 那样被预发布规则挡掉。

代价说清楚：以后 DSH 若在某个大版本改了宿主 API（`webServer.register`、客户端模块加载等），
插件不会被提前拦下，症状是加载报错或插槽不生效，而不是一句 `incompatible-version`。
真遇到就改代码或临时加回 `engines.dsh` 发一版。

## 改版本

```powershell
npm version patch --no-git-tag-version   # 1.0.0 → 1.0.1
git add package.json
git commit -m "1.0.1"
git push
```

已装机器上先 `remove` 再 `add`，或把原 spec 换成固定到新提交的 40 位 SHA。

## 发布前自检

```powershell
node --test test/client.test.mjs          # 离线自测
npm pack --dry-run                        # 打印真正会被装进 profile 的文件清单
```

`npm pack --dry-run` 里必须出现：`package.json`、`index.js`、`client.js`、`cordis.patch.yml`、
`locale/en.json`、`locale/zh.json`、`icon.svg`。少一个，GitHub 装出来的插件就是残的
（本地目录安装是 `link:`，不经过 `files` 过滤，所以没这层检验）。

