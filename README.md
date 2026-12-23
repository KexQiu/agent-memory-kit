# Agent Memory Kit

让不同 Mac 上的编程 Agent 共用项目经验、Skills 和规则。每个使用者自备一个 GitHub 私有仓库。无需自建服务，运行时没有第三方 npm 依赖。

**macOS · Node.js 24.15+ · Git · GitHub CLI · MIT**

[English quick start](README.en.md) · [Agent 操作手册](skills/agent-memory-kit/SKILL.md) · [隐私与安全](SECURITY.md)

## 交给 Agent 安装

只要把下面这句话发给能联网并操作终端的 Agent。无需先克隆仓库或下载文件。

> 请读取 https://raw.githubusercontent.com/KexQiu/agent-memory-kit/main/INSTALL.md ，按文档帮我下载、校验并安装 Agent Memory Kit。保留现有配置，完成后告诉我如何验证。

[查看独立安装文档](https://github.com/KexQiu/agent-memory-kit/blob/main/INSTALL.md) · [发行版本](https://github.com/KexQiu/agent-memory-kit/releases)

安装后回到业务项目，开新会话，直接说：

- “帮我把这个仓库登记到 shop 业务组，确认一下当前目录和远端。”
- “把‘库存扣减必须按订单号幂等’记到当前仓库，立即同步。”
- “查一下 shop 业务下有哪些跨仓库约定，和本仓库的约定分开列。”
- “把刚才那条改成业务组共享，告诉我哪些仓库能读到。”
- “查看待审的 Skills 和规则，先解释变化，暂时不要启用。”

工具用 Git 远端的主机和路径识别项目，支持 SSH 与 HTTPS 地址。读取顺序为适用的全局、业务和仓库范围，冲突时请核对最新源码。新仓库只读全局，确认后才建立映射。子目录可单独登记，按最长路径匹配。**范围仅用于检索。任何能访问数据仓库的人都可以读到全部 Git 历史。**

## 用对话管理记忆

安装后，在项目目录的新会话中说 **“帮我管理一下共享记忆”**。如果客户端没有自动选择 Skill，可明确说“请使用 agent-memory-kit”。助手管理的是这个工具的共享库，Codex 自带的记忆仍独立保存。

例如，下面是一个虚构的店铺项目。先说“分层列出当前项目的记忆，只看库存相关的”。

| 序号 | 层级 | 记忆摘要 | 状态 · 版本 | 短 ID |
|---|---|---|---|---|
| 1 | 业务 | 库存扣减按订单号幂等 | 有效 · v2 | e2b47a |
| 2 | 仓库 | 提交订单前校验库存 | 有效 · v1 | 153d92 |

接着可以说“第二条改成提交订单前校验可售库存，先不发送”“撤回刚才那次改动”，或者“查第一条以前怎么写的”。序号对应上次列出的结果。遇到歧义或版本变化，助手会先核对。普通修改先进入本机队列，**定时同步也能发送队列**，需要长期保密的内容请勿录入。

说“检查重复和半年没更新的记忆，先给建议”。助手会按字面相似度找出疑似重复，并标出久未更新的记录。完全同文会检查所选范围的全部有效项。近似比较覆盖最近 500 条有效记录，最多返回 30 对。日期和相似度无法判断业务规则是否仍然有效。历史查询检查最近 50 次相关提交，只显示当前范围可见的版本。

说“把这两条合并，先给我看最终内容”。助手会列出保留项、停用项和最终正文。确认方案后一次提交所选项，其他草稿仍留在队列。批量停用与恢复也需要预览。同一批限同一层级、同一来源的 2–30 条记录。若基线已变化，请重新预览并确认。停用后可恢复，Git 历史会保留。

## 提炼与跨仓库去重（v0.4.0）

**提炼项目经验**。在已登记的项目说“看看本机有多少条值得整理的经验，先不展示原文”。工具使用已有候选，按项目、子目录和独立会话归组，识别约束、偏好、排障、决策和重复观察。它会去掉“已验证”等标签，保留条件与例外。出现次数用于排序，不能代替事实核查。无需后台模型或新增依赖。

愿意把候选带入本次对话后可以说“展示可审阅的建议，帮我把第二条提炼成一句可共享的仓库约定”。Agent 会展示最终正文。确认后只在本机排队，定时任务可以发送。来源改变或被排除时转入复核。拒绝共享时不入队。已排队但未同步时使用记忆 ID 撤回。手动 candidate 仍需有效的 CODEX_THREAD_ID。提炼不会自行执行 scan 或启用采集。

**跨库查重**。例如两个售票仓库各有“只允许核销已付款且未退款的订单”。可说“检查整个业务组的重复项，先给我方案”。若规则也适用于该组其他仓库，可在确认后保留一个业务级副本。扩大到全局会让其他业务、未登记目录和未来项目都能读取。适用范围不同时保留独立记录。

| 意图 | CLI 参数 | 结果 |
|---|---|---|
| 当前、业务组、全库体检 | `health [DAYS]`，末尾可选 `--business` 或 `--vault` | 默认 90 天。exact 是完全同文组，extraCopies 是理论冗余数，similar 是近似对。扩展体检提供成员元数据，不返回其他仓库正文。 |
| 统计与查看 | `distill`、`distill show [OFFSET]` | 前者只显示数量。后者每页最多 20 条，起始偏移为 0。 |
| 提炼预览 | `distill preview ID [--text TEXT]` | 候选 ID 来自 show。省略正文时将采用候选句子，务必核对并脱敏。 |
| 提炼入队 | `distill queue ID [--text TEXT] --confirm HASH` | 仅限原仓库。返回用于撤回的记忆 ID。 |
| 同文合并预览 | `dedup preview business\|global ID ID...` | 首项在当前项目可见，选择 2–30 项，包含已有目标项。不同业务不能合并为单个业务项。 |
| 确认合并 | `dedup apply business\|global ID ID... --confirm HASH` | 复用或新建上层项，同一次 Git 提交停用所选副本。保留历史，不发送其他待发。 |

校验值由预览返回。用户确认正文、范围与影响后才能执行，顺序和参数必须一致。每次合并都会改变版本，下一组需要重新预览。只读设备可以预览。近似项不允许通过 dedup 合并。需要改写同一来源的文字时仍使用 batch。普通 MCP 客户端只查当前范围，扩展管理请用 CLI。

**旧库升级**。沿用现有仓库与登记，无需重建或自动清理。新增和发送时检查有效上层是否已有相同内容，固定模板还会检查停用与修订痕迹。同级仓库互不继承，未确认提升时各自保留。建议所有写入设备升级后再整理，旧客户端不具备新拦截逻辑。

## 手动安装（可选）

若不使用 Agent，先按安装文档的第 2 节下载并校验发行包。

1. 在校验后的源码目录运行测试和发现。新设备会检查账号可见的非归档私有库，已绑定设备只核对原库。GitHub CLI 需支持 gh api --slurp。

~~~sh
gh auth status
node --test test/*.test.ts
node tools/cs.ts vault discover
~~~

2. 确认目标后从下面三行中只执行一行。首次创建可自定义个人仓库名。已有私有库需要 main 分支和至少一个提交，保留旧登记和历史。只读接入要在安装之前完成。

~~~sh
node tools/cs.ts vault connect OWNER/REPO
node tools/cs.ts vault connect OWNER/REPO --read-only
node tools/cs.ts vault create NAME --confirm
~~~

3. 核对原有队列及目标，确认后安装。若有旧积压且不希望发送，先用 node tools/cs.ts pause。

~~~sh
node tools/cs.ts status
node tools/cs.ts install --approve-local
amk="$HOME/.local/bin/agent-memory-kit"
"$amk" status
# 先检查 paused 和 pending，再决定是否同步
~~~

首次安装且队列为空时运行 ~/.local/bin/agent-memory-kit sync。重装或升级仍用上述命令。若 paused 为 true，先检查待发队列并撤回误录项，确认后用 resume 恢复再 sync。正常卸载且没有积压、手动暂停和历史扫描时，当前版本重装会恢复运行。

安装会写入用户 CLI、~/.agents/skills/agent-memory-kit、默认 ~/.codex 与已存在的 ~/.codex-api 下的 hooks.json，以及登录时加载的用户 LaunchAgent。备份及缓存位于 ~/Library/Application Support/AgentMemoryKit。无需提前启动 Codex。status 的 hooks.declared 表示三个事件已声明。trust 为 unverified 表示工具无法判断客户端授权。新会话中用 /hooks 审查本机声明。未启用 Hook 时仍可直接调用 CLI 或 MCP。若提示正在同步，等登录任务结束后重试。后台任务需要独立访问 GitHub，终端代理变量未必被继承。

4. 进入目标 Git 仓库根目录。下面是演示数据，执行 approve 会提交登记，flush 会发布本机全部待发记忆。使用者可以替换业务标识和正文。

~~~sh
"$amk" discover
"$amk" approve shop
"$amk" add repo '库存扣减必须按订单号幂等'
"$amk" flush
"$amk" list 库存
~~~

第二台 Mac 在同一个业务仓库中运行 sync 和 list 库存。status 的 pending 和 review 应为 0，版本应一致。重名仓库可用 approve shop unique-alias。登记名称使用英文、数字、点、下划线或短横线。

## 记忆库与配置

新库使用稳定的 .agent-memory-kit.json 标识，创建时也尝试写入 GitHub Topic。vault discover 区分已验证标识、旧版目录结构和仅有名称或 Topic 的候选。候选必须核实，不能将普通代码库自动当作数据仓库。分页或权限检查失败时停止建库。create 会再次检查已有绑定和候选。它无法发现当前账号无权访问的仓库，也不能保证两台机器同时用不同名字创建时全局互斥。

旧版 0.1.x 的 settings.json、templates 列表、registry 和 memories 可以直接沿用。init 仍兼容旧脚本。可选的 vault mark --confirm 只在目标库写一个标识文件，不会重建历史。已通过 connect 记录 GitHub 仓库 ID 的设备可在同一库改名后再次 connect 新名称，不接受其他仓库替换绑定。仅支持 github.com 的 main 分支。

~~~sh
amk="$HOME/.local/bin/agent-memory-kit"
"$amk" config list
"$amk" config set sync.intervalMinutes 30
"$amk" config set sync.readOnly true
"$amk" config unset sync.intervalMinutes
~~~

设备选项在本机 settings.json 的 device 中。添加 --global 会立即向私有库 amk-settings.json 提交共享默认值，需要写权限和明确授权。优先级为设备覆盖、共享默认、内置值。用 config unset KEY 移除覆盖，追加 --global 则删除共享默认。config list 展示 shared、device、effective 和实际 collection。未通过校验的键和值会被拒绝。

| 键 | 允许值 | 范围 |
|---|---|---|
| sync.intervalMinutes | 1–1440 的整数，默认 60 | 共享或本机 |
| sync.enabled | true / false，关闭只停止自动同步 | 仅本机 |
| sync.readOnly | true / false，默认 false | 仅本机 |
| device.name | 最长 64 字符的本机名称 | 仅本机 |
| memory.autoCollect | true / false；仍需本机 templates 授权 | 共享或本机 |
| memory.mode | manual 手动、local 只留本机候选、template 发布固定句子 | 共享或本机 |
| memory.categories | 逗号分隔 workspace、deployment、requests、completion、worktree，默认全部 | 共享或本机 |
| sharing.skills / sharing.rules / sharing.agents | true / false，控制是否接收对应配置供本机审核，关闭不删除已安装内容 | 共享或本机 |

launchd 每 60 秒在本地检查是否到期，默认 60 分钟联网一次。手工 sync 立即执行，远端默认值下次拉取后生效。只读模式不发布记忆或配置，不登记、不扫描、不清空已有队列；恢复写权限前检查 pending。只读是应用策略，不能替代 GitHub 权限。关闭自动采集不会撤回已经入队的条目。

例如只在本机整理已登记的 shop-api，先运行 config set memory.mode local，再运行 templates shop-api。若只想共享部署和终态相关的通用句子，配置 config set memory.categories deployment,completion 并明确选择 config set memory.mode template。没有本机名单或开启只读时实际采集模式为 manual。

## MCP 接入

支持 [MCP stdio 的初始化](https://modelcontextprotocol.io/specification/2025-06-18/basic/lifecycle)与[工具调用](https://modelcontextprotocol.io/specification/2025-06-18/server/tools)，协议版本 2025-06-18。对只需 MCP 的客户端，先在源码目录完成 init、pull，在项目目录用 node /绝对路径/tools/cs.ts approve shop 登记。可以不安装 Hook 和定时任务。

将下面的示例填入支持 mcpServers 的客户端，替换为本机的三个绝对路径。Node 路径用 command -v node 查看。每个实例绑定一个项目，源码目录要保留。

~~~json
{
  "mcpServers": {
    "agent-memory-kit": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/agent-memory-kit/tools/mcp.ts", "/absolute/path/to/project"]
    }
  }
}
~~~

默认提供五个只读工具 memory_overview、memory_search、memory_history、memory_health、memory_status。批量操作和查看停用列表请用 CLI。搜索返回最多 50 条已同步记录。明确需要写权限时在 args 最后追加 "--write"，重启客户端后增加 memory_add、memory_edit、memory_forget、memory_flush。前三项仅能处理绑定仓库的记录。写模式还提供 memory_pending 和 memory_cancel，仅限当前仓库，跨范围移动请用本机 CLI。flush 会发送本机所有范围的待发队列。只读实例不自动拉取，需另行 pull 或安装定时任务。客户端能够读取调用结果，使用远程模型前请核对数据授权。

## 日常维护

所有命令均使用 ~/.local/bin/agent-memory-kit，或在任意项目中使用 node /源码绝对路径/tools/cs.ts。运行 --help 查看参数。

| 操作 | 参数 |
| --- | --- |
| 对话概览与筛选 | overview、browse [all/global/business/repo] [active/disabled/all] [关键词] |
| 记录历史与体检 | history ID、health [天数]，默认 90 天 |
| 批量预览 | batch preview merge 保留ID 其他ID... [--text 完整正文]、batch preview forget ID ID...、batch preview restore ID ID... |
| 批量执行 | 用户确认具体方案后将 batch preview 改为 batch apply，保留其余参数并追加 --confirm 预览返回的值，直接发布，不用 flush |
| 查看与登记 | discover、approve GROUP [ALIAS]、deny 本机忽略、revoke 远端撤销整仓 |
| 查找与新增 | list [关键词]、add global / business / repo 加一条正文 |
| 待发撤回 | pending 在本机查看全部待发正文，cancel ID 撤回指定待发变更。暂停时也可操作。首次待发的新增记录也可用 forget ID 撤回 |
| 修订 | edit ID 正文、move ID business、forget ID、restore ID。在来源目录修改 |
| 检查与同步 | status、review、pull、flush、sync。离线时可先入队，联网后重试 |
| 历史整理 | scan 只在本机筛选，local 查询本地候选。默认无历史扫描和后台模型调用 |
| 控制 | pause、resume、uninstall。卸载会恢复未被后来改动的托管入口，保留本地备份和远端历史 |

撤回只影响仍在本机队列的变更。若同步持锁，请等它结束，再查 pending 和 list。已推送的记录只能停用，Git 历史仍会保留。discover 的 current.remote 显示主机和仓库路径，登记前请核对组织与仓库。

显式运行 templates repo-a repo-b 可开启自动扫描。参数是已登记仓库的完整别名清单，会替换旧清单。下一次 sync 起仅将命中的[固定通用句子](tools/templates.ts)写入私有库。templates --off 停止之后的自动扫描。手动 add 和 edit 的文本会按原文共享。只想留在本地时先 pause。不要依赖自然语言或敏感词过滤来保护机密。

### 共享配置

在单独的私有数据仓库工作副本里维护以下路径。Agent 可按明确授权逐文件检查、提交和推送。勿复制个人主目录。工具自动管理 registry 和 memories。

~~~text
AGENTS.md
skills/example/SKILL.md
rules/shared.rules
registry/<remote-hash>.json
memories/global/
memories/projects/shop/shared/
memories/projects/shop/repositories/catalog/
~~~

接收端执行 pull，再看 status 中的 configReview。diff KEY 列出候选和当前路径，请阅读实际文件并比较，确认后执行 enable KEY。版本键包含 @ 和内容摘要。每个版本单独启用，同名原文件会先备份。远端删除不会强制移除已安装文件。工具本身及同名内置 Skill 只能从受信任的新版源码重新安装。不要同步登录信息、default.rules 或系统技能。

## 开发和发布

运行 pnpm test 或 node --test test/*.test.ts。测试在临时 HOME 和本地 Git 仓库运行，不连接真实 GitHub。使用 node tools/release.ts 在源码目录的上一级生成白名单 ZIP。INSTALL.md 独立于压缩包，发布时同步更新其中的版本、下载地址和 SHA-256。发布前在全新解压目录复跑测试，仅发布工具源码。请勿把数据仓库改为公开。遵循 [MIT](LICENSE)。
