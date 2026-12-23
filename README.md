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

## 手动安装（可选）

若不使用 Agent，先按安装文档的第 2 节下载并校验发行包。

1. 用 gh auth login 登录 GitHub。首次使用可创建专用空白私有仓库，已有仓库则跳过创建。仓库必须已有 main 分支和至少一个提交。不要将公开源码仓库当作数据仓库。

~~~sh
gh auth status
owner="$(gh api user --jq .login)"
vault="$owner/agent-memory-data"
# 仅首次，确认名称后创建
gh repo create "$vault" --private --add-readme
gh repo view "$vault" --json nameWithOwner,visibility,defaultBranchRef
~~~

2. 在解压后的源码目录检查代码并运行测试。确认上一步显示 PRIVATE 和 main，再运行下方命令。第二台 Mac 使用同一个 vault，独立安装。init 固定目标，install 先检查 GitHub 私有状态再写本机入口。

~~~sh
node --test test/*.test.ts
node tools/cs.ts init "$vault"
node tools/cs.ts install --approve-local
amk="$HOME/.local/bin/agent-memory-kit"
"$amk" sync
"$amk" status
~~~

安装会写入用户 CLI、~/.agents/skills/agent-memory-kit、已存在的 ~/.codex 与 ~/.codex-api 下的 hooks.json，以及登录和每小时运行的用户 LaunchAgent。备份及缓存位于 ~/Library/Application Support/AgentMemoryKit。首次安装前请先启动一次 Codex。新会话中用 /hooks 审查本机声明。未启用 Hook 时仍可直接调用 CLI 或 MCP。若提示正在同步，等登录任务结束后重试。后台任务需要独立访问 GitHub，终端代理变量未必被继承。

3. 进入目标 Git 仓库根目录。下面是演示数据，执行 approve 会提交登记，flush 会发布本机全部待发记忆。使用者可以替换业务标识和正文。

~~~sh
"$amk" discover
"$amk" approve shop
"$amk" add repo '库存扣减必须按订单号幂等'
"$amk" flush
"$amk" list 库存
~~~

第二台 Mac 在同一个业务仓库中运行 sync 和 list 库存。status 的 pending 和 review 应为 0，版本应一致。重名仓库可用 approve shop unique-alias。登记名称使用英文、数字、点、下划线或短横线。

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

默认只有 memory_search 和 memory_status。搜索返回最多 50 条已同步记录。明确需要写权限时在 args 最后追加 "--write"，重启客户端后增加 memory_add、memory_edit、memory_forget、memory_flush。前三项仅能处理绑定仓库的记录。flush 会发送本机所有范围的待发队列。只读实例不自动拉取，需另行 pull 或安装定时任务。客户端能够读取调用结果，使用远程模型前请核对数据授权。

## 日常维护

所有命令均使用 ~/.local/bin/agent-memory-kit，或在任意项目中使用 node /源码绝对路径/tools/cs.ts。运行 --help 查看参数。

| 操作 | 参数 |
| --- | --- |
| 查看与登记 | discover、approve GROUP [ALIAS]、deny 本机忽略、revoke 远端撤销整仓 |
| 查找与新增 | list [关键词]、add global / business / repo 加一条正文 |
| 修订 | edit ID 正文、move ID business、forget ID、restore ID。在来源目录修改 |
| 检查与同步 | status、review、pull、flush、sync。离线时可先入队，联网后重试 |
| 历史整理 | scan 只在本机筛选，local 查询本地候选。默认无历史扫描和后台模型调用 |
| 控制 | pause、resume、uninstall。卸载会恢复未被后来改动的托管入口，保留本地备份和远端历史 |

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
