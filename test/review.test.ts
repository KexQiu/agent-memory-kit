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
    const publish = (action, ...ids) =>
      call(
        'publish',
        action,
        ...ids,
        '--confirm',
        call('publish', 'preview', ...ids).confirm,
      )
    call('init', root + '/data')
    return {
      h,
      local,
      dir,
      call,
      publish,
      run: (args, options = {}) => run(h, dir, process.execPath, args, options),
    }
  }
  const a = device('A'),
    b = device('B')
  a.call('approve', 'store')
  b.call('pull')
  return { root, git, push, a, b }
}
const put = (p, s) => {
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, s)
}
const get = (p) => fs.readFileSync(p, 'utf8')
const json = (p) => JSON.parse(get(p))
test('选择发送、空批准、旧模板、积压与回执重试', (t) => {
  const { a, b, root, git } = lab(t)
  const c = a.call,
    ids = ['First note', 'Second note', 'Local draft', 'Legacy template'].map(
      (x) => c('add', 'repo', x),
    )
  const statePath = a.local + '/state.json',
    s = json(statePath)
  s.pending[3].origin = 'template'
  put(statePath, JSON.stringify(s))
  c('sync')
  assert.equal(c('list').length, 0)
  assert.throws(() => c('flush', ids[2]))
  a.publish('approve', ...ids.slice(0, 2))
  const saved = get(statePath)
  assert.deepEqual(c('flush', ids[0]).sent, [ids[0]])
  const version = git('-C', 'data', 'rev-parse', 'HEAD')
  put(statePath, saved)
  c('flush', ids[0])
  assert.equal(git('-C', 'data', 'rev-parse', 'HEAD'), version)
  assert.deepEqual(
    c('pending').map((x) => x.id),
    ids.slice(1),
  )
  c('tick')
  b.call('pull')
  assert.equal(b.call('list').length, 2)
  assert.deepEqual(
    c('pending').map((x) => x.id),
    ids.slice(2),
  )
  assert(!git('-C', 'data', 'log', '-p').includes('Local draft'))
  const more = ['Third note', 'Fourth note'].map((x) => c('add', 'repo', x))
  assert.equal(a.publish('send', ...more).sent.length, 2)
  const fifth = c('add', 'global', 'Long lived fact')
  const preview = c('publish', 'preview', fifth)
  const changed = json(statePath)
  changed.pending.at(-1).text = 'Changed fact'
  put(statePath, JSON.stringify(changed))
  assert.throws(() => c('publish', 'send', fifth, '--confirm', preview.confirm))
})
test('通用模式、上下文、跨范围读取与未登记工作区', (t) => {
  const { a, b, git } = lab(t)
  const ids = ['global', 'business', 'repo'].map((scope) =>
    a.call('add', scope, 'A ' + scope + ' note for the example'),
  )
  a.publish('send', ...ids)
  const home = b.h + '/.codex'
  b.call('install', '--approve-local', '--mode', 'generic')
  assert(!fs.existsSync(home))
  put(home + '/AGENTS.md', 'unique')
  b.call('sync')
  assert.equal(b.call('context').topics.length, 2)
  assert.equal(b.call('read', ids[2]).scope, 'repo')
  assert.throws(() => b.call('read', ids[2].slice(0, 8)))
  git(
    '-C',
    b.dir,
    'remote',
    'set-url',
    'origin',
    'https://example.org/demo/unmapped.git',
  )
  assert.equal(b.call('context').topics.length, 0)
  assert.equal(b.call('context').global.length, 1)
  assert.throws(() => b.call('read', ids[2]))
  assert.throws(() => b.call('scan'))
  assert.throws(() => b.call('enable', 'x'))
  b.call('uninstall')
  assert.deepEqual(fs.readdirSync(home), ['AGENTS.md'])
  assert.equal(get(home + '/AGENTS.md'), 'unique')
})
test('本机片段、未登记远端修改、不同落点、冲突及卸载', (t) => {
  const { a, b, git, push, root } = lab(t)
  const file = b.h + '/.codex/AGENTS.md'
  put(file, 'Local only')
  put(b.h + '/.codex-api/AGENTS.md', 'Other')
  b.call('install', '--approve-local')
  const src = a.h + '/.codex/AGENTS.md'
  put(src, 'Use a clean checkout\nOnly this machine\npassword=blocked')
  put(a.h + '/.codex/rules/default.rules', 'Never include')
  a.call('config', 'set', 'discovery.personal', 'true')
  function send(target, flags = []) {
    a.call('share', 'scan')
    const v = a.call('share', 'show').items.find((v) => v.target === target)
    const p = a.call('share', 'preview', v.id)
    return a.call('share', 'send', v.id, '--confirm', p.confirm, ...flags)
  }
  send('AGENTS.md')
  assert.equal(
    git('-C', 'data', 'show', 'HEAD:AGENTS.md'),
    'Use a clean checkout',
  )
  const pending = b.call('pull')
  assert.equal(pending.length, 2)
  const key = pending.find((x) => x.dest === file).key
  const preview = b.call('diff', key)
  assert.equal(preview.localBase, 'Local only')
  assert.equal(get(file), 'Local only')
  b.call('enable', key)
  assert.equal(get(file), preview.proposed)
  assert.equal(get(b.h + '/.codex-api/AGENTS.md'), 'Other')
  assert.match(get(file), /^Local only\n<!-- agent-memory-kit:start/)
  send('AGENTS.md')
  b.call('pull')
  assert.match(get(file), /Only this machine/)
  git('-C', 'src', 'pull', '--ff-only', root + '/data', 'main')
  put(root + '/src/AGENTS.md', 'Changed directly')
  push()
  b.call('pull')
  assert(!get(file).includes('Changed directly'))
  const skill = a.h + '/.agents/skills/demo/SKILL.md'
  put(skill, 'Clean document')
  send('skills/demo')
  const manual = b.call('pull')
  assert(!get(file).includes('Changed directly'))
  assert.throws(() => send('AGENTS.md'))
  b.call('enable', manual.find((x) => x.dest === file).key)
  assert.match(get(file), /Changed directly/)
  assert(!b.call('pull').some((x) => x.dest === file))
  b.call('enable', manual.find((x) => x.id === 'skills/demo').key)
  put(skill, 'New document')
  send('skills/demo')
  b.call('pull')
  assert.equal(get(b.h + '/.agents/skills/demo/SKILL.md'), 'New document')
  fs.chmodSync(skill, 0o700)
  send('skills/demo', ['--review-files'])
  assert.equal(
    b.call('pull').find((x) => x.id === 'skills/demo').risk,
    'manual',
  )
  put(file, get(file).replace('Local only', 'Changed locally'))
  b.call('uninstall')
  assert.equal(get(file).trim(), 'Changed locally')
})
test('同摘要旧第 19 行补扫，旧审核决定不被重置，项目规则只提炼', (t) => {
  const { a } = lab(t)
  const c = a.call,
    lines = Array.from(
      { length: 19 },
      (_, i) => '发布代码之前必须检查对应的验证数据第' + i + '组',
    )
  put(
    a.h + '/.codex/memories/rollout_summaries/example.md',
    'thread_id: native\ncwd: ' +
      a.dir +
      '\nReusable knowledge:\n- ' +
      lines.join('\n- '),
  )
  c('templates', 'shop')
  c('scan')
  const item = c('inbox', 'show').items[0],
    args = ['skipped', item.id]
  c(
    'inbox',
    'apply',
    ...args,
    '--confirm',
    c('inbox', 'preview', ...args).confirm,
  )
  const f = a.local + '/state.json',
    s = json(f),
    job = Object.values(s.jobs)[0]
  job.lines.pop()
  delete job.parser
  put(f, JSON.stringify(s))
  assert.equal(c('scan').backfilled, 1)
  assert.equal(c('scan').backfilled, 0)
  assert.equal(c('inbox').byStatus.skipped, 1)
  assert.equal(c('inbox').total, 19)
  put(a.dir + '/AGENTS.md', '- 上线前必须核对当前任务的付款总额。')
  c('config', 'set', 'discovery.project', 'true')
  c('sync')
  assert.equal(c('inbox').total, 20)
  assert.equal(c('list').length, 0)
  assert.equal(c('share').total, 0)
})
test('模型输入最小化、预算、断点和异常建议隔离', (t) => {
  const { a } = lab(t),
    c = a.call
  c('config', 'set', 'discovery.personal', 'true')
  c('config', 'set', 'analysis.enabled', 'true')
  put(
    a.h + '/.codex/AGENTS.md',
    Array.from(
      { length: 41 },
      (_, i) => '提交前必须检查所有变更并复核数据第' + i + '组',
    ).join('\n') + '\npassword=blocked\n仅限本机重要提示禁止外发',
  )
  c('share', 'scan')
  const url = new URL('../tools/analyzer.ts', import.meta.url).href
  const code = `import {analyze} from '${url}'
 let calls=0
 const adapter=async items=>{
 calls++
 if(/blocked|禁止外发|AGENTS/.test(JSON.stringify(items))||JSON.stringify(items).includes('/'))throw Error('leak')
 return items.map(x=>({id:x.id,text:x.text,scope:"global",action:"add",reason:"可复用"}))
 }
 for(let i=0;i<5;i++)await analyze(adapter)
 console.log(calls)`
  assert.equal(a.run(['--input-type=module', '-e', code]), '4')
  assert.equal(c('status').analysis.awaiting, 1)
  const f = a.local + '/state.json',
    s = json(f)
  s.batches = {}
  put(f, JSON.stringify(s))
  assert.equal(a.run(['--input-type=module', '-e', code]), '1')
  assert.equal(c('status').analysis.awaiting, 0)
  assert.equal(c('share', 'show').items.filter((x) => x.advice).length, 41)
  assert.equal(c('list').length, 0)
  assert.throws(() =>
    a.run([
      '--input-type=module',
      '-e',
      `import {validateResults} from '${url}';validateResults([{id:'a',scopes:['repo']}],[{id:'b',scope:'global'}])`,
    ]),
  )
})
test('local file conflict, command rules, deleted configuration and invalid manifest', (t) => {
  const { a, b, root, git, push } = lab(t)
  const file = b.h + '/.codex/AGENTS.md',
    custom = b.h + '/.agents/skills/owned/SKILL.md'
  put(file, 'Personal text')
  put(custom, 'Local skill')
  b.call('install', '--approve-local')
  git('-C', 'src', 'pull', '--ff-only', root + '/data', 'main')
  const edit = (k, text) => put(root + '/src/' + k, text)
  edit('skills/owned/SKILL.md', 'Remote skill')
  edit(
    'rules/shared.rules',
    'prefix_rule(pattern=["example"], decision="prompt")',
  )
  edit('AGENTS.md', 'Old')
  edit('amk-published.json', '{')
  push()
  const items = b.call('pull')
  assert(items.find((v) => v.id === 'skills/owned').conflict)
  assert(!items.find((v) => v.id === 'AGENTS.md').matched)
  b.call('enable', items.find((v) => v.id === 'AGENTS.md').key)
  b.call('enable', items.find((v) => v.id === 'rules/shared.rules').key)
  put(file, get(file).replace('Old', 'Local edit'))
  edit('AGENTS.md', 'New')
  edit(
    'rules/shared.rules',
    'prefix_rule(pattern=["example2"], decision="prompt")',
  )
  push()
  const changed = b.call('pull')
  assert(changed.find((v) => v.id === 'AGENTS.md').conflict)
  assert(changed.find((v) => v.id === 'rules/shared.rules').key)
  assert.equal(
    get(b.h + '/.codex/rules/shared.rules'),
    'prefix_rule(pattern=["example"], decision="prompt")',
  )
  assert(get(file).includes('Local edit'))
  fs.unlinkSync(root + '/src/AGENTS.md')
  push()
  assert(b.call('pull').some((v) => v.id === 'AGENTS.md' && v.conflict))
  b.call('uninstall')
  assert(get(file).includes('Local edit'))
  assert.equal(get(custom), 'Local skill')
})
test('history changed after review, disconnected queue, prompt exclusion', (t) => {
  const { a, root } = lab(t)
  const dir = a.h + '/.codex/memories/rollout_summaries'
  const fixture = dir + '/a.md'
  put(
    fixture,
    'thread_id: test\ncwd: ' +
      a.dir +
      '\nReusable knowledge:\n- 用户明确要求提交代码之前必须先检查变更。',
  )
  a.call('scan')
  const id = a.call('inbox', 'show').items[0].id
  const plan = a.call('distill', 'preview', id)
  a.call('distill', 'queue', id, '--confirm', plan.confirm)
  put(fixture, 'thread_id: test\ncwd: ' + a.dir + '\n仅本机')
  assert.equal(a.call('flush').held.length, 1)
  const note = a.call('add', 'global', 'Synthetic approved record')
  a.publish('approve', note)
  fs.renameSync(root + '/data', root + '/temporarily-offline')
  assert.throws(() => a.call('flush'))
  assert(a.call('pending').find((x) => x.id === note).approved)
  fs.renameSync(root + '/temporarily-offline', root + '/data')
  assert.deepEqual(a.call('flush', note).sent, [note])
  assert.equal(a.call('list').length, 1)
})
test('analysis rejects advice after revocation or scope change and refuses real CLI during offline tests', (t) => {
  const { a } = lab(t)
  a.call('config', 'set', 'analysis.enabled', 'true')
  a.call('config', 'set', 'discovery.personal', 'true')
  put(a.h + '/.codex/AGENTS.md', 'Check the release branch before deployment')
  assert.equal(a.call('analyze').last, 'test-isolated')
  const url = new URL('../tools/analyzer.ts', import.meta.url).href
  const code = `import {analyze} from '${url}'
 import fs from 'node:fs'
 const status=await analyze(async items=>{
 const file=process.env.HOME+'/Library/Application Support/AgentMemoryKit/settings.json'
 const settings=JSON.parse(fs.readFileSync(file))
 settings.device['analysis.enabled']=false
 fs.writeFileSync(file,JSON.stringify(settings))
 return items.map(x=>({id:x.id,text:x.text,scope:'global',action:'review',reason:'manual'}))
 })
 console.log(status.last)`
  assert.equal(a.run(['--input-type=module', '-e', code]), 'stale')
  assert(!a.call('share', 'show').items[0].advice)
})
test('read-only third receiver, scoped hook and data key protection', (t) => {
  const { a, b } = lab(t)
  const id = a.call('add', 'repo', 'Copy node and check undo and redo.')
  a.publish('send', id)
  b.call('config', 'set', 'sync.readOnly', 'true')
  b.call('sync')
  assert.equal(b.call('read', id).id, id)
  assert.throws(() => b.call('publish', 'preview', id))
  assert.throws(() =>
    b.call('config', 'set', 'analysis.enabled', 'true', '--global'),
  )
  assert.throws(() =>
    a.call('config', 'set', 'discovery.personal', 'true', '--global'),
  )
  const input = JSON.stringify({
    hook_event_name: 'SessionStart',
    session_id: 'test',
    cwd: b.dir,
  })
  const message = b.run([script, 'hook'], { input })
  assert(message.includes(id))
  assert(!fs.existsSync(b.local + '/events'))
})

test('升级只读旧端保留权限，写入端必须先停写并明确恢复', (t) => {
  const { a, b } = lab(t)
  for (const device of [a, b]) {
    if (device === b) device.call('config', 'set', 'sync.readOnly', 'true')
    device.call('install', '--approve-local')
    const settings = device.local + '/settings.json',
      s = json(settings)
    delete s.mode
    put(settings, JSON.stringify(s))
  }
  assert.throws(() => a.call('install', '--approve-local'), /先暂停/)
  a.call('pause')
  a.call('install', '--approve-local')
  assert.throws(() => a.call('resume'), /writers-ready/)
  assert(a.call('status').paused)
  b.call('install', '--approve-local')
  assert.equal(b.call('status').readOnly, true)
  assert.equal(b.call('status').paused, false)
  a.call('resume', '--writers-ready')
  assert.equal(a.call('status').paused, false)
})

test('按项目隔离候选、映射批内引用，额度耗尽后当日暂停', (t) => {
  const { a, git, root } = lab(t),
    c = a.call
  const other = a.h + '/other'
  git('init', '-b', 'main', other)
  git(
    '-C',
    other,
    'remote',
    'add',
    'origin',
    'https://example.org/demo/other.git',
  )
  const callOther = (...args) =>
    JSON.parse(
      execFileSync(process.execPath, [script, ...args], {
        cwd: other,
        env: { HOME: a.h, PATH: process.env.PATH, AMK_TEST: 'yes' },
        encoding: 'utf8',
      }) || 'null',
    )
  callOther('approve', 'store')
  const foreign = callOther(
    'add',
    'repo',
    'FOREIGN 其他仓库的验收要求不能跨范围发送。',
  )
  callOther(
    'publish',
    'send',
    foreign,
    '--confirm',
    callOther('publish', 'preview', foreign).confirm,
  )
  const ref = c('add', 'repo', '复制节点后需要刷新并检查引用关系。')
  a.publish('send', ref)
  const head = git('-C', root + '/data', 'rev-parse', 'HEAD')
  c('templates', 'shop')
  c('config', 'set', 'memory.mode', 'local')
  c('config', 'set', 'analysis.enabled', 'true')
  c('candidate', '已验证：复制节点后还需要测试撤销和重做是否保留引用。')
  c('candidate', '已验证：内部敏感标记SENTINEL必须留在本地环境。')
  c('add', 'repo', 'DRAFT 不要把未发布的草稿作为模型参考。')
  const url = new URL('../tools/analyzer.ts', import.meta.url).href
  const code = `import {analyze} from '${url}'
 const result=await analyze(async items=>{
 console.log(JSON.stringify(items))
 return items.map(x=>({id:x.id,text:x.text,scope:'repo',action:'merge',related:'r1',reason:'补充撤销和重做'}))
 })
 console.log(result.last)`
  const [batch, status] = a.run(['--input-type=module', '-e', code]).split('\n')
  assert.equal(status, 'ok')
  assert.doesNotMatch(batch, /FOREIGN|SENTINEL|DRAFT|shop|demo|[a-f0-9]{24}|\//)
  const items = JSON.parse(batch)
  assert.equal(items.length, 1)
  assert.equal(items[0].id, 'c1')
  assert.deepEqual(items[0].refs, [
    { id: 'r1', text: '复制节点后需要刷新并检查引用关系。' },
  ])
  const result = c('inbox', 'show').items.find((x) => x.advice)
  assert.equal(result.advice.related, ref)
  assert.equal(result.advice.id, result.id)
  assert.equal(c('analyze').last, 'idle')
  c('candidate', '已验证：保存之前必须校验必填字段并显示错误提示。')
  const adapter = new URL('../tools/codex-cli.ts', import.meta.url).href
  const quota = `import {analyze} from '${url}'
 import {AnalysisError} from '${adapter}'
 let calls=0
 for(let i=0;i<2;i++)await analyze(async()=>{calls++;throw new AnalysisError('quota')})
 console.log(calls)`
  assert.equal(a.run(['--input-type=module', '-e', quota]), '1')
  assert.equal(c('status').analysis.quotaPaused, true)
  assert.equal(c('status').analysis.used, 2)
  assert.equal(git('-C', root + '/data', 'rev-parse', 'HEAD'), head)
})
