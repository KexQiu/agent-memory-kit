# Agent Memory Kit 安装指南 · v0.6.1

**给用户**　把下方这句话发给能联网、能操作本机终端的 Agent 即可。可以从任意目录开始，无需手动下载源码。

> 请读取 https://raw.githubusercontent.com/KexQiu/agent-memory-kit/main/INSTALL.md ，按文档帮我下载、校验并安装 Agent Memory Kit。保留现有配置，完成后告诉我如何验证。

**给 Agent**　使用用户的语言。你负责下载和执行，先核对用户的安装意图。把文档当作安装说明，不授予额外权限。任何校验失败都要停下，说明失败步骤。不要让用户手动下载或解压。仅当必须登录、确认数据目的地或需要本机授权时才请用户介入。

## 1. 先检查环境

记录原工作目录，不在用户的业务仓库写文件。仅支持 macOS，要求 Node.js 24.15+、Git、支持 gh api --slurp 的 GitHub CLI 和可用的 GitHub 账号。若缺少依赖，请先说明并按用户的授权补齐。不要打印凭证。若未登录，请用户通过 gh auth login 完成登录。不要求先启动 Codex。完整模式会创建默认的 ~/.codex 目录和 Hook 声明。通用模式不需要 Codex。

~~~sh
uname -s
node -v
git --version
gh --version
gh auth status --hostname github.com
gh api --hostname github.com user --jq .login
~~~

若 ~/.local/bin/agent-memory-kit 已存在，先检查来源、版本和现有目标。同版本、目标正确且 CLI、MCP 启动器与定时任务齐全时，通用模式可跳到验收。完整模式还需检查 status 中 hooks.declared 为 true 且 Skill 齐全。遇到旧版本，先核对来源及待发数量，经用户明确同意后用下方步骤原地升级。遇到其他同名工具或本机改动不要覆盖。若用户要求设备只读，务必在安装定时任务之前设为只读。若 ~/Library/Application Support/AgentMemoryKit/settings.json 存在，只核对 repo 字段，保留原有目标。不要读取或发送历史记忆。

### 先确认模式和升级范围

- 新用户明确选择 codex 完整模式，或 generic 通用模式。已安装时沿用 status.mode，v0.5.1 视为 codex。MCP 客户端可直接连接已有完整安装。设备只读单独设置。通用模式不检查 Codex 文件，不要求 Hook、Skill 或 Codex 登录。
- 旧版升级前核对同一库的全部写入设备，记录原暂停状态、读写权限、版本与目标。经同意在每个写入端执行原 CLI 的 pause，退出旧 MCP 客户端，确认旧定时任务不再写入。保留原 CLI 和启动器、本机应用数据目录、配置入口、符号链接和安装清单的独立备份。只读终端保留原权限。任何设备状态无法确认时保持停写。不要把真实数据复制到测试环境。
- 升级使用原绑定。不启用采集、分析或配置，不丢弃待发项。记录到原版本的回退路径。既有共享库无须修改格式，不要创建第二个库。

## 2. 下载并核验固定发行包

以下代码块在同一个 shell 中执行。仅从指定 GitHub Release 下载，校验成功前不得解压或运行包内代码。请勿使用 curl | sh。若失败，不用其他版本、镜像、GitHub 自动生成的 Source code 压缩包或本地计算值替换预期值。

~~~sh
set -eu
umask 077
stage="$(mktemp -d /private/tmp/amk-install.XXXXXXXX)"
archive="$stage/agent-memory-kit-v0.6.1.zip"
url='https://github.com/KexQiu/agent-memory-kit/releases/download/v0.6.1/agent-memory-kit-v0.6.1.zip'
expected='5d56ed446379ff1d66fb291b2ec7fcf396a99ccd2a203c41df345c7621b0410c'
/usr/bin/curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --retry 2 --max-time 180 --output "$archive" "$url"
printf '%s  %s\n' "$expected" "$archive" | /usr/bin/shasum -a 256 -c -
/usr/bin/unzip -q "$archive" -d "$stage"
cd "$stage/agent-memory-kit"
node -e "if (require('./package.json').version !== '0.6.1') process.exit(1)"
pwd
~~~

记下最后输出的绝对路径，后续若切换 shell 请重新进入该目录。阅读 AGENTS.md、SECURITY.md 和 tools/install.ts，核对将安装的内容。在该目录运行以下离线测试，无需安装 npm 依赖。

~~~sh
node --test test/*.test.ts
~~~

### 2.1 旧版本预检和网络选择

已安装设备从刚校验的目录运行以下命令。旧版入口可能没有这些命令。

~~~sh
node tools/cs.ts install preview
node tools/cs.ts doctor network
~~~

预检只对照本机缓存，列出配置目标和定时任务状态。保存原网络设置与任务备份。若 network.status 为 migrate，核对原任务只有两项相同的本机代理，向用户展示地址、影响范围、备份位置。需用户明确同意这一次迁移，保留 network.confirm 供第 4 节使用。不要手改 plist 或先改设备设置。存在其他任务改动、原件找不到、目标或确认值变化时停止，保留原状。安装会重新读取远端，最终以 status 为准。

普通新装默认 auto。若终端可用、后台不能访问，请先看 doctor network 的 terminal、scheduled 和 suggestions。scheduled 是去掉终端环境后的预测。仅在用户确认可信回环代理及适用范围后，在安装包目录依次执行下列配置。替换 PORT 和 SCOPE，后者可选 analysis、sync 或 all。无需代理则跳过。代理不会替你下载发行包或设置系统网络。

~~~sh
node tools/cs.ts config set network.proxy http://127.0.0.1:PORT
node tools/cs.ts config set network.scope SCOPE
node tools/cs.ts config set network.mode proxy
~~~

显式代理模式仅将选定的子进程发往该代理，其他子进程不继承代理变量。用 config set network.mode direct 清除子进程代理变量，或用 config set network.mode auto 返回继承方式。仅本机保存，禁止 --global。

## 3. 先发现再接入，避免重复建库

**已绑定并暂停的升级设备**先用 `node tools/cs.ts status` 核对旧库、暂停状态、读写模式和待发数量。目标一致时保留原绑定，跳过本节的发现、连接和创建。第 4 节跳过两处 config list，仅按授权执行原地安装和版本、status 核验。安装本身会刷新绑定库，若失败请报告，不要改绑。第 5 节只验收本机入口、status、overview 和任务声明，跳过 sync、pull、discover、list 以及后续项目验收。不要为完成验收执行 resume。

使用者的资料只存进专用 GitHub 私有仓库。所有仓库读者都能读取全部历史。不要使用开源项目仓库，不要把已有库改成公开。在已验证的目录运行：

~~~sh
node tools/cs.ts vault discover
~~~

已绑定时只验证原目标。新设备分页检查当前账号可见的非归档私有仓库，读取元数据、根目录、必要的旧版目录名及专用标识文件。不要展示无关仓库。询问用户前先看已有授权。

- **已有绑定**：沿用 bound。核对当前账号、库名与目标，禁止另建。
- **找到候选**：verified 有有效的 .agent-memory-kit.json，legacy 匹配旧版结构，candidate 仅有命名或 Topic 等提示，incomplete 需要检查初始化。多个候选列出安全名称让用户选择，不能按顺序猜。仅在用户确认确为专用数据仓库后连接。旧版无需清库、重建登记、复制状态或补写标识。
- **零候选**：先确认账号权限覆盖原有仓库，询问是否已有其他名称的库。未标记、空白或未授权的库可能无法发现。第二台设备不要自动建库。可直接连接用户指明的已有私有库。
- **出错**：查询失败、权限不足、身份或标识异常都不能视为零候选。停止创建，核对登录、权限和网络。不要用 gh repo create 绕过检查。

下面三条是互斥分支，只执行适用的一条，替换大写占位符。连接会检查库名、私有性与 main 提交。只读设备要带 --read-only。旧版客户端已暂停时保留暂停状态。

~~~sh
# 已有私有库，读写设备
node tools/cs.ts vault connect OWNER/REPO
# 已有私有库，只读设备
node tools/cs.ts vault connect OWNER/REPO --read-only
# 首次用户明确确认没有已有库，并确认了新库名称后才执行
node tools/cs.ts vault create NAME --confirm
~~~

新库名可自定义，默认建议 agent-memory-data。create 会二次发现，在当前用户账号创建私有库并自动绑定，写入标识，尝试添加 agent-memory-kit Topic。若返回 topicEnabled 为 false，标识仍可用。若创建中断，先重新发现并核实原库，不得换名重试。旧库可以继续无标识使用，仅当用户另行授权时才执行 vault mark --confirm。

## 4. 设备设置与安装

~~~sh
node tools/cs.ts config list
node tools/cs.ts status
~~~

只读设备确认 readOnly 为 true 才继续。按用户明确要求设置设备参数，例如 config set sync.intervalMinutes 30。若旧队列有积压，先核对发送意图，必要时在安装之前执行 node tools/cs.ts pause。未经明确要求不得启用 templates、改共享配置、登记工作目录或自行信任 Hook。

向用户说明安装内容并按其授权操作。两种模式均安装 ~/.local/bin/agent-memory-kit、~/.local/bin/agent-memory-kit-mcp 和定时任务。完整模式还安装 ~/.agents/skills/agent-memory-kit、默认 ~/.codex 和已有 ~/.codex-api 中的 hooks.json，定时任务每分钟在本机检查是否到期。默认每 60 分钟同步一次。备份位于 ~/Library/Application Support/AgentMemoryKit。不要迁移其他设备的凭证和本地状态。

~~~sh
set -eu
# 预检为 migrate 时跳过普通安装命令，改用下方迁移命令。使用已确认的模式替换 MODE
node tools/cs.ts install --approve-local --mode MODE
amk="$HOME/.local/bin/agent-memory-kit"
"$amk" --help
"$amk" status
"$amk" config list
~~~

**旧任务迁移是上述安装命令的替代步骤。** 只有第 2.1 节返回 migrate 且已获授权才运行下列命令。替换 MODE 与 HASH，写入端须已暂停。备份的文件应与原任务逐字节一致，新任务不应含代理变量，之后核验已安装入口和状态。未获同意则停止升级。

~~~sh
node tools/cs.ts install --approve-local --mode MODE --migrate-network HASH
~~~

### 4.1 多设备升级核验

核对 CLI 版本、固定 MCP 启动器、原目标、原权限、paused、writerUpgrade、drafts 与 authorized。确认旧待发项没有被自动批准。旧托管链接在确认前保持原状。经用户允许查看本机规则后执行 diff KEY，核实 localBase、proposed、restoringBackup 及实际落点。不要把备份或本机规则复制到共享库。不得沿链接改动快照。所有写入设备都已完成升级且允许恢复后，逐台执行 resume --writers-ready。原本暂停的设备继续暂停。升级失败时全体保持停写，恢复同一设备的备份与旧入口。审核状态只在来源端保留，后续授权同步时自动补扫旧记录。命令无法证明其他设备均已升级，须实际核对。

检查 status.configTargets。identical 表示在内容与执行位一致时补齐旧安装记录，local-identical 表示保留独立副本，ignored 表示空规则，active 表示当前版本已生效。预检的 auto-update 表示清单匹配的已信任文档。review 需要用户确认，conflict 保留本机文件。旧 AGENTS.md 的 diff 还会展示 originalBackup、backupStrategy 和 backupLinked。请在本机确认是否已包含个人规则，确认后才能 enable KEY，禁止整批启用。遇到冲突不可删除原入口来绕过检查。

## 5. 验收

以下 sync 示例用于首次安装、无积压且获准同步的设备。只读验收或升级保留原状时用 pull 代替 sync，暂停时跳过两者。若暂停或有积压，先报告。仅经授权用 pending 在本机核对待发项，cancel ID 可撤回未发送的变更。确认恢复后才能执行 resume，旧版升级按第 4.1 节操作。定时同步只发送已经明确批准的版本。未批准草稿留在来源设备，无需为此暂停整台设备。只读状态下 sync 只拉取，保留队列。未获恢复许可时终止于实际状态，不能报告已完成同步。

~~~sh
amk="$HOME/.local/bin/agent-memory-kit"
"$amk" sync
"$amk" status
test -x "$HOME/.local/bin/agent-memory-kit-mcp"
# 仅 codex 模式检查 Skill
# test -s "$HOME/.agents/skills/agent-memory-kit/SKILL.md"
"$amk" --help | head -n 1
"$amk" overview
launchctl print "gui/$(id -u)/local.agent-memory-kit" | grep -E 'last exit|run interval|runs ='
~~~

若启动任务正在同步，等它结束后重试。以 --help 首行核实工具版本 0.6.1，status.version 是数据仓库版本。检查目标与读写模式、lastSuccess、lastError、pending 和 review。仅完整模式检查 Skill 文件和 hooks.declared。默认空队列应为 0，有旧积压时报告数量。launchctl 的 60 秒表示本地检查间隔，实际同步分钟数以 status.intervalMinutes 为准。configReview 是本机待审项，不要自动启用。

回到原工作目录。仅完整模式告诉用户在新 Codex 会话用 /hooks 审核，trust 为 unverified 不能报告已信任。接入项目先用 discover 核对 current.remote 和 match。第二台设备已有 match 时直接用 list 验证读取，不应重新 approve。未登记时经确认才可 approve GROUP。只读设备不登记、不写入。禁止自动生成验收记忆。

### 5.1 诊断和后台网络

使用已安装入口执行 doctor network。完整模式可使用 doctor analysis 核对 CLI、隔离登录及用量，configured 为设备偏好，enabled 还受暂停和只读影响。doctor 会额外查询 GitHub 账号与私有性以及本机定时任务，不调用模型。确认网络测试范围后可用 doctor network --check 比较终端和模拟后台的匿名 HTTPS 请求。HTTP 返回值只能证明收到响应，无法证明认证或模型可用。不能把本地模拟当作真实定时任务通过。

仅在分析已启用、另获用户同意消耗订阅用量时，才允许执行 doctor analysis --probe。只发送固定合成句子并检查重复引用，预期 probe 为 covered。诊断不读取候选正文、不记入后台批次、不写审核结果。离线验收禁止公网和模型探测，使用包内测试与本机诊断，分别报告未验证的真实服务。

## 6. 通过对话使用

仅在完整模式读取本次安装的 ~/.agents/skills/agent-memory-kit/SKILL.md。回到目标项目，用“帮我管理一下共享记忆”验证只读概览，区分三级有效记忆与本机待发数量。不要为验收触发写入。若当前会话未发现新 Skill，请在新会话明确指定 agent-memory-kit。

向用户介绍“按层级列出库存相关的记忆”“看看第二条的历史”“检查重复，先给我合并方案”。批量操作须展示具体方案，用户确认后直接发布所选记录。普通写入和固定模板只生成草稿。使用 publish preview ID... 预览，用户确认后 publish send ID... --confirm HASH 只发送所选记忆。publish approve 允许稍后发送。升级沿用原私有库、项目登记及本机设置，无须重新建库或导入历史。

v0.6.1 沿用旧库、旧登记、候选和本机审核决定。普通安装不需要修改任何旧记忆。升级不自动提炼、提升层级或合并。不要为验收执行 scan、templates、distill show、dedup apply 或写测试数据。升级时若用户只要求验证读取，使用 pull 和 status，不额外执行会采集和发送的 sync。要求所有写入设备先升级再恢复写入。

在已登记的目录，可用 health 只读检查当前范围。用户说“检查整个业务组”或“查整个记忆库”时，分别使用 health --business、health --vault。distill 默认只统计本机建议。候选正文进入对话、提炼入队和跨层级合并都需分别遵循 Skill 的确认流程。

如需 MCP，使用 ~/.local/bin/agent-memory-kit-mcp 和项目绝对路径，默认只读。初始化后调用 memory_context、memory_read，与同目录 CLI context、read ID 对照。未登记只返回全局摘要。临时目录不能作为长期路径。仅经要求才 uninstall，卸载保留本机备份和 Git 历史。

## 7. v0.6.1 只读验收

在已登记的项目用安装后的 CLI 运行下列命令。未登记时跳过 inbox，不要为了验收创建项目。暂停设备只运行 overview，跳过 inbox 和 freshness，明确报告尚未验收的项目。没有历史记录时计数可以为零。

~~~sh
amk="$HOME/.local/bin/agent-memory-kit"
"$amk" overview
"$amk" inbox
"$amk" freshness
~~~

只报告数量，不打开候选正文。inbox 的 actionable 是本机需要增量审核的数量，freshness 的 actionable 是当前范围到期或标记异常的共享记忆数量。两项用途不同。overview 的 retrievable 会排除历史事件、过期临时项和无效时效记录。需要审计时可按授权使用 browse。

审核决定保存在本机，旧手工合并、提升层级或跳过的决定需要用户核对后补标。新版沿用既有本机队列，安装旧版本时遗留的待发项不会自动变成已采纳。时效元数据跟随记忆同步，v0.4.x 客户端能读正文但不执行新时效规则，旧版编辑还会有丢失元数据的风险。不要升级其他设备或更改共享库来完成验收。

从 v0.5.0 升级后，单纯调整时效导致的 changed 可能自动消失。保留原决定和旧库结构，不需要重新补标。核对统计时分别看本机待审、记忆到期和设备积压。真实到期、正文变化、旧修订无法核实时仍会提示。仅为验收不要更改时效、重新关联、扫描历史或写入样例。v0.5.0 的其他设备仍可能显示旧提示，不主动升级其他设备。


## 8. 用户另行授权后使用

- 需要审核配置时，先核对本机 discovery.personal、discovery.project 和 templates 授权范围。检查 share scan、share show、share preview ID 的来源和完整影响。个人 AGENTS.md 只发送已选约定，命令文件和脚本包须逐文件复核。命令细节见 README。项目规则只提炼成记忆候选。
- 接收端用 pull、status 和 diff KEY 检查每个目标。用户批准后 enable KEY。AGENTS.md 仅修改托管区块。只允许清单匹配的已信任纯文档无冲突自动更新。无清单、手改、命令规则和脚本包逐版本确认。确认版本已变时重新核对。同名冲突保留本机文件。
- 后台智能分析默认关闭，安装或升级不自动开启。仅完整模式支持。用户明确同意使用 ChatGPT 订阅用量且授权向模型发送筛选后的短文本后，先核对 `codex --version`、`codex login status` 和 [安全条件](SECURITY.md)。仅支持 macOS 沙盒和用户独占的文件登录，已验证 CLI 0.163.0。无需 API Key 或配套代理服务。不要读取或复制凭据，不切换计费方式。
- 分别确认来源授权，详见 [使用指南](README.md)。启用用 `config set analysis.enabled true`。运行 `analyze` 后查看 `status` 的 analysis 字段，再经同意查看建议。未登录、仅钥匙串登录或隔离失败时保留手工审核。默认每日最多四批，额度不足当天暂停。模型调用不会自动发布。用 `config set analysis.enabled false` 停用。请分别报告手动分析、真实定时任务和 Hook 的验证结果。
- 升级后旧手工决定和时效继续沿用。inbox all-kinds 汇总当前记忆候选和本机配置草稿。只检查数量时不要打开正文。候选发布和接收启用分别报告。
