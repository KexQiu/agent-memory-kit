import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
const root = fs.mkdtempSync('/private/tmp/amk-test-'),
  remote = root + '/remote.git'
const run = (cmd, ...args) =>
  execFileSync(cmd, args, { cwd: root, encoding: 'utf8' })
const git = (...args) =>
  run(
    'git',
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@localhost',
    '-c',
    'core.hooksPath=/dev/null',
    ...args,
  )
const script = path.resolve('tools/cs.ts')
function device(name) {
  const h = root + '/' + name
  for (const d of ['.codex', '.codex-api', 'app', 'server', 'other'])
    fs.mkdirSync(h + '/' + d, { recursive: true })
  for (const dir of ['app', 'server', 'other']) {
    const p = h + '/' + dir
    git('init', '-qb', 'main', p)
    git(
      '-C',
      p,
      'remote',
      'add',
      'origin',
      'https://example.com/' +
        (dir === 'other' ? 'other/app' : 'team/' + dir) +
        '.git',
    )
  }
  const call = (dir, ...args) =>
    execFileSync(process.execPath, [script, ...args], {
      cwd: h + '/' + dir,
      encoding: 'utf8',
      env: { HOME: h, PATH: process.env.PATH, AMK_TEST: 'yes' },
      stdio: 'pipe',
    })
  call('app', 'init', remote)
  const cmd = (...args) => call('app', ...args)
  const list = (dir = 'app') => JSON.parse(call(dir, 'list'))
  return { h, cmd, call, list }
}
test('双副本接入、范围检索、迁移、撤销、分级安装与恢复', () => {
  git('init', '--bare', '-qb', 'main', remote)
  git('init', '-qb', 'main', root + '/src')
  fs.writeFileSync(root + '/src/AGENTS.md', 'Test rules')
  fs.mkdirSync(root + '/src/rules')
  fs.writeFileSync(root + '/src/rules/shared.rules', '# test')
  git('-C', 'src', 'add', '.')
  git('-C', 'src', 'commit', '-qm', 'test(config): seed')
  git('-C', 'src', 'push', '-q', remote, 'main')
  const A = device('A'),
    B = device('B')
  const before = JSON.parse(A.cmd('discover')).current
  git(
    '-C',
    A.h + '/app',
    'remote',
    'set-url',
    'origin',
    'https://demo:fixture@example.com/team/app.git?access=fixture#private',
  )
  const sanitized = A.cmd('discover')
  assert(!/fixture|demo:|#private/.test(sanitized))
  assert.equal(JSON.parse(sanitized).current.remote, 'example.com/team/app')
  assert.equal(JSON.parse(sanitized).current.key, before.key)
  A.cmd('approve', 'team')
  A.call('server', 'approve', 'team')
  B.cmd('pull')
  assert.throws(() => A.call('other', 'add', 'repo', 'unrecognized'))
  assert.throws(() => A.cmd('add', 'repo', 'password=hello'))
  const drop = JSON.parse(A.cmd('add', 'repo', 'Discard this local draft'))
  assert.equal(JSON.parse(A.cmd('pending'))[0].id, drop)
  const lock = A.h + '/Library/Application Support/AgentMemoryKit/lock'
  fs.mkdirSync(lock)
  fs.writeFileSync(lock + '/pid', String(process.pid))
  assert.throws(() => A.cmd('cancel', drop), /同步正在运行/)
  fs.rmSync(lock, { recursive: true })
  assert.equal(JSON.parse(A.cmd('forget', drop)).cancelled, true)
  A.cmd('sync')
  assert(
    !git('--git-dir', remote, 'log', '-p', '--all').includes(
      'Discard this local draft',
    ),
  )
  A.cmd('add', 'repo', 'UI specific')
  A.cmd('add', 'business', 'common rule')
  B.cmd('add', 'global', '中文')
  confirmAll(B.cmd)
  confirmAll(A.cmd)
  B.cmd('pull')
  assert.equal(B.list().length, 3)
  assert.equal(B.list('server').length, 2)
  assert.equal(B.list('other').length, 1)
  const id = B.list().find((m) => m.text === 'UI specific').id
  B.cmd('edit', id, 'Withdraw update')
  B.cmd('pause')
  B.cmd('cancel', id)
  B.cmd('resume')
  confirmAll(B.cmd)
  assert.equal(B.list().find((x) => x.id === id).text, 'UI specific')
  B.cmd('edit', id, 'outdated')
  A.cmd('edit', id, 'manual')
  confirmAll(A.cmd)
  confirmAll(B.cmd)
  assert.equal(B.list().find((x) => x.id === id).text, 'manual')
  assert.equal(JSON.parse(B.cmd('status')).review, 1)
  A.cmd('move', id, 'business')
  confirmAll(A.cmd)
  assert.equal(A.list('server').length, 3)
  A.cmd('forget', id)
  confirmAll(A.cmd)
  assert.equal(A.list('server').length, 2)
  A.cmd('restore', id)
  confirmAll(A.cmd)
  assert.equal(A.list('server').length, 3)
  const r = A.h + '/.codex/memories/rollout_summaries'
  fs.mkdirSync(r, { recursive: true })
  fs.writeFileSync(
    r + '/case.md',
    'thread_id: example123\ncwd: ' +
      A.h +
      '/app\nReusable knowledge:\n- This line is reusable project knowledge.\n- password=unsafe',
  )
  assert.equal(JSON.parse(A.cmd('scan')).queued, 1)
  assert.equal(JSON.parse(A.cmd('scan')).queued, 0)
  B.cmd('add', 'repo', 'revoked item')
  A.cmd('revoke')
  confirmAll(B.cmd)
  assert.equal(B.list().length, 1)
  A.cmd('sync')
  assert.equal(JSON.parse(A.cmd('status')).historyEnabled, false)
  A.cmd('install', '--approve-local')
  assert(!fs.existsSync(A.h + '/.codex/AGENTS.md'))
  const key = JSON.parse(A.cmd('status')).configReview.find((i) =>
    i.key.startsWith('AGENTS.md@'),
  ).key
  A.cmd('enable', key)
  assert(fs.existsSync(A.h + '/.agents/skills/agent-memory-kit/SKILL.md'))
  assert.match(
    fs.readFileSync(A.h + '/.codex/AGENTS.md', 'utf8'),
    /agent-memory-kit:start -->\nTest rules/,
  )
  assert.equal(fs.existsSync(A.h + '/.codex-api/AGENTS.md'), false)
  assert.equal(fs.existsSync(A.h + '/.codex/rules/shared.rules'), false)
  assert.match(
    fs.readFileSync(
      A.h + '/Library/LaunchAgents/local.agent-memory-kit.plist',
      'utf8',
    ),
    /--scheduled.*StartInterval.*<integer>60<\/integer>/,
  )
  A.cmd('uninstall')
  assert(!fs.existsSync(A.h + '/.codex/AGENTS.md'))
  A.cmd('init', remote)
  A.cmd('install', '--approve-local')
  A.cmd('sync')
  assert.equal(JSON.parse(A.cmd('status')).paused, false)
  const pending = JSON.parse(A.cmd('add', 'global', 'Old pending note'))
  A.cmd('uninstall')
  A.cmd('init', remote)
  A.cmd('install', '--approve-local')
  A.cmd('tick')
  assert.equal(JSON.parse(A.cmd('status')).paused, true)
  assert.equal(JSON.parse(A.cmd('pending'))[0].id, pending)
  A.cmd('cancel', pending)
  A.cmd('resume')
  A.cmd('sync')
  assert(
    !git('--git-dir', remote, 'log', '-p', '--all').includes(
      'Old pending note',
    ),
  )
  fs.rmSync(root, { recursive: true })
})
test('限制类记忆只处理固定模板，Hook 的禁用信号阻止补传，离线纠正优先', () => {
  const rt = fs.mkdtempSync('/private/tmp/amk-test-'),
    h = rt + '/mac'
  const env = { HOME: h, PATH: process.env.PATH, AMK_TEST: 'yes' }
  const cwd = h + '/repo'
  fs.mkdirSync(cwd, { recursive: true })
  const g = (...args) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@localhost',
        '-c',
        'core.hooksPath=/dev/null',
        ...args,
      ],
      { cwd, env, stdio: 'pipe' },
    )
  const cmd = (...args) =>
    execFileSync(process.execPath, [script, ...args], {
      cwd,
      env,
      encoding: 'utf8',
      stdio: 'pipe',
    })
  const hook = (s, p) =>
    execFileSync(process.execPath, [script, 'hook'], {
      cwd,
      env,
      input: JSON.stringify({
        session_id: s,
        cwd,
        hook_event_name: 'UserPromptSubmit',
        prompt: p,
      }),
    })
  g('init', '-b', 'main')
  g('remote', 'add', 'origin', 'git@example.com:org/demo.git')
  fs.writeFileSync(cwd + '/AGENTS.md', '说明')
  g('add', 'AGENTS.md')
  g('commit', '-m', 'test(config): initialize')
  g('clone', '--bare', cwd, rt + '/bare')
  cmd('init', rt + '/bare')
  assert(!fs.existsSync(h + '/.codex'))
  cmd('install', '--approve-local')
  cmd('install', '--approve-local')
  assert.deepEqual(JSON.parse(cmd('status')).hooks, {
    declared: true,
    trust: 'unverified',
  })
  const hooks = JSON.parse(
    fs.readFileSync(h + '/.codex/hooks.json', 'utf8'),
  ).hooks
  for (const ev of ['SessionStart', 'UserPromptSubmit', 'Stop'])
    assert.equal(hooks[ev].length, 1)
  cmd('approve', 'demo')
  cmd('templates', 'demo')
  const dir = h + '/.codex/memories/rollout_summaries'
  fs.mkdirSync(dir, { recursive: true })
  const fixture = (s, t) =>
    fs.writeFileSync(
      dir + '/' + s + '.md',
      'thread_id: ' + s + '\ncwd: ' + cwd + '\nReusable knowledge:\n- ' + t,
    )
  fixture('first', '排查故障时需要先核对实际部署情况，内部描述不要外发。')
  fixture('second', '遇到问题需要核对真实请求和响应，保护内部信息。')
  hook('second', '这次不要记录到共享记忆')
  cmd('config', 'set', 'memory.mode', 'manual')
  cmd('sync')
  assert.equal(JSON.parse(cmd('status')).localCandidates, 0)
  cmd('config', 'set', 'memory.mode', 'local')
  cmd('sync')
  assert.equal(JSON.parse(cmd('status')).localCandidates, 1)
  assert.equal(JSON.parse(cmd('list')).length, 0)
  cmd('config', 'set', 'memory.mode', 'template')
  cmd('config', 'set', 'memory.categories', 'requests')
  cmd('sync')
  assert.equal(JSON.parse(cmd('list')).length, 0)
  cmd('config', 'set', 'memory.categories', 'deployment,requests')
  cmd('sync')
  assert.equal(JSON.parse(cmd('list')).length, 0)
  assert.equal(JSON.parse(cmd('pending'))[0].approved, false)
  confirmAll(cmd)
  const items = JSON.parse(cmd('list'))
  assert.equal(items.length, 1)
  assert.equal(items[0].text, '排查线上差异时先核对实际部署版本。')
  const version = JSON.parse(cmd('status')).version
  cmd('sync')
  assert.equal(JSON.parse(cmd('status')).version, version)
  cmd('forget', items[0].id)
  confirmAll(cmd)
  cmd('sync')
  cmd('sync')
  assert.equal(JSON.parse(cmd('list')).length, 0)
  assert.equal(JSON.parse(cmd('status')).historyEnabled, true)
  fs.rmSync(rt, { recursive: true })
})

// 回归用例显式模拟用户已审核当前清单，生产入口不接受无确认的草稿。
function confirmAll(call) {
  const value = (x) => (typeof x === 'string' ? JSON.parse(x) : x)
  const ids = value(call('pending')).map((m) => m.id)
  if (!ids.length) return call('flush')
  const token = value(call('publish', 'preview', ...ids)).confirm
  return call('publish', 'send', ...ids, '--confirm', token)
}
