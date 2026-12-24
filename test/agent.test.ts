import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
test('MCP 初始化、只读、越权拒绝、入队、同步、修改和停用', (t) => {
  const root = fs.mkdtempSync('/private/tmp/amk-test-')
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const HOME = root + '/device',
    cwd = HOME + '/project'
  fs.mkdirSync(cwd, { recursive: true })
  const opts = {
    cwd,
    env: { HOME, PATH: process.env.PATH, AMK_TEST: 'yes' },
    encoding: 'utf8' as const,
    stdio: 'pipe' as const,
  }
  const cli = (...a: string[]) =>
    execFileSync(process.execPath, [path.resolve('tools/cs.ts'), ...a], opts)
  const git = (...a: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.invalid',
        '-c',
        'core.hooksPath=/dev/null',
        ...a,
      ],
      opts,
    )
  git('init', '-b', 'main')
  git('remote', 'add', 'origin', 'https://example.org/group/repo.git')
  git('commit', '--allow-empty', '-m', 'test: seed')
  git('clone', '--bare', cwd, root + '/vault')
  assert.throws(() => cli('init', '../escape'))
  cli('init', root + '/vault')
  cli('approve', 'example')
  const globalId = JSON.parse(cli('add', 'global', 'Prefer concise replies'))
  confirmAll(cli)
  function session(write: boolean, ...calls: any[]) {
    const input =
      [
        {
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-06-18',
            capabilities: {},
            clientInfo: { name: 'test', version: '1' },
          },
        },
        { method: 'notifications/initialized' },
        { id: 2, method: 'tools/list' },
        ...calls.map(([name, args], i) => ({
          id: i + 3,
          method: 'tools/call',
          params: { name, arguments: args },
        })),
      ]
        .map((m) => JSON.stringify({ jsonrpc: '2.0', ...m }))
        .join('\n') + '\n'
    const out = execFileSync(
      process.execPath,
      [path.resolve('tools/mcp.ts'), cwd, ...(write ? ['--write'] : [])],
      { ...opts, input },
    )
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l).result)
    assert.equal(out[0].protocolVersion, '2025-06-18')
    assert.equal(out[1].tools.length, write ? 14 : 7)
    return out
      .slice(2)
      .map((x) => (x.isError ? 'error' : JSON.parse(x.content[0].text)))
  }
  const add = ['memory_add', { text: 'Keep tests deterministic' }]
  assert.deepEqual(session(false, add, ['memory_search', { cwd: '/' }]), [
    'error',
    'error',
  ])
  const unsent = session(true, add)[0].id
  const pub = JSON.parse(cli('add', 'global', 'Unsent global'))
  assert.equal(session(true, ['memory_cancel', { id: pub }])[0], 'error')
  assert.deepEqual(
    session(true, ['memory_pending'])[0].map((v) => v.id),
    [unsent],
  )
  assert.equal(
    session(true, ['memory_cancel', { id: unsent }])[0].cancelled,
    true,
  )
  cli('cancel', pub)
  const again = session(true, add)[0]
  assert.equal(
    session(true, ['memory_forget', { id: again.id }])[0].cancelled,
    true,
  )
  const [bad, denied, added, st, done, hits] = session(
    true,
    ['memory_edit', { id: globalId, text: 'no' }],
    ['memory_add', { text: 'password=unsafe' }],
    add,
    ['memory_status'],
    ['memory_flush'],
    ['memory_search', { query: 'tests' }],
  )
  assert.equal(bad, 'error')
  assert.equal(denied, 'error')
  assert.equal(st.pending, 1)
  assert.equal(done, 'error')
  assert.equal(hits.length, 0)
  const send = (id) => {
    const { confirm } = session(true, ['memory_preview', { id }])[0]
    return session(true, ['memory_flush', { id, confirm }])[0]
  }
  const hidden = JSON.parse(cli('add', 'global', 'Another pending global'))
  assert.equal(session(true, ['memory_preview', { id: hidden }])[0], 'error')
  assert.deepEqual(send(added.id).sent, [added.id])
  assert.deepEqual(
    JSON.parse(cli('pending')).map((x) => x.id),
    [hidden],
  )
  cli('cancel', hidden)
  assert.equal(session(true, ['memory_read', { id: added.id }])[0].id, added.id)
  const id = added.id
  const [overview, health, history] = session(
    false,
    ['memory_overview'],
    ['memory_health'],
    ['memory_history', { id }],
  )
  assert.equal(overview.counts.repo, 1)
  assert.equal(health.compared, 2)
  assert.equal(history.revisions[0].id, id)
  session(true, ['memory_edit', { id, text: 'Use local fixtures' }])
  send(id)
  assert.equal(
    session(false, ['memory_search', { query: 'fixtures' }])[0][0].text,
    'Use local fixtures',
  )
  session(true, ['memory_forget', { id }])
  send(id)
  assert.deepEqual(
    session(false, ['memory_search'])[0].map((m) => m.id),
    [globalId],
  )
  cli('config', 'set', 'sync.readOnly', 'true')
  assert.deepEqual(session(true, add, ['memory_flush']), ['error', 'error'])
  assert.equal(session(false, ['memory_status'])[0].readOnly, true)
  cli('config', 'unset', 'sync.readOnly')
  cli('pause')
  assert.deepEqual(session(true, add), ['error'])
})

test('拒绝公开目标，拒绝未授权的自动历史扫描', (t) => {
  const root = fs.mkdtempSync('/private/tmp/amk-test-')
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const home = root + '/isolated'
  fs.mkdirSync(home)
  fs.writeFileSync(home + '/gh', "#!/bin/sh\necho 'example/vault false'\n", {
    mode: 0o700,
  })
  const cli = (...args: string[]) =>
    execFileSync(process.execPath, [path.resolve('tools/cs.ts'), ...args], {
      cwd: home,
      env: { HOME: home, PATH: home + ':/usr/bin:/bin' },
      encoding: 'utf8',
      stdio: 'pipe',
    })
  cli('init', 'example/vault')
  assert.throws(() => cli('install', '--approve-local'), /仓库非私有/)
  assert(!fs.existsSync(home + '/.local/bin/agent-memory-kit'))
  assert(
    !fs.existsSync(home + '/Library/Application Support/AgentMemoryKit/mirror'),
  )
  assert.equal(JSON.parse(cli('status')).historyEnabled, false)
})

// 回归用例显式模拟用户已审核当前清单，生产入口不接受无确认的草稿。
function confirmAll(call) {
  const value = (x) => (typeof x === 'string' ? JSON.parse(x) : x)
  const ids = value(call('pending')).map((m) => m.id)
  if (!ids.length) return call('flush')
  const token = value(call('publish', 'preview', ...ids)).confirm
  return call('publish', 'send', ...ids, '--confirm', token)
}
