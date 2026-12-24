// v0.6.1 本机诊断不拉库、不采集，也不把诊断原文、登录凭据或候选交给模型。
import { spawnSync } from 'node:child_process'
import { load, check, repo, state, generic } from './base.ts'
import { networkSettings, networkEnv, loopback } from './network.ts'
import { analysisStatus, validateResults } from './analyzer.ts'
import { codexAnalyzer, AnalysisError } from './codex-cli.ts'
import { networkPlan } from './legacy.ts'

function command(file, args, env) {
  const child = spawnSync(file, args, {
    encoding: 'utf8',
    timeout: 11000,
    env,
    maxBuffer: 256000,
  })
  return child.status === 0 ? child.stdout.trim() : ''
}
const routeForAnalysis = (device) =>
  networkEnv(device, 'analysis').HTTPS_PROXY ? 'proxy' : 'direct'
export function doctor(args) {
  const [section = 'all', flag] = args
  check(
    (args.length === 0 || ['analysis', 'network'].includes(section)) &&
      args.length <= 2 &&
      (!flag ||
        (flag === '--check' && section === 'network') ||
        (flag === '--probe' && section === 'analysis')),
    'doctor | doctor network [--check] | doctor analysis [--probe]',
  )
  const offline = process.env.AMK_TEST === 'yes'
  const device = load('settings.json').device ?? {}
  const net = networkSettings(device)
  const result: any = { offline }
  if (section !== 'analysis') {
    const sync = networkEnv(device, 'sync'),
      analysis = networkEnv(device, 'analysis')
    const route = (e) =>
      e.HTTPS_PROXY || e.https_proxy || e.ALL_PROXY || e.all_proxy
        ? 'proxy'
        : 'direct'
    const suggested = new Set(
      [
        loopback(process.env.HTTPS_PROXY),
        loopback(process.env.HTTP_PROXY),
      ].filter(Boolean),
    )
    if (!offline && net.mode === 'auto') {
      const config = command('/usr/sbin/scutil', ['--proxy'], process.env)
      for (const name of ['HTTP', 'HTTPS']) {
        const field = (suffix) =>
          config.match(
            new RegExp('\\b' + name + suffix + '\\s*:\\s*(\\S+)'),
          )?.[1]
        const proxy = loopback('http://' + field('Proxy') + ':' + field('Port'))
        if (field('Enable') === '1' && proxy) suggested.add(proxy)
      }
    }
    let task, legacy
    try {
      const plan = networkPlan()
      task = plan.status
      legacy = plan.changes
    } catch {
      task = 'conflict'
    }
    result.network = {
      ...net,
      task,
      terminal: { sync: route(sync), analysis: route(analysis) },
      scheduled:
        legacy && net.mode === 'auto'
          ? { sync: 'proxy', analysis: 'proxy' }
          : {
              sync: route(networkEnv(device, 'sync', {})),
              analysis: route(networkEnv(device, 'analysis', {})),
            },
      suggestions: net.mode === 'auto' ? [...suggested] : [],
    }
    // 只有显式检查才发不带身份的固定 HTTPS HEAD 请求。收到 HTTP 状态只证明链路连通。
    if (flag === '--check') {
      check(!offline, '离线测试禁止公网探测')
      const probe = (url, env) => {
        const code = command(
          '/usr/bin/curl',
          [
            '-q',
            '-sS',
            '--head',
            '--max-time',
            '7',
            '-o',
            '/dev/null',
            '-w',
            '%{http_code}',
            url,
          ],
          env,
        )
        return /^[1-5]\d\d$/.test(code) ? Number(code) : 'unreachable'
      }
      // 同时模拟无终端变量的后台环境，不能把终端成功当作定时任务已经连通。
      const probes = (s, a) => ({
        github: probe('https://api.github.com/', s),
        ...(generic() ? {} : { codex: probe('https://chatgpt.com/', a) }),
      })
      const background = legacy && net.mode === 'auto' ? legacy : device
      result.network.check = {
        terminal: probes(sync, analysis),
        scheduled: probes(
          networkEnv(background, 'sync', {}),
          networkEnv(background, 'analysis', {}),
        ),
      }
    }
    if (section === 'all') {
      result.github = offline
        ? 'test-isolated'
        : command(
              'gh',
              ['api', '--hostname', 'github.com', 'user', '--jq', '.login'],
              sync,
            )
          ? 'signed-in'
          : 'unavailable'
      result.vault = offline
        ? 'test-isolated'
        : !repo
          ? 'unbound'
          : command(
                'gh',
                [
                  'api',
                  '--hostname',
                  'github.com',
                  'repos/' + repo,
                  '--jq',
                  '.private',
                ],
                sync,
              ) === 'true'
            ? 'private'
            : 'unavailable'
      result.scheduler = offline
        ? 'test-isolated'
        : command(
              '/bin/launchctl',
              ['print', 'gui/' + process.getuid() + '/local.agent-memory-kit'],
              process.env,
            )
          ? 'loaded'
          : 'unavailable'
      result.sync = {
        paused: !!state.pause,
        lastSuccess: state.success ?? null,
        failed: !!state.error,
      }
    }
  }
  if (section !== 'network') {
    const status = analysisStatus()
    result.analysis = {
      route: routeForAnalysis(device),
      configured: !!device['analysis.enabled'],
      ...status,
      cli: generic()
        ? 'not-applicable'
        : offline
          ? 'test-isolated'
          : (command('codex', ['--version'], {
              PATH: process.env.PATH,
              HOME: process.env.HOME,
            }).match(/\d+\.\d+\.\d+/)?.[0] ?? 'unavailable'),
    }
    if (!generic() && !offline) {
      try {
        result.analysis.login = codexAnalyzer(null, undefined, device)
      } catch (e) {
        result.analysis.login =
          e instanceof AnalysisError ? e.message : 'unavailable'
      }
    }
    if (flag === '--probe') {
      check(
        !offline &&
          result.analysis.login === 'chatgpt' &&
          status.enabled &&
          !status.quotaPaused &&
          !status.running &&
          status.used < status.limit,
        '未启用、未登录、运行中、离线或额度不足',
      )
      const input = [
        {
          id: 'c1',
          text: '发布后确认实际运行版本和目标版本相同。',
          scopes: ['repo'],
          kind: 'constraint',
          refs: [
            { id: 'r1', text: '发布完成后核对部署版本是否符合目标版本。' },
          ],
        },
      ]
      try {
        const rows = validateResults(
          input,
          codexAnalyzer(input, undefined, device),
        )
        result.analysis.probe =
          rows[0].action === 'covered' ? 'covered' : 'unexpected'
      } catch (e) {
        result.analysis.probe =
          e instanceof AnalysisError ? e.message : 'invalid-output'
      }
    }
  }
  return result
}
