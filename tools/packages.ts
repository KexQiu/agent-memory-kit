import { fs, path, check, load, hash, skillPart, mirror } from './base.ts'
export const manifest = 'amk-published.json'
export function releases(strict = false) {
  try {
    check(
      !fs.existsSync(mirror(manifest)) ||
        fs.statSync(mirror(manifest)).size > 0,
      '空发布清单',
    )
    const doc = load('mirror/' + manifest, { schemaVersion: 1, entries: {} })
    check(
      doc.schemaVersion === 1 &&
        doc.entries &&
        Object.getPrototypeOf(doc.entries) === Object.prototype &&
        Object.entries(doc.entries).every(
          ([k, v]) =>
            /^(AGENTS\.md|rules\/shared\.rules|skills\/[\w.-]+)$/.test(k) &&
            typeof v === 'string' &&
            /^[a-f0-9]{64}$/.test(v),
        ),
      '清单格式错误',
    )
    return doc
  } catch {
    check(!strict, '发布清单损坏，请先核对并修复')
    return { schemaVersion: 1, entries: {} }
  }
}
export const stat = (f: string) => fs.lstatSync(f, { throwIfNoEntry: false })
// 整个 Skill 是最小信任单位。不能沿链接计算摘要，也不能忽略可执行位变化。
export const emptyRules = (text: string) =>
  text
    .split(/\r?\n/)
    .every((line) => !line.trim() || line.trimStart().startsWith('#'))
export function bundle(file: string, source = false) {
  const items = []
  let size = 0
  function walk(p, name) {
    const st = fs.lstatSync(p)
    check(
      !st.isSymbolicLink() && (st.isDirectory() || st.isFile()),
      '不支持链接或特殊文件',
    )
    if (st.isDirectory()) {
      for (const n of fs.readdirSync(p).sort()) {
        if (
          source &&
          [
            '.git',
            '__pycache__',
            '.DS_Store',
            '.cache',
            'node_modules',
          ].includes(n)
        )
          continue
        check(skillPart(n), '包内含隐藏或不支持的文件名')
        walk(path.join(p, n), name ? name + '/' + n : n)
      }
    } else {
      size += st.size
      check(size <= 4e6 && items.length < 512, '包过大，需人工核对')
      const data = fs.readFileSync(p)
      items.push({ name, executable: !!(st.mode & 0o111), hash: hash(data) })
    }
  }
  if (!stat(file)) return { version: '', items, risk: 'absent' }
  walk(file, '')
  const risk =
    items.length &&
    items.every(
      (x) =>
        !x.executable &&
        !x.name.split('/').includes('.claude-plugin') &&
        (/\.md$/i.test(x.name || file) ||
          /^(?:LICENSE|NOTICE)(?:\.txt)?$/i.test(x.name)),
    )
      ? 'document'
      : 'manual'
  return {
    version: hash(
      JSON.stringify([stat(file).isFile() ? 'file' : 'directory', items]),
    ),
    items,
    risk,
  }
}
export const start = '<!-- agent-memory-kit:start -->',
  end = '<!-- agent-memory-kit:end -->'
export function splitBlock(text: string) {
  const i = text.indexOf(start),
    j = text.indexOf(end)
  if (i < 0 && j < 0) return { before: text, block: '', after: '' }
  check(
    i >= 0 &&
      j > i &&
      i === text.lastIndexOf(start) &&
      j === text.lastIndexOf(end) &&
      (i === 0 || text[i - 1] === '\n') &&
      (!text[j + end.length] || text[j + end.length] === '\n'),
    '托管标记损坏',
  )
  return {
    before: text.slice(0, i),
    block: text.slice(i, j + end.length),
    after: text.slice(j + end.length),
  }
}
export function validRemote(id: string) {
  const p = mirror(id)
  return id.startsWith('skills/')
    ? stat(p)?.isDirectory() && stat(path.join(p, 'SKILL.md'))?.isFile()
    : stat(p)?.isFile()
}
