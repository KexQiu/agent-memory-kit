# Agent Memory Kit

Scoped notes, skills and rules for coding agents across Macs. You control the data in a separate private GitHub repository. No hosted database or third-party runtime packages.

Send this to a terminal-capable agent with network access. No prior download is required.

> Read https://raw.githubusercontent.com/KexQiu/agent-memory-kit/main/INSTALL.md and follow it to download, verify and install Agent Memory Kit. Preserve my current settings and report the verification results.

Optional manual setup follows. Download and verify the release following section 2 of the guide first. Requirements are macOS, Node.js 24.15+, Git and an authenticated GitHub CLI. For manual setup use a dedicated private repository with an initial commit on main. Replace OWNER with your GitHub login.

~~~sh
node --test test/*.test.ts
node tools/cs.ts vault discover
# Choose ONE action. Reuse a confirmed vault on subsequent devices.
# node tools/cs.ts vault connect OWNER/REPO
# node tools/cs.ts vault connect OWNER/REPO --read-only
# node tools/cs.ts vault create NAME --confirm
node tools/cs.ts config list
node tools/cs.ts install --approve-local
amk="$HOME/.local/bin/agent-memory-kit"
"$amk" status
# For a fresh installation with no queued notes and paused=false, run "$amk" sync.
~~~

Skip creation on subsequent Macs. Installation adds a CLI, a user Skill, hooks in the default Codex home (created if missing) and any existing ~/.codex-api and a LaunchAgent checking locally every minute (default sync every 60 minutes). Review hook trust in each Codex client. Run these commands from the intended project root with a Git origin. Approval publishes the project alias and mapping. Flush publishes all pending notes.

~~~sh
"$amk" discover
"$amk" approve shop
"$amk" add repo 'Inventory updates must be idempotent per order'
"$amk" flush
"$amk" list Inventory
~~~

## Conversational memory management

From a project, ask the installed agent-memory-kit Skill “What do you remember about this project?” or “List checkout rules by scope.” Refer to the displayed numbers, e.g. “Show the history of the second note” or “Undo my unsent edit.” Queued changes may be sent by the scheduler. Disabled notes can be restored. Git history persists.

Ask “Check for duplicates and notes older than 90 days. Show me a merge proposal first.” The Skill compares text within each scope among the latest 500 active notes, reports up to 30 pairs and checks up to 50 related commits per history query. Review the exact text and affected notes before confirming. A batch merges, disables or restores 2–30 notes of one scope and origin in a single publication, leaving unrelated drafts queued. Preview again if the base changes.

Use overview, browse [scope] [status] [query], history ID, health [days] or batch preview merge|forget|restore via the CLI. Only after confirmation, switch preview to apply and append --confirm with the returned checksum. See --help for syntax and the [Skill](skills/agent-memory-kit/SKILL.md) for the confirmation flow.

For MCP stdio launch node with absolute arguments for tools/mcp.ts and your project directory. The server exposes memory_overview, memory_search, memory_history, memory_health and memory_status by default. Append --write only if the client may queue repository changes and flush all pending notes. See the [configuration example](README.md#mcp-接入).

All vault readers can access all history. Scopes filter retrieval only. Never store secrets. Remote skills, AGENTS.md and rules require version-specific approval. Automatic history scanning is opt-in. Use pause, resume and uninstall for local control. Backups and Git history persist. [MIT](LICENSE).

Reinstall using the same vault. Check hooks.declared and review trust in Codex. Review pending changes locally with pending and withdraw an unsent change with cancel ID before resuming. Git history persists after publication. Check current.remote in discover before approving a project. Writable MCP clients can use memory_pending and memory_cancel within the bound repository.


Use config set sync.intervalMinutes 30 for a local override. Add --global on a writable device to publish a shared default. Use config unset KEY to inherit. sync.readOnly and sync.enabled are device-only. A read-only sync never sends queued notes. Review pending before re-enabling writes. Use memory.mode manual, local or template and select memory.categories. Automatic collection requires explicit device-local templates approval. Legacy 0.1.x vaults need no conversion. Optional vault mark --confirm adds discovery metadata. Discovery checks private repository metadata and root entries using gh api --slurp. A failed lookup is not permission to create a new repository.
