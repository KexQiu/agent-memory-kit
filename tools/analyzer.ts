import { codexAnalyzer, AnalysisError } from './codex-cli.ts'
export { codexAnalyzer }
import {
  fs,
  randomUUID,
  hash,
  guard,
  load,
  check,
  persist,
  state,
  generic,
  index,
  registry,
  repo,
  mapping,
} from './base.ts'
import { policy } from './policy.ts'
import { candidates } from './inbox.ts'
import { usable, currentSource } from './evidence.ts'
import { visible } from './memory.ts'
import { recallable } from './freshness.ts'
import { shareRows, collect } from './sharing.ts'

const digest = (v) => hash(JSON.stringify(v))
const clean = (s) =>
  typeof s === 'string' &&
  usable(s) &&
  s.length <= 180 &&
  !/内部|敏感|地址|[=:]|\b[A-Za-z0-9_-]{20,}\b|\w\.\w|\d{5}|日志|标识|主机|隐私|本机|不要外发|个人|密|账号|private|confidential/i.test(
    s,
  )
const day = () => new Date().toLocaleDateString('sv-SE')
export function analysisStatus() {
  const p = policy().effective
  return {
    enabled:
      !generic() &&
      !state.pause &&
      !p['sync.readOnly'] &&
      p['analysis.enabled'],
    limit: p['analysis.batchLimit'],
    used: state.batches?.[day()] || 0,
    awaiting: state.analysisBacklog || 0,
    running: state.analysisRun?.until > Date.now(),
    quotaPaused: state.analysisQuotaDay === day(),
    last: state.analysisResult || 'idle',
  }
}
function work() {
  const s = load('settings.json'),
    reg = registry(),
    records = index(),
    contexts = new Map(),
    tasks = []
  function add(v, ctx, kind) {
    if (!clean(v.text)) return
    const refs = records
      .filter((m) => visible(m, ctx, reg) && recallable(m) && clean(m.text))
      .map((m) => ({
        id: m.id,
        text: m.text,
        score: Array.from(new Set(v.text)).filter((c) => m.text.includes(c))
          .length,
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 4)
      .map(({ id, text }) => ({ id, text }))
    const input = {
      id: v.id,
      kind,
      text: v.text,
      refs,
      scopes: ctx ? ['repo', 'business', 'global'] : ['global'],
    }
    const key = digest(['cli-v1', repo, ctx, v.fingerprint || v.version, input])
    if (state.advice?.[v.id]?.key !== key)
      tasks.push({ input, key, scope: digest(ctx || 'global') })
  }
  for (const j of Object.values(state.jobs) as any[]) {
    if (!s.templates?.includes(j.ctx.key) || !currentSource(j)) continue
    const info = { key: j.ctx.key, sub: j.ctx.prefix }
    const ctx = mapping(info, reg)
    if (ctx && ctx.epoch === j.ctx.epoch) contexts.set(digest(ctx), info)
  }
  if (policy().collection !== 'manual')
    for (const info of contexts.values()) {
      const { items, ctx } = candidates(info, true)
      for (const v of items) if (v.actionable && !v.covered) add(v, ctx, v.kind)
    }
  for (const x of shareRows())
    if (x.status === 'new' && x.target === 'AGENTS.md')
      add(x, null, 'instruction')
  return tasks
}
const actions = ['add', 'merge', 'covered', 'local', 'review']
export function validateResults(input, rows) {
  check(
    Array.isArray(rows) &&
      rows.length === input.length &&
      new Set(rows.map((r) => r.id)).size === rows.length,
    '返回数量不符',
  )
  for (const r of rows) {
    const q = input.find((v) => v.id === r.id)
    check(
      q &&
        Object.keys(r).every((k) =>
          ['id', 'action', 'scope', 'related', 'text', 'reason'].includes(k),
        ) &&
        actions.includes(r.action) &&
        q.scopes.includes(r.scope) &&
        (r.related != null
          ? ['merge', 'covered'].includes(r.action) &&
            q.refs.some((m) => m.id === r.related)
          : !['merge', 'covered'].includes(r.action)) &&
        clean(r.text) &&
        typeof r.reason === 'string' &&
        r.reason.trim().length > 0 &&
        r.reason.length <= 180 &&
        clean('建议人工复核本条内容。' + r.reason),
      '不安全或越界建议',
    )
  }
  return rows
}
// 模型运行期间不持有设备锁。失败和进程中断仍计入领取当天的额度，不自动补偿。
export async function analyze(adapter = codexAnalyzer) {
  const run = guard(() => {
    const { enabled, used, limit, quotaPaused } = analysisStatus()
    if (
      !enabled ||
      quotaPaused ||
      used >= limit ||
      state.analysisRun?.until > Date.now()
    )
      return
    collect()
    const tasks = work()
    state.analysisBacklog = tasks.length
    delete state.analysisRun
    if (!tasks.length) {
      state.analysisResult = 'idle'
      persist()
      return
    }
    if (adapter === codexAnalyzer && process.env.AMK_TEST === 'yes') {
      state.analysisResult = 'test-isolated'
      persist()
      return
    }
    const rows = tasks.filter((v) => v.scope === tasks[0].scope).slice(0, 10)
    const id = randomUUID()
    state.analysisRun = {
      id,
      until: Date.now() + 150000,
      keys: rows.map((r) => r.key),
    }
    const date = day()
    ;(state.batches ??= {})[date] = used + 1
    persist()
    return { id, rows, date }
  })
  if (!run) return analysisStatus()
  // 仅在当前批次内使用短编号。持久化 ID、Git 名称和本机来源均留在本机。
  const refs = [
    ...new Set(run.rows.flatMap((t) => t.input.refs.map((m) => m.id))),
  ]
  const input = run.rows.map(({ input }, i) => ({
    ...input,
    id: 'c' + (i + 1),
    refs: input.refs.map((m) => ({ ...m, id: 'r' + (refs.indexOf(m.id) + 1) })),
  }))
  let results,
    failure = 'manual'
  try {
    const response = validateResults(
      input,
      adapter === codexAnalyzer
        ? codexAnalyzer(input, undefined, load('settings.json').device)
        : await adapter(input),
    )
    results = response.map((row) => ({
      ...row,
      id: run.rows[input.findIndex((v) => v.id === row.id)].input.id,
      related: row.related ? refs[Number(row.related.slice(1)) - 1] : null,
    }))
  } catch (e) {
    if (e instanceof AnalysisError) failure = e.message
  }
  return guard(() => {
    if (state.analysisRun?.id !== run.id) return analysisStatus()
    delete state.analysisRun
    if (analysisStatus().enabled) collect()
    const current = analysisStatus().enabled ? work() : []
    const valid =
      results && run.rows.every((t) => current.some((v) => v.key === t.key))
    if (valid)
      for (const { key, input } of run.rows)
        (state.advice ??= {})[input.id] = {
          key,
          value: results.find((v) => v.id === input.id),
        }
    // 订阅额度不足时本机当天暂停，避免后台循环重试。跨日完成的旧批次不占用次日。
    if (!results && failure === 'quota') state.analysisQuotaDay = run.date
    state.analysisResult = valid ? 'ok' : results ? 'stale' : failure
    state.analysisBacklog = current.length - (valid ? run.rows.length : 0)
    persist()
    return analysisStatus()
  })
}
