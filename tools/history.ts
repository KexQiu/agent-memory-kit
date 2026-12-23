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
  restricted,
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
export const safe = (s: string) =>
  s.length >= 12 &&
  s.length < 330 &&
  !restricted(s) &&
  !/(?:\b[0-9a-f]{7,}\b|\d{6}|\b[\w.-]+\.(com|cn|net|org|io)\b|工单|公司内部|内部地址|生产环境|localhost|域名|手机号|邮箱|签名|auth|credential|api[_-]?key|\b(?:ak|sk|ssh)\b|\.[a-z]{2,8}[:/]|账号|未验证|推测|疑似|暂时|可能|待确认|客户|个人信息|日志原文|会话|\.sqlite|接口地址|个人隐私|不同步|不要记录)/i.test(
    s,
  )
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
      for (const f of files(root).filter((f) =>
        /^(rollout_summaries\/.*|MEMORY|memory_summary|raw_memories|extensions\/ad_hoc\/notes\/.*)\.md$/.test(
          f,
        ),
      )) {
        const file = path.join(root, f),
          s = read(file)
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
          entries.push({ f, block, cwd, sid, updated, stamp: hash(block) })
        }
      }
    }
  // 优先采用有会话来源的摘要，原始合并文本不能绕过会话排除或首次确认。
  entries.sort(
    (a, b) =>
      Number(b.f.startsWith('rollout_')) - Number(a.f.startsWith('rollout_')),
  )
  for (const { f, block, cwd, sid, updated, stamp } of entries) {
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
    const id = hash(ctx.key + sid)
    if (unique.has(id)) {
      report.duplicates++
      continue
    }
    unique.add(id)
    report.eligible++
    const digest = hash(JSON.stringify(lines))
    if (state.seen[id] === digest || state.jobs[id]?.digest === digest) continue
    if (state.jobs[id]) {
      state.jobs[id].lines = lines.slice(0, 18)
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
      lines: lines.slice(0, 18),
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
