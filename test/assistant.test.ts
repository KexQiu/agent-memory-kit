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
  confirmAll(a)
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
  confirmAll(a)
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
  confirmAll(a)
  assert.throws(() => other('history', id))
  const args = ['forget', id, id2]
  const token = a('batch', 'preview', ...args).confirm
  b('pull')
  b('edit', id, 'New text')
  confirmAll(b)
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
  confirmAll(a)
  a('move', id, 'global')
  confirmAll(a)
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
  confirmAll(a)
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
  confirmAll(b)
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
  confirmAll(a)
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
  confirmAll(a)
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
  const ids = a('pending').map((x) => x.id)
  a(
    'publish',
    'approve',
    ...ids,
    '--confirm',
    a('publish', 'preview', ...ids).confirm,
  )
  b('pull')
  b('add', 'global', text)
  confirmAll(b)
  const sha = head()
  a('sync')
  a('sync')
  assert.equal(head(), sha)
  assert.equal(a('browse').length, 1)
  assert.equal(a('status').pending, 0)
  other('approve', 'shop')
  const rule = '修改之前检查当前工作区，保留已有的未提交改动。'
  const id = a('add', 'repo', rule)
  confirmAll(a)
  const parent = other('add', 'business', rule)
  confirmAll(other)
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
  confirmAll(a)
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
  confirmAll(a)
  assert.equal(a('browse', 'all', 'all', note).length, 1)
  assert.equal(a('browse', 'business', 'active', note).length, 1)
})
test('上层已停用的固定模板不再从仓库自动复活，保留相反或相近语义', (t) => {
  const { a, other, head } = fixture(t)
  const rule = '排查接口问题时核对真实请求和响应。'
  const id = a('add', 'global', rule)
  confirmAll(a)
  a('forget', id)
  confirmAll(a)
  a('candidate', '出现接口错误时需要检查真实请求和响应是否匹配。')
  a('templates', 'app')
  const sha = head()
  a('sync')
  assert.equal(head(), sha)
  other('approve', 'shop')
  const x = a('add', 'repo', '支付服务必须接受小于 1.5 的有效费率。')
  const y = other('add', 'repo', '支付服务必须接受小于 15 的有效费率。')
  confirmAll(a)
  const audit = a('health', '--vault')
  assert.equal(audit.exact.length, 0)
  assert(audit.similarCount > 0)
  assert.throws(() => a('dedup', 'preview', 'business', x, y))
})

function confirmReview(cli, op, ...args) {
  const plan = cli(op, 'preview', ...args)
  assert.equal(plan.preview, true)
  return cli(op, 'apply', ...args, '--confirm', plan.confirm)
}
const afterDays = (days) =>
  new Date(Date.now() + days * 86400000).toISOString().slice(0, 10)

test('增量审核只保存本机指纹，重复采集幂等，证据、授权和确认值变化保护', (t) => {
  const { a, b, h, session, other, head } = fixture(t)
  other('approve', 'shop')
  const one = '需复查的展厅必须在开馆前一小时完成清点。'
  const two = '特殊场次必须事先安排两名检票人员。'
  session('local-review-test')
  a('candidate', one)
  a('candidate', two)
  session('operator')
  const base = head()
  const dir = h + '/Library/Application Support/AgentMemoryKit/'
  const saved = fs.readFileSync(dir + 'state.json', 'utf8')
  const stats = a('inbox')
  assert.equal(stats.actionable, 2)
  assert(!JSON.stringify(stats).includes(one))
  const view = a('inbox', 'show')
  const [id, second] = view.items.map((x) => x.id)
  assert(!JSON.stringify(view).includes('fingerprint'))
  assert.throws(() => a('inbox', 'preview', 'skipped', id, id))
  assert.throws(() => a('inbox', 'preview', 'skipped', id, second.slice(0, 8)))
  assert.throws(() => other('inbox', 'preview', 'skipped', id))
  assert.throws(() =>
    a('inbox', 'preview', 'deferred', id, '--until', '2025-02-29'),
  )
  const initial = a('inbox', 'preview', 'skipped', id, second)
  assert.equal(fs.readFileSync(dir + 'state.json', 'utf8'), saved)
  assert.throws(() =>
    a('inbox', 'apply', 'skipped', second, id, '--confirm', initial.confirm),
  )
  confirmReview(a, 'inbox', 'skipped', id, second)
  assert.equal(a('inbox').actionable, 0)
  assert.equal(a('distill').available, 0)
  assert.throws(() =>
    a('inbox', 'apply', 'skipped', id, second, '--confirm', initial.confirm),
  )
  confirmReview(a, 'inbox', 'reopen', id)
  assert.equal(a('inbox', 'show').items[0].status, 'reopened')
  confirmReview(a, 'inbox', 'deferred', id, '--until', afterDays(5))
  assert.equal(a('inbox', 'show', 'deferred').matched, 1)
  assert.equal(a('inbox', 'show').matched, 0)
  const state = JSON.parse(fs.readFileSync(dir + 'state.json', 'utf8'))
  const ledger = JSON.stringify(state.candidateReviews)
  assert(
    !ledger.includes('local-review-test') &&
      !ledger.includes(one) &&
      !ledger.includes(two),
  )
  Object.values(state.candidateReviews).find(
    (r: any) => r.decision === 'deferred',
  ).until = afterDays(0)
  fs.writeFileSync(dir + 'state.json', JSON.stringify(state))
  assert.equal(a('inbox').byStatus.due, 1)
  const stale = a('inbox', 'preview', 'skipped', id)
  const msg = view.items[0].text
  session('local-review-test')
  a('candidate', msg)
  assert.equal(a('inbox').byStatus.due, 1)
  session('another-source')
  a('candidate', msg)
  assert.equal(a('inbox', 'show').items[0].status, 'changed')
  assert.throws(() =>
    a('inbox', 'apply', 'skipped', id, '--confirm', stale.confirm),
  )
  assert.equal(a('pending').length, 0)
  assert.equal(head(), base)
  b('pull')
  assert.equal(b('inbox').total, 0)
})

test('跨层采纳和合并只能关联可见的已发布版本，目标变化后只重审有关条目', (t) => {
  const { a, b, other, head } = fixture(t)
  other('approve', 'shop')
  a('candidate', '闭馆前必须先核对场地内的剩余游客人数。')
  a('candidate', '闭馆前必须先确认线下服务台的订单均已结算。')
  const ids = a('inbox', 'show').items.map((v) => v.id)
  const shared = a('add', 'business', '每日闭馆前检查游客和当日订单。')
  const hidden = other('add', 'repo', '其他入口需要安排独立的场地清理。')
  assert.throws(() =>
    a('inbox', 'preview', 'accepted', ids[0], '--memory', shared),
  )
  confirmAll(a)
  const base = head()
  assert.throws(() =>
    a('inbox', 'preview', 'merged', ...ids, '--memory', hidden),
  )
  confirmReview(a, 'inbox', 'accepted', ids[0], '--memory', shared)
  confirmReview(a, 'inbox', 'merged', ids[1], '--memory', shared)
  assert.equal(a('inbox').byStatus.accepted, 1)
  assert.equal(a('inbox').byStatus.merged, 1)
  assert.equal(a('distill').available, 0)
  assert.equal(head(), base)
  b('pull')
  b('edit', shared, '先核对当日订单，再检查馆内的游客。')
  confirmAll(b)
  a('pull')
  assert.equal(a('inbox').byStatus.changed, 2)
  confirmReview(a, 'inbox', 'merged', ...ids, '--memory', shared)
  assert.equal(a('inbox').actionable, 0)
  a('forget', shared)
  confirmAll(a)
  assert.equal(a('inbox').actionable, 2)
  assert(!JSON.stringify(a('inbox', 'show')).includes(shared))
})

test('时效分类只修改指定记忆，跨设备保留，兼容旧数据和显式复核', (t) => {
  const { a, b, other, head } = fixture(t)
  const id = a('add', 'repo', '当日通行手环由现场入口核验。')
  confirmAll(a)
  b('pull')
  assert.equal(b('freshness').byKind.legacy, 1)
  const draft = a('add', 'global', '仅供下次会议核对的排班草稿。')
  const base = head()
  const args = [id, 'temporary', afterDays(2)]
  const stale = a('freshness', 'preview', ...args)
  assert.throws(() => a('freshness', 'preview', id, 'temporary', 'never'))
  assert.throws(() => a('freshness', 'preview', id, 'rule', afterDays(0)))
  assert.throws(() =>
    a('freshness', 'preview', id, 'implementation', '2099-02-29'),
  )
  assert.throws(() => other('freshness', 'preview', ...args))
  assert.equal(head(), base)
  confirmReview(b, 'freshness', id, 'incident', afterDays(1))
  assert.throws(() =>
    a('freshness', 'apply', ...args, '--confirm', stale.confirm),
  )
  assert.equal(a('list').length, 0)
  assert.equal(a('overview').retrievable, 0)
  assert.equal(a('browse')[0].timing.state, 'historical')
  assert.equal(a('pending')[0].id, draft)
  assert.equal(b('browse', 'global').length, 0)
  confirmReview(a, 'freshness', ...args)
  assert.equal(a('list')[0].timing.kind, 'temporary')
  a('cancel', draft)
  a('edit', id, '以当日手环为准，核对预约入场时间。')
  assert.throws(() => a('freshness', 'preview', id, 'rule', 'never'))
  confirmAll(a)
  b('pull')
  assert.equal(b('browse')[0].timing.until, args[2])
  const frozen = b('freshness', 'preview', id, 'rule', 'never')
  b('config', 'set', 'sync.readOnly', 'true')
  assert.throws(
    () =>
      b('freshness', 'apply', id, 'rule', 'never', '--confirm', frozen.confirm),
    /只读/,
  )
  confirmReview(a, 'freshness', id, 'rule', 'never')
  assert.equal(a('history', id).revisions.at(-1).timing.kind, 'legacy')
  assert.equal(a('list')[0].timing.until, null)
})

test('提炼入队后仅在同步成功时采纳，撤回可见，证据增加后重新审核而不重复发布', (t) => {
  const { a, session, h } = fixture(t)
  const note = '展馆入口每天必须提前十分钟打开通道。'
  session('early')
  a('candidate', note)
  const id = a('inbox', 'show').items[0].id
  const queue = () =>
    a('distill', 'queue', id, '--confirm', a('distill', 'preview', id).confirm)
  const first = queue()
  assert.equal(a('inbox').byStatus.queued, 1)
  assert.throws(() => a('inbox', 'preview', 'skipped', id))
  a('cancel', first.id)
  assert.equal(a('inbox').byStatus.new, 1)
  const q = queue()
  confirmAll(a)
  assert.equal(a('inbox').byStatus.accepted, 1)
  session('later')
  a('candidate', note)
  assert.equal(a('inbox').byStatus.changed, 1)
  assert.equal(a('distill').available, 0)
  confirmReview(a, 'inbox', 'accepted', id, '--memory', q.id)
  assert.equal(a('inbox').actionable, 0)
  const dir = h + '/Library/Application Support/AgentMemoryKit'
  const raw = fs.readFileSync(
    dir + '/mirror/memories/projects/shop/repositories/app/' + q.id + '.md',
    'utf8',
  )
  assert(!/fingerprint|candidateReviews|localProof|early|later/.test(raw))
  const preview = a('inbox', 'preview', 'skipped', id)
  a('config', 'set', 'sync.readOnly', 'true')
  assert.throws(
    () => a('inbox', 'apply', 'skipped', id, '--confirm', preview.confirm),
    /只读/,
  )
})

test('UTC 到期日、历史事件和异常分类不作为当前经验，复核提示保留长期规则', async () => {
  const { timing, recallable } = await import('../tools/freshness.ts')
  const make = (kind) => ({
    freshness: { kind, checkedOn: afterDays(-1), until: afterDays(0) },
  })
  assert.equal(timing(make('implementation')).state, 'due')
  assert(recallable(make('rule')))
  assert(!recallable(make('temporary')))
  assert(!recallable(make('incident')))
  assert(!recallable(make('invalid')))
  assert(recallable({}))
})
test('过期项从检索排除，体检仍提示，旧库条目与到期条目不能误合并', (t) => {
  const { a, other, h, head } = fixture(t)
  other('approve', 'shop')
  const text = '节庆时段只允许预约观众使用快速入口。'
  const id = a('add', 'repo', text)
  const sibling = other('add', 'repo', text)
  const another = a('add', 'repo', '客流过高时请优先启用备用通道。')
  confirmAll(a)
  const before = head()
  // 只在合成的离线副本中回放已过期状态，跨日期测试不更改系统时钟。
  const file =
    h +
    '/Library/Application Support/AgentMemoryKit/mirror/memories/projects/shop/repositories/app/' +
    id +
    '.md'
  const [header, ...body] = fs.readFileSync(file, 'utf8').split('\n')
  const meta = JSON.parse(header)
  meta.freshness = {
    kind: 'temporary',
    checkedOn: afterDays(-2),
    until: afterDays(-1),
  }
  fs.writeFileSync(file, [JSON.stringify(meta), ...body].join('\n'))
  assert.equal(a('list', text).length, 0)
  assert.equal(a('browse', 'repo', 'active', text)[0].timing.state, 'expired')
  assert.deepEqual(a('health').timing.expiredIds, [id])
  assert.equal(a('freshness', 'show').items[0].id, id)
  assert.equal(a('overview').retrievable, 1)
  assert.throws(() => a('dedup', 'preview', 'business', id, sibling), /时效/)
  assert.throws(() => a('batch', 'preview', 'merge', id, another), /时效/)
  assert.equal(head(), before)
})

test('只改时效不重审采纳或合并，预览仍须更新，编辑后续期不会抹去正文变化', (t) => {
  const { a, b, h, head } = fixture(t)
  a('candidate', '每日开馆前必须核对两个检票口的排班信息。')
  a('candidate', '夜间开放前必须确认每个检票口都有人值班。')
  const ids = a('inbox', 'show').items.map((m) => m.id)
  const note = a('add', 'business', '每次开放前，核对检票口 A 的排班。')
  confirmAll(a)
  confirmReview(a, 'inbox', 'accepted', ids[0], '--memory', note)
  confirmReview(a, 'inbox', 'merged', ids[1], '--memory', note)
  const stale = a('inbox', 'preview', 'skipped', ...ids)
  const file = h + '/Library/Application Support/AgentMemoryKit/state.json'
  const ledger = () =>
    JSON.parse(fs.readFileSync(file, 'utf8')).candidateReviews
  const before = ledger()
  b('pull')
  confirmReview(b, 'freshness', note, 'implementation', afterDays(30))
  confirmReview(b, 'freshness', note, 'rule', 'never')
  a('pull')
  const sha = head()
  const snapshot = fs.readFileSync(file, 'utf8')
  assert.equal(a('inbox').actionable, 0)
  assert.equal(a('inbox').byStatus.accepted, 1)
  assert.equal(a('inbox').byStatus.merged, 1)
  assert(a('inbox', 'show', 'all').items.every((v) => v.memoryRevision === 3))
  assert.equal(a('distill').available, 0)
  assert.deepEqual(ledger(), before)
  assert.equal(fs.readFileSync(file, 'utf8'), snapshot)
  assert.equal(head(), sha)
  assert.throws(
    () => a('inbox', 'apply', 'skipped', ...ids, '--confirm', stale.confirm),
    /失效/,
  )
  // 去重会忽略大小写和标点，审核仍需检查原文是否变化。
  b('edit', note, '每次开放前，核对检票口 a 的排班。')
  confirmAll(b)
  confirmReview(b, 'freshness', note, 'temporary', afterDays(3))
  a('pull')
  assert.equal(a('inbox').byStatus.changed, 2)
  confirmReview(a, 'inbox', 'accepted', ids[0], '--memory', note)
  assert.deepEqual(
    a('inbox', 'show').items.map((x) => x.id),
    [ids[1]],
  )
  a('move', note, 'global')
  confirmAll(a)
  assert.equal(a('inbox').byStatus.changed, 2)
})

test('旧台账用本地历史核对多次调期，保持只读，历史缺失或正文变化时不静默放行', (t) => {
  const { a, b, h, head } = fixture(t)
  a('candidate', '展馆闭馆之前必须核对所有展厅的清场信息。')
  a('candidate', '晚间活动结束必须再次核对场地清理情况。')
  const ids = a('inbox', 'show').items.map((m) => m.id)
  const id = a('add', 'repo', '闭馆前必须检查 A 区。')
  confirmAll(a)
  confirmReview(a, 'inbox', 'accepted', ids[0], '--memory', id)
  confirmReview(a, 'inbox', 'merged', ids[1], '--memory', id)
  const dir = h + '/Library/Application Support/AgentMemoryKit'
  const file = dir + '/state.json'
  // 模拟从 v0.5.0 直接升级，先前发布与人工合并都没有正文摘要。
  const state = JSON.parse(fs.readFileSync(file, 'utf8'))
  for (const decision of Object.values(state.candidateReviews) as any[]) {
    assert.match(decision.memoryDigest, /^[a-f0-9]{64}$/)
    delete decision.memoryDigest
  }
  fs.writeFileSync(file, JSON.stringify(state))
  b('pull')
  confirmReview(b, 'freshness', id, 'incident', afterDays(7))
  b('add', 'global', '无关的博物馆活动记录。')
  confirmAll(b)
  confirmReview(b, 'freshness', id, 'implementation', afterDays(60))
  a('pull')
  const sha = head()
  const saved = fs.readFileSync(file, 'utf8')
  const view = a('inbox', 'show', 'all')
  assert.equal(view.actionable, 0)
  assert.equal(view.byStatus.accepted, 1)
  assert.equal(view.byStatus.merged, 1)
  assert(!/memoryDigest|检查 A 区/.test(JSON.stringify(view)))
  assert.equal(fs.readFileSync(file, 'utf8'), saved)
  assert.equal(head(), sha)
  // 旧库历史无法访问时保守返回待审，不能把缺失的历史当成调期。
  const git = dir + '/mirror/.git'
  fs.renameSync(git, git + '-offline')
  try {
    assert.equal(a('inbox').byStatus.changed, 2)
  } finally {
    fs.renameSync(git + '-offline', git)
  }
  b('edit', id, '闭馆前必须检查 a 区。')
  confirmAll(b)
  confirmReview(b, 'freshness', id, 'rule', 'never')
  a('pull')
  assert.equal(a('inbox').byStatus.changed, 2)
  assert.deepEqual(
    JSON.parse(fs.readFileSync(file, 'utf8')).candidateReviews,
    state.candidateReviews,
  )
})

test('自动采纳只保留本机摘要，过期与异常仍提示到期，续期后保留审核决定', (t) => {
  const { a, session, h } = fixture(t)
  const msg = '巡检人员每次闭馆后必须核验展厅的门锁。'
  a('candidate', msg)
  const id = a('inbox', 'show').items[0].id
  const queued = a(
    'distill',
    'queue',
    id,
    '--confirm',
    a('distill', 'preview', id).confirm,
  )
  confirmAll(a)
  const dir = h + '/Library/Application Support/AgentMemoryKit'
  const ledger = JSON.parse(
    fs.readFileSync(dir + '/state.json', 'utf8'),
  ).candidateReviews
  const target = Object.values(ledger)[0] as any
  assert.match(target.memoryDigest, /^[a-f0-9]{64}$/)
  assert(!JSON.stringify(ledger).includes(msg))
  confirmReview(a, 'freshness', queued.id, 'temporary', afterDays(7))
  assert.equal(a('inbox').byStatus.accepted, 1)
  const file =
    dir + '/mirror/memories/projects/shop/repositories/app/' + queued.id + '.md'
  const raw = fs.readFileSync(file, 'utf8')
  assert(!raw.includes('memoryDigest') && !raw.includes(target.memoryDigest))
  const [header, ...body] = raw.split('\n')
  const meta = JSON.parse(header)
  for (const kind of [
    'temporary',
    'implementation',
    'rule',
    'incident',
    'invalid',
  ]) {
    meta.freshness = { kind, checkedOn: afterDays(-1), until: afterDays(0) }
    fs.writeFileSync(file, [JSON.stringify(meta), ...body].join('\n'))
    assert.equal(a('inbox').byStatus.due, 1)
    assert.equal(a('freshness').actionable, 1)
  }
  fs.writeFileSync(file, raw)
  confirmReview(a, 'freshness', queued.id, 'rule', 'never')
  assert.equal(a('inbox').actionable, 0)
  session('new-source')
  a('candidate', msg)
  assert.equal(a('inbox').byStatus.changed, 1)
})

// 回归用例显式模拟用户已审核当前清单，生产入口不接受无确认的草稿。
function confirmAll(call) {
  const value = (x) => (typeof x === 'string' ? JSON.parse(x) : x)
  const ids = value(call('pending')).map((m) => m.id)
  if (!ids.length) return call('flush')
  const token = value(call('publish', 'preview', ...ids)).confirm
  return call('publish', 'send', ...ids, '--confirm', token)
}
