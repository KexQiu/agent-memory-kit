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
    const call = (dir, ...args) => {
      const out = execFileSync(process.execPath, [script, ...args], {
        cwd: h + '/' + dir,
        encoding: 'utf8',
        env: { HOME: h, PATH: process.env.PATH, AMK_TEST: 'yes' },
        stdio: 'pipe',
      }).trim()
      return out ? JSON.parse(out) : null
    }
    for (const d of ['app', 'unrelated']) {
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
    return { cli, other: (...args) => call('unrelated', ...args) }
  }
  const a = device('A')
  a.cli('approve', 'shop')
  return {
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
