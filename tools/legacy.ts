// v0.6.1 原地升级只接管已登记的任务，不能把手工编辑的启动命令、环境或脚本当作可信配置。
import { isDeepStrictEqual } from 'node:util'
import {
  fs,
  check,
  load,
  join,
  path,
  home,
  run,
  hash,
  read,
  write,
} from './base.ts'
import { loopback } from './network.ts'
import { stat } from './packages.ts'

const name = 'local.agent-memory-kit.plist'
export const taskPath = path.join(home, 'Library/LaunchAgents', name)
const original = join('entry', name)
const parse = (p: string) =>
  JSON.parse(run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', p]))
export function networkPlan() {
  const record = load('install.json').items?.[taskPath]
  if (!record && !stat(taskPath)) return { status: 'new' }
  check(
    record?.id === 'launchd' &&
      stat(taskPath)?.isFile() &&
      fs.realpathSync(taskPath) === taskPath,
    '任务来源异常，保留原件',
  )
  const current = hash(fs.readFileSync(taskPath))
  if (record.after === current) return { status: 'unchanged' }
  check(
    stat(original)?.isFile() &&
      fs.realpathSync(original) === original &&
      hash(fs.readFileSync(original)) === record.after,
    '无法验证原始任务',
  )
  const { EnvironmentVariables: env, ...rest } = parse(taskPath)
  check(
    isDeepStrictEqual(rest, parse(original)) &&
      env &&
      Object.keys(env).sort().join(',') === 'HTTPS_PROXY,HTTP_PROXY',
    '存在网络以外的任务改动，保留原件',
  )
  const proxy = loopback(env.HTTPS_PROXY)
  check(
    proxy && proxy === loopback(env.HTTP_PROXY),
    '旧代理不是一致的无凭据本机地址',
  )
  const changes = {
    'network.mode': 'proxy',
    'network.scope': 'all',
    'network.proxy': proxy,
  }
  const settings = load('settings.json')
  for (const [key, v] of Object.entries(changes))
    check(
      !Object.hasOwn(settings.device || {}, key) || settings.device[key] === v,
      '现有网络偏好与旧任务不一致',
    )
  const confirm = hash(
    JSON.stringify([taskPath, current, record.after, changes, settings]),
  )
  return {
    status: 'migrate',
    changes,
    confirm,
    backup: join('backups', 'network-' + current + '.plist'),
  }
}

export function restoreTask(plan, stock: string) {
  const bytes = fs.readFileSync(taskPath)
  check(
    hash(bytes) === path.basename(plan.backup).slice(8, -6) &&
      hash(read(stock)) === load('install.json').items[taskPath].after,
    '任务版本已变化',
  )
  if (!stat(plan.backup)) write(plan.backup, bytes)
  check(
    stat(plan.backup)?.isFile() &&
      fs.readFileSync(plan.backup).equals(bytes) &&
      fs.readFileSync(taskPath).equals(bytes),
    '任务备份或落点已变化',
  )
  write(taskPath, fs.readFileSync(stock))
}

// 只读打开本机自己的 AGENTS.md，绝不沿旧备份链接写回。失败、歧义或漂移都保留现场。
export function legacyBase(prev, active: string, dest: string) {
  if (!prev.had) return { text: '', strategy: 'none' }
  const backup = prev.backup
  check(
    typeof backup === 'string' &&
      path.dirname(backup) === join('backups') &&
      fs.realpathSync(path.dirname(backup)) === join('backups'),
    '旧备份目录异常',
  )
  const linked = stat(backup)?.isSymbolicLink()
  const target = linked
    ? path.resolve(path.dirname(dest), fs.readlinkSync(backup))
    : backup
  const meta = stat(target)
  check(
    meta?.isFile() &&
      meta.nlink === 1 &&
      meta.uid === process.getuid() &&
      meta.size <= 256000 &&
      fs.realpathSync(target) === target &&
      (!linked ||
        (target.startsWith(home + '/') &&
          path.basename(target) === 'AGENTS.md')),
    '原始备份缺失或不可信',
  )
  const bytes = fs.readFileSync(target)
  const text = bytes.toString('utf8')
  check(
    Buffer.from(text).equals(bytes) && !text.includes('\0'),
    '备份编码不支持',
  )
  const identity = hash(
    JSON.stringify([
      target,
      linked ? fs.readlinkSync(backup) : '',
      hash(bytes),
    ]),
  )
  // 仅在整份内容已被旧共享快照覆盖时去重。不能把远端新文本用作删除本机规则的依据。
  const trim = (s: string) => s.replaceAll('\r\n', '\n').trimEnd()
  const local = trim(text),
    current = trim(active)
  const duplicate =
    local === current ||
    (local + '\n\x60\x60\x60' === current &&
      local.split('\n').filter((x) => x.startsWith('\x60\x60\x60')).length %
        2 ===
        1)
  return {
    text: duplicate ? '' : text,
    strategy: duplicate ? 'already-shared' : 'preserve',
    identity,
    linked,
    original: text,
  }
}
