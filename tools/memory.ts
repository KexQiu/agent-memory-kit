import {
  hash,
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
        visible(m, ctx, reg) && m.text.toLowerCase().includes(q.toLowerCase()),
    )
    .map(({ id, scope, project, text, revision }) => ({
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
    scope,
    id,
    signature,
    source: existing?.source || hash(source),
    origin,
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
  if (
    !existing &&
    [...index(), ...state.pending].some(
      (x) =>
        x.signature === signature ||
        x.history?.includes(signature) ||
        x.id === id,
    )
  )
    return '重复或已停用'
  if (existing)
    check(!state.pending.some((x) => x.id === id), '该记录仍有待发修改')
  state.pending.push(m)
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
export function flush() {
  // 计划要求重连后先刷新许可。即使两个设备改的是不同文件，也可能因远端先更新而被拒绝。
  for (let round = 0; round < 3; round++) {
    refresh()
    const reg = registry(),
      active = index(),
      changes = new Map(),
      held = []
    for (const m of state.pending) {
      if (!allowed(m, reg) || restricted(m.text)) {
        held.push({ ...m, reason: 'scope or content' })
        continue
      }
      const old = active.find((x) => x.id === m.id)
      if (
        old &&
        old.revision === m.revision &&
        old.signature === m.signature &&
        old.status === m.status
      )
        continue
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
        old?.signature !== m.base ||
        old?.file !== m.previous
      ) {
        held.push({ ...m, reason: 'conflict' })
        continue
      }
      const d =
        m.scope === 'global'
          ? 'global'
          : 'projects/' +
            m.project +
            '/' +
            (m.scope === 'business' ? 'shared' : 'repositories/' + m.repo)
      const f = 'memories/' + d + '/' + m.id + '.md'
      const { text, base, previous, ...meta } = m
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
      state.review.push(...held)
      state.pending = []
      persist()
      break
    } catch (e) {
      if (round === 2 || !String(e).includes('git ')) throw e
    }
  }
  save(
    'index.json',
    index().filter((m) => m.status === 'active' && allowed(m)),
  )
}
