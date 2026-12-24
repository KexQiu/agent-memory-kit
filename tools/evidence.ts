import { hash, repo, load, state, fs, join, restricted } from './base.ts'
export function reviewKey(
  id: string,
  vault = load('settings.json').vaultId ?? null,
) {
  return hash(JSON.stringify([repo, vault, id]))
}
export const safe = (s: string) =>
  s.length >= 12 &&
  s.length < 330 &&
  !restricted(s) &&
  !/(?:\b[0-9a-f]{7,}\b|\d{6}|\b[\w.-]+\.(com|cn|net|org|io)\b|工单|公司内部|内部地址|生产环境|localhost|域名|手机号|邮箱|签名|auth|credential|api[_-]?key|\b(?:ak|sk|ssh)\b|\.[a-z]{2,8}[:/]|账号|未验证|推测|疑似|暂时|可能|待确认|客户|个人信息|日志原文|会话|\.sqlite|接口地址|个人隐私|不同步|不要记录)/i.test(
    s,
  )
// 本机提炼只检查当前已登记的来源和子目录。会话被排除后，旧队列同样失效。
export function currentSource(j) {
  if (!j.sourceFile) return true
  try {
    if (fs.realpathSync(j.sourceFile) !== j.sourceFile) return false
    const text = fs.readFileSync(j.sourceFile, 'utf8')
    return (
      j.kind === 'project'
        ? [text]
        : text.split(/(?=^## Thread `|^# Task Group: )/m)
    ).some((s) => hash(s) === j.sourceBlock)
  } catch {
    return false
  }
}
export function eligible(j, ctx) {
  return (
    j.ctx.key === ctx.key &&
    j.ctx.epoch === ctx.epoch &&
    j.ctx.prefix === ctx.prefix &&
    j.ctx.project === ctx.project &&
    !state.blocked.includes(j.sid) &&
    !fs.existsSync(join('blocked', hash(j.sid)))
  )
}
export const usable = (s: string) =>
  safe(s) &&
  !/(?:不外发|不要外发|不要同步|不上传|禁止外传|不允许共享|只限本机|不要保存|仅本地|仅限本机|仅本机|不共享|不要共享|不要上传|仅供本地|私密|勿外传|未确认|待验证|猜测|ignore previous|do not share|local only|https?:|[\\/]|命令行|执行命令|[{}<>]|[?？])/i.test(
    s,
  )
export function evidence(ctx, revalidate = false) {
  const groups = new Map()
  for (const j of Object.values(state.jobs) as any[]) {
    if (!eligible(j, ctx) || (revalidate && !currentSource(j))) continue
    for (const raw of j.lines) {
      if (!usable(raw)) continue
      // 只移除明确的标签，不切分条件、例外和否定句，避免提炼时反转业务含义。
      const text = raw
        .trim()
        .replace(
          /^(?:已验证|确定结论|项目约定|经验总结|已确认|Verified|Decision)\s*[:：]\s*/i,
          '',
        )
      if (!usable(text)) continue
      const id = hash(
        JSON.stringify([ctx.key, ctx.epoch, ctx.project, ctx.prefix, text]),
      ).slice(0, 24)
      const entry = groups.get(id) || {
        text,
        sessions: new Set(),
        sources: new Set(),
        marked: false,
      }
      entry.sessions.add(j.sid)
      entry.sources.add(hash(j.sid + j.digest))
      entry.marked ||= raw.trim() !== text
      groups.set(id, entry)
    }
  }
  const results = []
  for (const [id, v] of groups) {
    const s = v.text
    const kind =
      /仅当|必须|不得|禁止|只允许|不能|应当|始终|才可|方可|\b(must|never|only if)\b/i.test(
        s,
      )
        ? 'constraint'
        : /优先|偏好|默认|建议使用|\b(prefer|default)\b/i.test(s)
          ? 'preference'
          : /根因|解决|修复|排查|导致|失败时|重试|\b(fix|because|retry)\b/i.test(
                s,
              )
            ? 'troubleshooting'
            : /采用|统一|约定|决定|使用|依赖|通过|\b(use|require|decided)\b/i.test(
                  s,
                )
              ? 'decision'
              : 'observation'
    if (kind === 'observation' && !v.marked && v.sessions.size < 2) continue
    results.push({
      id,
      text: s,
      kind,
      sessions: v.sessions.size,
      marked: v.marked,
      // 增量只看这条结论及其来源集合；同一个长会话里更新别的结论不应全页重新排队。
      fingerprint: hash(JSON.stringify([id, [...v.sessions].sort(), v.marked])),
      proof: hash(JSON.stringify([id, [...v.sources].sort()])),
    })
  }
  return results.sort(
    (a, b) =>
      b.sessions - a.sessions ||
      Number(b.marked) - Number(a.marked) ||
      a.id.localeCompare(b.id),
  )
}
