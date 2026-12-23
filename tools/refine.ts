import { candidates } from './inbox.ts'
import { hash, repo, state, registry, index, check } from './base.ts'
import { enqueue, visible, signatureFor } from './memory.ts'
import { parseReview } from './dedup.ts'
import { usable } from './evidence.ts'

// 只有显式查看才返回本机建议。自动任务不读取提炼结果，不把项目原文拼进共享模板。
export function distill(info, args: string[]) {
  const reg = registry()
  const { items: suggestions, ctx } = candidates(info)
  const rows = [
    ...index(),
    ...state.pending,
    ...state.review.filter((m) => m.scope),
  ]
  const available = suggestions.filter((v) => v.actionable && !v.covered)
  const counts = {
    total: suggestions.length,
    covered: suggestions.filter((v) => v.covered).length,
    ...(suggestions.some((v) => !v.covered && !v.actionable)
      ? {
          reviewed: suggestions.filter((v) => !v.covered && !v.actionable)
            .length,
        }
      : {}),
    available: available.length,
  }
  if (!args.length) return counts
  if (args[0] === 'show') {
    const offset = Number(args[1] ?? 0)
    check(
      args.length <= 2 && Number.isSafeInteger(offset) && offset >= 0,
      '分页偏移无效',
    )
    return {
      ...counts,
      offset,
      items: available
        .slice(offset, offset + 20)
        .map(({ id, text, kind, marked, sessions }) => ({
          id,
          text,
          kind,
          marked,
          sessions,
        })),
    }
  }
  const { apply, input } = parseReview(args, 'queue')
  const [id, flag, edit] = input
  check(
    input.length === 1 || (input.length === 3 && flag === '--text'),
    '需要候选 ID，可选 --text 脱敏后的完整结论',
  )
  const suggestion = available.find((v) => v.id === id)
  check(suggestion, '候选不存在、已覆盖或已失效')
  const text = edit ?? suggestion.text
  check(usable(text), '内容敏感、过短或需要复核')
  const signature = signatureFor('repo', ctx, text)
  check(
    !rows.some(
      (m) =>
        m.signature === signature ||
        m.history?.includes(signature) ||
        (m.text === text && visible(m, ctx, reg)),
    ),
    '已覆盖、已停用或有待处理修改',
  )
  const plan = {
    candidate: id,
    project: ctx.project,
    repository: ctx.repo,
    scope: 'repo',
    text,
    sessions: suggestion.sessions,
  }
  const token = hash(
    JSON.stringify([
      'distill',
      repo,
      state.version,
      ctx,
      plan,
      suggestion.proof,
      suggestion.previous,
    ]),
  )
  if (!apply) return { preview: true, ...plan, confirm: token }
  check(token === args.at(-1), '提炼预览已失效，请重新确认')
  const queued = enqueue(
    ctx,
    'repo',
    text,
    'distill:' + suggestion.id,
    'distilled',
    undefined,
    'active',
    suggestion.proof,
  )
  check(/^[a-f0-9]{24}$/.test(queued), '已存在或停用')
  return { ...plan, id: queued, queued: true }
}
