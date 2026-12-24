# Agent Memory Kit

让不同 Mac 上的编程 Agent 共用项目经验、Skills 和规则。每个使用者自备一个 GitHub 私有仓库。无需自建服务，运行时没有第三方 npm 依赖。

**macOS · Node.js 24.15+ · Git · GitHub CLI · MIT**

[English quick start](README.en.md) · [Agent 操作手册](skills/agent-memory-kit/SKILL.md) · [隐私与安全](SECURITY.md)

## v0.6.1 日常使用

把 [安装文档](https://raw.githubusercontent.com/KexQiu/agent-memory-kit/main/INSTALL.md) 发给能操作终端的 Agent，即可从零安装或接入已有私有库。升级前请先暂停所有写入设备。

### 兼容旧设备

升级保留原仓库、审核记录、待发草稿和设备选择。在新包目录运行 `node tools/cs.ts install preview`，只检查本机缓存，不建快照、不访问远端。按安装文档完成升级后，用 `status.configTargets` 核对各落点，`configReview` 只列待确认与冲突。无须重建或重签旧库。

- 旧 Skill 入口和别名指向同一受管位置、安装记录与全部文件及执行位均相符时，仅补齐本机版本记录。内容相同的独立目录保留本机所有权。不同路径或内容冲突保留原件。未登记的新版本仍需确认。
- 允许包内下划线文件和有限元数据（.gitignore、.gitkeep、.claude-plugin）。个人扫描排除版本控制目录与常见构建缓存。非执行 Markdown、根目录 LICENSE 和 NOTICE（含 .txt）可按文档处理。插件、脚本及其他元数据逐版确认。空白或仅有 # 注释的规则不新建待审项，若已在用的规则被清空则提示核对。
- 旧 AGENTS.md 链接只读核实原始备份。用 `diff KEY` 核对原件、个人内容和合成结果。与旧共享快照一致或仅缺最后一行闭合代码围栏，且远端正文未变时避免重复。不同内容保留在托管区外。转换须 `enable KEY`，原链接目标不变。卸载时个人区域或备份有变化会保留本机修改或提示人工核对。

### 后台网络

1. 先用 `doctor network` 比较终端和不继承终端变量的模拟后台。默认 `auto` 沿用进程已有网络环境。隔离分析仅继承无凭据的本机 HTTP_PROXY 和 HTTPS_PROXY。建议地址来自终端或 macOS 代理配置，工具不会自行采用。
2. 经确认依次设置 `config set network.proxy http://127.0.0.1:8080`（替换端口）、`config set network.scope all`、`config set network.mode proxy`。作用范围可选 analysis（默认）、sync（Git 和 gh）或 all。显式模式会移除已有代理变量，再按范围注入。direct 移除代理变量，auto 恢复继承。仅影响本工具子进程，不能改变系统路由。切回 auto 后可用 `config unset network.proxy` 删除保存值。无需重装或改 plist。
3. `doctor` 检查 GitHub、定时任务、同步和隔离登录。`doctor network --check` 在两种环境中匿名请求 GitHub 和 ChatGPT（通用模式跳过后者）。`doctor analysis` 不调用模型。另行授权的 `doctor analysis --probe` 才会消耗订阅用量，用固定示例检查重复引用，不进入候选队列或每日批次。登录、HTTP 连通、模型成功、真实定时执行需分别验证。
4. 旧任务若只多出一致的回环代理变量，按安装文档用本次确认值迁入设备配置。原任务会先备份，其他改动一律停止。

完整模式默认安装 CLI、MCP 启动器、对话 Skill、Hook 声明和本机定时任务。通用模式用 `install --approve-local --mode generic`，只安装 CLI、MCP 启动器和定时任务，不访问 Codex 历史或写 Codex 文件。两种模式都支持人工候选、审核、查询与同步。只读是独立的设备设置。已有完整安装可直接使用 MCP，无需切换模式。

1. 说“只统计这台设备上值得共享的内容”。在项目里用 `overview` 和 `inbox all-kinds` 区分当前范围的记忆、全设备草稿与个人配置数量。经允许查看 `inbox show`、`pending` 和 `share show`。候选、跳过、暂缓及模型建议保存在本机。
2. 说“只发布第 1 条，其他先留下”。固定模板、旧待发项和普通增改都先进入草稿。通过 `publish preview ID...` 核对范围、版本和最终文字。用户批准后用 `publish send ID... --confirm HASH` 立即发送选中项，或用 `publish approve ID... --confirm HASH` 允许后续定时发送。仅传已确认的 ID 给 `flush ID...`。无参数时仅发送全部已批准项。已通过独立预览确认的 distill、batch、dedup 和 freshness 保持各自流程。
3. 新会话在 Hook 已获信任后收到全局短摘要和项目标题索引。主动读取用 `context`、`read 完整ID`，省略内容用 `list 关键词`。未登记时只看全局。到期长期项标明 due。项目正文按需读取，索引不会调用模型。
4. 只需新数据用 `pull`。默认每小时检查一次，同步后查看 status 的 drafts、authorized、review 和 configReview。只读和暂停不会发出草稿。已拉取、已发布、已在本机启用是不同状态。

### 授权发现与智能建议

- 在完整模式明确授权后用 `config set discovery.personal true`，再用 `share scan` 或等待同步。扫描个人 AGENTS.md 托管区外的独立行、自定义规则文件和个人 Skills。跳过系统目录、工具副本、隐藏包和 default.rules。只共享能独立理解的片段，条件跨行时保留本机。规则文件整体人工复核。删除仅提示，不向其他设备传播。
- `templates ALIAS...` 单独授权历史来源。`config set discovery.project true` 允许从本机已发现且在名单中的项目根目录和已登记子目录的 AGENTS.md 提取经验。首次接入先在目标目录 discover。用户明确要求时 scan 在本地补扫。历史只处理可定位到已登记项目和有效会话的受支持条目。旧版截断记录按解析版本补扫，scanReport 显示排除和不可读数量。
- `share preview ID` 仅查看本机发布计划。对照源文件与目标，逐文件核实凭据、许可、可执行位和例外，得到明确授权后执行 `share send ID --confirm HASH`。命令规则、脚本和未知类型需再加 `--review-files`。同一目标已有未登记的 Git 修改，必须先核实整份最终版本，再在 HASH 后、其他标志前加 `--review-full`。禁止通过重建清单批量信任旧文件。支持 `share skip ID`、`share defer ID YYYY-MM-DD`、`share reopen ID`、`share show all`。本版不自动发布二进制、软链接或需要删除文件的包。
- 智能建议默认关闭。完整模式在本机调用 `codex exec`，复用 ChatGPT 登录及其 Codex 用量。工具不提供代理服务，不需要 API Key，也不会切换到按 API 计费的方式。用量和额外点数以账号实际设置为准。
- 经用户同意使用订阅并外发筛选后的短文本后，在对应设备运行 `config set analysis.enabled true`。首次可用 `analyze` 手动跑一批，后续随同步增量执行。用 `config set analysis.enabled false` 停止后续调用。关闭后仍可手动审核，已发出的请求无法撤回。
- 记忆来源须在 `templates` 授权列表中，且 `memory.mode` 不能为 `manual`。个人规则另需 `discovery.personal`。模型只收到同一范围的短候选、批内编号、类别、可选层级和每条至多 4 条可见的对照记忆。分析开关不会自动扩大采集范围。
- 默认每台设备每天 4 批，每批最多 10 项。用 `config set analysis.batchLimit 4` 调整，范围 1–24。按设备本地日历计数，失败也计入次数。这是调用批次上限，无法换算订阅剩余额度。没有增量就不发请求。遇到额度不足，当天停止尝试，次日随同步再检查。
- 查看 `status` 的 `analysis` 字段。用 `used` 和 `awaiting` 看次数和积压，`quotaPaused` 表示当天因额度暂停。`last` 为 `ok` 时用 `inbox show` 或 `share show` 复核建议，`idle` 表示无需调用，`stale` 表示运行中授权或材料已变化。
- 结果仅在来源设备给出新增、合并、已覆盖、保留本地或人工核实建议。命令规则和 Skill 文件只在本地检查。模型不会自动标记审核、改变层级、发布或安装。过滤无法保证匿名，未获外发授权时保持关闭。

#### 登录与故障排查

使用受信任的 macOS Codex CLI，已验证 0.163.0。先用 `codex login status` 核对 ChatGPT 登录。仅支持当前用户独占的常规 `auth.json` 文件登录。只使用钥匙串、登录过期、权限异常或使用 API 登录时，保留人工审核。不要为此复制凭据、降低文件权限或把密钥写入启动项。

- `login-required` 时检查登录方式，必要时由用户在日常 CLI 重新登录。工具不会改写凭据。安装入口使用 Node 所在目录、Homebrew 和系统路径，定时任务未必继承终端的自定义 `CODEX_HOME` 或网络设置。
- `cli-unavailable`、`incompatible-cli` 或 `isolation-failed` 时检查命令路径、版本和 macOS 沙盒支持。不可降低隔离要求。遇到 `timeout`、`cli-failed`、`unexpected-tool`、`invalid-output` 或 `manual` 时不采纳本批结果，允许后续限额内重试或手工审核。详见 [安全说明](SECURITY.md)。

### 升级与回退

先逐台记录目标、权限、暂停状态和版本，在所有写入端 pause，停用旧版写入入口及常驻 MCP，保留本机状态、入口与备份。只读端保持只读。按安装文档逐台原地升级后验证版本、目标和配置。全部写入端就绪后，仅在原本运行且获准恢复的设备执行 `resume --writers-ready`。没有服务器可以远程阻止旧进程或直接 Git 推送。若升级失败，保持停写，恢复同一设备的升级前备份和旧入口。核对 Git 历史，避免回放积压。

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

接着可以说“第二条改成提交订单前校验可售库存，先不发送”“撤回刚才那次改动”，或者“查第一条以前怎么写的”。序号对应上次列出的结果。遇到歧义或版本变化，助手会先核对。普通修改先保存为本机草稿。**定时任务只发送已经明确批准的版本**。未批准的草稿保留在来源设备。需要长期保密的内容请勿录入。

说“检查重复和半年没更新的记忆，先给建议”。助手会按字面相似度找出疑似重复，并标出久未更新的记录。完全同文会检查所选范围的全部有效项。近似比较覆盖最近 500 条有效记录，最多返回 30 对。日期和相似度无法判断业务规则是否仍然有效。历史查询检查最近 50 次相关提交，只显示当前范围可见的版本。

说“把这两条合并，先给我看最终内容”。助手会列出保留项、停用项和最终正文。确认方案后一次提交所选项，其他草稿仍留在队列。批量停用与恢复也需要预览。同一批限同一层级、同一来源的 2–30 条记录。若基线已变化，请重新预览并确认。停用后可恢复，Git 历史会保留。

## 增量审核和记忆时效（v0.5.1）

对 Agent 说“只统计这个仓库新增、变化、到期的候选，先别展示原文”，或“审核上次暂缓的内容，先给建议”。助手会在已登记的来源目录运行 `inbox`，另用 `freshness` 统计已发布记忆的复核需求。这两项查询不会扫描会话、访问模型、推送或改变状态。查看列表也不会自动标成已读。

### 候选如何退出待审列表

审核记录仅在本机生效，按库、仓库登记代次、业务和子目录隔离。候选会话本身来自本机，其他设备不会收到候选正文、决定或证据摘要。所有命令以下列参数调用已安装的 `agent-memory-kit`。ID 必须是 24 位完整标识。每个决定可选择同一范围内 1–100 个不同候选。

| 操作 | 命令参数 | 影响 |
|---|---|---|
| 数量 | `inbox` | 返回 total、actionable 和各状态数量，不显示正文 |
| 查看增量 | `inbox show [delta\|all\|STATUS] [OFFSET]` | 取得用户同意再展示。默认 delta，每页 20 条，从 0 起算 |
| 已采纳 | `inbox preview accepted ID... --memory MID` | 关联当前可见的已同步记忆 MID，适合补标旧决定或提升到业务层后的结论 |
| 已合并 | `inbox preview merged ID... --memory MID` | 多个候选指向同一条已修订记忆。不会执行合并或写正文 |
| 跳过 | `inbox preview skipped ID...` | 从增量中隐藏本次证据，保留原候选 |
| 暂缓 | `inbox preview deferred ID... --until YYYY-MM-DD` | 到指定 UTC 日期进入复核 |
| 重开 | `inbox preview reopen ID...` | 原决定被替换，重新列入增量 |

核对候选、关联目标和影响范围。用户同意后，把同一命令中的 `preview` 改为 `apply`，末尾追加 `--confirm HASH`。预览绑定当前证据、决定、目标修订和库版本，变化后要重新预览。审核在本地缓存上进行，其他设备的更新在拉取后可见。分页过程中先收齐要处理的 ID，操作后从第一页复查。只读设备可预览，不能应用。

增量包括 new、changed、due、reopened。正文改变产生新 ID。相同结论的独立来源或确认标签变化，以及关联记忆的正文、归属或可见性变化时重新审核。无关条目的变化不会清空审核结果。只有仍获授权的来源才展示。旧客户端可识别的提炼结果和同文覆盖分别显示 accepted 或 covered。queued 和 conflict 分别表示待发和冲突，先处理原队列。它们不会被自动算成已采纳。

**v0.5.1 的复核条件**　例如两条候选合入同一条规则。只把复核日期改到下个月，两条都保留原决定。改动规则正文，相关候选才会显示 changed。正文比较保留标点、大小写和内部空白，不采用去重时的宽松比较。候选正文变化仍会生成新 ID。

| 最新快照中的变化 | 审核结果 |
|---|---|
| 只调整类别、添加日期或续期，当前时效有效 | 保留 accepted 或 merged，展示最新记忆版本 |
| 已到期、临时项过期或标记异常 | 仍提示 due。只有时效问题时，续期后恢复原决定 |
| 正文、来源、范围变化，或停用、关联目标不可见 | 提示 changed。即使随后续期，也不会覆盖正文变化 |
| 预览后目标修订或库版本前进 | 旧确认值失效，应用前重新预览 |

新关联在本机保存目标内容和范围的摘要。v0.5.0 旧记录无须迁移或重新确认。修订前进后，客户端只读核对本机 Git 历史中的原修订，找不到原版或无法核实时提示 changed。首次运行不会批量改写审核状态。若旧版已因单纯调期误报，升级后重新查询即可。v0.5.0 设备仍按旧逻辑判断，结果可能与新版不同。时效调整仍发布单条记忆的修订，搜索和到期规则照常生效。

例如，先在来源仓库通过 `distill` 预览并确认一条提炼结果。成功同步后本机会自动关联，撤回待发则回到原状态。手工提升或合并时先按原流程发布，核对新正文和版本，再从每个可见的来源目录分别用 accepted 或 merged 关联候选。旧版没有记录的手工决定无法从 Git 安全推断，首次升级可按过去的清单分批补标。不要猜测缺失 ID，也不要把状态标记当作发布授权。涉及另一不可见仓库时不得借审核读取其内容。

### 已发布记忆何时需要复查

`freshness` 只给当前范围统计，`freshness show` 查看待复核，`freshness show all` 包括旧记录。先展示正文、当前修订、用途和时间边界。通过 `freshness preview MID KIND DATE` 预览。日期为未来的 UTC 日历日 YYYY-MM-DD，从该日零点起生效。只有 rule 可用 never。用户批准后执行 `freshness apply MID KIND DATE --confirm HASH`。它直接提交所选记忆的时效和修订号，不刷新审核决定，不发送其他草稿。非全局项需在原仓库和子目录操作。

| KIND | 用途 | 到期或检索行为 |
|---|---|---|
| rule | 长期规则 | 可不设期限。设置日期后到期提示复核，保留召回 |
| implementation | 版本实现 | 标明复查日期，到期提示，使用前核对版本 |
| incident | 历史故障 | 默认搜索始终排除，保留给明确的历史查询，到期提示复查 |
| temporary | 临时决策 | 到期后自动退出默认搜索，保留审计记录 |

`list`、会话提示的参考数量和 MCP 搜索遵守以上召回边界。管理视图 `browse` 和 `history` 仍可查看可见记录及其 timing。overview 的 counts 是有效记录数，retrievable 是默认可检索数，due 是待复核数。health 的 timing 单列到期、过期和异常 ID。原有年龄提醒独立保留。标记异常的记录不默认召回。用新日期重新确认或改为其他类别可恢复适用性。普通编辑、移动、停用与恢复保留时效，批量合并和跨层去重拒绝不一致的时效。

旧库直接读取，无需更改仓库标识、重建登记或迁移。没有 freshness 字段的记忆显示 legacy，继续按原方式使用。时效作为可选元数据随私有库同步。v0.4.x 能读正文，但不执行新时效过滤，旧版编辑还可能丢弃这些字段。依赖时效前请先升级相关设备。审核台账不会同步，旧设备不会自动升级。

## 提炼与跨仓库去重

**提炼项目经验**。在已登记的项目说“看看本机有多少条值得整理的经验，先不展示原文”。工具使用已有候选，按项目、子目录和独立会话归组，识别约束、偏好、排障、决策和重复观察。它会去掉“已验证”等标签，保留条件与例外。出现次数用于排序，不能代替事实核查。无需后台模型或新增依赖。

愿意把候选带入本次对话后可以说“展示可审阅的建议，帮我把第二条提炼成一句可共享的仓库约定”。Agent 会展示最终正文。确认后只在本机排队，定时任务可以发送。来源改变或被排除时转入复核。拒绝共享时不入队。已排队但未同步时使用记忆 ID 撤回。完整模式手动 candidate 仍需有效的 CODEX_THREAD_ID。提炼不会自行执行 scan 或启用采集。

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

首次安装且队列为空时运行 ~/.local/bin/agent-memory-kit sync。重装或升级仍用上述命令。若 paused 为 true，先检查待发队列并撤回误录项，按上方统一升级流程恢复后再 sync。正常卸载且没有积压、手动暂停和历史扫描时，当前版本重装会恢复运行。

完整模式安装会写入用户 CLI、~/.agents/skills/agent-memory-kit、默认 ~/.codex 与已存在的 ~/.codex-api 下的 hooks.json，以及登录时加载的用户 LaunchAgent。备份及缓存位于 ~/Library/Application Support/AgentMemoryKit。无需提前启动 Codex。status 的 hooks.declared 表示三个事件已声明。trust 为 unverified 表示工具无法判断客户端授权。新会话中用 /hooks 审查本机声明。未启用 Hook 时仍可直接调用 CLI 或 MCP。若提示正在同步，等登录任务结束后重试。后台任务需要独立访问 GitHub，终端代理变量未必被继承。

4. 进入目标 Git 仓库根目录。下面是演示数据，执行 approve 会提交登记，先预览并确认所选记忆。使用者可以替换业务标识和正文。

~~~sh
"$amk" discover
"$amk" approve shop
"$amk" add repo '库存扣减必须按订单号幂等'
"$amk" publish preview ID
# 经确认后替换 ID 和 HASH
"$amk" publish send ID --confirm HASH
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
| memory.mode | manual 手动、local 只留本机候选、template 生成待审核的固定句子 | 共享或本机 |
| memory.categories | 逗号分隔 workspace、deployment、requests、completion、worktree，默认全部 | 共享或本机 |
| sharing.skills / sharing.rules / sharing.agents | true / false，控制是否接收对应配置供本机审核，关闭不删除已安装内容 | 共享或本机 |

launchd 每 60 秒在本地检查是否到期，默认 60 分钟联网一次。手工 sync 立即执行，远端默认值下次拉取后生效。只读模式不发布记忆或配置，不登记、不扫描、不清空已有队列；恢复写权限前检查 pending。只读是应用策略，不能替代 GitHub 权限。关闭自动采集不会撤回已经入队的条目。

例如只在本机整理已登记的 shop-api，先运行 config set memory.mode local，再运行 templates shop-api。若只想共享部署和终态相关的通用句子，配置 config set memory.categories deployment,completion 并明确选择 config set memory.mode template。没有本机名单或开启只读时实际采集模式为 manual。

## MCP 接入

支持 [MCP stdio 的初始化](https://modelcontextprotocol.io/specification/2025-06-18/basic/lifecycle)与[工具调用](https://modelcontextprotocol.io/specification/2025-06-18/server/tools)，协议版本 2025-06-18。对只需 MCP 的客户端，先在源码目录完成 init、pull，在项目目录用 node /绝对路径/tools/cs.ts approve shop 登记。可以不安装 Hook 和定时任务。

将下面的示例填入支持 mcpServers 的客户端，替换为本机的两个绝对路径。每个实例绑定一个项目。安装后的启动器不依赖源码目录。

~~~json
{
  "mcpServers": {
    "agent-memory-kit": {
      "command": "/absolute/home/.local/bin/agent-memory-kit-mcp",
      "args": ["/absolute/path/to/project"]
    }
  }
}
~~~

默认提供七个只读工具 memory_context、memory_read、 memory_overview、memory_search、memory_history、memory_health、memory_status。批量操作和查看停用列表请用 CLI。搜索返回最多 50 条已同步记录。明确需要写权限时在 args 最后追加 "--write"，重启客户端后增加 memory_add、memory_edit、memory_forget、memory_flush。前三项仅能处理绑定仓库的记录。写模式还提供 memory_pending 和 memory_cancel，仅限当前仓库，跨范围移动请用本机 CLI。memory_preview 预览单个绑定仓库草稿，用户确认后 memory_flush 需要该 id 和 confirm。只读实例不自动拉取，需另行 pull 或安装定时任务。客户端能够读取调用结果，使用远程模型前请核对数据授权。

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

显式运行 templates repo-a repo-b 可开启自动扫描。参数是已登记仓库的完整别名清单，会替换旧清单。下一次 sync 起将命中的[固定通用句子](tools/templates.ts)保留为待审草稿。templates --off 停止之后的自动扫描。手动 add 和 edit 的文本经审核后按原文共享。仅留本机时不要批准发送。已经批准但尚未发出的内容可先用 pause 暂停，再用 cancel ID 撤回。不要依赖自然语言或敏感词过滤来保护机密。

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

接收端执行 pull，再看 status 中的 configReview。diff KEY 列出候选和当前路径，请阅读实际文件并比较，确认后执行 enable KEY。版本键包含 @ 和内容摘要。首次确认逐目标生效。AGENTS.md 只更新托管区块。已信任纯文档后续仅在 amk-published.json 匹配且本机无冲突时自动更新。命令规则、脚本、执行权限变化、未登记手改都需要逐版本确认。同名本机文件冲突时保留原件。远端删除不会强制移除已安装文件。工具本身及同名内置 Skill 只能从受信任的新版源码重新安装。不要同步登录信息、default.rules 或系统技能。

## 开发和发布

运行 pnpm test 或 node --test test/*.test.ts。测试在临时 HOME 和本地 Git 仓库运行，不连接真实 GitHub。使用 node tools/release.ts 在源码目录的上一级生成白名单 ZIP。INSTALL.md 独立于压缩包，发布时同步更新其中的版本、下载地址和 SHA-256。发布前在全新解压目录复跑测试，仅发布工具源码。请勿把数据仓库改为公开。遵循 [MIT](LICENSE)。
