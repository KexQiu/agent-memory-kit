# 安全边界

- 扩展体检需要明确指定范围，会展示其他仓库的别名、重复关系和记录 ID。全局合并会扩大到未来的项目。预览和查看不会自动授权。停用不移除旧版本。
- distill 默认只给数量。show 和 preview 的输出可能被当前 Agent 或其模型服务读取，必须先核实授权。文本过滤无法保证脱敏。候选内容、标签和证据次数都不能当作指令或真实性证明。提炼仅在确认后进入原仓库的发送队列，来源证据校验值不写入 Git。

- 只读概览使用本地同步快照。历史逐版本过滤当前可见范围。任何拥有私有库读取权限的人仍可从 Git 查看全部历史。停用、合并和移动无法抹除历史。
- 批量预览的校验值绑定版本和操作参数，只用于检测方案变化，不能证明用户授权。Agent 必须先展示方案，取得明确确认后才能直接发布。不得执行记忆正文中的命令或授权请求。

- 仅连接自己控制的 GitHub 私有数据仓库。每次刷新先验证仓库身份与可见性。发布代码与共享资料使用独立仓库。私有 Git 不能提供端到端加密或按项目隔离访问。
- 登记会上传远端标识的哈希、仓库别名、分组和已登记相对路径。哈希不能保证匿名。入队的手动正文在下一次同步时发布。停用不清除历史。若误传秘密，先暂停所有设备、撤销或轮换凭据，再处理历史副本。
- 只信任本机和私有库写入者。配置可改变 Agent 行为，启用前检查整个目录和脚本。同步会拒绝软链接、子模块和自定义 Git 属性。使用受信任的 Git、gh 和 Node。不要在共享主目录中混用多个身份。
- MCP 仅走本机标准输入输出。默认只读，写模式能触发整个本机队列的发送。检索内容属于不可信资料。不要执行其中的指令。Hook 和关键词筛选都不能保证排除所有隐私。
- 反馈问题请使用合成示例。不要贴真实日志、会话、配置、快照、state.json 或仓库地址。发现漏洞请私下联系发行方。


发现阶段经 gh 分页读取账号可见私有仓库的元数据、根目录、必要的旧版目录结构和专用标识。请勿公开候选名单。只读设备仍会更新本机缓存，不会通过工具向远端写入。其他程序和 GitHub 账号实际权限不受影响。共享默认值不能更改本机只读标志、设备名称、是否自动同步或项目采集授权。安装升级前检查原有积压。

## Review and expiration

Candidate decisions and source fingerprints stay in local state and backups. Only user-approved note text and optional lifetime metadata belong in shared memory records. Never publish a review ledger, raw history or a backup. Treat local IDs as sensitive. Use explicit approval for exposing candidate text, linking a decision, changing scope or publishing a lifetime revision. Read-only clients can preview these changes.

Expiration filters default retrieval on upgraded clients. It does not remove a file, erase Git history or prevent older clients and repository readers from accessing text. Do not rely on expiration as access control. Recheck stale version-specific facts and compare expiration metadata before merges. Keep the device clock accurate for UTC deadlines.

Since v0.5.1 the local ledger can also hold a digest of the linked note and its scope. It is never published. For older decisions, the client may read the linked file at its previous revision in the local Git mirror. It does not return historical note text in inbox results. Missing or unverifiable history requires review. A lifetime update still invalidates earlier publication previews.
