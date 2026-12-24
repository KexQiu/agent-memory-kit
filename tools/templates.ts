import { hash, fs, join, load, state, registry, persist } from './base.ts'
import { allowed, enqueue } from './memory.ts'
// 固定模板迁移：来源仅参与本地布尔匹配，写出的每一句都必须是固定文本，禁止拼入原文。
import { currentSource } from './evidence.ts'
import { policy, categories } from './policy.ts'
export const templates = [
  {
    pattern: /工作树|工作区|未提交|git status/i,
    scope: 'repo',
    text: '修改之前检查当前工作区，保留已有的未提交改动。',
  },
  {
    pattern: /部署|线上版本/,
    scope: 'business',
    text: '排查线上差异时先核对实际部署版本。',
  },
  {
    pattern: /真实.{0,10}(请求|日志|接口)|实际.{0,10}(请求|响应)/,
    scope: 'repo',
    text: '排查接口问题时核对真实请求和响应。',
  },
  {
    pattern: /任务.{0,12}(状态|终态)|最终状态|轮询结果/,
    scope: 'business',
    text: '异步任务验收需要核对最终状态，区分已受理和执行成功。',
  },
  {
    pattern: /主工作区|主工作树|不要.{0,8}worktree/i,
    scope: 'repo',
    text: '优先保护主工作区，遵守用户对工作树的明确要求。',
  },
]
export function matches(apply = false) {
  const selected = policy().effective['memory.categories']
  const r = registry(),
    summary = new Map(),
    settings = load('settings.json')
  for (const j of Object.values(state.jobs) as any) {
    const ctx = j.ctx
    if (
      !settings.templates?.includes(ctx.key) ||
      !allowed({ ...ctx, scope: 'repo' }, r) ||
      state.blocked.includes(j.sid) ||
      fs.existsSync(join('blocked', hash(j.sid)))
    )
      continue
    for (const [i, t] of templates.entries())
      if (selected.includes(categories[i]))
        if (j.lines.some((s) => t.pattern.test(s))) {
          const key = [
            ctx.project,
            t.scope === 'repo' ? [ctx.repo, ctx.prefix].join('/') : 'shared',
            t.text,
          ].join('/')
          if (!summary.has(key)) summary.set(key, { ctx, t, j })
        }
  }
  // 旧模板授权只允许发现，不授予发布。仅记录触发的本机证据。
  if (apply)
    for (const [key, { ctx, t, j }] of summary) {
      const id = enqueue(ctx, t.scope, t.text, key, 'template')
      if (/^[a-f0-9]{24}$/.test(id))
        (state.templateProofs ??= {})[id] = [j.sid, j.digest]
    }
  if (apply) {
    state.templateCount = summary.size
    persist()
  }
  return [...summary.keys()]
}

export function validTemplate(m) {
  const proof = state.templateProofs?.[m.id]
  if (
    !proof ||
    policy().collection !== 'template' ||
    !load('settings.json').templates?.includes(m.key)
  )
    return false
  const [sid, digest] = proof
  const i = templates.findIndex((t) => t.text === m.text && t.scope === m.scope)
  return (
    i >= 0 &&
    policy().effective['memory.categories'].includes(categories[i]) &&
    !state.blocked.includes(sid) &&
    !fs.existsSync(join('blocked', hash(sid))) &&
    Object.values(state.jobs).some(
      (j: any) =>
        j.sid === sid &&
        currentSource(j) &&
        j.digest === digest &&
        j.ctx.key === m.key &&
        j.ctx.epoch === m.epoch &&
        j.ctx.prefix === m.prefix &&
        j.lines.some((s) => templates[i].pattern.test(s)),
    )
  )
}
