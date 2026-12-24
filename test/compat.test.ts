import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
const script = path.resolve('tools/cs.ts')
function lab(t) {
  const root = fs.mkdtempSync('/private/tmp/amk-test-')
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const run = (home, dir, cmd, args, other = {}) =>
    execFileSync(cmd, args, {
      cwd: dir,
      env: {
        HOME: home,
        PATH: process.env.PATH,
        AMK_TEST: 'yes',
        CODEX_THREAD_ID: 'case',
      },
      encoding: 'utf8',
      stdio: 'pipe',
      ...other,
    }).trim()
  const git = (...a) =>
    run(root, root, 'git', [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'core.hooksPath=/dev/null',
      ...a,
    ])
  git('init', '-b', 'main', 'src')
  const push = () => {
    git('-C', 'src', 'add', '.')
    git('-C', 'src', 'commit', '--allow-empty', '-m', 'test: fixture')
    git('-C', 'src', 'push', root + '/data', 'main')
  }
  git('init', '--bare', '-b', 'main', 'data')
  push()
  const device = (name) => {
    const h = root + '/' + name,
      dir = h + '/app',
      local = h + '/Library/Application Support/AgentMemoryKit'
    git('init', '-b', 'main', dir)
    git(
      '-C',
      dir,
      'remote',
      'add',
      'origin',
      'https://example.org/demo/shop.git',
    )
    const raw = (...args) => run(h, dir, process.execPath, [script, ...args])
    const call = (...args) => {
      const s = raw(...args)
      return s ? JSON.parse(s) : null
    }
    call('init', root + '/data')
    return {
      h,
      local,
      dir,
      call,
      run: (args, options = {}) => run(h, dir, process.execPath, args, options),
    }
  }
  const a = device('A')
  return { root, git, push, a }
}
const put = (p, s) => {
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, s)
}
const get = (p) => fs.readFileSync(p, 'utf8')
const json = (p) => JSON.parse(get(p))
import { networkEnv, networkSettings, loopback } from '../tools/network.ts'
const proxy = 'http://127.0.0.1:18999'
const settings = { 'network.mode': 'proxy', 'network.proxy': proxy }
test('设备网络不接受远端、凭据、路径、非法端口或未经授权的作用域', () => {
  for (const p of [
    'https://localhost:65536',
    'http://127.0.0.1:0',
    'http://user@localhost:8080',
    'http://example.org:3128',
    'http://localhost:3128/x',
    'http://localhost:3128?q',
    'socks://localhost:80',
    'http://localhost:8080#x',
  ])
    assert(!loopback(p))
  assert.equal(loopback('https://[::1]:3128/'), 'https://[::1]:3128')
  assert.throws(() => networkSettings({ 'network.mode': 'proxy' }))
  assert.throws(() =>
    networkSettings({ ...settings, 'network.scope': 'wrong' }),
  )
  const source = {
    HTTPS_PROXY: proxy,
    ALL_PROXY: 'other',
    http_proxy: 'other',
    no_proxy: '*',
    KEY: 'fixture',
  }
  assert.deepEqual(networkEnv({}, 'analysis', source), { HTTPS_PROXY: proxy })
  assert.deepEqual(
    networkEnv({ ...settings, 'network.mode': 'direct' }, 'sync', source),
    { KEY: 'fixture' },
  )
  assert.deepEqual(networkEnv(settings, 'sync', source), { KEY: 'fixture' })
  assert.deepEqual(
    networkEnv({ ...settings, 'network.scope': 'sync' }, 'analysis', source),
    {},
  )
  assert.deepEqual(networkEnv(settings, 'analysis', {}), {
    HTTP_PROXY: proxy,
    HTTPS_PROXY: proxy,
  })
})
test('旧任务须独立确认且只接管两项代理，迁移备份、幂等和后台子进程', (t) => {
  const { a, git, root } = lab(t),
    c = a.call
  const file = a.h + '/Library/LaunchAgents/local.agent-memory-kit.plist'
  c('install', '--approve-local', '--mode', 'codex')
  c('pause')
  const original = get(file)
  const changed = original.replace(
    '<key>Label',
    '<key>EnvironmentVariables</key><dict><key>HTTP_PROXY</key><string>' +
      proxy +
      '</string><key>HTTPS_PROXY</key><string>' +
      proxy +
      '</string></dict><key>Label',
  )
  const prefs = a.local + '/settings.json',
    state = a.local + '/state.json',
    before = get(prefs),
    head = git('-C', 'data', 'rev-parse', 'HEAD')
  for (const bad of [
    changed.replace('Background', 'Other'),
    changed.replace(proxy, 'http://name@localhost:18999'),
    changed.replace(proxy, 'http://localhost:18000'),
  ]) {
    put(file, bad)
    assert.throws(() => c('install', 'preview'))
    assert.equal(c('doctor', 'network').network.task, 'conflict')
    assert.equal(get(file), bad)
  }
  put(file, changed)
  const saved = get(state)
  const plan = c('install', 'preview').network
  assert.equal(plan.status, 'migrate')
  assert.equal(c('doctor').network.scheduled.sync, 'proxy')
  assert.equal(get(state), saved)
  const cmd = ['install', '--approve-local', '--mode', 'codex']
  assert.throws(() => c(...cmd))
  assert.throws(() => c(...cmd, '--migrate-network', 'invalid'))
  assert.equal(get(prefs), before)
  assert.equal(get(file), changed)
  c(...cmd, '--migrate-network', plan.confirm)
  assert.equal(get(plan.backup), changed)
  assert.equal(get(file), original)
  c(...cmd)
  assert.equal(c('status').paused, true)
  assert.equal(c('doctor', 'network').network.scheduled.analysis, 'proxy')
  assert.throws(() => c('config', 'set', 'network.mode', 'direct', '--global'))
  assert.throws(() => c('doctor', 'network', '--check'))
  assert.throws(() => c('doctor', 'analysis', '--probe'))
  c('resume', '--writers-ready')
  const log = a.h + '/transport'
  put(
    a.h + '/git',
    '#!/bin/sh\nprintf "%s %s\\n" "$HTTP_PROXY" "$HTTPS_PROXY" >> "$HOME/transport"\nexec /usr/bin/git "$@"\n',
  )
  fs.chmodSync(a.h + '/git', 0o700)
  a.run([script, 'tick', '--scheduled'], {
    env: { AMK_TEST: 'yes', HOME: a.h, PATH: a.h + ':' + process.env.PATH },
  })
  assert(
    get(log)
      .trim()
      .split('\n')
      .every((x) => x === proxy + ' ' + proxy),
  )
  assert.equal(head, git('-C', 'data', 'rev-parse', 'HEAD'))
  assert(!get(file).includes('PROXY'))
  c('config', 'set', 'network.mode', 'direct')
  assert.equal(c('doctor', 'network').network.scheduled.analysis, 'direct')
})
test('Skill 元数据、脚本、许可证和禁用路径按整包识别', async (t) => {
  const { root, a } = lab(t)
  // packages 导入时会加载本机设置，测试只能读自己的合成设备。
  const old = process.env.HOME
  process.env.HOME = a.h
  t.after(() => {
    if (old === undefined) delete process.env.HOME
    else process.env.HOME = old
  })
  const { bundle } = await import('../tools/packages.ts')
  const dir = root + '/local'
  put(dir + '/SKILL.md', '# test')
  put(dir + '/LICENSE.txt', 'test')
  assert.equal(bundle(dir).risk, 'document')
  put(dir + '/.claude-plugin/plugin.json', '{}')
  put(dir + '/.gitignore', 'sample')
  put(dir + '/_meta.json', '{}')
  put(dir + '/example/.gitkeep', '')
  assert.equal(bundle(dir).risk, 'manual')
  const first = bundle(dir).version
  put(dir + '/.git/config', 'private')
  assert.equal(bundle(dir, true).version, first)
  assert.throws(() => bundle(dir))
  for (const n of [
    '.env',
    '.env.test',
    '.ssh',
    'auth.json',
    'id_rsa',
    'client.pem',
    'secret.json',
  ]) {
    put(dir + '/' + n, 'test')
    assert.throws(() => bundle(dir, true))
    fs.unlinkSync(dir + '/' + n)
  }
  fs.symlinkSync(dir + '/SKILL.md', dir + '/README.md')
  assert.throws(() => bundle(dir, true))
})
test('独立目录不接管，空规则不打扰，真实变更不静默应用', (t) => {
  const { root, a, push } = lab(t),
    c = a.call
  const skill = '/skills/example/SKILL.md'
  put(root + '/src' + skill, '# demo')
  put(a.h + '/.agents' + skill, '# demo')
  put(root + '/src/rules/shared.rules', '  # comment\n')
  push()
  c('install', '--approve-local')
  const list = c('status').configTargets
  assert.deepEqual(list.map((x) => x.status).sort(), [
    'ignored',
    'local-identical',
  ])
  assert(!fs.lstatSync(a.h + '/.agents/skills/example').isSymbolicLink())
  put(root + '/src' + skill, '# different')
  put(
    root + '/src/rules/shared.rules',
    'prefix_rule(pattern=["example"], decision="prompt")',
  )
  push()
  c('pull')
  const targets = c('status').configTargets
  assert.deepEqual(targets.map((x) => x.status).sort(), ['conflict', 'review'])
  assert.equal(get(a.h + '/.agents' + skill), '# demo')
})
import { createHash } from 'node:crypto'
test('旧规则备份链接只读核对，变更重审，卸载恢复链接', (t) => {
  const { root, a, push } = lab(t),
    c = a.call
  const text = 'Example\n```text\nRule',
    remote = text + '\n```\n'
  put(root + '/src/AGENTS.md', remote)
  push()
  c('install', '--approve-local')
  const dest = a.h + '/.codex/AGENTS.md',
    original = a.h + '/local/AGENTS.md'
  const hash = (s) => createHash('sha256').update(s).digest('hex')
  const file = a.local + '/install.json',
    meta = json(file),
    backup = a.local + '/backups/fixture'
  fs.mkdirSync(path.dirname(backup), { recursive: true })
  put(original, text)
  fs.symlinkSync(original, backup)
  const snapshot = a.local + '/versions/' + hash(remote) + '/AGENTS.md'
  put(snapshot, remote)
  fs.symlinkSync(snapshot, dest)
  meta.items[dest] = {
    id: 'AGENTS.md',
    backup,
    had: true,
    version: hash(remote),
    after: 'link:' + snapshot + ':' + hash(remote),
  }
  put(file, JSON.stringify(meta))
  const key = c('pull')[0].key
  assert(key)
  const diff = c('diff', key)
  assert.equal(diff.backupStrategy, 'already-shared')
  assert.equal(diff.localBase, '')
  assert.equal(diff.originalBackup, text)
  assert.equal(diff.proposed.split('Example').length, 2)
  put(original, 'Personal')
  assert.throws(() => c('enable', key))
  assert.equal(fs.readlinkSync(dest), snapshot)
  const next = c('pull')[0].key
  assert.notEqual(next, key)
  const plan = c('diff', next)
  assert.equal(plan.localBase, 'Personal')
  c('enable', next)
  assert.equal(get(dest), plan.proposed)
  assert.equal(get(snapshot), remote)
  assert.equal(get(original), 'Personal')
  c('uninstall')
  assert.equal(fs.readlinkSync(dest), original)
  assert.equal(get(original), 'Personal')
})
