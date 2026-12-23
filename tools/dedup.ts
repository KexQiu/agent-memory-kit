// 跨仓库体检仅提供范围与版本，普通阅读和 MCP 仍受项目范围限制。
import {
  check,
  hash,
  index,
  registry,
  mapping,
  load,
  state,
  repo,
  refresh,
  restricted,
  date,
  commit,
  git,
} from './base.ts'
import { compatibleTime, timing } from './freshness.ts'
import { allowed, visible, signatureFor } from './memory.ts'

export function auditRows(info, range) {
  const reg = registry(),
    ctx = mapping(info, reg)
  check(['current', 'business', 'vault'].includes(range), '未知体检范围')
  if (range === 'business') check(ctx, '请先进入登记的项目')
  return index().filter(
    (m) =>
      m.status === 'active' &&
      allowed(m, reg) &&
      (range === 'vault' ||
        (range === 'business'
          ? m.scope === 'global' || m.project === ctx.project
          : visible(m, ctx, reg))),
  )
}
function label(m) {
  return {
    id: m.id,
    scope: m.scope,
    project: m.project,
    repository: m.repo,
    revision: m.revision,
  }
}
export function exactGroups(rows) {
  // 同文只做严格比较。数字、小数点、标识符大小写等都可能改变规则含义。
  const buckets = new Map()
  for (const m of rows) {
    if (!buckets.has(m.text)) buckets.set(m.text, [])
    buckets.get(m.text).push(m)
  }
  return [...buckets.values()]
    .filter((group) => group.length > 1)
    .map((group) => {
      const projects = new Set(group.map((m) => m.project))
      const target =
        group.some((m) => m.scope === 'global') || projects.size > 1
          ? 'global'
          : 'business'
      return {
        members: group.map(label),
        suggestedScope: target,
        expandsVisibility: !group.some((m) => m.scope === target),
      }
    })
}
export function reviewedCommit(files, message) {
  const base = state.version
  try {
    commit(files, message)
  } catch (e) {
    git('read-tree', '--reset', '-u', base)
    git('update-ref', 'HEAD', base)
    throw e
  }
}
export function parseReview(args: string[], verb = 'apply') {
  const [mode, ...rest] = args
  const apply = mode === verb
  check(
    apply
      ? rest.at(-2) === '--confirm' && /^[a-f0-9]{64}$/.test(rest.at(-1) ?? '')
      : mode === 'preview' && !rest.includes('--confirm'),
    '请先 preview，明确确认后使用 ' + verb + ' 并附 --confirm 校验值',
  )
  if (apply) {
    check(!load('settings.json').device?.['sync.readOnly'], '设备为只读')
    check(!state.pause, '共享已暂停')
  }
  return { apply, input: apply ? rest.slice(0, -2) : rest }
}
export function dedup(info, args: string[]) {
  const { apply, input } = parseReview(args)
  const [scope, ...ids] = input
  check(
    ['business', 'global'].includes(scope) &&
      ids.length >= 2 &&
      ids.length <= 30 &&
      ids.every((id) => /^[a-f0-9]{24}$/.test(id)) &&
      new Set(ids).size === ids.length,
    '需要目标层级和 2–30 个不同 ID',
  )
  if (apply) refresh()
  const reg = registry(),
    ctx = mapping(info, reg),
    rows = index()
  check(ctx, '请在已登记的来源仓库操作')
  const selected = ids.map((id) => {
    const matches = rows.filter((m) => m.id === id)
    const m = matches[0]
    check(
      matches.length === 1 && m.status === 'active' && allowed(m, reg),
      '记录不可用或已变化',
    )
    return m
  })
  // 必须从当前可见的原文出发，不允许借预览读取其他项目独有的正文。
  const first = selected[0]
  compatibleTime(selected)
  check(visible(first, ctx, reg), '首条必须在当前项目可见')
  check(
    !restricted(first.text) && selected.every((m) => m.text === first.text),
    '只支持完全相同的安全正文',
  )
  check(
    scope === 'global' ||
      selected.every((m) => m.scope !== 'global' && m.project === ctx.project),
    '业务合并不能跨业务或包含全局项',
  )
  if (scope === 'business')
    check(
      ![...rows, ...state.pending].some(
        (m) =>
          m.scope === 'global' &&
          m.status === 'active' &&
          m.text === first.text,
      ),
      '全局已覆盖，请选择全局项作为保留项',
    )
  const target =
    scope === 'global' ? { project: 'global', repo: 'global' } : ctx
  const keep = selected.find((m) => m.scope === scope)
  const signature = signatureFor(scope, target, first.text)
  const targetId = keep?.id || signature.slice(0, 24)
  // 不接管停用过的目标，也不能把未选中的旧记录、草稿、冲突隐式覆盖。
  const conflict = (m) =>
    ids.includes(m.id) ||
    m.id === targetId ||
    m.signature === signature ||
    m.history?.includes(signature)
  check(
    ![...state.pending, ...state.review].some(conflict),
    '目标或来源有待发或冲突记录',
  )
  check(
    !rows.some((m) => !ids.includes(m.id) && conflict(m)) &&
      (keep || !ids.includes(targetId)),
    '已有目标、历史或停用项，请核对后重新选择',
  )
  if (!keep)
    check(
      !selected.some((m) => m.history?.includes(signature)),
      '目标曾被移动或修改，需人工复核',
    )
  const plan = {
    scope,
    timing: timing(first),
    project: target.project,
    text: first.text,
    keep: targetId,
    create: !keep,
    expandsVisibility: !keep,
    selected: selected.map(label),
    disable: ids.filter((id) => id !== keep?.id),
  }
  const token = hash(JSON.stringify(['dedup', repo, state.version, ctx, plan]))
  if (!apply) return { preview: true, ...plan, confirm: token }
  check(token === args.at(-1), '预览已失效，请重新确认')
  const files = new Map<string, string>()
  const updatedAt = date()
  if (!keep) {
    const dir =
      scope === 'global' ? 'global' : 'projects/' + ctx.project + '/shared'
    const meta = {
      ...target,
      ...(first.freshness ? { freshness: first.freshness } : {}),
      id: targetId,
      scope,
      signature,
      source: hash('dedup:' + token),
      origin: 'manual',
      status: 'active',
      updatedAt,
      revision: 1,
      history: [],
    }
    files.set(
      'memories/' + dir + '/' + targetId + '.md',
      JSON.stringify(meta) + '\n' + plan.text + '\n',
    )
  }
  for (const m of selected) {
    if (m === keep) continue
    const { file, text, ...meta } = m
    files.set(
      file,
      JSON.stringify({
        ...meta,
        origin: 'manual',
        status: 'disabled',
        revision: m.revision + 1,
        updatedAt,
      }) +
        '\n' +
        text +
        '\n',
    )
  }
  reviewedCommit(files, 'chore(memory): consolidate reviewed duplicate notes')
  return { applied: true, version: state.version, changed: files.size, ...plan }
}
