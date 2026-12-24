import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
const script = path.resolve('tools/cs.ts')
function lab(t) {
  const dir = fs.mkdtempSync('/private/tmp/amk-test-')
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const device = (name) => {
    const h = dir + '/' + name
    fs.mkdirSync(h, { recursive: true })
    return (...args: string[]) =>
      execFileSync(process.execPath, [script, ...args], {
        cwd: h,
        env: { PATH: dir + ':' + process.env.PATH, HOME: h, AMK_TEST: 'yes' },
        stdio: 'pipe',
        encoding: 'utf8',
      })
  }
  const git = (...args) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=fixture',
        '-c',
        'user.email=test@example.invalid',
        '-c',
        'core.hooksPath=/dev/null',
        ...args,
      ],
      {
        cwd: dir,
        env: { HOME: dir, PATH: process.env.PATH },
        stdio: 'pipe',
        encoding: 'utf8',
      },
    ).trim()
  return { dir, device, git }
}
test('跨页发现、无标识旧库、重名拦截、权限失败与只读绑定', (t) => {
  const { dir, device } = lab(t)
  const call = device('one')
  fs.writeFileSync(
    dir + '/gh',
    `#!/usr/bin/env node
 const fs=require('node:fs')
 const args=process.argv.slice(2), p=args[3]
 const m=(name,id)=>({id,full_name:'demo/'+name,name,default_branch:'main',size:1,private:true,visibility:'private'})
 const send=v=>{console.log(JSON.stringify(v));process.exit()}
 if(p==='user')send({login:'demo'})
 if(p==='user/repos'){fs.writeFileSync(__dirname+'/created','yes');process.exit(1)}
 if(p.startsWith('user/repos?')){
 if(fs.existsSync(__dirname+'/offline'))process.exit(1)
 if(!args.includes('--slurp')||!args.includes('--paginate'))process.exit(1)
 send([[m('old',1)],[m('alias',2)]])
 }
 if(p==='repos/demo/old/git/trees/main')send({truncated:false,tree:[{path:'registry'},{path:'memories'}]})
 if(p==='repos/demo/alias/git/trees/main')send({truncated:false,tree:[{path:'.agent-memory-kit.json',mode:'100644',type:'blob',size:100,sha:'blob'}]})
 if(p==='repos/demo/alias/git/blobs/blob')send({encoding:'base64',content:Buffer.from(JSON.stringify({type:'agent-memory-kit',version:1,id:'fixed-id'})).toString('base64')})
 if(p==='repos/demo/alias')send(m('alias',2))
 if(p==='repos/demo/old')send(m('old',1))
 if(p==='repos/demo/alias/commits/main')send({sha:'a'.repeat(40)})
 process.exit(1)
 `,
    { mode: 0o700 },
  )
  const result = JSON.parse(call('vault', 'discover'))
  assert.deepEqual(
    result.matches.map((v) => v.kind),
    ['legacy', 'verified'],
  )
  assert.throws(() => call('vault', 'create', 'new', '--confirm'), /重复/)
  fs.writeFileSync(dir + '/offline', 'x')
  assert.throws(() => call('vault', 'create', 'new', '--confirm'))
  assert(!fs.existsSync(dir + '/created'))
  assert.throws(() => call('vault', 'connect', '../bad'))
  assert.equal(
    JSON.parse(call('vault', 'connect', 'demo/alias', '--read-only')).readOnly,
    true,
  )
  assert.throws(() => call('vault', 'connect', 'demo/old'), /绑定/)
  assert.throws(() => call('vault', 'mark', '--confirm'))
})
test('旧配置无损接入、共享默认与设备覆盖、调度、只读积压隔离', (t) => {
  const { dir, device, git } = lab(t),
    a = device('A'),
    b = device('B')
  const remote = dir + '/data'
  git('init', '-b', 'main', 'seed')
  git('-C', 'seed', 'commit', '--allow-empty', '-m', 'test: seed')
  git('clone', '--bare', 'seed', 'data')
  const settings = dir + '/A/Library/Application Support/AgentMemoryKit'
  fs.mkdirSync(settings, { recursive: true })
  fs.writeFileSync(
    settings + '/settings.json',
    JSON.stringify({ repo: remote, templates: ['a'.repeat(64)] }),
  )
  const status = (c) => JSON.parse(c('status'))
  const config = (c) => JSON.parse(c('config', 'list')).effective
  a('sync')
  assert.equal(status(a).collection, 'template')
  assert.equal(git('-C', 'data', 'rev-list', '--count', 'main'), '1')
  const id = JSON.parse(a('vault', 'mark', '--confirm')).id
  assert.equal(JSON.parse(a('vault', 'mark', '--confirm')).id, id)
  for (const val of ['0', '-1', '4.5', '1441', 'abc'])
    assert.throws(() => a('config', 'set', 'sync.intervalMinutes', val))
  assert.throws(() => a('config', 'set', '__proto__', 'true'))
  assert.throws(() => a('config', 'set', 'sync.readOnly', 'true', '--global'))
  a('config', 'set', 'sync.intervalMinutes', '15', '--global')
  a('config', 'set', 'sharing.rules', 'false', '--global')
  b('init', remote)
  b('sync')
  assert.equal(config(b)['sync.intervalMinutes'], 15)
  assert.equal(status(b).collection, 'manual')
  assert.equal(config(b)['sharing.rules'], false)
  b('config', 'set', 'sync.intervalMinutes', '5')
  a('config', 'set', 'sync.intervalMinutes', '40', '--global')
  b('pull')
  assert.equal(config(b)['sync.intervalMinutes'], 5)
  b('config', 'unset', 'sync.intervalMinutes')
  assert.equal(config(b)['sync.intervalMinutes'], 40)
  b('add', 'global', 'Keep private pending')
  b('config', 'set', 'sync.readOnly', 'true')
  const ref = git('-C', 'data', 'rev-parse', 'main')
  for (const cmd of [
    ['add', 'global', 'no'],
    ['flush'],
    ['approve', 'demo'],
    ['scan'],
    ['config', 'set', 'sharing.skills', 'false', '--global'],
  ])
    assert.throws(() => b(...cmd))
  b('sync')
  assert.equal(status(b).pending, 1)
  assert.equal(git('-C', 'data', 'rev-parse', 'main'), ref)
  a('add', 'global', 'Available on second device')
  confirmAll(a)
  b('tick', '--scheduled')
  assert.equal(JSON.parse(b('list')).length, 0)
  b('sync')
  assert.equal(JSON.parse(b('list')).length, 1)
  b('config', 'set', 'sync.enabled', 'false')
  const before = status(b).lastSuccess
  b('tick', '--scheduled')
  assert.equal(status(b).lastSuccess, before)
  b('config', 'set', 'sync.enabled', 'true')
  const statePath =
    dir + '/B/Library/Application Support/AgentMemoryKit/state.json'
  const data = JSON.parse(fs.readFileSync(statePath, 'utf8'))
  data.lastScheduled = '2000-01-01T00:00:00Z'
  fs.writeFileSync(statePath, JSON.stringify(data))
  b('tick', '--scheduled')
  assert.notEqual(status(b).lastSuccess, before)
  assert.equal(status(b).pending, 1)
  assert.equal(
    JSON.parse(fs.readFileSync(settings + '/settings.json', 'utf8')).templates
      .length,
    1,
  )
})

// 回归用例显式模拟用户已审核当前清单，生产入口不接受无确认的草稿。
function confirmAll(call) {
  const value = (x) => (typeof x === 'string' ? JSON.parse(x) : x)
  const ids = value(call('pending')).map((m) => m.id)
  if (!ids.length) return call('flush')
  const token = value(call('publish', 'preview', ...ids)).confirm
  return call('publish', 'send', ...ids, '--confirm', token)
}
