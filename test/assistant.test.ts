import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
const script = path.resolve('tools/cs.ts')
function fixture(t) {
  const root = fs.mkdtempSync('/private/tmp/amk-test-')
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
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
        cwd: root,
        encoding: 'utf8',
        env: { HOME: root, PATH: process.env.PATH },
        stdio: 'pipe',
      },
    ).trim()
  git('init', '-b', 'main', 'seed')
  git('-C', 'seed', 'commit', '--allow-empty', '-m', 'test: initial')
  git('clone', '--bare', 'seed', 'data')
  function device(n) {
    const h = root + '/' + n
    let sid = 'fixture'
    const call = (dir, ...args) => {
      const out = execFileSync(process.execPath, [script, ...args], {
        cwd: h + '/' + dir,
        encoding: 'utf8',
        env: {
          HOME: h,
          PATH: process.env.PATH,
          AMK_TEST: 'yes',
          CODEX_THREAD_ID: sid,
        },
        stdio: 'pipe',
      }).trim()
      return out ? JSON.parse(out) : null
    }
    for (const d of ['app', 'unrelated', 'remote']) {
      git('init', '-b', 'main', h + '/' + d)
      git(
        '-C',
        h + '/' + d,
        'remote',
        'add',
        'origin',
        'https://example.org/demo/' + d + '.git',
      )
    }
    const cli = (...args) => call('app', ...args)
    cli('init', root + '/data')
    return {
      cli,
      other: (...args) => call('unrelated', ...args),
      remote: (...args) => call('remote', ...args),
      session: (id) => {
        sid = id
      },
      h,
    }
  }
  const a = device('A')
  a.cli('approve', 'shop')
  return {
    remote: a.remote,
    session: a.session,
    h: a.h,
    a: a.cli,
    other: a.other,
    b: device('B').cli,
    head: () => git('-C', 'data', 'rev-parse', 'HEAD'),
  }
}
test('概览和体检只读，预览后合并，不发送无关队列，批量恢复和停用', (t) => {
  const { a, other, head } = fixture(t)
  const first = a('add', 'repo', '购物车提交前必须先校验商品库存和订单号')
  const second = a('add', 'repo', '购物车提交前必须先校验商品库存和订单编号')
  const globalId = a('add', 'global', 'Use English identifiers')
  a('add', 'business', 'Use standard order numbers')
  a('flush')
  const pending = a('add', 'repo', 'Unrelated draft')
  const sha = head()
  assert.deepEqual(a('overview').counts, { repo: 2, business: 1, global: 1 })
  assert.equal(a('overview').device.pending, 1)
  assert.equal(a('health').similarCount, 1)
  assert.equal(other('health').similarCount, 0)
  assert.equal(a('browse', 'repo', 'active', '购物车').length, 2)
  assert.throws(() => a('batch', 'preview', 'merge', first, globalId))
  assert.throws(() => a('batch', 'preview', 'merge', first, first))
  const cmd = [
    'merge',
    first,
    second,
    '--text',
    '购物车提交前校验商品库存及订单号',
  ]
  const preview = a('batch', 'preview', ...cmd)
  assert(preview.preview)
  assert.throws(() =>
    a('batch', 'preview', ...cmd, '--confirm', preview.confirm),
  )
  assert.throws(() => a('batch', 'apply', ...cmd))
  assert.throws(() => a('batch', ...cmd, '--confirm', preview.confirm))
  assert.throws(
    () =>
      a(
        'batch',
        'apply',
        ...cmd.slice(0, -1),
        '改变了正文',
        '--confirm',
        preview.confirm,
      ),
    /失效/,
  )
  assert.equal(head(), sha)
  assert.throws(() => a('batch', 'apply', ...cmd, '--confirm', 'wrong'))
  assert.equal(head(), sha)
  assert.equal(
    a('batch', 'apply', ...cmd, '--confirm', preview.confirm).changed,
    2,
  )
  assert.equal(a('pending')[0].id, pending)
  assert.equal(a('browse', 'repo', 'disabled')[0].id, second)
  assert.equal(a('overview').counts.repo, 1)
  assert.equal(a('history', first).revisions.length, 2)
  assert.equal(a('history', second).revisions[0].status, 'disabled')
  assert.throws(() => a('batch', 'apply', ...cmd, '--confirm', preview.confirm))
  a('restore', second)
  a('cancel', pending)
  a('flush')
  for (const action of ['forget', 'restore']) {
    const args = [action, first, second]
    const p = a('batch', 'preview', ...args)
    assert.equal(
      a('batch', 'apply', ...args, '--confirm', p.confirm).changed,
      2,
    )
  }
  assert.equal(a('browse', 'repo').length, 2)
  a('pause')
  assert.equal(a('overview').counts, null)
  assert.throws(() => a('history', first))
})
test('历史不泄露移动前的私有正文，拒绝陈旧、只读和冲突预览', (t) => {
  const { a, b, other, head } = fixture(t)
  const id = a('add', 'repo', 'Private original')
  const id2 = a('add', 'repo', 'Second note')
  a('flush')
  assert.throws(() => other('history', id))
  const args = ['forget', id, id2]
  const token = a('batch', 'preview', ...args).confirm
  b('pull')
  b('edit', id, 'New text')
  b('flush')
  const sha = head()
  assert.throws(() => a('batch', 'apply', ...args, '--confirm', token), /失效/)
  assert.equal(head(), sha)
  a('config', 'set', 'sync.readOnly', 'true')
  assert.throws(
    () =>
      a(
        'batch',
        'apply',
        ...args,
        '--confirm',
        a('batch', 'preview', ...args).confirm,
      ),
    /只读/,
  )
  a('config', 'unset', 'sync.readOnly')
  a('edit', id, 'Public text')
  assert.throws(() => a('batch', 'preview', ...args), /待发/)
  a('flush')
  a('move', id, 'global')
  a('flush')
  assert.equal(a('history', id).revisions.length, 4)
  const view = other('history', id)
  assert.equal(view.revisions.length, 1)
  assert.equal(view.revisions[0].text, 'Public text')
  assert.throws(() => a('history', '../escape'))
})
test('跨业务同文分组、跨层复用、权限和过期保护，合并只提交选中项', (t) => {
  const { a, b, other, remote, head } = fixture(t)
  other('approve', 'shop')
  remote('approve', 'abroad')
  const rule = '提交订单必须先验证订单号和商品库存'
  const x = a('add', 'repo', rule),
    y = other('add', 'repo', rule),
    z = remote('add', 'repo', rule)
  const near = other('add', 'repo', rule + '数量')
  a('flush')
  const draft = a('add', 'global', 'An unrelated offline draft')
  const base = head()
  assert.equal(a('health').exact.length, 0)
  const local = a('health', '--business')
  assert.equal(local.total, 3)
  assert.equal(local.exact[0].suggestedScope, 'business')
  assert(local.similarCount >= 1)
  const all = a('health', '90', '--vault')
  assert.equal(all.total, 4)
  assert.equal(all.extraCopies, 2)
  assert.equal(all.exact[0].suggestedScope, 'global')
  assert(!JSON.stringify(all).includes(rule))
  assert.throws(() => a('dedup', 'preview', 'business', x, z))
  assert.throws(() => a('dedup', 'preview', 'business', x, near))
  assert.throws(() => remote('dedup', 'preview', 'global', x, y))
  const ids = ['business', x, y]
  const p = a('dedup', 'preview', ...ids)
  assert(p.create && p.expandsVisibility)
  assert.equal(head(), base)
  assert.throws(() => a('dedup', 'preview', ...ids, '--confirm', p.confirm))
  assert.throws(() =>
    a('dedup', 'apply', 'global', x, y, '--confirm', p.confirm),
  )
  b('pull')
  b('config', 'set', 'sync.readOnly', 'true')
  assert.throws(
    () => b('dedup', 'apply', ...ids, '--confirm', p.confirm),
    /只读/,
  )
  b('config', 'unset', 'sync.readOnly')
  b('add', 'repo', 'Second device made a change')
  b('flush')
  assert.throws(
    () => a('dedup', 'apply', ...ids, '--confirm', p.confirm),
    /失效/,
  )
  const fresh = a('dedup', 'preview', ...ids)
  assert.equal(
    a('dedup', 'apply', ...ids, '--confirm', fresh.confirm).changed,
    3,
  )
  assert.equal(a('pending')[0].id, draft)
  assert.equal(a('history', x).revisions[0].status, 'disabled')
  assert.equal(other('browse', 'business')[0].text, rule)
  assert.equal(remote('browse', 'business').length, 0)
  assert.equal(a('add', 'repo', rule), '已有上层记忆')
  const cmd = ['global', fresh.keep, z]
  const g = a('dedup', 'preview', ...cmd)
  a('dedup', 'apply', ...cmd, '--confirm', g.confirm)
  assert.equal(remote('browse', 'global')[0].text, rule)
  assert.equal(remote('health', '--vault').extraCopies, 0)
  assert.equal(a('pending').length, 1)
  assert.equal(remote('add', 'business', rule), '已有上层记忆')
  assert.throws(() => a('dedup', 'apply', ...cmd, '--confirm', g.confirm))
})
test('本机提炼按来源与会话归组，脱敏预览、撤回、重验来源及同步', (t) => {
  const { a, b, session, other, h, head } = fixture(t)
  other('approve', 'shop')
  const note = '只允许核销已付款且未退款的展馆预约订单。'
  const edited = '展馆核销时必须确认订单已付款且未退款。'
  const before = head()
  session('one')
  a('candidate', '已验证：' + note)
  a('candidate', '本地参考不要外发，必须保留在个人设备。')
  session('two')
  a('candidate', note)
  session('three')
  const stats = a('distill')
  assert.deepEqual(stats, { total: 1, available: 1, covered: 0 })
  assert(!JSON.stringify(stats).includes(note))
  assert.equal(other('distill').total, 0)
  const [item] = a('distill', 'show').items
  assert.equal(item.sessions, 2)
  assert.equal(item.kind, 'constraint')
  assert.equal(item.text, note)
  const args = [item.id, '--text', edited]
  const p = a('distill', 'preview', ...args)
  assert.equal(p.text, edited)
  assert.throws(() => a('distill', 'queue', item.id, '--confirm', p.confirm))
  assert.throws(() =>
    a('distill', 'preview', item.id, '--text', 'private password=unsafe'),
  )
  assert.throws(() => a('distill', 'queue', ...args))
  a('config', 'set', 'sync.readOnly', 'true')
  assert.throws(
    () => a('distill', 'queue', ...args, '--confirm', p.confirm),
    /只读/,
  )
  a('config', 'unset', 'sync.readOnly')
  const queued = a('distill', 'queue', ...args, '--confirm', p.confirm)
  assert.equal(head(), before)
  assert.equal(a('distill').available, 0)
  a('cancel', queued.id)
  assert.equal(a('distill').available, 1)
  a(
    'distill',
    'queue',
    ...args,
    '--confirm',
    a('distill', 'preview', ...args).confirm,
  )
  a('flush')
  b('pull')
  assert.equal(b('browse')[0].text, edited)
  assert.equal(a('distill').covered, 1)
  assert.equal(other('browse').length, 0)
  session('four')
  a('candidate', '场馆闭馆前必须完成当天的入场统计。')
  session('five')
  const id = a('distill', 'show').items[0].id
  const token = a('distill', 'preview', id).confirm
  a('distill', 'queue', id, '--confirm', token)
  const version = head()
  execFileSync(process.execPath, [script, 'hook'], {
    cwd: h + '/app',
    env: { HOME: h, PATH: process.env.PATH, AMK_TEST: 'yes' },
    input: JSON.stringify({
      session_id: 'four',
      prompt: '仅限本机',
      cwd: h + '/app',
      hook_event_name: 'UserPromptSubmit',
    }),
  })
  a('flush')
  assert.equal(head(), version)
  assert.equal(a('status').review, 1)
  assert.equal(a('distill').available, 0)
})
test('上层已覆盖时阻止模板再生，离线积压按刷新后的快照复核', (t) => {
  const { a, b, other, head } = fixture(t)
  const text = '排查线上差异时先核对实际部署版本。'
  a('candidate', '排障前必须先核对实际部署情况和产品版本。')
  a('templates', 'app')
  a('add', 'business', text)
  b('pull')
  b('add', 'global', text)
  b('flush')
  const sha = head()
  a('sync')
  a('sync')
  assert.equal(head(), sha)
  assert.equal(a('browse').length, 1)
  assert.equal(a('status').pending, 0)
  other('approve', 'shop')
  const rule = '修改之前检查当前工作区，保留已有的未提交改动。'
  const id = a('add', 'repo', rule)
  a('flush')
  const parent = other('add', 'business', rule)
  other('flush')
  const plan = a('dedup', 'preview', 'business', id, parent)
  assert(!plan.create)
  assert.equal(plan.keep, parent)
  assert.equal(
    a('dedup', 'apply', 'business', id, parent, '--confirm', plan.confirm)
      .changed,
    1,
  )
  assert.equal(a('health', '--vault').extraCopies, 0)
  a('pause')
  assert.throws(() => a('health', '--vault'))
  assert.throws(() => a('distill'))
})
test('提炼不外发证据，改写后再次命中同文不重复推荐，手动补齐上层可合并同批队列', (t) => {
  const { a, session, h } = fixture(t)
  const text = '剧场座位锁定后必须在十五分钟内完成付款。'
  session('evidence-A')
  a('candidate', '已验证：' + text)
  const item = a('distill', 'show').items[0]
  const cmd = [item.id, '--text', '座位锁定后必须在十五分钟内支付订单。']
  const old = a('distill', 'preview', ...cmd)
  session('evidence-B')
  a('candidate', text)
  assert.throws(
    () => a('distill', 'queue', ...cmd, '--confirm', old.confirm),
    /失效/,
  )
  const q = a(
    'distill',
    'queue',
    ...cmd,
    '--confirm',
    a('distill', 'preview', ...cmd).confirm,
  )
  a('flush')
  const dir =
    h +
    '/Library/Application Support/AgentMemoryKit/mirror/memories/projects/shop/repositories/app/'
  const out = fs.readFileSync(dir + q.id + '.md', 'utf8')
  assert(
    !out.includes('localProof') &&
      !out.includes('evidence-A') &&
      !out.includes(text),
  )
  session('evidence-C')
  a('candidate', text)
  assert.equal(a('distill').available, 0)
  const note = '优惠码必须绑定下单时选择的展馆。'
  a('add', 'repo', note)
  a('add', 'business', note)
  a('flush')
  assert.equal(a('browse', 'all', 'all', note).length, 1)
  assert.equal(a('browse', 'business', 'active', note).length, 1)
})
test('上层已停用的固定模板不再从仓库自动复活，保留相反或相近语义', (t) => {
  const { a, other, head } = fixture(t)
  const rule = '排查接口问题时核对真实请求和响应。'
  const id = a('add', 'global', rule)
  a('flush')
  a('forget', id)
  a('flush')
  a('candidate', '出现接口错误时需要检查真实请求和响应是否匹配。')
  a('templates', 'app')
  const sha = head()
  a('sync')
  assert.equal(head(), sha)
  other('approve', 'shop')
  const x = a('add', 'repo', '支付服务必须接受小于 1.5 的有效费率。')
  const y = other('add', 'repo', '支付服务必须接受小于 15 的有效费率。')
  a('flush')
  const audit = a('health', '--vault')
  assert.equal(audit.exact.length, 0)
  assert(audit.similarCount > 0)
  assert.throws(() => a('dedup', 'preview', 'business', x, y))
})
