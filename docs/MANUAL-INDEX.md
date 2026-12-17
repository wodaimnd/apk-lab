# @local/apk-lab · 维护手册索引

> 同步于 2026-11-14，跟随 `G:\AI PGRM\POJ\_dsh-plugin-backup\HANDOVER-DSH-PLUGIN-FIX.md`

## 什么时候读这份手册

本插件的源码通过 `link:` 挂进 DSH profile。出现下列任一症状时，先读 `docs/DSH-PLUGIN-FIX-MANUAL.md`：

- DSH 启动报 `cannot resolve profile bundle "<包名>"`
- 插件「装上了但不出现」：没有设置页、没有面板、没有数据目录，且 dsh 不报错
- 升级 dsh 之后插件功能消失
- agent 预设从模式下拉里整份消失

## 手册里最该先看的三节

| 节 | 内容 |
|---|---|
| §0 | 三十秒速查表：症状 → 病因 → 跳转 |
| §3.2 | `cannot resolve profile bundle` 的四种根因（最常见是源码父目录被搬家） |
| §7 | 禁忌清单：删 node_modules 重建、跑 guard_heal 等 10 条坑 |

## 本插件在手册里的记录

- 包名：`@local/apk-lab`　版本：`1.0.0`
- 源码路径：`G:\AI PGRM\DSH\plugins\apk-lab`
- 手册校验和：`4aacd161fbd92e85…`

## 快速自检（不需要读全文）

```powershell
# 本插件的 link 目标是否还在
node "G:\AI PGRM\POJ\_dsh-plugin-backup\_diag-links-now.mjs"
```

输出里本包名那一行是 `BAD` 就说明目标被改名/删掉/搬家了，按手册 §3.2 处理。
