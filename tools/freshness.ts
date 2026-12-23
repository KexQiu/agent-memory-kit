// 纯日期运算可在不读取设备状态的情况下测试。
function check(ok: boolean, message: string) {
  if (!ok) throw Error(message)
}

export const categories = ['rule', 'implementation', 'incident', 'temporary']
export const today = () => new Date().toISOString().slice(0, 10)
export function isDay(day: unknown): day is string {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false
  const t = Date.parse(day + 'T00:00:00.000Z')
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === day
}

// v0.5 时效管理：旧库无标记时仅提示年龄。事件和过期临时项保留可审计的正文，
// 不参与默认召回；复核期限是提醒，不能使长期规则在某天静默消失。
export function timing(m, day = today()) {
  const f = m.freshness
  if (f === undefined) return { kind: 'legacy', state: 'unclassified' }
  if (
    !f ||
    !categories.includes(f.kind) ||
    !isDay(f.checkedOn) ||
    !(isDay(f.until) || (f.kind === 'rule' && f.until === null)) ||
    (f.until !== null && f.until <= f.checkedOn)
  )
    return { kind: 'invalid', state: 'invalid' }
  const due = f.until !== null && f.until <= day
  return {
    kind: f.kind,
    checkedOn: f.checkedOn,
    until: f.until,
    state: due
      ? f.kind === 'temporary'
        ? 'expired'
        : 'due'
      : f.kind === 'incident'
        ? 'historical'
        : 'current',
  }
}
export function recallable(m) {
  const t = timing(m)
  return t.kind !== 'incident' && !['expired', 'invalid'].includes(t.state)
}
export function stamp(kind: string, until: string) {
  const checkedOn = today()
  check(
    categories.includes(kind) &&
      ((kind === 'rule' && until === 'never') ||
        (isDay(until) && until > checkedOn)),
    '种类 rule / implementation / incident / temporary，日期须为未来的 UTC YYYY-MM-DD，仅 rule 可用 never',
  )
  return { kind, checkedOn, until: until === 'never' ? null : until }
}
export function compatibleTime(rows) {
  // 多条规则被折叠时禁止把有期限的经验隐式变成永久规则。
  const key = (m) => JSON.stringify(timing(m))
  check(
    rows.every((m) => timing(m).state !== 'invalid' && key(m) === key(rows[0])),
    '时效信息不同或异常，请先单独复核',
  )
}
