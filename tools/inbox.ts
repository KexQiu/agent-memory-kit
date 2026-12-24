import {
  check,
  state,
  registry,
  mapping,
  index,
  hash,
  date,
  repo,
  load,
  git,
} from './base.ts'
import { visible, signatureFor, reviewDigest } from './memory.ts'
import { evidence, reviewKey } from './evidence.ts'
import { parseReview } from './dedup.ts'
import { timing, today, isDay } from './freshness.ts'

const decisions = ['accepted', 'merged', 'skipped', 'deferred', 'reopen']
const actionable = ['new', 'changed', 'due', 'reopened']
const statuses = [
  ...actionable,
  'accepted',
  'merged',
  'skipped',
  'deferred',
  'queued',
  'conflict',
  'covered',
]
const fullId = /^[a-f0-9]{24}$/

// v0.5.0 只记录修订号。修订前进后，按该文件的一版一次提交回看本地快照。
// 不按提交说明猜测调期，不访问远端。路径变化、缺失历史和版本不符均要求复核。
function previousDigest(target, revision) {
  const offset = target.revision - revision
  if (
    !Number.isSafeInteger(offset) ||
    offset < 1 ||
    !/^[a-f0-9]{40,64}$/.test(state.version) ||
    !/^memories\/[a-zA-Z0-9_.\/-]+\.md$/.test(target.file)
  )
    return null
  try {
    const sha = git(
      'log',
      '--first-parent',
      '--no-renames',
      '--format=%H',
      '--skip=' + offset,
      '-1',
      state.version,
      '--',
      ':(literal)' + target.file,
    )
    if (!/^[a-f0-9]{40,64}$/.test(sha)) return null
    const [header, ...body] = git('show', sha + ':' + target.file).split('\n')
    const prior = JSON.parse(header)
    if (prior.moved || prior.id !== target.id || prior.revision !== revision)
      return null
    return reviewDigest({ ...prior, text: body.join('\n') })
  } catch {
    return null
  }
}

// 同一次列表查询中，多条候选可关联同一修订。只复用本次结果，避免跨库或快照串用。
function linkedChanges() {
  const cache = new Map()
  return (target, previous) => {
    const revision = previous.revision
    if (
      !target ||
      !Number.isSafeInteger(revision) ||
      revision < 1 ||
      target.revision < revision
    )
      return true
    if (previous.memoryDigest !== undefined)
      return previous.memoryDigest !== reviewDigest(target)
    if (target.revision === revision) return false
    const key = target.id + ':' + revision
    if (!cache.has(key))
      cache.set(key, previousDigest(target, revision) !== reviewDigest(target))
    return cache.get(key)
  }
}

// v0.5 候选台账：ID 已绑定仓库、登记代次、业务和子目录，另按库隔离。
// 只存摘要和决定。候选来自仍获许可的本机证据，不能借台账恢复已排除的内容。

export function candidates(info, revalidate = false) {
  const reg = registry(),
    ctx = mapping(info, reg)
  check(ctx, '需进入已登记项目')
  const records = index()
  const active = new Map(
    records.filter((m) => visible(m, ctx, reg)).map((m) => [m.id, m]),
  )
  const pending = state.pending,
    conflicts = state.review.filter((m) => m.scope)
  const rows = [...records, ...pending, ...conflicts]
  const signatures = new Set(
    rows.flatMap((m) => [m.signature, ...(m.history || [])]),
  )
  const sources = new Set(rows.map((m) => m.source))
  const known = new Set(
    rows.filter((m) => visible(m, ctx, reg)).map((m) => m.text),
  )
  const vault = load('settings.json').vaultId ?? null
  const bySource = new Map([...active.values()].map((m) => [m.source, m]))
  const changed = linkedChanges()
  const items = evidence(ctx, revalidate).map((v) => {
    const key = reviewKey(v.id, vault)
    const previous = state.candidateReviews?.[key]
    const signature = signatureFor('repo', ctx, v.text),
      source = hash('distill:' + v.id)
    const covered =
      signatures.has(signature) || sources.has(source) || known.has(v.text)
    const match = (m) =>
      m.source === source ||
      m.signature === signature ||
      (m.text === v.text && visible(m, ctx, reg))
    const target = active.get(previous?.memory)
    const related = bySource.get(source)
    // 本机审核和待发/冲突是两套状态。撤回待发不能留下“已采纳”的假记录。
    let status
    if (pending.some(match)) status = 'queued'
    else if (conflicts.some(match)) status = 'conflict'
    else if (!previous)
      status = related
        ? ['expired', 'due', 'invalid'].includes(timing(related).state)
          ? 'due'
          : 'accepted'
        : covered
          ? 'covered'
          : 'new'
    else if (previous.decision === 'reopen') status = 'reopened'
    else if (previous.evidence !== v.fingerprint) status = 'changed'
    else if (previous.memory && changed(target, previous)) status = 'changed'
    else if (previous.until && previous.until <= today()) status = 'due'
    else if (
      target &&
      ['due', 'expired', 'invalid'].includes(timing(target).state)
    )
      status = 'due'
    else status = previous.decision
    const memory = previous ? target : related
    return {
      ...v,
      key,
      covered,
      status,
      previous,
      actionable: actionable.includes(status),
      ...(memory ? { memory: memory.id, memoryRevision: memory.revision } : {}),
    }
  })
  return { items, ctx, active }
}
function summary(v) {
  return {
    id: v.id,
    kind: v.kind,
    sessions: v.sessions,
    marked: v.marked,
    status: v.status,
    ...(v.previous
      ? {
          decision: v.previous.decision,
          reviewedAt: v.previous.at,
          until: v.previous.until,
        }
      : {}),
    ...(v.memory ? { memory: v.memory, memoryRevision: v.memoryRevision } : {}),
  }
}
export function inbox(info, args: string[]) {
  const { items, active, ctx } = candidates(info)
  const delta = items.filter((v) => v.actionable)
  const counts = {
    total: items.length,
    actionable: delta.length,
    byStatus: Object.fromEntries(
      statuses.map((s) => [s, items.filter((v) => v.status === s).length]),
    ),
  }
  if (!args.length) return counts
  if (args[0] === 'show') {
    const [, filter = 'delta', offset = '0'] = args
    check(
      args.length <= 3 &&
        ['all', 'delta', ...statuses].includes(filter) &&
        /^\d+$/.test(offset) &&
        Number.isSafeInteger(+offset),
      'inbox show [delta|all|STATUS] [OFFSET]',
    )
    const selected =
      filter === 'delta'
        ? delta
        : filter === 'all'
          ? items
          : items.filter((v) => v.status === filter)
    return {
      ...counts,
      filter,
      matched: selected.length,
      offset: +offset,
      items: selected
        .slice(+offset, +offset + 20)
        .map((v) => ({
          ...summary(v),
          text: v.text,
          ...(v.actionable && state.advice?.[v.id]
            ? { advice: state.advice[v.id].value }
            : {}),
        })),
    }
  }
  const { apply, input } = parseReview(args)
  const [decision, ...rest] = input
  const linked = ['accepted', 'merged'].includes(decision)
  const option = linked
    ? '--memory'
    : decision === 'deferred'
      ? '--until'
      : null
  const ids = option ? rest.slice(0, -2) : rest
  const value = rest.at(-1)
  check(
    decisions.includes(decision) &&
      (!option || rest.at(-2) === option) &&
      ids.length >= 1 &&
      ids.length <= 100 &&
      new Set(ids).size === ids.length &&
      ids.every((id) => fullId.test(id)),
    '审核需要 1–100 个不同的完整候选 ID，采纳或合并需 --memory ID，暂缓需 --until YYYY-MM-DD',
  )
  const target = linked ? active.get(value) : null
  if (linked) {
    check(
      target &&
        fullId.test(value) &&
        ![...state.pending, ...state.review].some((m) => m.id === value),
      '目标必须是当前可见、已同步且无冲突的有效记忆',
    )
    check(
      !['invalid', 'expired', 'due'].includes(timing(target).state),
      '目标已到期或时效异常，请先复核',
    )
  }
  if (decision === 'deferred')
    check(isDay(value) && value > today(), '暂缓日期必须是未来的 UTC 日期')
  const selected = ids.map((id) => {
    const row = items.find((v) => v.id === id)
    check(
      row && !['queued', 'conflict'].includes(row.status),
      '候选已失效、待发或存在冲突',
    )
    return row
  })
  const plan = {
    localOnly: true,
    decision,
    items: selected.map(summary),
    ...(target
      ? { memory: target.id, revision: target.revision, scope: target.scope }
      : {}),
    ...(decision === 'deferred' ? { until: value } : {}),
  }
  const token = hash(
    JSON.stringify([
      'inbox',
      repo,
      state.version,
      ctx,
      plan,
      selected.map((v) => [v.key, v.proof, v.previous]),
    ]),
  )
  if (!apply) return { ...plan, preview: true, confirm: token }
  check(token === args.at(-1), '审核预览已失效，请重新确认')
  const at = date()
  const ledger = (state.candidateReviews ??= {})
  for (const v of selected)
    ledger[v.key] = {
      decision,
      at,
      evidence: v.fingerprint,
      ...(target
        ? {
            memory: target.id,
            revision: target.revision,
            memoryDigest: reviewDigest(target),
          }
        : {}),
      ...(decision === 'deferred' ? { until: value } : {}),
    }
  return { ...plan, applied: true, changed: selected.length }
}
