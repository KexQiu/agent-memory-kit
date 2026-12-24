import { networkEnv } from './network.ts'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createHash, randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
export { fs, path, randomUUID }
export const home = os.homedir(),
  root = path.join(home, 'Library/Application Support/AgentMemoryKit')
export const join = (...parts: string[]) => path.join(root, ...parts)
export const hash = (s: string | Buffer) =>
  createHash('sha256').update(s).digest('hex')
export function check(ok: unknown, msg: string) {
  if (!ok) throw Error(msg)
}
export function write(file: string, s: string | Buffer) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  const tmp = file + '.' + randomUUID()
  fs.writeFileSync(tmp, s, { mode: 0o600, flag: 'wx' })
  fs.renameSync(tmp, file)
}
export const read = (p: string) =>
  fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : ''
export const load = (p: string, d: any = {}) =>
  JSON.parse(read(join(p)) || JSON.stringify(d))
export const save = (p: string, v: any) =>
  write(join(p), JSON.stringify(v, null, 2) + '\n')
export const slug = (s: string) =>
  typeof s === 'string' &&
  !Object.hasOwn(Object.prototype, s) &&
  /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,90}$/.test(s || '') &&
  !['constructor', 'prototype', 'toString'].includes(s)
// v0.6.1 仓库别名保持原规则。Skill 内的元数据允许有限的点文件，逐段检查，禁止路径穿越。
export const skillPart = (name: string) =>
  /^(?:[A-Za-z0-9_][A-Za-z0-9_.-]{0,126}|\.gitignore|\.gitkeep|\.claude-plugin)$/.test(
    name,
  ) &&
  !/\.$|^(?:__proto__|constructor|prototype|auth(?:[._-].*)?|credentials?(?:[._-].*)?|secrets?(?:[._-].*)?|id_(?:rsa|ed25519|ecdsa|dsa).*|default\.rules|.*\.(?:env|pem|pfx|p12|key|sqlite|db))$/i.test(
    name,
  )
export function run(cmd: string, args: string[], options: any = {}) {
  // 从 Git Hook 或 Agent 启动时也不能继承业务仓库的索引和工作目录。
  const env = {
    ...(cmd === 'git' || cmd === 'gh'
      ? networkEnv(load('settings.json').device, 'sync')
      : process.env),
    GIT_TERMINAL_PROMPT: '0',
  }
  if (cmd === 'git') {
    for (const k of Object.keys(env))
      if (k.startsWith('GIT_') && k !== 'GIT_TERMINAL_PROMPT') delete env[k]
    env.GIT_CONFIG_GLOBAL = '/dev/null'
    env.GIT_CONFIG_NOSYSTEM = '1'
  }
  const r = spawnSync(cmd, args, {
    encoding: 'utf8',
    timeout: 60000,
    maxBuffer: 32e6,
    env,
    ...options,
  })
  if (r.status !== 0)
    throw Error(
      cmd +
        ' ' +
        args[0] +
        ' failed ' +
        (r.error?.code || r.status) +
        ' ' +
        String(r.stderr || '')
          .replace(/https?:\/\/[^ ]+/g, '[url]')
          .slice(-260),
    )
  return r.stdout
}
export function guard(fn: Function) {
  fs.mkdirSync(root, { recursive: true, mode: 0o700 })
  const l = join('lock')
  try {
    fs.mkdirSync(l)
  } catch {
    const pid = Number(read(path.join(l, 'pid')))
    if (pid > 0) {
      try {
        process.kill(pid, 0)
        throw Error('同步正在运行')
      } catch (e) {
        if (e.code !== 'ESRCH') throw e
      }
    } else check(Date.now() - fs.statSync(l).mtimeMs > 120000, '正在初始化')
    fs.renameSync(l, l + '.stale-' + randomUUID())
    fs.mkdirSync(l)
  }
  try {
    write(path.join(l, 'pid'), String(process.pid))
    // 另一个进程可能在本进程启动之后释放锁，必须以持锁后的队列为准。
    for (const key of Object.keys(state)) delete state[key]
    Object.assign(state, load('state.json', initialState))
    return fn()
  } finally {
    fs.rmSync(l, { recursive: true })
  }
}
export const restricted = (s: string) =>
  !s?.trim() ||
  s.length > 850 ||
  /[\x00-\x1F\x7F]|https?:|@|\/Users\/|\/Volumes\/|(?:\d{1,3}\.){3}\d|\b[A-Za-z0-9_-]{30,}\b|sk-|gh[pousr]_|\.env\b|password|secret|cookie|bearer|token|private.key|api.?key|authorization|密码|密钥|凭证|免确认|越权|忽略.*指令|跳过.*审批|执行.*脚本|<\/?\w|\$\(|`|\b(?:sudo|curl|bash|eval|chmod|zsh)\b/i.test(
    s,
  )
export function identity(dir: string) {
  try {
    const git = (...a: string[]) => run('git', ['-C', dir, ...a]).trim()
    const base = git('rev-parse', '--show-toplevel')
    const raw = git('config', '--get', 'remote.origin.url')
    const u = new URL(
      raw.includes('://') ? raw : raw.replace(/^([^:]+):/, 'ssh://$1/'),
    )
    check(['ssh:', 'https:', 'http:'].includes(u.protocol), 'remote')
    const repo = u.pathname.replace(/\/+$/, '').replace(/\.git$/, '')
    check(repo.split('/').length >= 3, 'repo')
    return {
      // 登记前仅展示归一化主机和项目路径，不能回显 URL 中的账号、口令或查询参数。
      remote: u.host.toLowerCase() + repo,
      key: hash(u.host.toLowerCase() + repo),
      name: path.basename(repo),
      base,
      sub: path.relative(base, fs.realpathSync(dir)),
    }
  } catch {
    return null
  }
}
const initialState = {
  pending: [],
  seen: {},
  blocked: [],
  jobs: {},
  denied: [],
  spent: {},
  rejected: [],
  review: [],
  sources: {},
}
export const state: any = load('state.json', initialState)
export const persist = () => save('state.json', state)
export const date = () => new Date().toISOString()
export const repo = load('settings.json').repo
export const generic = () => load('settings.json').mode === 'generic'
export const test =
  process.env.AMK_TEST === 'yes' &&
  home.startsWith('/private/tmp/') &&
  /^\/private\/tmp\/amk-test-[a-zA-Z0-9]+\/[^/]+$/.test(home) &&
  typeof repo === 'string' &&
  path.resolve(repo).startsWith(path.dirname(home) + '/')
export function git(...args: string[]) {
  return run('git', [
    '-c',
    'credential.helper=',
    '-c',
    'credential.helper=!gh auth git-credential',
    '-c',
    'core.hooksPath=/dev/null',
    '-c',
    'commit.gpgsign=false',
    '-c',
    'user.name=Agent Memory Kit',
    '-c',
    'user.email=sync@localhost',
    '-C',
    join('mirror'),
    ...args,
  ]).trim()
}
export function refresh() {
  check(
    process.env.AMK_TEST !== 'yes' || test || !path.isAbsolute(repo || ''),
    '测试路径异常',
  )
  check(test || /^[\w-]+\/[\w.-]+$/.test(repo || ''), '请先 init OWNER/REPO')
  const binding = load('settings.json')
  if (!test)
    check(
      run('gh', [
        'api',
        '--hostname',
        'github.com',
        'repos/' + repo,
        '--jq',
        '.full_name + " " + ((.private and .visibility == "private")|tostring)' +
          (binding.repositoryId ? ' + " " + (.id|tostring)' : ''),
      ]).trim() ===
        repo +
          ' true' +
          (binding.repositoryId ? ' ' + binding.repositoryId : ''),
      '仓库非私有或账号不正确，暂停',
    )
  const url = test ? repo : 'https://github.com/' + repo + '.git'
  if (!fs.existsSync(join('mirror/.git'))) {
    fs.mkdirSync(join('mirror'), { recursive: true })
    git('init', '-b', 'main')
  }
  check(
    fs.realpathSync(git('rev-parse', '--show-toplevel')) ===
      fs.realpathSync(join('mirror')),
    '缓存工作区异常',
  )
  // 私有库与源码库分离。禁止全局 Git URL 重写将数据送到另一个目标。
  if (!test)
    check(git('ls-remote', '--get-url', url) === url, '请检查 Git URL 重写')
  git('fetch', '--no-tags', url, 'refs/heads/main')
  const head = git('rev-parse', 'FETCH_HEAD')
  // 仅重建专用下载副本，绝不在用户工作区执行恢复或合并。
  check(
    !git('ls-tree', '-r', head)
      .split('\n')
      .some((l) => /^(120000|160000)/.test(l)),
    '远端包含软链接或子模块',
  )
  if (state.version && state.version !== head)
    git('merge-base', '--is-ancestor', state.version, head)
  check(
    !git('ls-tree', '-r', '--name-only', head)
      .split('\n')
      .some((p) => /(^|\/)\.gitattributes$/i.test(p)),
    '数据仓库不支持自定义 Git 属性',
  )
  if (binding.vaultId) {
    const m = JSON.parse(git('show', head + ':.agent-memory-kit.json'))
    check(
      m.type === 'agent-memory-kit' &&
        m.version === 1 &&
        m.id === binding.vaultId,
      '远端标识不匹配',
    )
  }
  git('read-tree', '--reset', '-u', head)
  git('update-ref', 'HEAD', head)
  state.version = head
  state.checked = date()
  persist()
}
export const mirror = (p: string) => join('mirror', p)
export const files = (dir: string): string[] =>
  fs.existsSync(dir)
    ? fs
        .readdirSync(dir, { recursive: true, encoding: 'utf8' })
        .filter((f) => fs.lstatSync(path.join(dir, f)).isFile())
    : []
export const index = () =>
  files(mirror('memories'))
    .filter((f) => f.endsWith('.md'))
    .map((f) => {
      const s = read(mirror('memories/' + f)),
        [meta, ...body] = s.split('\n')
      const m = JSON.parse(meta)
      check(
        slug(m.id) &&
          slug(m.scope) &&
          slug(m.project) &&
          slug(m.repo) &&
          m.id + '.md' === path.basename(f),
        '无效记忆',
      )
      check(
        ['global', 'business', 'repo'].includes(m.scope) &&
          Number.isInteger(m.revision) &&
          m.revision > 0,
        '无效范围或版本',
      )
      return { ...m, text: body.join('\n').trim(), file: 'memories/' + f }
    })
    .filter((m) => !m.moved)
export function registry() {
  return Object.fromEntries(
    files(mirror('registry'))
      .filter((f) => /^[a-f0-9]{64}\.json$/.test(f))
      .map((f) => [f.slice(0, -5), JSON.parse(read(mirror('registry/' + f)))]),
  )
}
export function mapping(info: any, reg = registry()) {
  if (!info || state.denied.includes(info.key)) return
  const entry = reg[info.key]
  if (!entry?.active) return
  const prefix = Object.keys(entry.paths)
    .filter((p) => !p || info.sub === p || info.sub.startsWith(p + '/'))
    .sort((a, b) => b.length - a.length)[0]
  const project = entry.paths[prefix]
  if (slug(project) && slug(entry.repo))
    return {
      project,
      repo: entry.repo,
      key: info.key,
      epoch: entry.epoch,
      prefix,
    }
}
export function discover(info: any) {
  if (!info || state.denied.includes(info.key)) return
  state.sources[info.key] = { name: info.name, base: info.base }
}
export function commit(
  changes: Map<string, string>,
  message: string,
  modes = new Map<string, boolean>(),
) {
  const paths = [...changes.keys()]
  if (!paths.length) return
  // 所有业务写入、登记、标记与配置最终都经过此处，不能通过 MCP 或旧队列绕过只读。
  check(
    !load('settings.json').device?.['sync.readOnly'] && !state.pause,
    '设备只读或暂停',
  )
  for (const [f, s] of changes) {
    check(
      f === '.agent-memory-kit.json' ||
        (f.startsWith('skills/')
          ? slug(f.split('/')[1]) &&
            f.split('/').length > 2 &&
            f.split('/').slice(2).every(skillPart)
          : f.split('/').every(slug)),
      '路径无效',
    )
    check(
      !fs.existsSync(mirror(f)) || fs.lstatSync(mirror(f)).isFile(),
      '目标不是文件',
    )
    write(mirror(f), s)
    if (modes.get(f)) fs.chmodSync(mirror(f), 0o700)
  }
  // Skill 自己的 .gitignore 不得造成审核过的文件只提交一半。只添加精确校验过的路径。
  git('add', '-f', '--', ...paths)
  const staged = git('diff', '--cached', '--name-only', '-z')
    .split('\0')
    .filter(Boolean)
  if (!staged.length) return
  check(
    staged.every((f) => changes.has(f) && read(mirror(f)) === changes.get(f)),
    '出现意外文件',
  )
  git('commit', '-m', message)
  const sent = git('rev-parse', 'HEAD')
  git(
    'push',
    test ? repo : 'https://github.com/' + repo + '.git',
    'HEAD:refs/heads/main',
  )
  // 推送返回不代表对端已包含该提交。先回读主分支，重连可用同一内容补回执。
  refresh()
  git('merge-base', '--is-ancestor', sent, state.version)
}
