import {
  fs,
  generic,
  randomUUID,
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
import {
  bundle,
  start,
  end,
  splitBlock,
  validRemote,
  emptyRules,
  releases,
} from './packages.ts'
import { legacyBase, restoreTask } from './legacy.ts'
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
    console.error('保留本机修改', id)
    return
  }
  const version = digest(source)
  if (prev?.version === version && (!link || fs.readlinkSync(dest) === source))
    return
  if (
    !prev &&
    stat(dest) &&
    !force &&
    (stat(dest)?.isSymbolicLink() || digest(dest) !== version)
  ) {
    console.error('本机已有不同内容', id)
    return
  }
  const backup = prev?.backup || join('backups', hash(dest + meta.started))
  fs.mkdirSync(path.dirname(backup), { recursive: true })
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  const tmp = dest + '.cs-new-' + randomUUID()
  if (link) fs.symlinkSync(source, tmp)
  else fs.copyFileSync(source, tmp)
  check(!stat(backup) || prev, '备份已存在，停止操作')
  const had = prev?.had ?? !!stat(dest)
  check(fingerprint(dest) === current, '目标发生变化')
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
// 旧链接只有在安装记录、快照和备份都可核对时才能转换，绝不沿链接回写。
function localRules(dest, prev) {
  if (prev && !prev.blockHash) {
    check(
      prev.id === 'AGENTS.md' &&
        stat(dest)?.isSymbolicLink() &&
        fingerprint(dest) === prev.after &&
        fs.realpathSync(dest).startsWith(join('versions') + '/'),
      '旧链接无法核对',
    )
    return legacyBase(prev, read(dest), dest)
  }
  check(!stat(dest) || stat(dest).isFile(), '入口为外部链接')
  const text = read(dest)
  check(
    !stat(dest) || Buffer.from(text).equals(fs.readFileSync(dest)),
    '本机规则编码异常，保留原件',
  )
  return { text, strategy: 'current' }
}
function replaceRules(dest, text, expected, mode) {
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  const tmp = dest + '.amk-' + randomUUID()
  try {
    fs.writeFileSync(tmp, text, { flag: 'wx', mode: 0o600 })
    fs.chmodSync(tmp, mode & 0o777)
    check(fingerprint(dest) === expected, '本机文件并发变化')
    fs.renameSync(tmp, dest)
    check(read(dest) === text, '托管区写入核验失败')
  } finally {
    if (stat(tmp)) fs.unlinkSync(tmp)
  }
}
function rulesPlan(dest, prev, remote) {
  const local = localRules(dest, prev)
  // 共享正文已变时保留原始个人规则，让用户在差异里决定如何合并。
  if (
    local.strategy === 'already-shared' &&
    remote.trimEnd() !== read(dest).trimEnd()
  ) {
    local.text = local.original
    local.strategy = 'preserve'
  }
  const text = local.text
  const { before, block, after } = splitBlock(text)
  check(
    prev?.blockHash ? hash(block) === prev.blockHash : !block,
    '未知或已修改的托管区',
  )
  check(
    remote.trim() && !remote.includes(start) && !remote.includes(end),
    '共享内容包含保留标记或为空',
  )
  const fragment = start + '\n' + remote.trimEnd() + '\n' + end
  const separator = !block && before && !before.endsWith('\n') ? '\n' : ''
  return {
    ...local,
    fragment,
    separator,
    result: before + separator + fragment + after,
  }
}
// 旧入口仍指向共享快照。预览必须和真正替换时共用合成逻辑，才能核对个人规则是否恢复。
export function previewRules(item) {
  const { dest, snapshot, version } = item
  check(bundle(snapshot).version === version, '快照已变化，请重新拉取')
  const prev = meta.items[dest]
  const plan = rulesPlan(dest, prev, read(snapshot))
  return {
    restoringBackup: !!(prev && !prev.blockHash && prev.had),
    backupStrategy: plan.strategy,
    backupLinked: !!plan.linked,
    originalBackup: plan.original,
    localBase: plan.text,
    proposed: plan.result,
  }
}
function manage(dest, prev, plan, version, expected) {
  const backup = prev?.backup || join('backups', hash(dest + meta.started))
  const had = prev?.had ?? !!stat(dest)
  // 链接权限不是目标文件权限，转换只生成本人可读写的文件。
  const mode = prev && !prev.blockHash ? 0o600 : (stat(dest)?.mode ?? 0o600)
  if (plan.identity)
    check(
      legacyBase(prev, read(dest), dest).identity === plan.identity,
      '原始备份发生变化',
    )
  if (!prev && had) {
    check(!stat(backup) || read(backup) === plan.text, '已有备份内容不同')
    if (!stat(backup)) write(backup, plan.text)
  }
  replaceRules(dest, plan.result, expected, mode)
  meta.items[dest] = {
    id: 'AGENTS.md',
    version,
    had,
    backup,
    legacy:
      prev?.legacy ||
      (plan.identity
        ? {
            identity: plan.identity,
            baseHash: hash(plan.text),
            strategy: plan.strategy,
          }
        : undefined),
    blockHash: hash(plan.fragment),
    separator: prev?.separator ?? plan.separator,
    risk: 'document',
    after: fingerprint(dest),
  }
  save('install.json', meta)
}
function removeBlock(dest, item) {
  check(stat(dest)?.isFile(), '保留本机链接')
  const original = fingerprint(dest)
  const { before, block, after } = splitBlock(read(dest))
  check(block && hash(block) === item.blockHash, '保留本机修改')
  let text = before + after
  // 转换前是链接时，卸载只在本机区和原备份均未变的情况下恢复旧入口。
  if (
    item.legacy &&
    item.had &&
    !after &&
    before.endsWith(item.separator || '')
  ) {
    const base = item.separator
      ? before.slice(0, -item.separator.length)
      : before
    if (hash(base) === item.legacy.baseHash) {
      check(
        legacyBase(item, '', dest).identity === item.legacy.identity &&
          fingerprint(dest) === original,
        '旧备份或入口已变化',
      )
      fs.renameSync(item.backup, dest)
      return
    }
  }
  if (
    !item.legacy &&
    item.separator &&
    before === read(item.backup) + item.separator &&
    !after
  )
    text = read(item.backup)
  if (!item.had && !text) {
    check(fingerprint(dest) === original, '并发修改')
    fs.unlinkSync(dest)
  } else replaceRules(dest, text, original, stat(dest).mode)
}
// 预览复用安装判断，但不创建快照、不修订本机台账、不默认批准任何目标。
export function config(approved = '', preview = false) {
  if (generic()) return []
  const records = []
  const record = (id, dest, status, reason = '') =>
    records.push({ id, dest, status, reason })
  const sharing = policy().effective,
    manifest = releases().entries,
    pending = []
  const targets = [
    ['AGENTS.md', ...homes().map((h) => path.join(h, 'AGENTS.md'))],
    [
      'rules/shared.rules',
      ...homes().map((h) => path.join(h, 'rules/shared.rules')),
    ],
  ]
  if (stat(mirror('skills'))?.isDirectory())
    for (const name of fs.readdirSync(mirror('skills'))) {
      if (!slug(name) || name === 'agent-memory-kit') continue
      const alt = path.join(home, '.codex/skills', name),
        dest = path.join(home, '.agents/skills', name)
      const id = 'skills/' + name
      // 旧安装记录优先。不同入口是否为别名在目标检查中再次验证。
      const registered = [alt, dest].filter((p) => meta.items[p]?.id === id)
      const directAlias =
        stat(dest)?.isSymbolicLink() &&
        path.resolve(path.dirname(dest), fs.readlinkSync(dest)) === alt
      targets.push([
        id,
        registered[0] ||
          (stat(alt) && (!stat(dest) || directAlias) ? alt : dest),
      ])
    }
  const seen = new Set()
  for (const [id, ...list] of targets) {
    if (
      !sharing[
        id === 'AGENTS.md'
          ? 'sharing.agents'
          : id.startsWith('rules/')
            ? 'sharing.rules'
            : 'sharing.skills'
      ] ||
      !validRemote(id)
    )
      continue
    for (const dest of list) {
      if (
        id === 'AGENTS.md' &&
        dest !== path.join(home, '.codex/AGENTS.md') &&
        stat(dest)?.isSymbolicLink() &&
        path.resolve(path.dirname(dest), fs.readlinkSync(dest)) ===
          path.join(home, '.codex/AGENTS.md')
      )
        continue
      seen.add(dest)
      try {
        const src = mirror(id)
        if (id === 'rules/shared.rules' && emptyRules(read(src))) {
          check(!meta.items[dest], '远端已清空已启用规则，保留本机版本')
          record(id, dest, 'ignored', '空规则模板，保留现有文件')
          continue
        }
        const { version, risk, items } = bundle(src)
        let parent = path.dirname(dest)
        while (!stat(parent)) parent = path.dirname(parent)
        check(
          fs.realpathSync(parent) === parent,
          '目标父目录为链接，需手工核实',
        )
        const snapshot = join('versions', version, id)
        if (!preview && !stat(snapshot)) {
          fs.mkdirSync(path.dirname(snapshot), { recursive: true })
          fs.cpSync(src, snapshot, { recursive: true })
        }
        if (!preview || stat(snapshot))
          check(bundle(snapshot).version === version, '快照损坏')
        const prev = meta.items[dest],
          current = fingerprint(dest),
          isRules = id === 'AGENTS.md'
        check(!isRules || risk === 'document', 'AGENTS.md 有执行权限')
        const plan = isRules
          ? rulesPlan(dest, prev, read(preview ? src : snapshot))
          : null
        if (!isRules) {
          const independent =
            stat(dest) &&
            !prev &&
            stat(dest).isDirectory() &&
            bundle(dest).version === version
          check(!stat(dest) || prev || independent, '同名本机配置，保留原件')
          if (id.startsWith('skills/'))
            for (const h of ['.agents', '.codex', '.codex-api']) {
              const other = path.join(home, h, id)
              if (other !== dest && stat(other))
                check(
                  fs.existsSync(dest) &&
                    fs.existsSync(other) &&
                    fs.realpathSync(other) === fs.realpathSync(dest) &&
                    (path.join(
                      fs.realpathSync(path.dirname(other)),
                      path.basename(dest),
                    ) === dest ||
                      (stat(other).isSymbolicLink() &&
                        path.resolve(
                          path.dirname(other),
                          fs.readlinkSync(other),
                        ) === dest)),
                  '其他目录存在同名配置',
                )
            }
          if (independent) {
            record(
              id,
              dest,
              'local-identical',
              '同内容的独立本机目录，保留所有权，不自动接管',
            )
            continue
          }
          if (prev)
            check(
              current === prev.after &&
                (!prev.bundle ||
                  bundle(fs.realpathSync(dest)).version === prev.bundle),
              '本机内容或权限已变化',
            )
        }
        // 旧摘要不含执行权限。旧入口、登记、实际文件和权限都一致才升级本机指纹。
        // 不补签发布清单，不替换文件，不为新的脚本版本授权。
        if (
          id.startsWith('skills/') &&
          prev?.id === id &&
          !prev.bundle &&
          stat(dest)?.isSymbolicLink() &&
          fs.realpathSync(dest) === join('versions', prev.version, id) &&
          digest(dest) === prev.version &&
          bundle(fs.realpathSync(dest)).version === version
        ) {
          if (!preview) {
            Object.assign(prev, { version, risk, bundle: version })
            save('install.json', meta)
          }
          record(
            id,
            dest,
            'identical',
            '旧安装内容和权限一致，仅更新本机版本记录',
          )
          continue
        }
        if (
          prev?.version === version &&
          (prev.risk === risk || prev.bundle === version)
        ) {
          record(id, dest, 'active')
          continue
        }
        // 确认绑定单个本机落点和当前内容。其他主目录不能借用同一份确认。
        const key =
          id +
          '@' +
          hash(
            JSON.stringify([
              version,
              dest,
              current,
              risk,
              plan?.text,
              plan?.identity,
              manifest[id],
            ]),
          )
        const matched = manifest[id] === version
        const automatic =
          matched &&
          prev?.risk === 'document' &&
          risk === 'document' &&
          (!isRules || prev?.blockHash)
        if (preview && automatic) {
          record(id, dest, 'auto-update', '已确认文档且清单一致')
          continue
        }
        if (approved !== key && !automatic) {
          pending.push({
            key,
            id,
            dest,
            snapshot,
            version,
            risk,
            items,
            matched,
            override:
              isRules &&
              !!stat(path.join(path.dirname(dest), 'AGENTS.override.md')),
            reason:
              isRules && prev && !prev.blockHash
                ? '旧规则需预览转换'
                : !prev
                  ? '首次启用'
                  : !matched
                    ? '未登记版本'
                    : '需逐版确认',
          })
          continue
        }
        if (isRules) manage(dest, prev, plan, version, current)
        else {
          activate(dest, snapshot, id, true)
          check(
            bundle(fs.realpathSync(dest)).version === version,
            '目标内容不匹配',
          )
          Object.assign(meta.items[dest], { version, risk, bundle: version })
          save('install.json', meta)
        }
        record(id, dest, 'active')
      } catch (e) {
        pending.push({ id, dest, conflict: true, reason: e.message })
      }
    }
  }
  for (const [dest, item] of Object.entries(meta.items) as any) {
    if (
      (item.id === 'AGENTS.md' || /^(skills|rules)\//.test(item.id)) &&
      !seen.has(dest) &&
      !validRemote(item.id)
    )
      pending.push({
        id: item.id,
        dest,
        conflict: true,
        reason: '远端删除或缺件，保留本机版本',
      })
  }
  for (const item of pending)
    record(
      item.id,
      item.dest,
      item.conflict ? 'conflict' : 'review',
      item.reason,
    )
  if (preview) return records
  save('config-targets.json', records)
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
  if (generic() || !meta.items[bin])
    return { declared: false, trust: 'not-applicable' }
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
export function install(migration?: any) {
  check(test || process.platform === 'darwin', '自动安装仅支持 macOS')
  // 安装前先核对全部公共入口，防止更新一半才发现另一入口属于用户。
  for (const dest of [
    bin,
    bin + '-mcp',
    agent,
    ...(generic() ? [] : [path.join(home, '.agents/skills/agent-memory-kit')]),
  ]) {
    const prev = meta.items[dest]
    check(
      dest === agent && migration
        ? hash(fs.readFileSync(agent)) ===
            path.basename(migration.backup).slice(8, -6)
        : prev
          ? fingerprint(dest) === prev.after
          : !stat(dest),
      '保留本机入口，无法覆盖 ' + path.basename(dest),
    )
  }
  if (!generic()) {
    const skill = path.join(runtime, 'skills/agent-memory-kit/SKILL.md')
    check(fs.existsSync(skill), '请从发行版源码运行 install')
    const bundled = join('bundled', digest(skill), 'agent-memory-kit')
    const bundledSkill = path.join(bundled, 'SKILL.md')
    if (stat(bundledSkill))
      check(
        stat(bundledSkill).isFile() && digest(bundledSkill) === digest(skill),
        '已安装 Skill 被修改',
      )
    else write(bundledSkill, read(skill))
    const dest = path.join(home, '.agents/skills/agent-memory-kit')
    activate(dest, bundled, 'agent-memory-kit')
    check(digest(dest) === digest(bundled), '已有同名 Skill，保留本机版本')
  }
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
  const mcp = bin + '-mcp',
    launcher = script + '-mcp'
  const entry = text.replace(
    quote(path.join(copy, 'cs.ts')),
    quote(path.join(copy, 'mcp.ts')),
  )
  write(launcher, entry)
  fs.chmodSync(launcher, 0o700)
  activate(mcp, launcher, 'mcp', false, false)
  check(read(mcp) === entry, 'MCP 入口冲突')
  if (!generic()) {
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
  }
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
  if (migration) restoreTask(migration, plist)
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
    if (generic() && !['cli', 'mcp', 'launchd'].includes(item.id)) continue
    if (item.blockHash) {
      try {
        removeBlock(dest, item)
        delete meta.items[dest]
        save('install.json', meta)
      } catch {
        console.error('保留本机修改', dest)
      }
      continue
    }
    if (
      fingerprint(dest) !== item.after ||
      (item.bundle && bundle(fs.realpathSync(dest)).version !== item.bundle)
    ) {
      console.error('保留本机修改', dest)
      continue
    }
    check(!item.had || stat(item.backup), '原始备份缺失')
    fs.unlinkSync(dest)
    if (item.had) fs.renameSync(item.backup, dest)
    delete meta.items[dest]
    save('install.json', meta)
  }
}
