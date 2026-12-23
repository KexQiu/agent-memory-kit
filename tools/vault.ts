// 安装发现只读取可见私有仓库的元数据、根目录和专用标识。失败不能当作空结果。
import {
  check,
  load,
  save,
  run,
  randomUUID,
  repo,
  refresh,
  commit,
  mirror,
  fs,
  read,
  state,
} from './base.ts'
export const marker = '.agent-memory-kit.json'
const topic = 'agent-memory-kit'
const valid = (name: string) =>
  /^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(name || '') &&
  !name.endsWith('.git') &&
  name.split('/')[1].length <= 100
function api(endpoint: string, method = 'GET', body?: object, pages = false) {
  const out = run(
    'gh',
    [
      'api',
      '--hostname',
      'github.com',
      endpoint,
      '--method',
      method,
      ...(pages ? ['--paginate', '--slurp'] : []),
      ...(body ? ['--input', '-'] : []),
    ],
    body ? { input: JSON.stringify(body) } : {},
  )
  return JSON.parse(out)
}
export function validateMarker(m: any) {
  check(
    m?.type === topic &&
      m.version === 1 &&
      typeof m.id === 'string' &&
      /^[a-zA-Z0-9_-]{1,128}$/.test(m.id),
    '记忆库标识无效或版本不支持',
  )
  return m.id
}
const stamp = (name: string) => ({
  type: topic,
  version: 1,
  id: randomUUID(),
  name,
})
function details(name: string) {
  check(valid(name), '需要 OWNER/REPO')
  const meta = api('repos/' + name)
  check(
    meta.private === true &&
      meta.visibility === 'private' &&
      meta.full_name.toLowerCase() === name.toLowerCase() &&
      Number.isSafeInteger(meta.id) &&
      !meta.archived,
    '目标不是可用私有库',
  )
  return meta
}
function inspect(meta: any) {
  const name = meta.full_name
  const url = 'repos/' + name
  const hint =
    meta.topics?.includes(topic) ||
    ['agent-memory-data', 'codex-shared'].includes(meta.name.toLowerCase()) ||
    meta.description === description
  if (!meta.default_branch)
    return hint ? { repo: name, kind: 'incomplete' } : null
  // 老库使用 main。对空库只接受明确的 Git 空仓库响应，不吞掉权限、限流或网络错误。
  let tree
  try {
    tree = api(url + '/git/trees/' + encodeURIComponent(meta.default_branch))
  } catch (e) {
    if (/git repository is empty/i.test(String(e.message)))
      return hint ? { repo: name, kind: 'incomplete' } : null
    throw e
  }
  check(!tree.truncated && Array.isArray(tree.tree), '无法完整检查仓库')
  const paths = new Map(tree.tree.map((x) => [x.path, x]))
  if (paths.has(marker)) {
    const entry: any = paths.get(marker)
    check(
      entry.type === 'blob' && entry.mode === '100644' && entry.size <= 8192,
      '记忆库标识异常',
    )
    const blob = api(url + '/git/blobs/' + entry.sha)
    check(blob.encoding === 'base64', '标识编码异常')
    const id = validateMarker(
      JSON.parse(Buffer.from(blob.content, 'base64').toString()),
    )
    return { repo: name, kind: 'verified', id }
  }
  const legacy =
    (paths.has('registry') && paths.has('memories')) ||
    (paths.has('skills') && paths.has('AGENTS.md') && paths.has('rules'))
  // 仅有一个目录时再核对旧版特有结构，不把普通代码项目里的 registry 误判为记忆库。
  if (!legacy && (paths.has('registry') || paths.has('memories'))) {
    for (const dir of ['registry', 'memories']) {
      const entry: any = paths.get(dir)
      if (entry?.type !== 'tree') continue
      const sub = api(url + '/git/trees/' + entry.sha)
      check(!sub.truncated && Array.isArray(sub.tree), '旧库结构检查不完整')
      if (
        sub.tree.some((x) =>
          dir === 'registry'
            ? /^[a-f0-9]{64}\.json$/.test(x.path)
            : ['global', 'projects'].includes(x.path),
        )
      )
        return { repo: name, kind: 'legacy' }
    }
  }
  if (legacy || hint)
    return { repo: name, kind: legacy ? 'legacy' : 'candidate' }
  return null
}
const description = 'Agent Memory Kit private data'
export function findVaults() {
  const account = api('user').login
  check(
    typeof account === 'string' && /^[a-zA-Z0-9_-]+$/.test(account),
    '无法识别当前账号',
  )
  // 已绑定设备只验证目标，避免每次升级都枚举无关仓库。
  if (repo) {
    const meta = details(repo)
    const current = inspect({ ...meta, default_branch: 'main', size: 1 })
    return {
      account,
      bound: repo,
      matches: [current || { repo, kind: 'unmarked' }],
    }
  }
  const pages = api(
    'user/repos?visibility=private&per_page=100&sort=full_name',
    'GET',
    undefined,
    true,
  )
  check(
    Array.isArray(pages) && pages.length > 0 && pages.every(Array.isArray),
    '仓库列表不完整',
  )
  const matches = []
  for (const meta of pages.flat()) {
    check(
      meta.private === true && typeof meta.full_name === 'string',
      '私有库列表异常',
    )
    check(meta.visibility === 'private', '无法确认仓库可见性')
    if (meta.archived) continue
    const item = inspect(meta)
    if (item) matches.push(item)
  }
  return { account, bound: repo ?? null, matches }
}
function connect(name: string, readOnly = false) {
  const s = load('settings.json')
  const meta = details(name)
  check(
    !s.repo || s.repo === meta.full_name || s.repositoryId === meta.id,
    '设备已绑定其他库，拒绝覆盖',
  )
  check(!s.repositoryId || s.repositoryId === meta.id, '仓库身份已改变')
  const branch = api('repos/' + meta.full_name + '/commits/main')
  check(/^[a-f0-9]{40}$/.test(branch.sha), '缺少 main 分支或初始提交')
  const item = inspect({ ...meta, default_branch: 'main', size: 1 })
  check(!s.vaultId || s.vaultId === item?.id, '记忆库标识已改变')
  save('settings.json', {
    ...s,
    repo: meta.full_name,
    repositoryId: meta.id,
    vaultId: item?.id,
    device: { ...s.device, ...(readOnly ? { 'sync.readOnly': true } : {}) },
  })
  return {
    repo: meta.full_name,
    kind: item?.kind || 'unmarked',
    readOnly: readOnly || !!s.device?.['sync.readOnly'],
  }
}
function create(name: string) {
  check(
    !repo && !state.pause && !load('settings.json').device?.['sync.readOnly'],
    '已有绑定、暂停或只读，禁止创建',
  )
  const found = findVaults()
  check(
    !found.matches.length,
    '已发现候选库，请先核对并使用 vault connect，拒绝重复创建',
  )
  const full =
    typeof name === 'string' && name.includes('/')
      ? name
      : found.account + '/' + (name || '')
  check(
    valid(full) && full.split('/')[0] === found.account,
    '只能为当前账号创建有效名称的私有库',
  )
  const short = full.split('/')[1]
  const created = api('user/repos', 'POST', {
    name: short,
    private: true,
    auto_init: true,
    description,
  })
  check(
    created.private === true && created.full_name === full,
    '创建返回异常，请重新发现',
  )
  const url = 'repos/' + full
  const meta = details(full)
  check(created.id === meta.id, '新库身份不匹配')
  if (meta.default_branch !== 'main') {
    const sha = api(
      url + '/commits/' + encodeURIComponent(meta.default_branch),
    ).sha
    api(url + '/git/refs', 'POST', { ref: 'refs/heads/main', sha })
    api(url, 'PATCH', { default_branch: 'main' })
  }
  const doc = stamp(short)
  api(url + '/contents/' + marker, 'PUT', {
    branch: 'main',
    message: 'chore(vault): initialize private vault marker',
    content: Buffer.from(JSON.stringify(doc, null, 2) + '\n').toString(
      'base64',
    ),
  })
  let topicEnabled = true
  try {
    api(url + '/topics', 'PUT', {
      names: [...new Set([...(meta.topics || []), topic])],
    })
  } catch {
    topicEnabled = false
  }
  return { ...connect(full), topicEnabled }
}
export function vault(args: string[]) {
  const [cmd, target, flag] = args
  if (cmd === 'discover' && args.length === 1) return findVaults()
  if (
    cmd === 'connect' &&
    (args.length === 2 || (args.length === 3 && flag === '--read-only'))
  )
    return connect(target, flag === '--read-only')
  if (cmd === 'create' && args.length === 3 && flag === '--confirm')
    return create(target)
  if (cmd === 'mark' && target === '--confirm' && args.length === 2) {
    check(
      repo && !state.pause && !load('settings.json').device?.['sync.readOnly'],
      '未绑定、暂停或只读',
    )
    refresh()
    const m = fs.existsSync(mirror(marker))
      ? JSON.parse(read(mirror(marker)))
      : stamp(repo.split('/').pop())
    validateMarker(m)
    if (!fs.existsSync(mirror(marker)))
      commit(
        new Map([[marker, JSON.stringify(m, null, 2) + '\n']]),
        'chore(vault): mark existing private data repository',
      )
    save('settings.json', { ...load('settings.json'), vaultId: m.id })
    return { repo, id: m.id }
  }
  throw Error(
    'vault discover | connect OWNER/REPO [--read-only] | create NAME --confirm | mark --confirm',
  )
}
