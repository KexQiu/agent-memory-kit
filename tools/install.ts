import {
  fs,
  path,
  home,
  join,
  read,
  write,
  check,
  load,
  save,
  run,
  files,
  hash,
  slug,
  mirror,
  test,
  date,
} from './base.ts'
import { policy } from './policy.ts'
const label = 'local.agent-memory-kit',
  agent = path.join(home, 'Library/LaunchAgents', label + '.plist')
const bin = path.join(home, '.local/bin/agent-memory-kit')
const runtime = path.resolve(import.meta.dirname, '..')
const meta = load('install.json', { items: {}, started: date() })
function digest(p: string) {
  if (!fs.existsSync(p)) return ''
  if (fs.statSync(p).isFile()) return hash(read(p))
  const listing = files(fs.realpathSync(p))
    .filter((x) => !x.includes('__pycache__') && !x.endsWith('.DS_Store'))
    .sort()
  return hash(
    JSON.stringify(
      listing.map((n) => [n, hash(fs.readFileSync(path.join(p, n)))]),
    ),
  )
}
const stat = (f: string) => fs.lstatSync(f, { throwIfNoEntry: false })
function fingerprint(f: string) {
  return stat(f)?.isSymbolicLink()
    ? 'link:' + fs.readlinkSync(f) + ':' + digest(f)
    : digest(f)
}
// 只替换本工具托管的入口。初装逐项备份；再次更新或回退发现本机修改时停止覆盖。
function activate(
  dest: string,
  source: string,
  id: string,
  force = false,
  link = true,
) {
  const prev = meta.items[dest],
    current = fingerprint(dest)
  if (prev && current !== prev.after) {
    console.log('保留本机修改', id)
    return
  }
  const version = digest(source)
  if (prev?.version === version) return
  if (!prev && stat(dest) && !force && current && digest(dest) !== version) {
    console.log('本机已有不同内容', id)
    return
  }
  const backup = prev?.backup || join('backups', hash(dest + meta.started))
  fs.mkdirSync(path.dirname(backup), { recursive: true })
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  const tmp = dest + '.cs-new-' + Date.now()
  if (link) fs.symlinkSync(source, tmp)
  else fs.copyFileSync(source, tmp)
  check(!stat(backup) || prev, '备份已存在，停止操作')
  const had = prev?.had ?? !!stat(dest)
  if (!prev && had) fs.renameSync(dest, backup)
  try {
    fs.renameSync(tmp, dest)
  } catch (e) {
    if (!prev && had) fs.renameSync(backup, dest)
    throw e
  }
  meta.items[dest] = { id, backup, had, version, after: fingerprint(dest) }
  save('install.json', meta)
}
const homes = () =>
  ['.codex', '.codex-api']
    .map((n) => path.join(home, n))
    .filter((p) => fs.existsSync(p))
export function config(approved = '') {
  const sharing = policy().effective
  const pending = []
  const targets = [
    ['AGENTS.md', ...homes().map((h) => path.join(h, 'AGENTS.md'))],
    [
      'rules/shared.rules',
      ...homes().map((h) => path.join(h, 'rules/shared.rules')),
    ],
  ]
  if (fs.existsSync(mirror('skills')))
    for (const name of fs.readdirSync(mirror('skills'))) {
      if (!slug(name) || !fs.existsSync(mirror('skills/' + name + '/SKILL.md')))
        continue
      const dest = path.join(home, '.agents/skills', name)
      const alt = path.join(home, '.codex/skills', name)
      targets.push([
        'skills/' + name,
        fs.existsSync(alt) &&
        (!stat(dest) ||
          (fs.existsSync(dest) &&
            stat(dest)?.isSymbolicLink() &&
            fs.realpathSync(dest) === fs.realpathSync(alt)))
          ? alt
          : dest,
      ])
    }
  for (const [id, ...list] of targets) {
    if (
      !sharing[
        id === 'AGENTS.md'
          ? 'sharing.agents'
          : id.startsWith('rules/')
            ? 'sharing.rules'
            : 'sharing.skills'
      ]
    )
      continue
    const src = mirror(id),
      version = digest(src)
    if (!version) continue
    // 开源版默认逐版本审核，纯文档同样可能影响 Agent 的行为。
    if (id === 'skills/agent-memory-kit') continue
    if (
      id.startsWith('skills/')
        ? !fs.statSync(src).isDirectory()
        : !fs.statSync(src).isFile()
    )
      continue
    const key = id + '@' + version.slice(0, 12)
    const snapshot = join('versions', version, id)
    if (!fs.existsSync(snapshot)) {
      fs.mkdirSync(path.dirname(snapshot), { recursive: true })
      fs.cpSync(src, snapshot, { recursive: true })
    }
    check(digest(snapshot) === version, '快照损坏')
    for (const dest of list) {
      if (
        id === 'AGENTS.md' &&
        stat(dest)?.isSymbolicLink() &&
        path.resolve(path.dirname(dest), fs.readlinkSync(dest)) ===
          path.join(home, '.codex/AGENTS.md')
      )
        continue
      const same = meta.items[dest]?.version === version
      const explicit = approved === key
      if (!same && !explicit) {
        pending.push({ key, dest, snapshot })
        continue
      }
      if (
        id === 'AGENTS.md' &&
        stat(path.join(path.dirname(dest), 'AGENTS.override.md'))
      )
        console.log('注意：存在全局 override', dest)
      activate(dest, snapshot, id, explicit)
    }
  }
  save('config-review.json', pending)
  return pending
}
function xml(s: string) {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}
const commandForHook = () => "'" + bin.replaceAll("'", "'\\''") + "' hook"
const events = ['SessionStart', 'UserPromptSubmit', 'Stop']
// 只能检查本机声明，不推断 Codex 已信任或运行 Hook。
export function hookStatus() {
  const dirs = homes()
  return {
    declared:
      dirs.includes(path.join(home, '.codex')) &&
      dirs.every((dir) => {
        try {
          const hook = JSON.parse(read(path.join(dir, 'hooks.json'))).hooks
          return events.every((ev) =>
            hook[ev]?.some((x) =>
              x.hooks?.some(
                (y) => y.type === 'command' && y.command === commandForHook(),
              ),
            ),
          )
        } catch {
          return false
        }
      }),
    trust: 'unverified',
  }
}
export function install() {
  check(test || process.platform === 'darwin', '自动安装仅支持 macOS')
  const skill = path.join(runtime, 'skills/agent-memory-kit/SKILL.md')
  check(fs.existsSync(skill), '请从发行版源码运行 install')
  const bundled = join('bundled', digest(skill), 'agent-memory-kit')
  write(path.join(bundled, 'SKILL.md'), read(skill))
  const dest = path.join(home, '.agents/skills/agent-memory-kit')
  activate(dest, bundled, 'agent-memory-kit')
  check(digest(dest) === digest(bundled), '已有同名 Skill，保留本机版本')
  const script = join('entry', 'agent-memory-kit')
  const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'"
  const source = path.join(runtime, 'tools'),
    version = digest(source)
  const copy = join('runtime', version)
  if (!fs.existsSync(copy)) {
    fs.mkdirSync(path.dirname(copy), { recursive: true })
    fs.cpSync(source, copy, { recursive: true })
  }
  check(digest(copy) === version, '已安装脚本被修改')
  const text =
    '#!/bin/sh\nexport PATH=' +
    quote(
      path.dirname(process.execPath) +
        ':/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin',
    ) +
    '\nexec ' +
    quote(process.execPath) +
    ' ' +
    quote(path.join(copy, 'cs.ts')) +
    ' "$@"\n'
  write(script, text)
  fs.chmodSync(script, 0o700)
  activate(bin, script, 'cli', false, false)
  check(read(bin) === text, '命令入口冲突')
  // 还未启动过 Codex 的新用户也要有默认入口。可选的第二主目录只在已存在时合并。
  fs.mkdirSync(path.join(home, '.codex'), { recursive: true, mode: 0o700 })
  const command = commandForHook()
  for (const h of homes()) {
    const file = path.join(h, 'hooks.json')
    const raw = JSON.parse(read(file) || '{}')
    raw.hooks ??= {}
    for (const ev of events) {
      const rules = (raw.hooks[ev] ??= [])
      if (!rules.some((x) => x.hooks?.some((y) => y.command === command)))
        rules.push({ hooks: [{ type: 'command', command, timeout: 6 }] })
    }
    const out = join('entry', hash(h) + '-hooks.json')
    write(out, JSON.stringify(raw, null, 2) + '\n')
    activate(file, out, 'hooks', true, false)
  }
  check(
    hookStatus().declared,
    'Hook 声明不完整，已保留本机修改，请检查 hooks.json',
  )
  // launchd 每分钟只做本地到期检查，远端和本机更新间隔均不需要在任务内部卸载自身。
  const plist = join('entry', label + '.plist')
  write(
    plist,
    '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>Label</key><string>' +
      label +
      '</string><key>ProgramArguments</key><array><string>' +
      xml(bin) +
      '</string><string>tick</string><string>--scheduled</string></array><key>RunAtLoad</key><true/><key>StartInterval</key><integer>60</integer><key>ProcessType</key><string>Background</string></dict></plist>\n',
  )
  if (!test) run('plutil', ['-lint', plist])
  const changed = read(agent) !== read(plist)
  activate(agent, plist, 'launchd', false, false)
  check(read(agent) === read(plist), 'LaunchAgent 冲突')
  if (!test) {
    const domain = 'gui/' + process.getuid()
    try {
      run('launchctl', ['print', domain + '/' + label])
      if (!changed) return
    } catch {
      run('launchctl', ['bootstrap', domain, agent])
      return
    }
    run('launchctl', ['bootout', domain + '/' + label])
    run('launchctl', ['bootstrap', domain, agent])
  }
}
export function uninstall() {
  if (!test && meta.items[agent]) {
    const name = 'gui/' + process.getuid() + '/' + label
    let loaded = true
    try {
      run('launchctl', ['print', name])
    } catch {
      loaded = false
    }
    if (loaded) run('launchctl', ['bootout', name])
  }
  for (const [dest, item] of Object.entries(meta.items).reverse() as any) {
    if (fingerprint(dest) !== item.after) {
      console.log('保留本机修改', dest)
      continue
    }
    check(!item.had || stat(item.backup), '原始备份缺失')
    fs.unlinkSync(dest)
    if (item.had) fs.renameSync(item.backup, dest)
    delete meta.items[dest]
    save('install.json', meta)
  }
}
