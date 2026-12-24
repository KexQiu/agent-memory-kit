import {
  fs,
  path,
  home,
  join,
  mirror,
  read,
  load,
  state,
  check,
  hash,
  slug,
  refresh,
  repo,
  commit,
  identity,
  mapping,
  registry,
  date,
  generic,
  restricted,
} from './base.ts'
import {
  stat,
  bundle,
  emptyRules,
  splitBlock,
  releases,
  manifest,
} from './packages.ts'
import { usable } from './evidence.ts'
import { policy } from './policy.ts'
import { today, isDay } from './freshness.ts'

const names = (p) => (stat(p)?.isDirectory() ? fs.readdirSync(p).sort() : [])
const unsafe = (s) =>
  /[\x00-\x08\x0b-\x1f\x7f]|(?:https?:\/\/|\/Users\/|\/Volumes\/|@|\.env\b|\b(?:token|password|secret|bearer|cookie|credential|api[_-]?key)\b|gh[pousr]_|sk-|BEGIN .*KEY|\b\d{1,3}(?:\.\d{1,3}){3}\b|密钥|密码|仅限本机|不外发|不要共享|本机专用)/i.test(
    s,
  )
function inspect(p) {
  const data = fs.readFileSync(p)
  const text = data.toString('utf8')
  check(
    Buffer.from(text).equals(data) && !unsafe(text),
    '存在敏感信息或非文本，保留本机',
  )
  return text
}
function localCandidates() {
  const list = [],
    issues = [],
    seen = new Set(),
    prefs = policy().effective
  const managed = load('install.json').items || {}
  const add = (file, target, text, source, risk) => {
    const key = hash(JSON.stringify([file, target, text])).slice(0, 24)
    const same =
      target + '\0' + text + '\0' + (target.startsWith('skills/') ? source : '')
    if (seen.has(same)) return
    seen.add(same)
    const version = hash(JSON.stringify([repo, source, text]))
    list.push({ id: key, target, text, file, risk, version })
  }
  function visit(file, target) {
    if (!stat(file)) return
    if (managed[file] && !managed[file].blockHash) return
    try {
      check(fs.realpathSync(file) === file, '跳过非独立路径')
      const src = bundle(file, true)
      if (target === 'AGENTS.md') {
        const { before, after, block } = splitBlock(read(file))
        check(
          managed[file] ? managed[file].blockHash === hash(block) : !block,
          '托管区待核对',
        )
        const local = before + '\n' + after
        for (const raw of local.split(/\r?\n/)) {
          const text = raw.trim()
          if (!text || text.startsWith('#')) continue
          if (restricted(text) || unsafe(text)) {
            issues.push({ target, reason: '已排除敏感片段' })
            continue
          }
          if (
            read(mirror(target))
              .split(/\r?\n/)
              .some((x) => x.trim() === text)
          )
            continue
          add(file, target, text, hash(local), src.risk)
        }
      } else if (target.startsWith('rules/')) {
        if (emptyRules(read(file))) return
        const text = inspect(file).trim()
        check(text.length && text.length <= 32000, '规则过长或为空')
        if (
          !read(mirror(target))
            .split('\n\n')
            .some((x) => x.trim() === text)
        )
          add(file, target, text, src.version, 'manual')
      } else {
        check(stat(path.join(file, 'SKILL.md'))?.isFile(), '缺少 SKILL.md')
        if (src.version !== bundle(mirror(target)).version)
          add(file, target, '', src.version, src.risk)
      }
    } catch (e) {
      issues.push({ target, reason: e.code || e.message })
    }
  }
  if (prefs['discovery.personal'] && !generic()) {
    for (const h of ['.codex', '.codex-api']) {
      const dir = path.join(home, h)
      visit(path.join(dir, 'AGENTS.md'), 'AGENTS.md')
      for (const name of names(path.join(dir, 'rules')))
        if (slug(name) && name.endsWith('.rules') && name !== 'default.rules')
          visit(path.join(dir, 'rules', name), 'rules/shared.rules')
    }
    for (const h of ['.agents', '.codex', '.codex-api']) {
      const dir = path.join(home, h, 'skills')
      for (const name of names(dir))
        if (slug(name) && name !== 'agent-memory-kit')
          visit(path.join(dir, name), 'skills/' + name)
    }
  }
  return { list, issues }
}
// 项目规则只能成为当前登记范围的记忆证据。项目原文件从不进入配置发布器。
export function collect() {
  if (generic()) return
  const { list, issues } = localCandidates()
  const prev = state.localShares || []
  for (const row of prev) {
    if (
      state.advice?.[row.id] &&
      !list.some((v) => v.id === row.id && v.version === row.version)
    )
      delete state.advice[row.id]
  }
  state.removedShares = policy().device['discovery.personal']
    ? prev.filter((x) => !stat(x.file)).map((x) => x.id)
    : []
  state.localShares = list
  state.discoveryIssues = issues
  const s = load('settings.json'),
    reg = registry(),
    jobs = {}
  if (policy().effective['discovery.project'])
    for (const key of s.templates || []) {
      const root = state.sources[key]?.base
      if (!root || !reg[key]?.active) continue
      for (const prefix of Object.keys(reg[key].paths)) {
        const dir = path.join(root, prefix),
          p = path.join(dir, 'AGENTS.md')
        if (!stat(p)?.isFile() || fs.realpathSync(p) !== p) continue
        const ctx = mapping(identity(dir), reg)
        if (!ctx || ctx.key !== key || ctx.prefix !== prefix) continue
        const lines = read(p)
          .split(/\r?\n/)
          .map((x) => x.replace(/^[-* ]+/, '').trim())
          .filter((x) => usable(x) && !unsafe(x))
          .map((x) => '项目约定：' + x)
          .filter(usable)
        const sid = 'project-' + hash(JSON.stringify(ctx))
        if (lines.length)
          jobs[sid] = {
            ctx,
            sid,
            lines,
            digest: hash(JSON.stringify(lines)),
            kind: 'project',
            sourceFile: p,
            sourceBlock: hash(read(p)),
          }
      }
    }
  for (const id of Object.keys(state.jobs))
    if (state.jobs[id].kind === 'project') delete state.jobs[id]
  Object.assign(state.jobs, jobs)
}
export function shareRows() {
  if (generic() || !policy().device['discovery.personal']) return []
  return (state.localShares || []).map((x) => {
    const d = state.shareDecisions?.[x.id]
    const status =
      d?.version === x.version && (!d.until || d.until > today())
        ? d.status
        : 'new'
    return { ...x, status }
  })
}
function plan(x) {
  const { target, file, text } = x
  const doc = releases(true),
    before = bundle(mirror(target)),
    paths = new Map(),
    modes = new Map()
  check(
    !before.version ||
      stat(mirror(target)).isDirectory() === target.startsWith('skills/'),
    '远端类型冲突',
  )
  let version, items
  if (target.startsWith('skills/')) {
    const src = bundle(file, true)
    check(
      before.items.every((y) => src.items.some((z) => y.name === z.name)),
      '删除文件需要独立人工复核，不能发布残缺包',
    )
    items = src.items
    for (const row of items) {
      const f = target + '/' + row.name
      const content = inspect(path.join(file, row.name))
      check(hash(content) === row.hash, '预览时源文件发生变化')
      paths.set(f, content)
      modes.set(f, row.executable)
    }
    version = src.version
  } else {
    const old = read(mirror(target))
    const next =
      old + (old ? (old.endsWith('\n') ? '\n' : '\n\n') : '') + text + '\n'
    check(!next.includes('<!-- agent-memory-kit:'), '不允许托管标记')
    paths.set(target, next)
    items = [{ name: '', executable: false, hash: hash(next) }]
    version = hash(JSON.stringify(['file', items]))
  }
  const unlisted = !!before.version && doc.entries[target] !== before.version
  const display = {
    id: x.id,
    repo,
    target,
    source: file,
    before: before.items,
    items,
    unlisted,
    risk: x.risk,
    ...(target.startsWith('skills/')
      ? { reviewFiles: true }
      : { previous: read(mirror(target)), next: paths.get(target) }),
  }
  // 只核准所选条目的最终版本。不能替未审核的手改补登清单。
  const confirm = hash(
    JSON.stringify([
      display,
      x.version,
      doc.entries[target],
      load('settings.json').vaultId,
    ]),
  )
  doc.entries[target] = version
  paths.set(manifest, JSON.stringify(doc, null, 2) + '\n')
  return { display, confirm, paths, modes, version }
}
export function share(args) {
  check(!generic(), '通用模式不扫描配置')
  const [action, id, flag, value] = args
  if (!action || action === 'show') {
    const rows = shareRows()
    const items = rows.filter((x) => x.status === 'new')
    return {
      total: rows.length,
      pending: items.length,
      removed: state.removedShares || [],
      issues: state.discoveryIssues || [],
      ...(action
        ? {
            items: (id === 'all' ? rows : items).map((x) => ({
              ...x,
              advice: state.advice?.[x.id]?.value,
            })),
          }
        : {}),
    }
  }
  if (action === 'scan') {
    collect()
    return share([])
  }
  if (action === 'send') refresh()
  const x = localCandidates().list.find((v) => v.id === id)
  check(x, '来源已变化、已覆盖或无授权，重新扫描')
  const decide = (status, until = undefined) =>
    ((state.shareDecisions ??= {})[id] = {
      status,
      until,
      version: x.version,
      at: date(),
    })
  if (action === 'skip' || action === 'reopen')
    return decide(action === 'skip' ? 'skipped' : 'new')
  if (action === 'defer') {
    check(isDay(flag) && flag > today(), '请指定未来 UTC 日期')
    return decide('deferred', flag)
  }
  check(
    action === 'preview' || action === 'send',
    'share scan|show [all]|skip|defer|reopen|preview|send',
  )
  const p = plan(x)
  if (action === 'preview') return { ...p.display, confirm: p.confirm }
  check(
    flag === '--confirm' && value === p.confirm,
    '目标或来源已改变，请重新预览',
  )
  check(
    !p.display.unlisted || args[4] === '--review-full',
    '需另行审核完整远端差异并指定 --review-full',
  )
  check(
    x.risk !== 'manual' || args.includes('--review-files'),
    '脚本或命令规则需要逐文件核对 --review-files',
  )
  commit(p.paths, 'chore(config): publish reviewed configuration', p.modes)
  check(
    bundle(mirror(x.target)).version === p.version &&
      releases(true).entries[x.target] === p.version,
    '版本回读未确认',
  )
  decide('published')
  collect()
  return { published: x.target, version: p.version }
}
