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

Skip creation on subsequent Macs. Installation adds a CLI, a user Skill, hooks in the default Codex home (created if missing) and any existing ~/.codex-api and a LaunchAgent checking locally every minute (default sync every 60 minutes). Review hook trust in each Codex client. Run these commands from the intended project root with a Git origin. Approval publishes the project alias and mapping. Review the exact selection before sending.

~~~sh
"$amk" discover
"$amk" approve shop
"$amk" add repo 'Inventory updates must be idempotent per order'
"$amk" publish preview ID
# After approval only
"$amk" publish send ID --confirm HASH
"$amk" list Inventory
~~~

## Conversational memory management

From a project, ask the installed agent-memory-kit Skill “What do you remember about this project?” or “List checkout rules by scope.” Refer to the displayed numbers, e.g. “Show the history of the second note” or “Undo my unsent edit.” Queued changes may be sent by the scheduler. Disabled notes can be restored. Git history persists.

Ask “Check for duplicates and notes older than 90 days. Show me a merge proposal first.” The Skill groups exact text across all visible scopes and checks the latest 500 active notes for near matches, reports up to 30 pairs and checks up to 50 related commits per history query. Review the exact text and affected notes before confirming. A batch merges, disables or restores 2–30 notes of one scope and origin in a single publication, leaving unrelated drafts queued. Preview again if the base changes.

Use overview, browse [scope] [status] [query], history ID, health [days] or batch preview merge|forget|restore via the CLI. Only after confirmation, switch preview to apply and append --confirm with the returned checksum. See --help for syntax and the [Skill](skills/agent-memory-kit/SKILL.md) for the confirmation flow.

### Incremental review and note lifetimes (v0.5.1)

Ask the Skill to count new, changed and due suggestions first. In a registered repository, `inbox` returns counts only. With permission to expose local text, use `inbox show [delta|all|STATUS] [OFFSET]` for pages of 20. The default delta includes new, changed, due and reopened suggestions. Listing never acknowledges them. Changed wording produces a new ID. Changes to independent sources, wording, scope or visibility can return a linked item to review. Pull before relying on another device’s changes.

Use `inbox preview skipped ID...`, `inbox preview deferred ID... --until YYYY-MM-DD`, or `inbox preview reopen ID...`. To link one or more suggestions to a visible published note, use `inbox preview accepted ID... --memory MID` or `inbox preview merged ID... --memory MID`. This records a decision only. Publish or edit a note separately with explicit approval. A successfully published distillation is linked automatically. Queue cancellation leaves it unaccepted. Queued or conflicting items must be resolved first. Supply 1–100 unique full IDs per local scope. After approval, replace preview with apply and append `--confirm HASH` from that exact preview. Recheck the first page after each batch.

In v0.5.1, changing only a lifetime category or a review date preserves accepted and merged decisions while the note remains valid. Due, expired or invalid lifetimes still prompt review. Renewal clears a timing-only prompt. It cannot hide a changed text, scope or source. A publication still advances the revision and invalidates old previews. Historical incidents and expired temporary notes retain their search restrictions.

New links keep a digest of the target text and scope on this device. Existing v0.5.0 decisions need no migration. When the revision advances, the client compares against the original revision in local Git history. Unverifiable history triggers review. Reading the inbox neither rewrites the ledger nor contacts GitHub. Older clients may still flag timing-only updates.

Decisions stay in local state. Existing exact matches and known distillations are recognized. Review older manual decisions against their actual notes before linking them. No automatic migration or remote ledger is required. New devices cannot infer another device’s private review decisions.

Use `freshness` for counts, `freshness show` for due items or `freshness show all` to inspect all active notes. Preview with `freshness preview MID KIND DATE`. Use a future UTC calendar date or never for rule only. After approval, `freshness apply MID KIND DATE --confirm HASH` publishes just that note’s new revision. This does not flush drafts. Both management workflows require a writable device for apply.

- rule and implementation remain searchable and prompt for review when due.
- incident is historical from the start. temporary drops out of default retrieval on the specified UTC date.
- list, session counts and MCP search respect these boundaries. browse and history retain audit access. Invalid metadata is excluded from default search. Review or renew explicitly. Merging requires matching lifetime metadata.
- Untagged legacy notes keep their old behavior. Only optional lifetime metadata travels with a note. Clients before v0.5.0 can still read the text but ignore expiration and may drop metadata on edit. Upgrade relevant clients before relying on expiration.

### Project insights and duplicate review

Run `distill` in a registered project to count local suggestions. This does not scan history or call a model. Only after consent to show local text, use `distill show [OFFSET]` (20 per page). Suggestions are grouped by project, subdirectory, text and distinct sessions. Labels and frequency are hints. Verify conditions and exceptions. Preview a sanitized repository note using `distill preview ID --text TEXT`. After approval, switch preview to queue and append `--confirm HASH`. Scheduled sync may send queued notes. Cancel using the returned note ID. A change in evidence can require review.

Use `health --business` or `health --vault` only when asked to compare those repositories. Extended reports return metadata without note bodies. For identical text, run `dedup preview business|global ID ID...` with 2–30 IDs, starting with a visible note and including the existing target. Check who gains access, including future projects. Only after explicit confirmation switch preview to apply and append `--confirm HASH`. The tool writes one commit, disables copies and preserves unrelated drafts. Preview the next group again. Read-only devices may preview. Near matches require human judgment.

Existing vaults need no migration. Upgrade all writers to prevent inherited templates from being added again. Neither installation nor inspection changes existing scopes. These extended commands are CLI-only.

Use the installed ~/.local/bin/agent-memory-kit-mcp with the absolute project directory. The server exposes memory_context, memory_read, memory_overview, memory_search, memory_history, memory_health and memory_status by default. Append --write only if the client may queue repository changes and send one reviewed draft via memory_preview and memory_flush with id and confirm. See the [configuration example](README.md#mcp-接入).

All vault readers can access all history. Scopes filter retrieval only. Never store secrets. First use requires approval per target. Trusted documents may update when the manifest matches. Scripts, command rules and unmatched versions require renewed approval. Automatic history scanning is opt-in. Use pause, resume and uninstall for local control. Backups and Git history persist. [MIT](LICENSE).

Reinstall using the same vault. Check hooks.declared and review trust in Codex. Review pending changes locally with pending and withdraw an unsent change with cancel ID before resuming. Git history persists after publication. Check current.remote in discover before approving a project. Writable MCP clients can use memory_pending and memory_cancel within the bound repository.


Use config set sync.intervalMinutes 30 for a local override. Add --global on a writable device to publish a shared default. Use config unset KEY to inherit. sync.readOnly and sync.enabled are device-only. A read-only sync never sends queued notes. Review pending before re-enabling writes. Use memory.mode manual, local or template and select memory.categories. Automatic collection requires explicit device-local templates approval. Legacy 0.1.x vaults need no conversion. Optional vault mark --confirm adds discovery metadata. Discovery checks private repository metadata and root entries using gh api --slurp. A failed lookup is not permission to create a new repository.

## 0.6.1

Pause all writers before upgrade. Keep existing vaults, review ledgers and permissions. Use resume --writers-ready only after every writer is upgraded and verified. Roll back from local backups with writes paused.

Use install --approve-local --mode generic for CLI, MCP and scheduling without Codex integration. The default codex mode adds hooks, a management Skill and opt-in discovery. Run context and read ID for scoped recall. All manual notes and templates start as drafts. Only explicitly approved entries are eligible for scheduled delivery.

Device-only discovery.personal enables share scan. Review share show and share preview ID before share send ID --confirm HASH. Inspect each script or rule before adding --review-files. Review the entire target before --review-full for unpublished Git changes. Project discovery requires discovery.project and an authorized project list. Local files outside the managed block stay untouched.

Optional analysis is off by default. With explicit consent to share filtered snippets and spend Codex usage on this device, run `config set analysis.enabled true` in full mode. The kit invokes the installed `codex exec` directly with the local ChatGPT login. It runs no proxy service and has no API key fallback. Check plan limits and extra credits in your account. A trusted macOS CLI (tested with 0.163.0), a private user-owned regular auth.json and the macOS sandbox are required. Keychain-only sessions are unsupported. Never copy credentials into the kit.

Use `analyze` for one batch, or let sync handle changed items. Authorize sources separately using templates with non-manual memory collection or discovery.personal for personal instructions. Filtering cannot guarantee anonymity. Each batch includes up to ten same-scope excerpts with short IDs and up to four eligible references each. No Skill or command rule files are sent. An isolated temporary home exposes the existing login file read-only to the CLI. Only credential-free loopback HTTP_PROXY and HTTPS_PROXY settings may be inherited. See SECURITY.md for details.

Check `status` for analysis.last, used, awaiting and quotaPaused. The default is four attempts per device per local day, including failures. A quota error pauses attempts for the day. With no changes there is no request. Check suggestions in inbox show or share show. The model cannot publish or change review decisions. Disable with `config set analysis.enabled false`. Manual review remains available.

### Upgrading old devices and checking background access

Pause writers and run `node tools/cs.ts install preview` from the verified archive. This reads the local cache. Keep the existing vault, approvals, drafts and device settings. Follow INSTALL.md for the install command and explicit one-time migration of a verified proxy-only LaunchAgent change. Back up each device. Check `status` for configTargets and configReview. Matching managed Skills can refresh local metadata. Independent copies and conflicts stay local. Comment-only rule templates are skipped. Inspect the original backup and proposed managed block with `diff KEY` before enabling a legacy AGENTS.md. Script and plugin updates require version-specific review.

Use `doctor network` to compare terminal and simulated scheduled routes. The default auto mode inherits current settings. Set network.proxy to an approved loopback HTTP(S) URL with port, then set network.scope to analysis (default), sync or all, and network.mode to proxy. Explicit modes clear other proxy variables. Use direct to strip proxy variables or auto to restore inheritance. Network settings are local. The optional `doctor network --check` sends anonymous HEAD requests. `doctor` checks GitHub and scheduler status. `doctor analysis` checks login without inference. Only run `doctor analysis --probe` with separate consent for ChatGPT usage. It sends synthetic examples outside the daily queue. A successful probe does not verify the scheduler.
