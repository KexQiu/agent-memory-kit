import { index, mapping, registry, state, check } from './base.ts'
import { visible } from './memory.ts'
import { timing, recallable } from './freshness.ts'

// 读取正文时重新判断登记代次和时效。标题来自旧正文也只是资料，不能授予执行权限。
export function recall(info, id?: string) {
  const reg = registry(),
    ctx = mapping(info, reg)
  const rows = state.pause
    ? []
    : index().filter((m) => visible(m, ctx, reg) && recallable(m))
  if (id !== undefined) {
    const m = rows.find((m) => m.id === id)
    check(/^[a-f0-9]{24}$/.test(id) && m, '无此可见记忆')
    return {
      id,
      scope: m.scope,
      text: m.text,
      revision: m.revision,
      timing: timing(m),
    }
  }
  const global = [],
    project = []
  for (const m of rows.sort((a, b) => a.id.localeCompare(b.id))) {
    const text = m.text.replace(/[\p{C}]+/gu, ' ').trim()
    const item = { id: m.id, scope: m.scope, timing: timing(m).state }
    const title =
      String(m.title || text).slice(0, 38) +
      (String(m.title || text).length > 38 ? '…' : '')
    if (m.scope === 'global')
      global.push({
        ...item,
        ...(text.length <= 120 ? { summary: text } : { title }),
      })
    else project.push({ ...item, title })
  }
  const take = (items, budget) =>
    items.filter((x) => (budget -= JSON.stringify(x).length) >= 0)
  const summaries = take(global, 2300),
    topics = take(project, 2600)
  return {
    global: summaries,
    topics,
    omitted: rows.length - summaries.length - topics.length,
  }
}
