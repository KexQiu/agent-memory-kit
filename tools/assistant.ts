import {
  check,
  state,
  registry,
  mapping,
  index,
  git,
  hash,
  commit,
  refresh,
  load,
  date,
  restricted,
  repo,
} from './base.ts'
import { visible, signatureFor } from './memory.ts'
import { policy } from './policy.ts'
const scopes = ['global', 'business', 'repo']
const idPattern = /^[a-f0-9]{24}$/
const readable = (m, ctx, reg) =>
  ['active', 'disabled'].includes(m.status) &&
  visible({ ...m, status: 'active' }, ctx, reg)
function context(info) {
  const reg = registry(),
    ctx = mapping(info, reg)
  // 停用状态只影响默认展示，不能绕过当前登记、子目录和撤销边界。
  const rows = state.pause ? [] : index().filter((m) => readable(m, ctx, reg))
  return { reg, ctx, rows }
}
function entry(m) {
  return {
    id: m.id,
    scope: m.scope,
    status: m.status,
    text: m.text,
    revision: m.revision,
    updatedAt: m.updatedAt,
    origin: m.origin,
  }
}
export function overview(info) {
  const { ctx, rows } = context(info),
    settings = policy()
  const active = rows.filter((m) => m.status === 'active')
  return {
    project: ctx?.project ?? null,
    repository: ctx?.repo ?? null,
    counts: state.pause
      ? null
      : Object.fromEntries(
          scopes.map((s) => [s, active.filter((m) => m.scope === s).length]),
        ),
    disabled: state.pause ? null : rows.length - active.length,
    paused: !!state.pause,
    readOnly: settings.effective['sync.readOnly'],
    device: {
      pending: state.pending.length,
      review: state.review.length,
      configReview: load('config-review.json', []).length,
      lastSync: state.success ?? null,
      lastFetch: state.checked ?? null,
      lastOperationFailed: !!state.error,
      autoSync: settings.effective['sync.enabled'],
      intervalMinutes: settings.effective['sync.intervalMinutes'],
    },
    collection: settings.collection,
  }
}
export function browse(info, scope = 'all', status = 'active', query = '') {
  check(
    [...scopes, 'all'].includes(scope) &&
      ['active', 'disabled', 'all'].includes(status),
    '无效层级或状态',
  )
  return context(info)
    .rows.filter(
      (m) =>
        (scope === 'all' || scope === m.scope) &&
        (status === 'all' || status === m.status) &&
        m.text.toLowerCase().includes(query.toLowerCase()),
    )
    .sort(
      (a, b) =>
        scopes.indexOf(a.scope) - scopes.indexOf(b.scope) ||
        String(b.updatedAt).localeCompare(String(a.updatedAt)) ||
        a.id.localeCompare(b.id),
    )
    .map(entry)
}
export function history(info, id) {
  const { ctx, reg, rows } = context(info)
  check(idPattern.test(id) && rows.some((m) => m.id === id), '当前范围无此记录')
  // 逐版本复核可见性。条目升为全局后，也不能从其他项目回看原仓库正文。
  const log = git(
    'log',
    '--no-renames',
    '-51',
    '--format=commit:%H',
    '--name-only',
    state.version,
    '--',
    ':(glob)memories/**/' + id + '.md',
  )
  const commits = log.split('commit:').filter(Boolean)
  const revisions = []
  for (const block of commits.slice(0, 50)) {
    const [sha, ...names] = block.trim().split('\n')
    for (const f of names.filter(Boolean)) {
      if (
        !/^memories\/[a-zA-Z0-9_.\/-]+$/.test(f) ||
        !f.endsWith('/' + id + '.md')
      )
        continue
      let content
      try {
        content = git('show', sha + ':' + f)
      } catch {
        continue
      }
      const [header, ...body] = content.split('\n'),
        m = JSON.parse(header)
      if (m.id === id && !m.moved && readable(m, ctx, reg))
        revisions.push({
          ...entry({ ...m, text: body.join('\n').trim() }),
          commit: sha.slice(0, 12),
        })
    }
  }
  return { id, revisions, truncated: commits.length > 50 }
}
function pairs(text) {
  const s = Array.from(
    text
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\s\p{P}]/gu, ''),
  )
  return new Set(s.slice(1).map((c, i) => s[i] + c))
}
export function health(info, days = 90) {
  check(
    Number.isInteger(days) && days >= 1 && days <= 3650,
    '复核天数应为 1–3650',
  )
  const status = overview(info),
    active = browse(info)
  const reviewAgeIds = active
    .filter((m) => Date.parse(m.updatedAt) < Date.now() - days * 86400000)
    .map((m) => m.id)
  // 相似度只供人工复核。限制比较数量，不能让大量旧条目阻塞本机读取。
  const sample = active
    .slice()
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    .slice(0, 500)
  const sets = sample.map((m) => pairs(m.text))
  const similar = []
  for (let i = 0; i < sample.length; i++)
    for (let j = i + 1; j < sample.length; j++) {
      const a = sample[i],
        b = sample[j]
      if (a.scope !== b.scope) continue
      let x = sets[i],
        y = sets[j]
      if (x.size > y.size) [x, y] = [y, x]
      if ((x.size < 4 || x.size < y.size * 0.65) && a.text !== b.text) continue
      let n = 0
      for (const pair of x) if (y.has(pair)) n++
      const score = a.text === b.text ? 1 : (2 * n) / (x.size + y.size)
      if (score >= 0.8)
        similar.push({
          scope: a.scope,
          ids: [a.id, b.id],
          score: Number(score.toFixed(3)),
        })
    }
  return {
    overview: status,
    days,
    reviewAgeIds,
    compared: sample.length,
    similarCount: similar.length,
    similar: similar.sort((a, b) => b.score - a.score).slice(0, 30),
  }
}
export function batch(info, args: string[]) {
  // 对话里的“先给方案”必须走独立只读入口。即使误附了有效确认值也不能升级为发布。
  const [mode, ...paramsWithFlags] = args
  const apply = mode === 'apply'
  check(
    apply
      ? paramsWithFlags.at(-2) === '--confirm' &&
          /^[a-f0-9]{64}$/.test(paramsWithFlags.at(-1) ?? '')
      : mode === 'preview' && !paramsWithFlags.includes('--confirm'),
    '请先用 batch preview 查看方案，明确确认后再用 batch apply 并附 --confirm 校验值',
  )
  if (apply) {
    check(!load('settings.json').device?.['sync.readOnly'], '设备为只读')
    check(!state.pause, '共享已暂停')
  }
  const input = apply ? paramsWithFlags.slice(0, -2) : paramsWithFlags
  const [action, ...params] = input
  const replace = params.at(-2) === '--text'
  const ids = replace ? params.slice(0, -2) : params
  check(
    ['merge', 'forget', 'restore'].includes(action) &&
      (!replace || action === 'merge') &&
      ids.length >= 2 &&
      ids.length <= 30 &&
      new Set(ids).size === ids.length &&
      ids.every((id) => idPattern.test(id)),
    '需要同一层级 2–30 个不同的完整 ID',
  )
  if (apply) refresh()
  const { ctx, rows } = context(info)
  const selected = ids.map((id) => {
    const m = rows.find((v) => v.id === id)
    check(
      m && m.status === (action === 'restore' ? 'disabled' : 'active'),
      '条目不可见或状态已变，请重新预览',
    )
    check(
      m.scope === 'global' || (ctx?.key === m.key && ctx?.prefix === m.prefix),
      '请在来源仓库及子目录操作',
    )
    check(
      ![...state.pending, ...state.review].some((v) => v.id === id),
      '选中项有待发或冲突修改',
    )
    return m
  })
  const first = selected[0]
  check(
    selected.every((m) => m.scope === first.scope),
    '不允许跨层合并或批改',
  )
  const text = replace ? params.at(-1) : first.text
  check(
    selected.every((m) => !restricted(m.text)) && !restricted(text),
    '包含不适合发布的内容',
  )
  if (action === 'merge') {
    const signature = signatureFor(first.scope, first, text)
    check(
      ![...rows, ...state.pending].some(
        (m) => !ids.includes(m.id) && m.signature === signature,
      ),
      '合并结果与其他记录重复',
    )
  }
  const changes = selected.map((m, i) => ({
    before: entry(m),
    after: {
      status:
        action === 'restore' || (action === 'merge' && i === 0)
          ? 'active'
          : 'disabled',
      text: action === 'merge' && i === 0 ? text : m.text,
    },
  }))
  const token = hash(JSON.stringify([repo, state.version, action, changes]))
  if (!apply) return { action, preview: true, changes, confirm: token }
  // 预览绑定快照和正文。刷新后发现其他设备推送过变更，拒绝沿用旧决定。
  check(token === args.at(-1), '预览已失效，请重新预览和确认')
  const files = new Map<string, string>()
  for (const [i, m] of selected.entries()) {
    const next = changes[i].after
    if (m.status === next.status && m.text === next.text) continue
    const { file, text: old, ...meta } = m
    const signature = signatureFor(m.scope, m, next.text)
    const updated = {
      ...meta,
      origin: 'manual',
      signature,
      status: next.status,
      revision: m.revision + 1,
      updatedAt: date(),
      history: [...new Set([...(m.history || []), m.signature])],
    }
    files.set(file, JSON.stringify(updated) + '\n' + next.text + '\n')
  }
  // 单独一次提交，绝不 flush 其他排队项。失败还原专用缓存，避免把本机提交误报为已发布。
  const base = state.version
  try {
    commit(files, 'chore(memory): ' + action + ' reviewed entries')
  } catch (e) {
    git('read-tree', '--reset', '-u', base)
    git('update-ref', 'HEAD', base)
    throw e
  }
  return {
    action,
    applied: true,
    changed: files.size,
    version: state.version,
    ids,
  }
}
