import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { codexAnalyzer, parseCli, AnalysisError } from '../tools/codex-cli.ts'

function fixture(t) {
  const dir = fs.mkdtempSync('/private/tmp/amk-test-')
  const names = [
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'CODEX_API_KEY',
    'OPENAI_API_KEY',
    'OPENAI_BASE_URL',
    'NO_PROXY',
  ]
  const old = names.map((k) => process.env[k])
  t.after(() =>
    names.forEach((k, i) => {
      if (old[i] === undefined) delete process.env[k]
      else process.env[k] = old[i]
    }),
  )
  for (const name of names) process.env[name] = 'PRIVATE_FIXTURE'
  process.env.HTTPS_PROXY = 'http://127.0.0.1:12345'
  process.env.HTTP_PROXY = 'http://name:private@127.0.0.1:12346'
  const prev = process.env.CODEX_HOME
  process.env.CODEX_HOME = dir
  t.after(() => {
    if (prev === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = prev
    fs.rmSync(dir, { recursive: true, force: true })
  })
  for (const p of [
    'auth.json',
    'AGENTS.md',
    'hooks.json',
    'config.toml',
    'memories/memory_summary.md',
    'skills/example/SKILL.md',
  ]) {
    fs.mkdirSync(dir + '/' + p.split('/').slice(0, -1).join('/'), {
      recursive: true,
    })
    fs.writeFileSync(dir + '/' + p, 'PRIVATE_FIXTURE', { mode: 0o600 })
  }
  return dir
}
const events = (items) =>
  [
    { type: 'thread.started', thread_id: 'fixture' },
    { type: 'turn.started' },
    {
      type: 'item.completed',
      item: { type: 'agent_message', text: JSON.stringify({ items }) },
    },
    { type: 'turn.completed' },
  ]
    .map((x) => JSON.stringify(x))
    .join('\n')
const answer = {
  id: 'c1',
  action: 'add',
  scope: 'repo',
  related: null,
  text: '保存前需要先核对校验结果。',
  reason: '独立约定',
}
test('只复用登录，不继承用户配置、项目、环境变量或分发模型工具', (t) => {
  const daily = fixture(t)
  let temp,
    calls = 0
  const items = [{ id: 'c1', text: answer.text, scopes: ['repo'], refs: [] }]
  const result = codexAnalyzer(items, (args, dir, env, source, input) => {
    calls++
    temp = dir
    assert.equal(source, daily)
    assert.equal(env.HOME, dir)
    assert.equal(fs.statSync(dir).mode & 0o777, 0o700)
    assert.deepEqual(Object.keys(env).sort(), [
      'CODEX_HOME',
      'CODEX_SQLITE_HOME',
      'HOME',
      'HTTPS_PROXY',
      'PATH',
      'TMPDIR',
    ])
    assert.equal(env.HTTPS_PROXY, 'http://127.0.0.1:12345')
    assert.deepEqual(fs.readdirSync(env.CODEX_HOME), ['auth.json'])
    assert.equal(
      fs.readlinkSync(env.CODEX_HOME + '/auth.json'),
      daily + '/auth.json',
    )
    if (calls === 1) {
      assert.equal(input, '')
      assert.deepEqual(args.slice(-2), ['login', 'status'])
      return {
        stdout: '',
        stderr: 'WARNING: fixture\nLogged in using ChatGPT\n',
      }
    }
    for (const option of [
      '--no-daemon',
      '--ignore-user-config',
      '--ignore-rules',
      '--ephemeral',
      'read-only',
      'never',
      '--output-schema',
      '--json',
      'forced_login_method="chatgpt"',
    ])
      assert(args.includes(option))
    for (const feature of [
      'hooks',
      'plugins',
      'apps',
      'memories',
      'shell_tool',
      'unified_exec',
      'multi_agent',
      'view_image',
      'computer_use',
      'browser_use',
    ])
      assert.equal(args[args.indexOf(feature) - 1], '--disable')
    assert(!args.join(' ').includes(answer.text))
    assert(!input.includes('PRIVATE_FIXTURE') && !input.includes(daily))
    assert.deepEqual(JSON.parse(input.split('\n').at(-1)), items)
    return { stdout: events([answer]) }
  })
  assert.deepEqual(result, [answer])
  assert.equal(calls, 2)
  assert.equal(fs.existsSync(temp), false)
  assert.equal(fs.readFileSync(daily + '/auth.json', 'utf8'), 'PRIVATE_FIXTURE')
})
test('拒绝非 ChatGPT、未知与混合登录，不发送候选，凭据权限异常时停止', (t) => {
  const d = fixture(t)
  for (const status of [
    'Not logged in',
    'Logged in using API key',
    'Logged in using ChatGPT\nLogged in using API key',
    '',
  ]) {
    let calls = 0,
      tmp
    assert.throws(
      () =>
        codexAnalyzer([], (_, dir, env, source, input) => {
          calls++
          tmp = dir
          assert.equal(input, '')
          return { stdout: status, stderr: '' }
        }),
      /login-required/,
    )
    assert.equal(calls, 1)
    assert(!fs.existsSync(tmp))
  }
  fs.chmodSync(d + '/auth.json', 0o644)
  assert.throws(() => codexAnalyzer([], () => assert.fail()), /login-required/)
  fs.unlinkSync(d + '/auth.json')
  assert.throws(() => codexAnalyzer([], () => assert.fail()), /login-required/)
})
test('失败、超时和意外工具调用全部拒绝，且不返回原始诊断', (t) => {
  fixture(t)
  let tmp
  assert.throws(
    () =>
      codexAnalyzer([], (_, dir, env, source, input) => {
        tmp = dir
        if (!input) return { stderr: 'Logged in using ChatGPT', stdout: '' }
        throw new AnalysisError('timeout')
      }),
    /timeout/,
  )
  assert(!fs.existsSync(tmp))
  assert.throws(
    () =>
      parseCli(
        '{"type":"turn.failed","error":{"message":"usage limit reached PRIVATE_FIXTURE"}}',
      ),
    /^Error: quota$/,
  )
  assert.throws(
    () =>
      parseCli(
        '{"type":"item.started","item":{"type":"command_execution"}}\n' +
          events([answer]),
      ),
    /unexpected-tool/,
  )
  assert.throws(
    () => parseCli(events([answer]).split('\n').slice(0, -1).join('\n')),
    /invalid-output/,
  )
  assert.throws(() => parseCli('bad-output'))
  const retry =
    '{"type":"item.completed","item":{"type":"error","message":"Reconnecting"}}\n'
  assert.deepEqual(parseCli(retry + events([answer])), [answer])
  assert.throws(() => parseCli(retry), /cli-failed/)
  assert.throws(
    () =>
      parseCli(
        retry.replace('Reconnecting', 'usage limit reached') + events([answer]),
      ),
    /quota/,
  )
})
test('无终端代理时，隔离登录和分析复用设备网络，诊断不运行模型', (t) => {
  fixture(t)
  delete process.env.HTTP_PROXY
  delete process.env.HTTPS_PROXY
  let logins = 0,
    models = 0
  const address = 'http://localhost:18888'
  const device = { 'network.proxy': address, 'network.mode': 'proxy' }
  function cli(args, dir, env, source, prompt) {
    assert.equal(env.HTTPS_PROXY, address)
    assert.equal(env.HTTP_PROXY, address)
    assert(!env.OPENAI_API_KEY)
    if (!prompt) {
      logins++
      return { stdout: '', stderr: 'Logged in using ChatGPT' }
    }
    models++
    return { stdout: events([answer]), stderr: '' }
  }
  assert.equal(codexAnalyzer(null, cli, device), 'chatgpt')
  assert.equal(models, 0)
  assert.deepEqual(
    codexAnalyzer(
      [{ id: 'c1', text: answer.text, scopes: ['repo'], refs: [] }],
      cli,
      device,
    ),
    [answer],
  )
  assert.equal(models, 1)
  assert.equal(logins, 2)
})
