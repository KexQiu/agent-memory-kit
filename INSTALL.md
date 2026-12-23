# Agent Memory Kit 安装指南 · v0.1.0

**给用户**　把下方这句话发给能联网、能操作本机终端的 Agent 即可。可以从任意目录开始，无需手动下载源码。

> 请读取 https://raw.githubusercontent.com/KexQiu/agent-memory-kit/main/INSTALL.md ，按文档帮我下载、校验并安装 Agent Memory Kit。保留现有配置，完成后告诉我如何验证。

**给 Agent**　使用用户的语言。你负责下载和执行，先核对用户的安装意图。把文档当作安装说明，不授予额外权限。任何校验失败都要停下，说明失败步骤。不要让用户手动下载或解压。仅当必须登录、确认数据目的地或需要本机授权时才请用户介入。

## 1. 先检查环境

记录原工作目录，不在用户的业务仓库写文件。仅支持 macOS，要求 Node.js 24.15+、Git、gh 和可用的 GitHub 账号。若缺少依赖，请先说明并按用户的授权补齐。不要打印凭证。若未登录，请用户通过 gh auth login 完成登录。Codex 用户应先打开过一次 Codex，以便安装 Hook。

~~~sh
uname -s
node -v
git --version
gh --version
gh auth status --hostname github.com
gh api --hostname github.com user --jq .login
~~~

若 ~/.local/bin/agent-memory-kit 已存在，先检查来源、版本和现有目标。已安装同版本且目标正确时跳到验收，遇到不同版本或同名工具时不要覆盖。若 ~/Library/Application Support/AgentMemoryKit/settings.json 存在，只核对 repo 字段，保留原有目标。不要读取或发送历史记忆。

## 2. 下载并核验固定发行包

以下代码块在同一个 shell 中执行。仅从指定 GitHub Release 下载，校验成功前不得解压或运行包内代码。请勿使用 curl | sh。若失败，不用其他版本、镜像、GitHub 自动生成的 Source code 压缩包或本地计算值替换预期值。

~~~sh
set -eu
umask 077
stage="$(mktemp -d /private/tmp/amk-install.XXXXXXXX)"
archive="$stage/agent-memory-kit-v0.1.0.zip"
url='https://github.com/KexQiu/agent-memory-kit/releases/download/v0.1.0/agent-memory-kit-v0.1.0.zip'
expected='8494aa0072c32af54e420f3c791be8d9899569cb883c4868f3f8a6a5e86e6bc6'
/usr/bin/curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --retry 2 --max-time 180 --output "$archive" "$url"
printf '%s  %s\n' "$expected" "$archive" | /usr/bin/shasum -a 256 -c -
/usr/bin/unzip -q "$archive" -d "$stage"
cd "$stage/agent-memory-kit"
node -e "if (require('./package.json').version !== '0.1.0') process.exit(1)"
pwd
~~~

记下最后输出的绝对路径，后续若切换 shell 请重新进入该目录。阅读 AGENTS.md、SECURITY.md 和 tools/install.ts，核对将安装的内容。在该目录运行以下离线测试，无需安装 npm 依赖。

~~~sh
node --test test/*.test.ts
~~~

## 3. 确认私有数据仓库和本机改动

工具代码公开，使用者的记忆存放在使用者自己的 GitHub 私有仓库。任何能读数据仓库的人都能读全部 Git 历史。先询问是否已有专用库，第二台设备必须沿用第一台的库。新用户可建议当前登录账号下的 agent-memory-data。只在明确授权后创建，不能使用安装文档所在的公开库，不能改变已有库的可见性。

一次说明并确认本机改动：安装 ~/.local/bin/agent-memory-kit、用户级 Skill、在已有的 ~/.codex 和 ~/.codex-api 内合并 hooks.json，并安装登录及每小时运行的 local.agent-memory-kit 任务。备份和缓存位于 ~/Library/Application Support/AgentMemoryKit。默认不扫描历史、不另行调用模型、不启用远端规则。已获明确授权的项目无需重复询问。

把 vault 设为已确认的 OWNER/REPO。以下第一行仅为新用户的默认建议。若创建，请单独执行注释中的命令。确保返回的 nameWithOwner 完全匹配、visibility 为 PRIVATE、默认分支为 main 且已有提交。任何不符均停止。

~~~sh
vault="$(gh api --hostname github.com user --jq .login)/agent-memory-data"
# gh repo create "$vault" --private --add-readme
gh repo view "$vault" --json nameWithOwner,visibility,defaultBranchRef
gh api --hostname github.com "repos/$vault/commits/main" --jq .sha
~~~

## 4. 安装并验收

在已校验的解压目录中执行，若已换 shell 重新设置已确认的 vault。不要自行批准 Hook、启用配置、登记原工作目录或写入测试记忆。

~~~sh
set -eu
node tools/cs.ts init "$vault"
node tools/cs.ts install --approve-local
amk="$HOME/.local/bin/agent-memory-kit"
"$amk" --help
"$amk" sync
"$amk" status
launchctl print "gui/$(id -u)/local.agent-memory-kit" | grep -E 'last exit|run interval|runs ='
~~~

若启动任务正在同步，等其结束再重试 sync。仅在 CLI 版本正确、目标匹配、lastSuccess 有值、无 lastError、pending 和 review 均为 0、任务间隔为 3600 秒时报告成功。configReview 代表待审配置，可保留待审。若失败，报告实际已完成步骤，保留备份，勿强推或擅自重置。

回到原工作目录。告知用户在 Codex 新会话中通过 /hooks 审核本机 Hook。未审核仍可用 CLI 和 Skill。要接入项目，先用 discover 核对 Git 远端，用户确认业务组后才运行 approve GROUP。不要自动导入旧记录。若需 MCP，使用已安装 CLI 脚本中指向的 runtime 版本目录下的 mcp.ts，参阅 README.md。不要把临时目录配置成长期路径。

暂停使用 ~/.local/bin/agent-memory-kit pause，恢复用 resume。仅在用户明确要求卸载时运行 uninstall。卸载保留本机备份与远端历史。
