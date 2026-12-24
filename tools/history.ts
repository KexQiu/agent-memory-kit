import { safe } from './evidence.ts'
export { safe }
import {
  fs,
  path,
  home,
  join,
  files,
  read,
  save,
  hash,
  state,
  persist,
  identity,
  mapping,
  discover,
  registry,
} from './base.ts'
import { allowed } from './memory.ts'
const homes = () => [
  ...new Set(
    [home + '/.codex', home + '/.codex-api', process.env.CODEX_HOME].filter(
      Boolean,
    ),
  ),
]
const clean = (s: string) =>
  s
    .replace(/^[-* ]+/, '')
    .replaceAll('`', '')
    .trim()
function extract(s: string) {
  let enabled = false
  const lines = []
  for (const line of s.split('\n')) {
    if (
      /^(Reusable knowledge|Preference signals|User preferences|可复用知识|用户偏好)[:：]/i.test(
        line,
      ) ||
      /^## (Reusable knowledge|User preferences|用户偏好)/.test(line)
    ) {
      enabled = true
      continue
    }
    if (/^#|^[^-*].*[:：]\s*$/.test(line)) enabled = false
    if (!enabled || !/^[-*] /.test(line)) continue
    const t = clean(line).replace(/\s*\[Task .*?\]$/, '')
    if (safe(t)) lines.push(t)
  }
  return lines
}
// 每个主目录只读处理原生生成物，按来源与内容去重。仅本机排除标记也适用于迟到的摘要。
export function scan(approved?: string[]) {
  const report = {
    files: 0,
    segments: 0,
    duplicates: 0,
    unmapped: 0,
    excluded: 0,
    eligible: 0,
    queued: 0,
    backfilled: 0,
    unreadable: 0,
    byRepo: {},
    unknown: [],
  }
  const reg = registry(),
    cache = new Map(),
    unique = new Set(),
    unknown = new Set()
  const entries = []
  for (const h of homes())
    for (const v of ['memories', 'memories_v2']) {
      const root = path.join(h, v)
      let sourceFiles = []
      try {
        sourceFiles = files(root)
      } catch {
        report.unreadable++
        continue
      }
      for (const f of sourceFiles.filter((f) =>
        /^(rollout_summaries\/.*|MEMORY|memory_summary|raw_memories|extensions\/ad_hoc\/notes\/.*)\.md$/.test(
          f,
        ),
      )) {
        const file = path.join(root, f)
        let s
        try {
          if (fs.realpathSync(file) !== file) throw Error()
          s = read(file)
        } catch {
          report.unreadable++
          continue
        }
        report.files++
        for (const block of s.split(/(?=^## Thread `|^# Task Group: )/m)) {
          if (!block.trim()) continue
          const cwd =
            block.match(/^cwd: (.+)$/m)?.[1] ||
            block.match(/applies_to: cwd=([^;\n]+)/)?.[1]
          const sid = block
            .match(/^thread_id: ([\w-]+)|^## Thread `([\w-]+)`/m)
            ?.slice(1)
            .find(Boolean)
          const updated = block.match(/^updated_at: ([^\n]+)/m)?.[1]
          entries.push({
            f,
            file,
            block,
            cwd,
            sid,
            updated,
            stamp: hash(block),
          })
        }
      }
    }
  // 优先采用有会话来源的摘要，原始合并文本不能绕过会话排除或首次确认。
  entries.sort(
    (a, b) =>
      Number(b.f.startsWith('rollout_')) - Number(a.f.startsWith('rollout_')),
  )
  for (const { f, file, block, cwd, sid, updated, stamp } of entries) {
    report.segments++
    const lines = extract(block)
    if (!cwd || !path.isAbsolute(cwd)) {
      report.unmapped++
      continue
    }
    if (!cache.has(cwd)) cache.set(cwd, identity(cwd))
    const info = cache.get(cwd)
    // 定时采集仅把本机允许的项目放进候选队列；显式 scan 延续旧版本地筛选行为。
    if (approved && (!info || !approved.includes(info.key))) continue
    discover(info)
    const ctx = mapping(info, reg)
    if (!ctx) {
      unknown.add(path.basename(cwd))
      report.unmapped++
      continue
    }
    const id = hash(ctx.key + sid)
    if (
      sid &&
      (/仅本机|不要记录|不要同步|不同步到/.test(block) || !lines.length) &&
      state.jobs[id]
    ) {
      state.seen[id] = state.jobs[id].digest
      delete state.jobs[id]
    }
    const label = ctx.project + '/' + ctx.repo
    report.byRepo[label] = (report.byRepo[label] || 0) + 1
    if (
      !sid ||
      fs.existsSync(join('blocked', hash(sid))) ||
      state.blocked.includes(sid) ||
      !lines.length ||
      /仅本机|不要记录|不要同步|不同步到/.test(block) ||
      (reg[info.key].since && (!updated || updated < reg[info.key].since))
    ) {
      report.excluded++
      continue
    }
    if (unique.has(id)) {
      report.duplicates++
      continue
    }
    unique.add(id)
    report.eligible++
    const digest = hash(JSON.stringify(lines))
    // 旧版摘要涵盖全部行，不能用摘要相等推断第 19 行以后也已入队。
    if (
      state.seen[id] === digest ||
      (state.jobs[id]?.digest === digest &&
        state.jobs[id].parser === 2 &&
        state.jobs[id].sourceBlock === stamp)
    )
      continue
    if (state.jobs[id]) {
      if (state.jobs[id].digest === digest)
        report.backfilled += Math.max(
          0,
          lines.length - state.jobs[id].lines.length,
        )
      Object.assign(state.jobs[id], {
        ctx,
        lines,
        parser: 2,
        sourceFile: file,
        sourceBlock: stamp,
      })
      state.jobs[id].digest = digest
      continue
    }
    if (state.seen[id]) {
      state.seen[id] = digest
      report.excluded++
      state.review.push({ reason: '原生记录改写，防止旧记忆复活', id })
      continue
    }
    state.jobs[id] = {
      ctx,
      sid,
      digest,
      lines,
      parser: 2,
      sourceFile: file,
      sourceBlock: stamp,
      kind: state.scanned ? 'incremental' : 'migration',
    }
    report.queued++
  }
  report.unknown = [...unknown]
  state.scanned = true
  state.report = report
  persist()
  save('migration.json', report)
  return report
}
export function processJobs() {
  const reg = registry()
  for (const [id, j] of Object.entries(state.jobs) as any) {
    j.lines = j.lines.filter(safe)
    if (
      !j.lines.length ||
      !allowed({ ...j.ctx, scope: 'repo' }, reg) ||
      state.blocked.includes(j.sid) ||
      fs.existsSync(join('blocked', hash(j.sid)))
    ) {
      state.seen[id] = j.digest
      delete state.jobs[id]
    }
  }
  persist()
}
