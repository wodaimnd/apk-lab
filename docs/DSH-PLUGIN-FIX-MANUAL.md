<!-- 本文件由 _bind-handover-to-plugins.mjs 自动生成，请勿手改。
     来源：G:/AI PGRM/POJ/_dsh-plugin-backup/HANDOVER-DSH-PLUGIN-FIX.md
     源 sha256：4aacd161fbd92e8502386893e384d88a91630982df2bc94d6e599f7ed0f98fd1
     同步时间：2026-11-14T07:54:01.109Z
     改手册请改源文件，再重跑脚本。 -->
# DSH NEXT 插件 / 预设故障 交接手册

> 写给"下一个来修这个环境的 AI"。按症状查表 → 照命令跑 → 照验证收工。
> 最后更新：2026-11-05 13:12（本次修复全部完成后）
> 本次修复的原始报告：`FIX-REPORT-20261105.md`、`PRESET-RECOVERY-20261105.md`、`RESTORE-NEXT-20261105.md`

---

## 0. 三十秒速查表

| 症状 | 最可能病因 | 跳到 |
|---|---|---|
| 模式下拉里**整份预设消失**（文件明明在磁盘上） | 预设 YAML 里有一行的 `name:` 解析不了 → 整份 broken | §3.1 |
| DSH 报 `cannot resolve profile bundle "X"`（多个 bundle 同时报） | 它们的 `link:` 父目录被搬家/改名（如 `Desktop\AI\` → `Desktop\AI\plugn\`） | §3.2 |
| `guard_audit` 报一堆 `name=cordis:group` 的 BLOCK | guard 把 `cordis:` 当包名解析了 | §3.3 |
| `guard_audit` 报某插件"无法被 loader 解析" | 该 bundle 没有 `main`/`exports`（纯 patch 包），guard 用了 require.resolve | §3.4 |
| `guard_audit` 报两个插件有 N 个同名 tool | `node_modules` 里两个名字指向同一目录 | §3.5 |
| 预设挂载失败：`X/<子模块>: never started` | 插件源码里写死的 profile 候选列表不含 `next` | §3.6 |
| 改了插件源码但面板数字没变 | host 把 ESM 缓存进内存了，**必须重启** | §4 |
| `Cannot find package 'Y'`，Y 是 link 插件的运行时依赖 | link 包 pnpm 不装它自己的依赖 | §3.7 |

---

## 1. 环境地图（先记这些路径）

```
DSH NEXT 安装目录   D:\work tools\AI\DSH\DSH N\DSH NEXT
启动 exe            D:\work tools\AI\DSH\DSH N\DSH NEXT\DSH NEXT.exe
宿主安装体          D:\work tools\AI\DSH\DSH N\DSH NEXT\resources\app.asar   (237 MB，内置包都在里面)
安装体原件备份      ...\resources\app.asar.xsdshpurge-bak
DSH_HOME            C:\Users\Shinelon\.dsh
当前 profile        next   →  C:\Users\Shinelon\.dsh\profiles\next
profile manifest    C:\Users\Shinelon\.dsh\profiles\next\package.json
活预设目录          C:\Users\Shinelon\.dsh\.agent-presets\{redteam,reverse,plugin-forge,demo-mini}
运行日志            C:\Users\Shinelon\.dsh\logs\desktop-next.log
Web GUI             启动时随机分配（本次 http://127.0.0.1:27464）
Node / pnpm         node v24.21.0，pnpm 11.28.5
核心版本            @deepseek-ai/dsh      0.2.2-rc.1     ← 比版本号用这个
桌面壳版本          dsh-desktop-next      2.0.22-next    ← 不要拿这个比
```

**pnpm 调用串**（宿主自带的 pnpm，不要用系统的）：

```powershell
"D:\tools conection\node\node.exe" "D:\work tools\AI\DSH\DSH N\DSH NEXT\resources\app.asar.unpacked\node_modules\pnpm\bin\pnpm.cjs" <args>
```

工作目录必须是 `C:\Users\Shinelon\.dsh\profiles\next`。

**profile manifest 结构**：

```jsonc
{
  "dependencies": { /* link: / file: / 版本号 */ },
  "dsh": {
    "profile": { "bundles": [ /* 决定加载哪些 bundle，顺序有讲究 */ ] }
  }
}
```

**本次环境里的 link 插件**（都走符号链接，源码改了立刻生效，但**要重启**）：

```
node_modules\@local\           apk-lab, dsh-forge, dsh-offload, dsh-plugin-forge-preset,
                               dsh-plugin-guard, market-lens, market-verdict, winpilot,
                               workspace-file-console, wxmp
node_modules\                  dsh-cookie-guard, dsh-github-publisher, dsh-our-free-model,
                               Xsdsh-purge-next
```

`dsh-plugin-guard` 源码在 `G:\AI PGRM\DSH\plugins\plugin-guard`（git 仓库）。

**源码实际位置（2026-11-05 20:34 起全部集中在 G:，profile 已不再引用 C: 盘上的任何插件源码）**：

```
G:\AI PGRM\DSH\plugins\   apk-lab, dsh-forge, dsh-offload, market-lens, market-verdict,
                          plugin-guard, workspace-file-console,
                          dsh-cookie-guard, dsh-github-publisher, dsh-our-free-model,
                          Xsdsh-purge-next, dsh-skills-manager
G:\AI PGRM\DSH\winpilot\dsh-plugin
G:\AI PGRM\DSH\wxmp\dsh-plugin
C:\Users\Shinelon\.dsh\plugin-forge-preset     ← 只有这个还在 C:（在 DSH_HOME 里，安全）
```

> ⚠️ `C:\Users\Shinelon\Desktop\AI\` **不能再放任何被 profile 引用的插件源码**。历史上 4 次同类故障全部源于此目录被改名/整理。

---

## 2. 三条底层原理（不懂这三条会一直修错方向）

### 2.1 loader 的装载契约 ≠ Node 的 require.resolve

`cordis-plugin-loader/lib/index.js`：

```js
import(name, getOuterStack) {
    if (name.startsWith("cordis:")) return this.ctx.loader.builtins[name.slice(7)];
    return composeError(async (info) => { ... });   // 其余才走模块解析
}
```

- **`cordis:` 前缀永远不经过 Node 模块解析**，直接查 `loader.builtins` 注册表。`cordis:group` 是内置 EntryGroup。
- 判定一个 bundle "装没装"，loader 只要求 `packageDirFromAnchor(...)` 找到**目录里有 `package.json`**——不要求 `main`/`exports`。
- 判定一个**装载行**（YAML 里的 `name:`）能不能挂上，才走真正的模块解析，且 `exports` 子路径合法性由 Node 说了算。

**推论**：`@deepseek-ai/dsh-tool-subagent-control/list-agents` 这种 `包名/子路径` 写法，如果包的 `exports` 里没有该子路径，就解析失败——哪怕同名前缀是该包内的源码文件。

### 2.2 预设是"全或无"

`@deepseek-ai/dsh-agent-preset-registry/lib/index.js` 的 `auditRows(tree)`：

```js
for (const entry of tree.entries()) {
  if (entry.disabled) continue;
  const fiber = entry.fiber;
  if (fiber === undefined) { failed.push(`${entry.options.id} (${entry.options.name}): never started`); continue; }
```

任一装载行 `fiber === undefined` → `record.broken = error.message` → `list()` 返回的行带 `broken` 字段 → **前端模式下拉只列 `broken === undefined` 的**。

**所以：一行坏引用 = 整个模式从下拉消失，而不是少一个工具。** 文件一直在磁盘上，别去"找丢失的文件"。

### 2.3 host 把 ESM 缓存进内存，HMR 是空的

日志里 `watching [] [host.kernel.hmr]` —— **watch 列表为空**，没有基于文件监听的 reload。

改磁盘上的 `lib/*.js` **不会**改变任何面板输出（实测：改完 `resolve.js` 后 `guard_audit` 仍报原样 14 条 BLOCK）。

**所有源码修复都必须重启 DSH NEXT 才算生效。** 验证前先用独立 Node 进程复核（见 §5）。

---

## 3. 逐个故障

### 3.1 模式下拉里整份预设消失

**症状**：用户说"我的预设都不见了"；`.agent-presets\` 下文件齐全。

**诊断**：

```powershell
# 1) 先看日志里到底哪一行挂了（关键：never started 前面那行就是坏行）
Select-String -Path 'C:\Users\Shinelon\.dsh\logs\desktop-next.log' `
  -Pattern 'never started|已声明但挂载失败' | Select-Object -Last 20
```

日志长这样，`id (name): never started` 里的 `name` 就是坏行：

```
[warn] agent preset plugin-forge: tool-subagent-list-agents (@deepseek-ai/dsh-tool-subagent-control/list-agents): never started
[warn] [plugin-forge-preset] plugin-forge 已声明但挂载失败: tool-subagent-list-agents (...): never started
```

配套还能看到真正的异常：

```
[error] Error [ERR_PACKAGE_PATH_NOT_EXPORTED]: Package subpath './list-agents' is not defined by "exports" in ...@deepseek-ai/dsh-tool-subagent-control
```

```powershell
# 2) 全量审计所有预设文件（含 exports 子路径校验，覆盖 profile/app/asar 三处）
node "G:\AI PGRM\POJ\_dsh-plugin-backup\_full-audit.mjs"
```

期望输出：每份文件 `rows=N groups=M`，最后一行 `total unresolvable rows across all presets: 0`。

**根因**：`@deepseek-ai/dsh-tool-subagent-control` 的 `exports` 只有 `.` / `./src/*` / `./package.json` / `./locale/*.json`；`lib/` 只有一个 `index.js`，`list_agents`/`send_message`/`interrupt_agent` 三个工具**全在 `apply` 里一次注册**。`list-agents` 只是源码 region 注释名（`//#region lib/types/list-agents.js`），不是文件。

**修法**：删掉那一行（保留 `- id: tool-subagent-control` / `name: '@deepseek-ai/dsh-tool-subagent-control'` 兄弟行，它已经注册了全部三个工具）。

**批量修脚本**：`_scan-badref.mjs`（只报告）→ `_fix-preset-badref.mjs`（改，自动留 `.bak-preset-fix-<stamp>`）。

**验证**：

```powershell
node "G:\AI PGRM\POJ\_dsh-plugin-backup\_verify-presets.mjs"   # YAML 能否解析 + rows/groups
node "G:\AI PGRM\POJ\_dsh-plugin-backup\_full-audit.mjs"       # 名称能否全部解析
```

YAML 解析要特殊处理：预设里有 `!!js` 标签（如 `root: !!js dshHomePath('...')`），必须把 `tag:yaml.org,2002:js` 注册成 scalar 再 parse。`_yamlcheck.mjs` + `_extract-jsyaml.mjs`（从 asar 里抽 js-yaml 到 `_jsyaml/`）已经做好了。

---

### 3.2 `cannot resolve profile bundle "X"`

**症状**：

```
dsh: cannot resolve profile bundle "X" from the dsh installation or C:\Users\Shinelon\.dsh\profiles\next
```

**注意**：这条报错**来自 dependencies，不是 bundles**。把 X 从 `dsh.profile.bundles` 删掉**不会**让错误消失。

**诊断**：

```powershell
$p='C:\Users\Shinelon\.dsh\profiles\next'
node -e "
const fs=require('fs'),path=require('path');
const m=JSON.parse(fs.readFileSync(path.join(process.argv[1],'package.json'),'utf8'));
for(const [k,v] of Object.entries(m.dependencies||{}))
  if(v.startsWith('link:')||v.startsWith('file:'))
    console.log(k.padEnd(38), v, '=>', fs.existsSync(path.resolve(process.argv[1], v.slice(5)))?'OK':'MISSING');
" "$p"
```

再扫悬空符号链接 —— **坑**：相对 Target 必须按**链接自己的父目录**解析，不能按 cwd：

```powershell
node "G:\AI PGRM\POJ\_dsh-plugin-backup\_scan-links.mjs"
```

（第一版脚本用 cwd 解析，把 `dsh-cookie-guard` 的 `..\..\..\..\Desktop\AI\dsh-cookie-guard-main` 误报成 DANGLING。正确结果是解析到 `C:\Users\Shinelon\Desktop\AI\dsh-cookie-guard-main`。）

**两种常见根因**：
1. **link 目标被改名/删掉**。实例：`dsh-our-free-model` 原目标 `C:\Users\Shinelon\Desktop\AI\package` 被用户改名为 `our free model`（v2.8.0）→ 链接悬空 → `ENOENT ... package\client.js` + `client-modules: client bundle not found`。
2. **改名前后的残留**。实例：`Xsdsh-purge-next => link:.../Xsdsh-purge-next-coexist`，目录从未存在；`node_modules\Xsdsh-purge-next` 是悬空链接。

**第三种（2026-11-05 20:19 复发，最常见）**：**整个源码父目录被整理/搬家**。
`C:\Users\Shinelon\Desktop\AI\` 下的插件源码被整体移进 `C:\Users\Shinelon\Desktop\AI\plugn\`，manifest 仍指旧路径，4 个 bundle 同时解析失败：

```
dsh-our-free-model       link:.../Desktop/AI/our free model                     → 实际在 .../AI/plugn/our free model
Xsdsh-purge-next         link:.../Desktop/AI/Xsdsh-purge-next-coexist           → 实际在 .../AI/plugn/Xsdsh-purge-next-coexist
dsh-cookie-guard         link:.../Desktop/AI/dsh-cookie-guard-main              → 实际在 .../AI/plugn/dsh-cookie-guard-main
dsh-github-publisher     link:.../Desktop/AI/dsh-github-publisher-0.1.0         → 实际在 .../AI/plugn/dsh-github-publisher-3.30.3.4（还带了版本升级）
```

**判别技巧**：报错的 bundle 若**全部**是 `Desktop\AI\` 下的 link 包，八成是父目录被搬家，不是单个插件坏了。查父目录里还剩什么即可一眼确认：

```powershell
Get-ChildItem 'C:\Users\Shinelon\Desktop\AI' -Directory | Select-Object Name,LastWriteTime
# 若只剩 plugn/ 之类，就是搬家了
```

**一键修复（原路径还在、只是被改名/搬家）**：`node "G:\AI PGRM\POJ\_dsh-plugin-backup\_fix-moved-plugins.mjs"`
（先 `_diag-links-now.mjs` 看清单；脚本按"旧片段→新片段"改 manifest + 两个 lockfile 的文本，再重建符号链接，自动留 `.bak-move-<stamp>`）

> ✅ **已在 2026-11-05 20:34 根治**：5 个还留在 `Desktop\AI\plugn\` 的插件源码已全部搬进 `G:\AI PGRM\DSH\plugins\`（与 `@local/*` 同一目录，不再受桌面文件夹整理影响）。
>
> | 包名 | 旧位置（C:） | 现位置（G:） |
> |---|---|---|
> | `dsh-our-free-model` 2.8.0 | `Desktop\AI\plugn\our free model` | `G:\AI PGRM\DSH\plugins\dsh-our-free-model` |
> | `Xsdsh-purge-next` 4.6.11-next.2 | `Desktop\AI\plugn\Xsdsh-purge-next-coexist` | `G:\AI PGRM\DSH\plugins\Xsdsh-purge-next` |
> | `dsh-cookie-guard` 0.1.0 | `Desktop\AI\plugn\dsh-cookie-guard-main` | `G:\AI PGRM\DSH\plugins\dsh-cookie-guard` |
> | `dsh-github-publisher` 0.3.4 | `Desktop\AI\plugn\dsh-github-publisher-3.30.3.4` | `G:\AI PGRM\DSH\plugins\dsh-github-publisher` |
> | `@michengai/dsh-skills-manager` 1.2.30 | `Desktop\AI\plugn\dsh-skills-manager-1.2.30` | `G:\AI PGRM\DSH\plugins\dsh-skills-manager` |
>
> 迁移脚本 `_migrate-to-plugins-dir.mjs`（搬目录 → 备份 3 个文件 → 改 manifest → 改 lockfile → 重建链接 → 扫残留），
> 备份后缀 `.bak-migrate-<stamp>`，日志 `_migrate-log-<stamp>.txt`。
>
> 迁移后 `C:\Users\Shinelon\Desktop\AI\` 只剩 `plugn\`（含 2 个未被引用的副本 `Xsdsh-purge-4.6.11-alpha`、`xerj-*`），
> **已经没有任何被 profile 引用的插件源码在 C: 盘上**。以后再"整理桌面"不会再引起这类报错。

**修法**（按危险度从低到高）：

```powershell
# A) 目标改名了 → 改 manifest 里的 link 路径 + 重建链接 + 同步锁文件
#    锁文件有 4 处要一起改：next 与 desktop 各自的 pnpm-lock.yaml 和 node_modules\.pnpm\lock.yaml
#    现成脚本：_fix-lockpath.mjs（改 lockfile 旧绝对路径）、_fix-links.mjs（按记录重建链接）

# B) 条目已无用 → 从 dependencies 删掉 + 删悬空链接 + 重建锁
node "G:\AI PGRM\POJ\_dsh-plugin-backup\_clean-purge-stale.mjs"
```

重建锁（**只改锁，不动 node_modules**）：

```powershell
cd C:\Users\Shinelon\.dsh\profiles\next
& "D:\tools conection\node\node.exe" "D:\work tools\AI\DSH\DSH N\DSH NEXT\resources\app.asar.unpacked\node_modules\pnpm\bin\pnpm.cjs" install --lockfile-only --no-frozen-lockfile
# 校验：
& "D:\tools conection\node\node.exe" "...\pnpm.cjs" install --frozen-lockfile   # 期望 exit=0
```

> ⛔ **绝对不要**用"删掉 `node_modules` + `pnpm-lock.yaml` 重建"来修这类问题。
> 这个 profile 的 node_modules 是 417 MB / 19,565 文件、136 个顶层条目，里面有大量跨盘 `link:`。
> 历史上这么干过两次，第一次丢了 12 个符号链接（robocopy 不复制链接），第二次撞上 link 目标被改名，连坏两次。
> 真需要重建时用 `robocopy /E /SL /XJ` 从 `profiles\desktop\node_modules` 镜像过来，然后**手工补回 14 个符号链接**。

---

### 3.3 `guard_audit` 误报 `cordis:group`

**症状**：`guard_audit` 报 14 条 BLOCK，其中 13 条是 `name=cordis:group`（`@deepseek-ai/dsh-web-app` 的 planning/compaction/delegation/persistent-shell 等）。

**危险之处**：不只是报错。`guard_heal(dryRun)` 会照着这个误判把 13 处 `cordis:group` 改成 patch 所属包名（`@deepseek-ai/dsh-web-app` / `-experimental-forge-bundle` / `-experimental-session-search`），把 `group: true` 的 EntryGroup 行变成"加载那个包自己"，**语义直接错掉**。

> ⛔ **在修好 §3.3 之前，绝对不要执行 `guard_heal`。**

**根因**：`G:\AI PGRM\DSH\plugins\plugin-guard\lib\resolve.js` 的 `kindOf(name)` 只有 empty / expression / path / specifier 四类，`cordis:group` 落进 specifier → `resolveIn(profileDir, 'cordis:group')` → MODULE_NOT_FOUND。

**修法**（`lib/resolve.js`，两处）：

```js
// 1) kindOf() —— 放在 path / specifier 判定之前
if (name.startsWith('cordis:')) return 'loader-builtin'
```

```js
// 2) classifyRow() —— 放在 expression 分支之后
if (kind === 'loader-builtin') {
  return { ...out, status: 'ok', via: 'loader-builtin', severity: 'pass',
    detail: 'cordis 内置插件：loader 对 cordis: 前缀直接取 loader.builtins，不经过 Node 模块解析' }
}
```

依据（权威）：`dsh-app-boot/lib/index.js` 认 `row.group === true || row.name === "cordis:group" || row.name === "@deepseek-ai/cordis-plugin-group"`。

---

### 3.4 `guard_audit` 误报纯 bundle "无法被 loader 解析"

**症状**：`[BLOCK] humanizer-ru 无法被 loader 解析`。

**根因**：`lib/audit.js` 的 bundle 级判定用了 `classifyRow`（走 `require.resolve`，要求 `main`/`exports`），而同一个文件里 `installedDir` 已经用 loader 同口径算过（`packageDirFromAnchor`，只要求目录有 `package.json`）。

真实的反例：`profiles\next\node_modules\humanizer-ru\package.json` v3.32.0，`type: module`，**无 `main`、无 `exports`**，只有 `dsh.bundle.patch: ./cordis.patch.yml` + `skills/`。loader 能装，guard 判死。

**修法**（`lib/audit.js`，原本是 `if (resolved.status !== 'ok') {`）：

```js
const loadableByLoader = installed || isShipped
if (resolved.status !== 'ok' && !loadableByLoader) {
```

**重要副作用（这是修对了的证据）**：修之前 humanizer-ru 在 bundle 级被假 BLOCK 拦下并 `continue`，它自己那条 patch 行**从未被扫过**——假阳性顺带屏蔽了一个真问题。修完就会浮现：

```
[BLOCK] humanizer-ru 的装载行 humanizer-ru-skills 挂不上：name=@deepseek-ai/dsh-skill-filesystem
```

这条在真实环境里因为 `dsh-skill-filesystem` 在 asar 内（被 `declaredPackages` 判 `shipped`）而不会触发，只在无锚点的 standalone 跑法里出现。**见到它别慌，先确认锚点。**

---

### 3.5 `guard_audit` 报两个插件有 82 个同名 tool

**根因**：`node_modules\Xsdsh-purge` 与 `node_modules\Xsdsh-purge-next` 是**指向同一个目录**的两个符号链接，loader 把两份都当独立插件装载 → 同一批 tool id 注册两次。

**修法**：先确定哪个名字才是预设真正引用的，然后删掉多余的那个链接。

本次：插件源码模板 `Xsdsh-purge-next-coexist\presets\{redteam,reverse,cheat}\agent.cordis.yml` 里写的是 **`Xsdsh-purge-next/...`**，只有 `.agent-presets\` 里的活预设还是 4.6.11-alpha 时代的旧名 `Xsdsh-purge/...`。

```powershell
# 1) 改活预设里的旧包名（脚本只改 name: 开头的行，不动注释，自动留 .bak-purge-rename-<stamp>）
node "G:\AI PGRM\POJ\_dsh-plugin-backup\_rename-purge-refs.mjs"

# 2) 删多余链接
Remove-Item 'C:\Users\Shinelon\.dsh\profiles\next\node_modules\Xsdsh-purge' -Force
```

**验证三分支**（缺一不可）：

```
OK   Xsdsh-purge-next/redteam/tools -> ...\Xsdsh-purge-next-coexist\lib\redteam\tools.js
OK   Xsdsh-purge-next/reverse/tools -> ...\Xsdsh-purge-next-coexist\lib\reverse\tools.js
OK   Xsdsh-purge-next               -> ...\Xsdsh-purge-next-coexist\lib\index.js
gone as expected: MODULE_NOT_FOUND  (Xsdsh-purge/redteam/tools)   ← 旧名必须解析不到
```

---

### 3.6 预设挂载失败：`X/<子模块>: never started`（插件自己写死 profile 列表）

**这是本次最后一层根因，最难查。**

**症状**：日志里

```
[error] Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'Xsdsh-purge' imported from C:\Users\Shinelon\.dsh\profiles\next\
[warn] agent preset redteam: redteam-tools (Xsdsh-purge/redteam/tools): never started
[warn] agent preset reverse: reverse-tools (Xsdsh-purge/reverse/tools): never started
```

**诊断**：写一个探针放**在 profile 目录里**（cwd = profile 目录），让 loader 看到的 specifier 和运行时一致：

`C:\Users\Shinelon\.dsh\profiles\next\_probe-loader.mjs`

```
OK   Xsdsh-purge-next
FAIL Xsdsh-purge-next/redteam/tools   →  cannot resolve @deepseek-ai/dsh-tools from host
OK   Xsdsh-purge-next/reverse/tools
```

**根因**：插件用 `createRequire(<某个 profile>/package.json)` 去找宿主的 `@deepseek-ai/dsh-tools`，而那份**写死的 profile 候选列表里没有 `next`**：

```js
// lib/redteam/tools.js:65 (修复前)
for (const profile of ['web', 'desktop', 'default']) {
```

而且 redteam 版还在**模块顶层直接抛**（`const defineTool = loadDefineTool()`，L83），reverse 版早就写成非致命了——**同一份源码里两套口径**：

```js
// lib/reverse/tools.js:80-86 (原本就对)
const defineTool = (() => { try { return loadDefineTool() } catch { return null } })()
```

**为什么宿主里其实能解析**（修复依据，别跳过）：宿主进程命令行是

```
"D:\work tools\AI\DSH\DSH N\DSH NEXT\DSH NEXT.exe" --expose-internals --max-http-header-size=65536
  "...\resources\app.asar\lib\host.js" "...\resources\app.asar"
  "C:\Users\Shinelon\.dsh\profiles\next" "...\resources\runtime\x64\primary-runtime"
```

`process.argv[1]` = `…\app.asar\lib\host.js` → `considerBin()` 推出候选 `…\app.asar\node_modules\@deepseek-ai\dsh\package.json`（存在）→ `createRequire` 解析到 asar 内 `@deepseek-ai/dsh-tools\lib\index.js`。所以**只要候选列表里有 `next` 就能解析成功**。

而 `@deepseek-ai/dsh-tools` 在任何 profile 的 `node_modules` 里都**不存在**（`profiles\next\node_modules\@deepseek-ai` 条目数 = 0），只存在于 asar 内与 `app.asar.unpacked`。

**修法**（两个文件都改）：

| 改动 | `lib/redteam/tools.js` | `lib/reverse/tools.js` |
|---|---|---|
| profile 候选加 `next` | `['web','desktop','default','next']` | `['web','desktop','headless','default','next']` |
| 新增 `DSH_PROFILE_DIR` 候选 | `join(pd,'package.json')` 与 `join(pd,'node_modules','@deepseek-ai','dsh','package.json')` | 同 |
| 解析失败不再致命 | `const defineTool = (() => { try { return loadDefineTool() } catch { return null } })()` + `apply` 里 `if (typeof defineTool !== 'function') { warn(...); return }` | 原本已是该口径 |

**排查有没有别的地方也写死了 profile 列表**：

```powershell
# 全库扫描
Select-String -Path 'C:\Users\Shinelon\Desktop\AI\Xsdsh-purge-next-coexist\lib\*.js' `
  -Pattern "'web'\s*,\s*'desktop'" | Select-Object Path,LineNumber,Line
```

本次结论：只有 Xsdsh-purge 家族命中。`C:\Users\Shinelon\Desktop\AI\plugn\` 下两份**未被任何 profile 引用**的副本（`Xsdsh-purge-next-coexist`、`Xsdsh-purge-4.6.11-alpha`）没动。

---

### 3.7 link 插件缺运行时依赖

**症状**：`Cannot find package 'Y' imported from <link 插件目录>\lib\xxx.js`

**根因**：pnpm 对 `link:` 包**不安装它自己的依赖**；Node 从插件所在盘（可能是 `G:`）向上查找，找不到 profile 的 `node_modules`。

**修法**：把缺的包从 `resources\app.asar.unpacked\node_modules`（或 profile 的 node_modules）复制到**该插件自己的 `node_modules`**：

```powershell
# 实例：market-lens 缺 semver
Copy-Item 'C:\Users\Shinelon\.dsh\profiles\next\node_modules\semver' `
          'G:\AI PGRM\DSH\plugins\market-lens\node_modules\' -Recurse -Force

# 实例：@michengai/dsh-skills-manager 缺 fflate
Copy-Item 'D:\work tools\AI\DSH\DSH N\DSH NEXT\resources\app.asar.unpacked\node_modules\fflate' `
          'C:\Users\Shinelon\Desktop\AI\plugn\dsh-skills-manager-1.2.30\node_modules\' -Recurse -Force
```

**验证**（用 `createRequire` 从报错的那个文件解析）：

```powershell
node -e "
const {createRequire}=require('module');
const r=createRequire('C:/Users/Shinelon/Desktop/AI/plugn/dsh-skills-manager-1.2.30/lib/core.js');
console.log(r.resolve('fflate'));
console.log(typeof r('fflate').zipSync);
"
# 期望：resolved 路径 + function
```

---

## 4. 修复 → 生效（唯一正确流程）

```
改源码/配置
   ↓
node --check <改过的文件>                 # 语法先过
   ↓
独立 Node 进程复核（见 §5）               # 绕过 host 的 ESM 缓存
   ↓
跑回归测试（见 §6）                       # 别用 integration/host-smoke 当闸门
   ↓
重启 DSH NEXT                            # 必须！HMR watch 列表是空的
   ↓
按字节偏移读新日志区段（见 §4.1）         # 只看本次启动，别被旧行骗
```

### 4.1 重启与"只读本次启动"的日志

看门狗脚本：`G:\AI PGRM\POJ\_dsh-plugin-backup\_restart-next-guard.ps1`

它做的事：备份 manifest → 杀全部 `DSH NEXT` → 起 exe → 等 80 秒 → **只解析本次启动新增的日志区段**（按字节偏移）→ 硬失败才回滚 manifest 再启一次。

- **硬失败判据**：`host\.start\.failed` / `runtime\.failed` / `uncaughtException` / `Host failed to start`
- **软标记**（只报告不致命）：`Cannot find package 'Xsdsh-purge'`、`redteam-tools`、`reverse-tools`、`never started`
- 日志：`G:\AI PGRM\POJ\_dsh-plugin-backup\restart-watchdog.log`

> ⚠️ **`Get-Content -Tail 900` 会骗你。**
> 日志文件在增长，tail 窗口里混着**上一次启动**的行。本次就因此误判过一次：tail 抓到 6 条 `redteam-tools … never started`，其实是 11:38 启动的旧行（时间戳 03:38Z）。
> 判断"本次启动"必须按字节偏移切。

```powershell
# 正确读法：watchdog 日志里有 "log size before restart: N"，从 N 开始读
$d='C:\Users\Shinelon\.dsh\logs\desktop-next.log'
$fs=[System.IO.File]::Open($d,'Open','Read','ReadWrite')
try { $fs.Seek(135662,'Begin') | Out-Null; (New-Object System.IO.StreamReader($fs)).ReadToEnd() }
finally { $fs.Dispose() }
```

**调度重启的坑**：`schtasks /create /tr "... \"path\" ..."` 的转义在 pwsh 里会炸：

```
ERROR: Invalid argument/option - 'G:\AI PGRM\POJ\_dsh-plugin-backup\_restart-next-guard.ps1\'.
```

改用：

```powershell
$a=New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -ExecutionPolicy Bypass -File "G:\AI PGRM\POJ\_dsh-plugin-backup\_restart-next-guard.ps1"'
$t=New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(3)
$p=New-ScheduledTaskPrincipal -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'DSHNextGuardVerify' -Action $a -Trigger $t -Principal $p -Force
```

---

## 5. 独立 Node 复核工具（绕过 host 缓存）

全部在 `G:\AI PGRM\POJ\_dsh-plugin-backup\`。

| 脚本 | 作用 |
|---|---|
| `_guard-standalone.mjs` | 直接 `import` guard 的 `lib/{locate,audit,resolve}.js`，跑单元断言（`kindOf('cordis:group')` 是否 `loader-builtin` 等） |
| `_guard-blocks.mjs` | 打印全部 BLOCK 的 code/title/detail/suggestion/target |
| `_guard-live-sim.mjs` | **忠实模拟**：解析 asar 的 pickle 头读出安装体清单，喂给 `auditProfile`。**这是验收闸门** |
| `_full-audit.mjs` | 审计全部预设文件的所有 `name:`（含 exports 子路径校验） |
| `_verify-presets.mjs` | 预设 YAML 解析 + rows/groups 统计 |
| `_scan-links.mjs` | 扫悬空符号链接 + manifest 断链（注意相对 Target 的解析基准） |
| `_verify-next.mjs` | 按 manifest 校验每个 bundle 能否解析 |
| `_asar-*.mjs` | 手工解析 asar（见下） |

**asar 手工解析要点**（`app.asar` 不是 zip，是 Electron pickle 头 + 文件表）：

```js
const h = fs.readFileSync(asarPath).subarray(0, 16)
const headerLen = h.readUInt32LE(12)          // 头部长度
const header    = <data>.subarray(16, 16 + headerLen).toString('utf8')   // JSON
const dataBase  = 16 + headerLen              // 文件内容基址
```

本次确认：asar 24,863 条目；`node_modules/@deepseek-ai/dsh-tools/` 25 个条目、版本 `0.2.2-rc.1`、`main = lib/index.js`；`dsh-community-market` **在 asar 内部**（纯 Node `fs` 探不到，是探测误报，不是缺失）。

**版本号铁律**：

```js
// 比 peer 依赖用核心包版本，不是桌面壳版本
const runtimeVersion = '0.2.2-rc.1'      // node_modules/@deepseek-ai/dsh/package.json
// 不要用 '2.0.22-next'                   // 根 package.json（dsh-desktop-next）
```

用壳版本比会造出 **7 条假 `bundle-peer-mismatch`**（dsh-our-free-model@2.8.0、Xsdsh-purge-next@4.6.11-next.2、@openviking/dsh-memory-plugin@0.5.30、@adamaik/dsh-better-display@0.3.10、dshbase-catalog@0.3.62、@michengai/dsh-skills-manager@1.2.30、dsh-cost-meter@1.9.47）。

---

## 6. 回归测试

`G:\AI PGRM\DSH\plugins\plugin-guard`（git 仓库）：

```powershell
cd 'G:\AI PGRM\DSH\plugins\plugin-guard'
node test\builtin-resolution.mjs    # 期望 51/51
node test\e2e.mjs                   # 期望 25/25
node test\client-contract.mjs       # 期望 30/30
```

| 测试 | 结果 | 能不能当闸门 |
|---|---|---|
| `builtin-resolution.mjs` | 51/51 | ✅ |
| `e2e.mjs` | 25/25 | ✅ |
| `client-contract.mjs` | 30/30 | ✅ |
| `integration.mjs` | 11/15 | ❌ 4 条失败在"环境发现"段 |
| `host-smoke.mjs` | 27/29 | ❌ 2 条失败 |

后两项的失败**是既有的、与改动无关**（已用 `git stash` 基线对照确认：基线 27/29 ↔ 已修 27/29，差异只有 `actionable` 7→8 和随机 planId）。原因：独立 Node 进程拿不到 Electron 的安装锚点，`locateProfile` 返回 `installAnchor=undefined` / `runtimeVersion=undefined` / `declaredPackages=undefined`，于是 9 个内置包显示未解析；`host-smoke.mjs` 另外还缺 `%TEMP%\plugin-guard-schema-validator.mjs`。

> **验收用 `_guard-live-sim.mjs`，不要用 integration/host-smoke。**

**回归测试怎么加**（本次加了两段，`test/builtin-resolution.mjs` 32 → 51）：

- **R 段**（`cordis:` 内置插件）：`kindOf('cordis:group')==='loader-builtin'`、`classifyRow(cordis:group)` → ok/loader-builtin；整链路 fixture（bundle 的 patch 里含 `name: 'cordis:group'` + `group: true`）断言**非 ok 级别**里没有任何 cordis: 条目、报告零 BLOCK、group 行仍被扫到。
  - 坑：用 `JSON.stringify(i).includes('cordis:')` 全量过滤会误报——`ok` 级回执的 payload 里本身就带 name。要用 `i.severity !== SEVERITY.OK` 过滤。
- **S 段**（纯 bundle）：fixture 只有 `package.json`（`dsh.bundle.patch: './cordis.patch.yml'`，故意不写 main/exports）+ 一条指向不存在包名的坏行。断言：不得报 `BUNDLE_UNRESOLVED`/`BUNDLE_NOT_INSTALLED`、记录 `installed=true shipped=false`、**它自己那条真问题必须浮出来**。

---

## 7. 禁忌清单（踩过的坑）

| 不要做 | 为什么 |
|---|---|
| 用"删 `node_modules` + `pnpm-lock.yaml` 重建"修链接问题 | 417 MB / 19,565 文件、大量跨盘 `link:`，历史上连坏两次 |
| 在修好 §3.3 之前跑 `guard_heal` | 它会把 13 处 `cordis:group` 改成包名，语义直接错掉 |
| 用 `Get-Content -Tail N` 判断"本次启动的日志" | 窗口里混着上次启动的旧行，本次因此误判过一次 |
| 拿桌面壳版本 `2.0.22-next` 比 peer 依赖 | 造出 7 条假 `bundle-peer-mismatch` |
| 改完源码不重启就去看面板 | host 缓存 ESM、HMR `watching []` |
| 用 `write` 工具直接写含中文的 `.ps1` | 编码会被破坏，PowerShell 报"意外的标记 }"、"字符串缺少终止符"。脚本写纯 ASCII；中文报告用 `Set-Content -Encoding utf8` |
| 用 pwsh here-string 内联 `.mjs` 探针 | 嵌套正则引号会撞解析器报 `ParserError`。用 `write` 落成文件再 `node` 跑 |
| 给 `edit` 传 `justification` 而不传 `sandbox_permissions` | 报 `invalid escalation: justification is only valid together with sandbox_permissions`，两者必须同时给 |
| 只看文件在不在就断言预设没丢 | 预设是"全或无"，文件在 ≠ 能挂载 |
| 相信用户转述的第三方 AI 分析 | 本次用户贴来的分析主张"从 bundles 删掉那行就行"，实际病灶在 dependencies；它还把方案 B（删 node_modules 重建）列为可选项 |

---

## 8. 回滚点

| 对象 | 回滚方式 |
|---|---|
| guard 源码 | `cd G:\AI PGRM\DSH\plugins\plugin-guard; git checkout lib/audit.js lib/resolve.js`（`git status --porcelain` 本次只有这两行 + `test/builtin-resolution.mjs`，未 commit） |
| Xsdsh-purge-next 源码 | `G:\AI PGRM\POJ\_dsh-plugin-backup\dsh-plugins-source-20261102-132644\plugin-sources\Xsdsh-purge-next\lib\` |
| `lib\redteam\tools.js` 单文件 | 同目录 `tools.js.bak-guard-20261105-130039`（改前 sha256 `15062ABA…`，124,385 B → 改后 `0ED956AB…`，125,844 B） |
| `lib\reverse\tools.js` 单文件 | 备份 sha256 `59946BC8…`，49,267 B → 改后 `FF12CE23…`，49,771 B |
| 预设文件 | 后缀 `.bak-preset-fix-2026-11-05T04-05-08`（删坏行前）、`.bak-purge-rename-2026-11-05T04-39-01`（改名前） |
| profile manifest | `package.json.bak-watchdog-20261105-130747`、`package.json.bak-before-purge-cleanup-2026-11-05T03-16-25-661Z` |
| 整个 profile 快照 | `_dsh-plugin-backup\next-profile-before-20261105-022149`、`desktop-profile-before-20261102-143727` |
| 取消排期的重启 | `schtasks /delete /tn DSHNextGuardVerify /f` |

---

## 9. 本次修复的最终状态（2026-11-05 13:07:50 启动）

```
[electron] run.start {"version":"2.0.22-next","dsh":"0.2.2-rc.1"}
redteam-mode: 就绪（预设 ...\.agent-presets\redteam；技能目录 ...\.dsh\redteam\skills）
redteam-mode: declared for mode dropdown: 红队模式
[Xsdsh-purge-next/reverse] 已声明进模式下拉: 逆向模式
[plugin-forge-preset] 已声明: 演示模式 (demo-mini)
[plugin-forge-preset] 已声明: 插件工坊 (plugin-forge)
[plugin-forge-preset] 全部 2 个预设已声明进模式下拉
Host ready: next        dsh web: http://127.0.0.1:27464
```

对照 11:38 那次启动：

| 标记 | 11:38 | 13:07 |
|---|---|---|
| `redteam-tools … never started` | 6 | **0** |
| `reverse-tools … never started` | 6 | **0** |
| `Cannot find package 'Xsdsh-purge'` | 2 | **0** |
| `ERR_PACKAGE_PATH_NOT_EXPORTED: './list-agents'` | 有 | **0** |
| 模式下拉声明行 | 无 | **4 个模式全在** |

`guard_audit`（重启后实测面板输出）：**阻断 0 / 警告 7 / 通过 315**。

对照修复前：**阻断 14 / 警告 8 / 通过 301**。消失的 14 条 = 13 条 `cordis:group` 假 BLOCK + 1 条 `humanizer-ru` 假 BLOCK；消失的 1 条 WARN = `Xsdsh-purge` 与 `Xsdsh-purge-next` 的 82 个同名 tool。剩下 7 条全是 `dependency-not-active`，即下面第 1 条遗留。

### 已知遗留（与本次修复无关，都是老问题）

1. 7 条 `dependency-not-active` WARN：`@linxin666/dsh-client-ui-market`、`@local/apk-lab`、`@local/dsh-forge`、`@local/dsh-offload`、`@local/market-verdict`、`@local/workspace-file-console`、`dsh-compat-vet` —— 装了但没写进 `dsh.profile.bundles`。
2. `resources\app.asar` 已被 Xsdsh-purge 就地 patch 过（有同尺寸原件备份 `app.asar.xsdshpurge-bak`）；purge 状态目录 `C:\Users\Shinelon\.dsh\Xsdsh-purge-core`，`applied.json` = `{"version":"4.6.11-next.2","sha":"apply:4.6.11-next.2"}`，`apply-phase.json` = `{"phase":"idle"}`。
3. 残留一次性计划任务：`XsdshPurgeSwap-13624-1793600749258`（Last Result 1，空转）、`DSHNextRestartOnce`（空转）、`DSH-AutoShutdown`（Ready，next 2099）。可清。
4. `openviking` MCP 连续重连失败后注销工具（外部服务没起）；`patch: entry "agents-anywhere-bridge-next" not found`；`our-free-model` 缺 Bun 不刷模型列表、`the sealed lane is not available in this composition`。
5. `session-title-llm: input is 4870 bytes, exceeding maxInputBytes 4096`（自动会话标题生成失败）。
6. `C:\Users\Shinelon\.dsh\profiles\web` 是早期残留目录。
7. `@deepseek-ai/dsh-workflow-worker-thread` 在 asar 内不存在，但活预设 `redteam\agent.cordis.yml` L449、`reverse\agent.cordis.yml` L499 都写了 `disabled: true`（安全，不会被 `auditRows` 判失败）。

---

## 10. 复发史（同一个"老毛病"的四次）

| 时间 | 现象 | 根因 | 修法 |
|---|---|---|---|
| 11-02 14:00 | `dsh-our-free-model` 报 `ENOENT ... package\client.js` | 源码目录 `Desktop\AI\package` 被改名为 `our free model` | 改 manifest + 重建链接 + 同步 4 处 lockfile |
| 11-02 14:20 | `cannot resolve profile bundle "Xsdsh-purge-next"` | `link:` 目标 `Desktop\AI\Xsdsh-purge-next-coexist` 从未存在；`node_modules` 里是悬空链接 | 从 dependencies 删条目 + 删悬空链接 + 重建锁 |
| 11-05 04:39 | 预设里 `Xsdsh-purge/redteam/tools` 挂不上 | 预设还写 alpha 时代的旧包名；`Xsdsh-purge` 与 `-next` 两个链接指向同一目录 | 改预设旧名 + 删多余链接（§3.5） |
| **11-05 20:19** | **4 个 bundle 同时 `cannot resolve`** | **`Desktop\AI\` 下源码被整体移入 `Desktop\AI\plugn\`** | `_fix-moved-plugins.mjs` 改 4 处 manifest + 16 处 lockfile + 重建链接 |
| **11-05 20:34** | **（根治）不再有 `Desktop\AI` 引用** | 前 4 次全部源于"源码放在会被整理的目录" | `_migrate-to-plugins-dir.mjs` 把 5 个包搬进 `G:\AI PGRM\DSH\plugins\` |

**共性**：四次都是 `link:` 的**目标路径**变了，插件本身没坏。所以看到 `cannot resolve profile bundle` 的第一反应应该是**去磁盘找那个目录现在在哪**，而不是怀疑插件代码或去跑 `pnpm install`。

**这次 guard 表现得很好**：重启后 guard 在启动日志里直接报了

```
plugin-guard: 发现 4 个阻断问题（共 12 项）：
  · dsh-our-free-model 无法被 loader 解析
    dsh-our-free-model 解析不到（profile 内 MODULE_NOT_FOUND、安装目录内 MODULE_NOT_FOUND）；
    包既没装在 profile、也不在 dsh 安装体里
  · Xsdsh-purge-next / dsh-cookie-guard / dsh-github-publisher  同上
在插件面板「插件运维台」里可以看完整清单、出计划、一键修。
```

—— 4 条全是真的，零误报。说明 §3.3 / §3.4 的修复生效了：**现在 guard 的阻断数是可信的，可以直接照着它列的单子修。**

---

## 11. 手册如何绑定到插件（2026-11-14 新增）

本手册不只存在 `_dsh-plugin-backup/` 里，它已经**分发进 13 个插件包**，并按 DSH 的 skill 机制接进了会话目录。后续维护时，从插件目录就能直接找到它对症的那一段。

### 11.1 分发到插件 `docs/`（13 个包）

```
G:\AI PGRM\DSH\plugins\<包名>\docs\
    DSH-PLUGIN-FIX-MANUAL.md     ← 本手册全文 + 自动生成的头部（来源路径 / sha256 / 同步时间）
    MANUAL-INDEX.md              ← 该包专属索引：什么时候读、先看哪三节、快速自检命令
```

覆盖：`plugin-guard`、`Xsdsh-purge-next`、`dsh-our-free-model`、`dsh-cookie-guard`、`dsh-github-publisher`、`dsh-skills-manager`、`market-lens`、`dsh-forge`、`dsh-offload`、`market-verdict`、`apk-lab`、`workspace-file-console`、`giff-patch`。

总索引：`G:\AI PGRM\POJ\_dsh-plugin-backup\HANDOVER-BINDINGS.md`

**同步方式**（改了本手册后重跑，全部更新）：

```powershell
node "G:\AI PGRM\POJ\_dsh-plugin-backup\_bind-handover-to-plugins.mjs"
```

脚本会重算 sha256 并写进每份副本的头部，所以「插件里的手册是哪一版」随时可查。

> 发布注意：`Xsdsh-purge-next` 的 `files` 本来就含 `docs` 与 `skills`，会跟着走；
> `plugin-guard` 原本不含 `docs`，已补进 `files`（连同 `skills`）。其余包多为 `private`，不涉及发布。

### 11.2 接进 skill 目录（2 个包）

DSH 的 skill 自动发现只扫这几处（源码在 `@deepseek-ai/dsh-skill-filesystem`）：

- `<dshHome>/skills`（= `C:\Users\Shinelon\.dsh\skills`）
- `<agentsHome>/skills`
- 项目根
- `config.customSkillDirs[]` / `config.bundledSkillDir` / 环境变量 `DSH_BUNDLED_SKILL_DIR`

**插件包里的 `skills/` 不会被自动发现**，必须自己在 bundle 的 `cordis.patch.yml` 里挂一个 `@deepseek-ai/dsh-skill-filesystem` 实例。标准写法（照 `humanizer-ru` / `multi-platform-releaser` 的成熟范式）：

```yaml
    - id: <包名简写>-skills
      name: '@deepseek-ai/dsh-skill-filesystem'
      config:
        providerName: <唯一名>
        includeDefaultRoots: false      # 必须 false，否则会把默认根再扫一遍
        watch: false
        bundledSkillDir: !!js (function () { /* 从 baseUrl 锚点解析包身份，再取 skills */ })()
```

`bundledSkillDir` 必须**按包身份从 profile 锚点解析**，不能拼 `baseUrl + '/skills'`，否则 npm 安装和本地 link 两种布局只有一种成立。

已接线的两个包：

| 包 | skill 名 | 内容 |
|---|---|---|
| `@local/dsh-plugin-guard` | `dsh-plugin-guard-manual` | 六个工具、数据落点、错误码、两条判据口径（`cordis:` 内置插件 / 纯 bundle）、不要做什么 |
| `xsdsh-purge-next` | `xsdsh-purge-next-maintenance` | 往 `.dsh` 写了什么、与 `Xsdsh-purge` 撞 82 个 tool、改 `app.asar` 的后果与还原、预设消失怎么查、依赖宿主 `dsh-tools` 的解析规则 |

> `Xsdsh-purge-next/skills/` 下还有 `redteam/`（扁平 24 个 `.md`）与 `reverse/`（15 个目录束），
> 它们**没有顶层 `SKILL.md`**，所以不会被这里的 provider 当成 skill（已实测：只产出 1 个维护手册）；
> 那两套战术技能由预设自己的 `skillDir` 消费，不走这条路径，不会重复注入。

### 11.3 验证绑定是否还活着

```powershell
# 文档副本是否与源一致（看头部 sha256）
Select-String -Path 'G:\AI PGRM\DSH\plugins\*\docs\DSH-PLUGIN-FIX-MANUAL.md' -Pattern '源 sha256' | Select-Object -First 3

# skill 接线表达式能否解析出正确目录
node "G:\AI PGRM\POJ\_dsh-plugin-backup\_verify-skill-wiring.mjs"

# skill 根实际会产出哪些 skill（防重复注入 / 防漏）
node "G:\AI PGRM\POJ\_dsh-plugin-backup\_simulate-skill-scan.mjs"

# patch 语法 + 行结构没被改坏
node "G:\AI PGRM\POJ\_dsh-plugin-backup\_verify-patch-yaml.mjs"
```

**接线改完必须重启 DSH**（host 缓存 ESM，HMR `watching []` 是空的），重启后新 skill 才会出现在会话目录里。

### 11.4 相关脚本

| 脚本 | 作用 |
|---|---|
| `_bind-handover-to-plugins.mjs` | 把手册分发到 13 个插件的 `docs/`，生成 `MANUAL-INDEX.md` 与总索引 |
| `_create-manual-skills.mjs` | 生成两个维护 skill 的 `SKILL.md`（可重跑覆盖） |
| `_verify-skill-wiring.mjs` | 求值 patch 里的 `!!js` 表达式，确认解析出的目录真实存在 |
| `_simulate-skill-scan.mjs` | 模拟 skill-filesystem 扫描，列出每个根实际产出哪些 skill |
| `_verify-patch-yaml.mjs` | 用 asar 内真实 js-yaml 解析 patch，核对行 id 与 config |

---

## 12. 源码位置收敛（2026-11-14）

### 12.1 结果

17 个 `link:` 依赖里，**16 个已在 `G:\AI PGRM\DSH\plugins\`**，只剩 `huashu-design` 一个留在 `C:\Users\Shinelon\Desktop\AI\plugn\huashu-design-master`（原因见 §12.3）。

这次搬了 4 个：

| 包 | 搬迁前（C:） | 搬迁后（G:） | 版本 |
|---|---|---|---|
| `dsh-our-free-model` | `Desktop\AI\plugn\free model` | `plugins\dsh-our-free-model` | 2.8.3 |
| `dsh-preset-workshop` | `Desktop\AI\plugn\preset-workshop` | `plugins\dsh-preset-workshop` | 0.3.1 |
| `dsh-tidy-display` | `Desktop\AI\plugn\dsh-tidy-display-main` | `plugins\dsh-tidy-display` | 0.4.10 |
| `huashu-design` | `Desktop\AI\plugn\huashu-design-master` | **回退，仍在 C:** | 3.2.0 |

`dsh-our-free-model` 在 G: 已有一份 11-05 搬过去的 **2.8.0 旧版**，而 C: 是当前生效的 2.8.3 —— 旧版先归档到
`G:\AI PGRM\DSH\plugins\.backups\dsh-our-free-model-2.8.0-2026-11-14T07-50-48-398Z`，再搬入新版。
**搬迁前必须比对版本，否则会把旧版盖上去。**

脚本：`_migrate-last4.mjs`（搬移 + 归档 + 改 manifest/lockfile + 重建链接 + 扫残留）、
`_fix-rel-lockpaths.mjs`（修 pnpm 写的相对路径形式 `link:../../../Desktop/...`）、
`_verify-migrated4.mjs`（按 loader 口径验证每个包）。

### 12.2 踩到的坑：pnpm 的相对路径形式

`_migrate-last4.mjs` 只替换了绝对路径（`C:/Users/...`），残留 8 处没清掉，因为 pnpm 在 lockfile 里写的是**相对形式**：

```yaml
version: link:../../../Desktop/AI/plugn/free model
```

改路径时必须**两种形式都处理**，或者改完统一跑一次：

```powershell
cd C:\Users\Shinelon\.dsh\profiles\next
& "D:\tools conection\node\node.exe" "...\pnpm\bin\pnpm.cjs" install --lockfile-only --no-frozen-lockfile
```

### 12.3 特例：`huashu-design` 不能搬（纯 skill 包）

它是**纯 skill 包**：`package.json` 里**没有 `main`、没有 `exports`**，只有 `SKILL.md` + `cordis.patch.yml`。
它的 patch 原本这样写：

```yaml
bundledSkillDir: !!js path.dirname(path.dirname(createRequire(baseUrl).resolve('huashu-design/package.json')))
```

意图是「取包目录的上一级当 skill 根」。这个假设**只在 `node_modules/<pkg>` 布局下成立**：

| 布局 | resolve 结果 | dirname(dirname()) | 后果 |
|---|---|---|---|
| `node_modules/huashu-design/` | `.../node_modules/huashu-design/package.json` | `.../node_modules` | 正确，扫 node_modules 下的 skill 包 |
| 本地 link 到 `plugins/huashu-design/` | `.../plugins/huashu-design/package.json` | `.../plugins` | **错**：把 plugins 下所有含 SKILL.md 的目录都吸进来 |

实测把 `plugins` 下全部兄弟目录扫了一遍。**更早的问题**：它在 `Desktop\AI\plugn\` 原位时就已经在误扫 ——
`plugn\archify`（一份未被 profile 引用的副本）被当成 skill 加载了，而 archify 真正的安装位置是
`node_modules\@tt-a1i\archify-dsh`。也就是说这个隐患从它装上的第一天就存在，只是没人注意到。

**修法**（已实施，改在 `C:\Users\Shinelon\Desktop\AI\plugn\huashu-design-master\cordis.patch.yml`）：

1. 包内建 `skills/`，用 **junction** 把 `skills/huashu-design` 指回包根 —— 这样 `SKILL.md` 与
   `references/` `scripts/` `assets/` `demos/` 的相对关系完全不变（直接移动 SKILL.md 会破坏这些相对引用）。
2. `bundledSkillDir` 改为 `dirname(resolve('huashu-design/package.json')) + '/skills'`。
3. 补 `includeDefaultRoots: false` 与 `watch: false`（与其它包一致）。

验证结果：该根**恰好产出 1 个 skill（huashu-design）**，不再扫到 `archify`、`dsh-purge` 等兄弟目录。

> **为什么它必须留在 C:**：`resolve('huashu-design/package.json')` 依赖包名可解析。放在
> `plugins/huashu-design` 时如果目录名与包名不一致（如 `huashu-design-master`），或与其它插件的
> 扫描根重叠，就会出问题。留在原位 + 精确指向包内 `skills/` 是最稳的。手册记录这条，避免以后有人
> 又把它搬进 `plugins\`。

### 12.4 仍留在 C: 但安全的引用

| 引用 | 位置 | 为什么安全 |
|---|---|---|
| `@local/dsh-plugin-forge-preset` | `C:\Users\Shinelon\.dsh\plugin-forge-preset` | 在 **DSH_HOME 内**，不在桌面，不会被"整理桌面"影响 |
| `dsh-offload` 的 `skillDir` | `C:\Users\Shinelon\.agents\skills\deepseek-web-offload` | 在 home 下，同理 |
| `pnpm-workspace.yaml` 的 `storeDir` | `C:\Users\Shinelon\AppData\Local\pnpm\store` | pnpm store，本来就该在用户目录 |

**判别原则**：只看是不是「会被用户随手整理/改名的目录」（桌面、下载、临时）。`C:\Users\<me>\.dsh`、
`C:\Users\<me>\.agents`、`AppData` 都是稳定的，可以留。

### 12.5 终检清单

```powershell
cd C:\Users\Shinelon\.dsh\profiles\next

# 1) 17 个 link 依赖，坏 0
node "G:\AI PGRM\POJ\_dsh-plugin-backup\_diag-links-now.mjs"

# 2) 每个 bundle 能否解析，missing 0
node "G:\AI PGRM\POJ\_dsh-plugin-backup\_verify-next.mjs"

# 3) 锁文件一致
& "D:\tools conection\node\node.exe" "...\pnpm\bin\pnpm.cjs" install --frozen-lockfile --lockfile-only

# 4) profile 里只剩预期的一处 Desktop 引用（huashu-design）
Select-String -Path package.json -Pattern 'Desktop'

# 5) 忠实模拟体检（阻断 0）
node "G:\AI PGRM\POJ\_dsh-plugin-backup\_guard-live-sim.mjs"
```

本次结果：`17 个 link 依赖坏 0`、`bundles=37 missing=0`、`frozen-lockfile exit=0`、
`package.json` 只剩 huashu-design 一处 Desktop 引用。
