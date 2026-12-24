// v0.6.1 设备网络策略。代理只传入对应子进程，绝不写入共享默认值或定时任务。
export const networkDefaults = {
  'network.mode': 'auto',
  'network.proxy': '',
  'network.scope': 'analysis',
}
export function loopback(value: unknown) {
  if (
    typeof value !== 'string' ||
    !/^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):[1-9]\d{0,4}\/?$/i.test(
      value,
    )
  )
    return ''
  const u = URL.parse(value)
  return u ? value.replace(/\/$/, '').toLowerCase() : ''
}
export function networkSettings(device: any = {}) {
  const mode = device['network.mode'] ?? 'auto',
    scope = device['network.scope'] ?? 'analysis',
    proxy = device['network.proxy'] ?? ''
  if (
    !['auto', 'direct', 'proxy'].includes(mode) ||
    !['sync', 'analysis', 'all'].includes(scope) ||
    (proxy !== '' && !loopback(proxy)) ||
    (mode === 'proxy' && !proxy)
  )
    throw Error('网络配置无效，请先配置无凭据的本机回环代理地址和端口')
  return { mode, scope, proxy: loopback(proxy) }
}
export function networkEnv(
  device,
  kind: 'sync' | 'analysis',
  source: any = process.env,
) {
  const { mode, scope, proxy } = networkSettings(device)
  const env: Record<string, string> = kind === 'sync' ? { ...source } : {}
  // auto 只沿用当前进程的已有网络环境，不把终端地址静默持久化到后台。
  if (mode === 'auto') {
    if (kind === 'analysis')
      for (const key of ['HTTP_PROXY', 'HTTPS_PROXY']) {
        // 兼容 0.6.0 终端变量省略默认端口的合法写法，设备长期配置仍需显式端口。
        const value = source[key]
        const url =
          loopback(value) ||
          (typeof value === 'string' &&
          /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])\/?$/i.test(value)
            ? new URL(value).origin
            : '')
        if (url) env[key] = url
      }
    return env
  }
  for (const key of Object.keys(env))
    if (/^(?:https?|all|no)_proxy$/i.test(key)) delete env[key]
  if (mode === 'proxy' && (scope === 'all' || scope === kind)) {
    env.HTTP_PROXY = proxy
    env.HTTPS_PROXY = proxy
  }
  return env
}
