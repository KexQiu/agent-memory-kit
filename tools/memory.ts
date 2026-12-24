import {
  hash,
  load,
  repo,
  fs,
  join,
  slug,
  check,
  state,
  index,
  registry,
  mapping,
  commit,
  refresh,
  save,
  persist,
  restricted,
  date,
  randomUUID,
} from './base.ts'
import { validTemplate } from './templates.ts'
import { timing, recallable } from './freshness.ts'
import { evidence, reviewKey } from './evidence.ts'
// v0.5.1 审核依据：去重签名会折叠标点和大小写，不能用来判定原文没变。
// 只在本机记录已确认的内容和归属摘要。调期产生的新修订不改变该摘要。
export function reviewDigest(m) {
  return hash(
    JSON.stringify([
      'note-v1',
      m.id,
      m.scope,
      m.project,
      m.repo,
      m.key,
      m.prefix,
      m.epoch,
      m.status,
      m.source,
      m.origin,
      m.signature,
      m.history,
      m.text.trim(),
    ]),
  )
}

// 上层已覆盖时不再给子层新建副本。其他业务和同级仓库没有继承关系，不能静默丢掉它们的经验。
function inherited(m, rows, reg) {
  if (m.scope === 'global') return false
  const automatic = m.origin === 'template'
  const globalSignature = automatic
    ? signatureFor('global', { project: 'global' }, m.text)
    : null
  const businessSignature =
    automatic && m.scope === 'repo' ? signatureFor('business', m, m.text) : null
  return rows.some((x) => {
    if (!allowed(x, reg)) return false
    // 停用、移动、改写过的上层模板不能在下次采集时以子层副本复活。
    if (
      automatic &&
      [globalSignature, businessSignature].some(
        (s) => s && (x.signature === s || x.history?.includes(s)),
      )
    )
      return true
    return (
      x.text === m.text &&
      (x.scope === 'global' ||
        (x.scope === 'business' && m.scope === 'repo')) &&
      visible(x, m, reg)
    )
  })
}
export function register(rows: any[]) {
  const changes = new Map(),
    reg = registry()
  for (const { info, project, alias, action } of rows) {
    check(info, '当前目录未识别到 Git 远端')
    const { key, name, sub } = info
    if (!state.denied.includes(key) || action === 'approve')
      state.denied = state.denied.filter((x) => x !== key)
    const old = reg[key],
      repo = alias || old?.repo || name
    check(slug(repo) && (!old || old.repo === repo), '仓库别名无效或已变更')
    const revoke = action === 'revoke'
    check(revoke ? old : slug(project), '项目标识无效')
    const paths = { ...old?.paths }
    if (!revoke) {
      check(
        !Object.entries(reg).some(
          ([id, x]: any) =>
            id !== key &&
            x.repo === repo &&
            Object.values(x.paths).includes(project),
        ),
        '同业务重名，请指定唯一仓库别名',
      )
      check(!sub || sub.split('/').every(slug), '子目录无效')
      paths[sub] = project
    }
    if (old?.active && !revoke && old.paths[sub] === project) continue
    const entry = {
      repo,
      paths,
      active: !revoke,
      epoch: old?.active && !revoke ? old.epoch : randomUUID(),
      since: old && !old.active ? date() : old?.since || null,
    }
    reg[key] = entry
    changes.set(
      'registry/' + key + '.json',
      JSON.stringify(entry, null, 2) + '\n',
    )
  }
  commit(changes, 'chore(registry): update confirmed project scopes')
}
export function allowed(m: any, reg = registry()) {
  if (m.scope === 'global')
    return !m.key && m.repo === 'global' && m.project === 'global'
  const r = reg[m.key]
  return (
    r?.active &&
    r.paths[m.prefix] === m.project &&
    m.repo === r.repo &&
    r.epoch === m.epoch &&
    !state.denied.includes(m.key)
  )
}
export function visible(m: any, ctx: any, reg: any) {
  if (m.status !== 'active' || !allowed(m, reg)) return false
  return (
    m.scope === 'global' ||
    (m.project === ctx?.project &&
      (m.scope === 'business' ||
        (m.key === ctx?.key && m.prefix === ctx?.prefix)))
  )
}
export function list(info: any, q = '') {
  const reg = registry(),
    ctx = mapping(info, reg)
  return index()
    .filter(
      (m) =>
        visible(m, ctx, reg) &&
        recallable(m) &&
        m.text.toLowerCase().includes(q.toLowerCase()),
    )
    .map(({ id, scope, project, text, revision, freshness }) => ({
      ...(freshness !== undefined ? { timing: timing({ freshness }) } : {}),
      id,
      scope,
      project,
      text,
      revision,
    }))
}
const norm = (s: string) =>
  s
    .normalize('NFKC')
    .replace(/[\s。，、.!?]/g, '')
    .toLowerCase()
export function signatureFor(scope: string, target: any, text: string) {
  return hash(
    [
      scope,
      target.project,
      scope === 'repo'
        ? [target.key, target.prefix, target.epoch].join('/')
        : '',
      norm(text),
    ].join('|'),
  )
}
export function enqueue(
  ctx: any,
  scope: string,
  text: string,
  source: string,
  origin = 'manual',
  existing?: any,
  op = 'active',
  proof?: string,
) {
  check(
    ['global', 'business', 'repo'].includes(scope),
    'scope 需为 global/business/repo',
  )
  const target =
    scope === 'global' ? { repo: 'global', project: 'global' } : ctx
  check(target && slug(target.project) && slug(target.repo), '未登记工作区')
  check(!restricted(text), '内容过长、为空或含敏感信息/执行指令，请精简脱敏')
  const signature = signatureFor(scope, target, text)
  const id = existing?.id || signature.slice(0, 24)
  if (origin === 'template' && state.cancelledTemplates?.includes(signature))
    return '已撤回'
  const m = {
    ...target,
    ...(existing?.freshness !== undefined
      ? { freshness: existing.freshness }
      : {}),
    scope,
    id,
    signature,
    source: existing?.source || hash(source),
    origin,
    ...(proof ? { localProof: proof } : {}),
    revision: (existing?.revision || 0) + 1,
    status: op,
    updatedAt: date(),
    text,
    previous: existing?.file,
    base: existing?.signature,
    history: [
      ...new Set(
        [...(existing?.history || []), existing?.signature].filter(Boolean),
      ),
    ],
  }
  check(allowed(m), '该项目已停用或映射已变更')
  const current = index()
  if (!existing && inherited(m, [...current, ...state.pending], registry()))
    return '已有上层记忆'
  if (
    !existing &&
    [...current, ...state.pending].some(
      (x) =>
        x.signature === signature ||
        x.history?.includes(signature) ||
        x.id === id,
    )
  )
    return '重复或已停用'
  if (existing)
    check(!state.pending.some((x) => x.id === id), '该记录仍有待发修改')
  // 新建和编辑只生成草稿。提炼入口已经逐条预览确认，旧队列没有这种授权。
  state.pending.push(m)
  if (existing) (state.bases ??= {})[id] = hash(JSON.stringify(existing))
  if (origin === 'distilled') (state.grants ??= {})[id] = grant(m)
  if (process.env.CODEX_THREAD_ID)
    (state.threads ??= {})[id] = hash(process.env.CODEX_THREAD_ID)
  persist()
  return id
}
// 用户要求首次同步之前可撤回。仅修改本机队列，与 flush 共用 guard；不触碰已发布版本。
// MCP 限于绑定目录。跨范围移动可能包含原范围信息，只允许从本机 CLI 撤回。
export function pending(info: any, repoOnly = false) {
  const ctx = mapping(info)
  return state.pending.filter(
    (m) =>
      !repoOnly ||
      (ctx &&
        m.scope === 'repo' &&
        m.key === ctx.key &&
        m.prefix === ctx.prefix &&
        m.epoch === ctx.epoch &&
        (!m.previous || m.previous.includes('/repositories/'))),
  )
}
export function cancel(
  info: any,
  id: string,
  repoOnly = false,
  newOnly = false,
) {
  const m = pending(info, repoOnly).find((x) => x.id === id)
  check(
    m && (!newOnly || m.revision === 1),
    '未找到可撤回的待发记录，请确认是否已同步',
  )
  clearLocal(id)
  state.pending = state.pending.filter((x) => x !== m)
  if (m.origin === 'template')
    (state.cancelledTemplates ??= []).push(m.signature)
  persist()
  return { cancelled: true, id, queued: false }
}
export function change(info: any, action: string, id: string, value: string) {
  const m = index().find((m) => m.id === id)
  check(m && allowed(m), '未找到有效条目')
  if (m.scope !== 'global')
    check(
      mapping(info)?.key === m.key && mapping(info)?.prefix === m.prefix,
      '请在来源仓库与子目录操作',
    )
  const ctx = mapping(info)
  return enqueue(
    ctx,
    action === 'move' ? value : m.scope,
    action === 'edit' ? value : m.text,
    'manual-' + id,
    'manual',
    m,
    action === 'forget' ? 'disabled' : 'active',
  )
}
function clearLocal(id) {
  for (const k of ['grants', 'threads', 'bases', 'templateProofs'])
    if (state[k]) delete state[k][id]
}
const grant = (m) =>
  hash(
    JSON.stringify([
      repo,
      load('settings.json').vaultId,
      m,
      state.bases?.[m.id],
      state.templateProofs?.[m.id],
    ]),
  )
export const approved = (m) => state.grants?.[m.id] === grant(m)
export function publish(info, args: string[], repoOnly = false) {
  const [action, ...rest] = args,
    apply = ['approve', 'send'].includes(action)
  const ids = apply ? rest.slice(0, -2) : rest
  check(
    (apply ? rest.at(-2) === '--confirm' : action === 'preview') &&
      ids.length &&
      new Set(ids).size === ids.length,
    'publish preview|approve|send ID... [--confirm HASH]',
  )
  const rows = ids.map((id) => pending(info, repoOnly).find((x) => x.id === id))
  check(rows.every(Boolean), '指定项不存在或越界')
  const confirm = hash(JSON.stringify(rows.map(grant)))
  const items = rows.map(
    ({ id, scope, project, repo, text, status, revision }) => ({
      id,
      scope,
      project,
      repo,
      text,
      status,
      revision,
    }),
  )
  if (!apply) return { items, confirm }
  check(rest.at(-1) === confirm, '预览已变化')
  for (const m of rows) (state.grants ??= {})[m.id] = grant(m)
  persist()
  return action === 'send' ? flush(ids) : { approved: ids }
}
export function flush(ids?: string[]) {
  // 定时任务只能消费本机已确认项。手动发送还必须与这次指定的 ID 取交集。
  const selected = state.pending.filter(
    (m) => approved(m) && (!ids || ids.includes(m.id)),
  )
  if (ids)
    check(
      ids.length === selected.length,
      '只允许发送已确认的项目，请先 publish preview',
    )
  if (!selected.length) return { sent: [], held: [] }
  // 计划要求重连后先刷新许可。即使两个设备改的是不同文件，也可能因远端先更新而被拒绝。
  for (let round = 0; round < 3; round++) {
    refresh()
    const reg = registry(),
      active = index(),
      changes = new Map(),
      held = []
    // 先核验上层，只让确实会进入本次提交的新增项覆盖子层，避免上层冲突时静默丢掉有效草稿。
    const rank = { global: 0, business: 1, repo: 2 }
    const accepted = []
    const links = [],
      sent = []
    const confirmedLink = (m, v) => {
      if (v)
        links.push([
          reviewKey(v.id),
          {
            decision: 'accepted',
            at: date(),
            evidence: v.fingerprint,
            memory: m.id,
            revision: m.revision,
            memoryDigest: reviewDigest(m),
          },
        ])
    }
    for (const m of [...selected].sort(
      (a, b) => rank[a.scope] - rank[b.scope],
    )) {
      const thread = state.threads?.[m.id]
      if (
        !allowed(m, reg) ||
        restricted(m.text) ||
        (thread && fs.existsSync(join('blocked', thread))) ||
        (m.origin === 'template' && !validTemplate(m))
      ) {
        held.push({ ...m, reason: 'scope or content' })
        continue
      }
      // 离线排队后，上层可能已由其他设备补齐。发送时重新核验，避免同批次重复或覆盖手工修订。
      if (m.revision === 1 && inherited(m, [...active, ...accepted], reg))
        continue
      // 发送与本机采纳共用同一份已复核证据，避免再次扫描后关联到另一份来源。
      const sourceEvidence =
        m.origin === 'distilled'
          ? evidence(m, true).find(
              (v) =>
                v.proof === m.localProof &&
                hash('distill:' + v.id) === m.source,
            )
          : undefined
      if (m.origin === 'distilled' && !sourceEvidence) {
        held.push({ ...m, reason: '提炼来源已改变或被排除，需重新审核' })
        continue
      }
      const old = active.find((x) => x.id === m.id)
      if (
        old &&
        old.revision === m.revision &&
        reviewDigest(old) === reviewDigest(m) &&
        old.updatedAt === m.updatedAt
      ) {
        confirmedLink(m, sourceEvidence)
        sent.push(m.id)
        continue
      }
      if (
        m.revision === 1 &&
        active.some(
          (x) =>
            x.signature === m.signature || x.history?.includes(m.signature),
        )
      )
        continue
      if (
        (old?.revision || 0) + 1 !== m.revision ||
        (old && state.bases?.[m.id] !== hash(JSON.stringify(old))) ||
        old?.signature !== m.base ||
        old?.file !== m.previous
      ) {
        held.push({ ...m, reason: 'conflict' })
        continue
      }
      confirmedLink(m, sourceEvidence)
      sent.push(m.id)
      if (m.revision === 1) accepted.push(m)
      const d =
        m.scope === 'global'
          ? 'global'
          : 'projects/' +
            m.project +
            '/' +
            (m.scope === 'business' ? 'shared' : 'repositories/' + m.repo)
      const f = 'memories/' + d + '/' + m.id + '.md'
      // 会话证据只留在本机，Git 记录沿用旧版格式。
      const { text, base, previous, localProof, ...meta } = m
      if (previous && previous !== f) {
        // 移动后旧路径只留下停用标记，旧副本不能重新激活。
        changes.set(
          previous,
          JSON.stringify({
            ...meta,
            id: m.id,
            moved: true,
            status: 'disabled',
          }) + '\n',
        )
      }
      changes.set(f, JSON.stringify(meta) + '\n' + text + '\n')
    }
    try {
      commit(changes, 'chore(memory): sync reviewed knowledge')
      // 只有发布成功才登记本机采纳。撤回、过期证据和发布冲突均不得写成已完成。
      if (links.length)
        Object.assign(
          (state.candidateReviews ??= {}),
          Object.fromEntries(links),
        )
      state.review.push(...held)
      state.pending = state.pending.filter((m) => !selected.includes(m))
      for (const m of selected) clearLocal(m.id)
      persist()
      save(
        'index.json',
        index().filter((m) => m.status === 'active' && allowed(m)),
      )
      return {
        sent,
        held: held.map((x) => x.id),
        covered: selected
          .filter(
            (m) => !sent.includes(m.id) && !held.some((x) => x.id === m.id),
          )
          .map((m) => m.id),
      }
    } catch (e) {
      if (round === 2 || !String(e).includes('git ')) throw e
    }
  }
}
