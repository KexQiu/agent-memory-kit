import {
  check,
  load,
  save,
  refresh,
  commit,
  repo,
  state,
  generic,
} from './base.ts'
import { networkDefaults, networkSettings } from './network.ts'
export const policyFile = 'amk-settings.json'
export const categories = [
  'workspace',
  'deployment',
  'requests',
  'completion',
  'worktree',
]
const defaults = {
  ...networkDefaults,
  'sync.intervalMinutes': 60,
  'sync.readOnly': false,
  'sync.enabled': true,
  'memory.autoCollect': true,
  'memory.mode': 'template',
  'memory.categories': categories,
  'sharing.skills': true,
  'sharing.rules': true,
  'sharing.agents': true,
  'device.name': '',
  'discovery.personal': false,
  'discovery.project': false,
  'analysis.enabled': false,
  'analysis.batchLimit': 4,
}
function validate(key: string, value: any, shared: boolean) {
  check(Object.hasOwn(defaults, key), '未知配置项')
  // 远端只能提供默认值，不能授予本机写权限、启用扫描或改变设备身份。
  if (shared)
    check(
      !['sync.readOnly', 'sync.enabled', 'device.name'].includes(key) &&
        !/^(analysis|discovery|network)\./.test(key),
      '仅限设备配置',
    )
  if (key.startsWith('network.'))
    check(typeof value === 'string', '网络参数必须为字符串')
  else if (key === 'analysis.batchLimit')
    check(
      Number.isInteger(value) && value >= 1 && value <= 24,
      '每日批次范围 1–24',
    )
  else if (key === 'sync.intervalMinutes')
    check(
      Number.isInteger(value) && value >= 1 && value <= 1440,
      '间隔必须是 1 到 1440 的整数分钟',
    )
  else if (key === 'memory.mode')
    check(
      ['manual', 'local', 'template'].includes(value),
      '采集模式为 manual/local/template',
    )
  else if (key === 'memory.categories')
    check(
      Array.isArray(value) &&
        value.length > 0 &&
        new Set(value).size === value.length &&
        value.every((x) => categories.includes(x)),
      '无效的采集分类',
    )
  else if (key === 'device.name')
    check(
      typeof value === 'string' &&
        value.length <= 64 &&
        !/[\x00-\x1f]/.test(value),
      '设备名最长 64 字符',
    )
  else check(typeof value === 'boolean', '布尔值必须是 true 或 false')
}
function checked(obj: any, shared: boolean) {
  check(obj && typeof obj === 'object' && !Array.isArray(obj), '配置格式错误')
  for (const [k, v] of Object.entries(obj)) validate(k, v, shared)
  if (!shared) networkSettings(obj)
  return obj
}
function sharedSettings() {
  const doc = load('mirror/' + policyFile, { version: 1, settings: {} })
  check(
    doc?.version === 1 &&
      Object.keys(doc).every((k) => ['version', 'settings'].includes(k)),
    '共享配置版本或格式错误',
  )
  return checked(doc.settings, true)
}
export function policy() {
  const s = load('settings.json')
  const shared = sharedSettings(),
    device = checked(s.device ?? {}, false)
  const effective = { ...defaults, ...shared, ...device }
  const approved = s.templates || []
  // 兼容 0.1.x 已明确授权的 templates 名单。本机只读和未授权均优先于远端默认。
  const mode = effective['memory.mode']
  const collection =
    generic() ||
    !effective['memory.autoCollect'] ||
    !approved.length ||
    effective['sync.readOnly']
      ? 'manual'
      : mode
  return {
    shared,
    device,
    effective,
    collection,
    approvedCount: approved.length,
  }
}
export function configure(args: string[]) {
  const shared = args.at(-1) === '--global'
  const [op, key, value] = shared ? args.slice(0, -1) : args
  if (op === 'list' && args.length === 1) return policy()
  check(
    (op === 'set' || op === 'unset') &&
      args.length === (op === 'set' ? 3 : 2) + Number(shared),
    'config list | set KEY VALUE [--global] | unset KEY [--global]',
  )
  const val =
    op === 'unset'
      ? defaults[key]
      : ['analysis.batchLimit', 'sync.intervalMinutes'].includes(key) &&
          /^\d+$/.test(value)
        ? Number(value)
        : key === 'memory.categories'
          ? value.split(',')
          : ['device.name', 'memory.mode'].includes(key)
            ? value
            : value === 'true'
              ? true
              : value === 'false'
                ? false
                : value
  validate(key, val, shared)
  if (shared) {
    check(
      repo && !state.pause && !load('settings.json').device?.['sync.readOnly'],
      '共享配置需要绑定可写仓库',
    )
    refresh()
  }
  const s = load('settings.json')
  const next = {
    ...(shared ? sharedSettings() : checked(s.device ?? {}, false)),
  }
  if (op === 'unset') delete next[key]
  else next[key] = val
  if (!shared) networkSettings(next)
  if (shared) {
    // 刷新后只更改指定键。非快进失败交给用户重试，避免悄悄覆盖另一台设备。
    commit(
      new Map([
        [
          policyFile,
          JSON.stringify({ version: 1, settings: next }, null, 2) + '\n',
        ],
      ]),
      'chore(config): update shared defaults',
    )
  } else save('settings.json', { ...s, device: next })
  return policy()
}
export function due(now = Date.now()) {
  const p = policy().effective
  const last = Date.parse(state.lastScheduled || state.success || '')
  return (
    p['sync.enabled'] &&
    (!Number.isFinite(last) ||
      now < last ||
      now - last >= p['sync.intervalMinutes'] * 60000)
  )
}
