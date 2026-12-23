# Agent Memory Kit

Scoped notes, skills and rules for coding agents across Macs. You control the data in a separate private GitHub repository. No hosted database or third-party runtime packages.

Send this to a terminal-capable agent with network access. No prior download is required.

> Read https://raw.githubusercontent.com/KexQiu/agent-memory-kit/main/INSTALL.md and follow it to download, verify and install Agent Memory Kit. Preserve my current settings and report the verification results.

Optional manual setup follows. Download and verify the release following section 2 of the guide first. Requirements are macOS, Node.js 24.15+, Git and an authenticated GitHub CLI. For manual setup use a dedicated private repository with an initial commit on main. Replace OWNER with your GitHub login.

~~~sh
node --test test/*.test.ts
gh repo create OWNER/agent-memory-data --private --add-readme
gh repo view OWNER/agent-memory-data --json visibility,defaultBranchRef
node tools/cs.ts init OWNER/agent-memory-data
node tools/cs.ts install --approve-local
amk="$HOME/.local/bin/agent-memory-kit"
"$amk" sync
~~~

Skip creation on subsequent Macs. Installation adds a CLI, a user Skill, hooks in existing Codex homes and an hourly user LaunchAgent. Review hook trust in each Codex client. Run these commands from the intended project root with a Git origin. Approval publishes the project alias and mapping. Flush publishes all pending notes.

~~~sh
"$amk" discover
"$amk" approve shop
"$amk" add repo 'Inventory updates must be idempotent per order'
"$amk" flush
"$amk" list Inventory
~~~

For MCP stdio launch node with absolute arguments for tools/mcp.ts and your project directory. The server exposes memory_search and memory_status by default. Append --write only if the client may queue repository changes and flush all pending notes. See the [configuration example](README.md#mcp-接入).

All vault readers can access all history. Scopes filter retrieval only. Never store secrets. Remote skills, AGENTS.md and rules require version-specific approval. Automatic history scanning is opt-in. Use pause, resume and uninstall for local control. Backups and Git history persist. [MIT](LICENSE).
