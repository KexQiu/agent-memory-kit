// 发行包只从固定清单创建。禁止递归打包工作区或更新旧 ZIP，以免携带私有库和已删除条目。
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
const root = path.resolve(import.meta.dirname, '..')
const files = [
  '.gitignore',
  'AGENTS.md',
  'LICENSE',
  'README.md',
  'README.en.md',
  'SECURITY.md',
  'package.json',
  'pnpm-lock.yaml',
  'skills/agent-memory-kit/SKILL.md',
  'test/agent.test.ts',
  'test/sync.test.ts',
  'tools/package.json',
  'tools/analyzer.ts',
  'tools/codex-cli.ts',
  'tools/network.ts',
  'tools/doctor.ts',
  'tools/legacy.ts',
  'test/compat.test.ts',
  'test/codex-cli.test.ts',
  'tools/sharing.ts',
  'tools/packages.ts',
  'tools/context.ts',
  'test/review.test.ts',
  'tools/base.ts',
  'tools/assistant.ts',
  'tools/dedup.ts',
  'tools/evidence.ts',
  'tools/refine.ts',
  'tools/inbox.ts',
  'tools/freshness.ts',
  'test/assistant.test.ts',
  'tools/vault.ts',
  'tools/policy.ts',
  'test/vault.test.ts',
  'tools/cs.ts',
  'tools/history.ts',
  'tools/install.ts',
  'tools/memory.ts',
  'tools/mcp.ts',
  'tools/release.ts',
  'tools/templates.ts',
]
const temp = fs.mkdtempSync('/private/tmp/amk-release-')
const name = 'agent-memory-kit'
const filename = name + '-v0.6.1.zip'
const target = path.resolve(root, '..', filename)
try {
  for (const f of files) {
    const p = path.join(root, f),
      dest = path.join(temp, name, f)
    if (
      fs.realpathSync(p) !== path.join(fs.realpathSync(root), f) ||
      !fs.lstatSync(p).isFile()
    )
      throw Error('Unexpected link: ' + f)
    const data = fs.readFileSync(p)
    if (
      /(?:\/Users\/|\/Volumes\/)[a-zA-Z0-9]|gh[pousr]_[A-Za-z0-9]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|github_pat_[A-Za-z0-9_]{20,}/.test(
        data.toString(),
      )
    )
      throw Error('Check private content: ' + f)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, data)
  }
  execFileSync(
    '/usr/bin/zip',
    ['-Xq', filename, ...files.map((f) => name + '/' + f)],
    { cwd: temp },
  )
  const zip = fs.readFileSync(path.join(temp, filename))
  fs.writeFileSync(target, zip, { flag: 'wx' })
  console.log(createHash('sha256').update(zip).digest('hex'), filename)
} finally {
  fs.rmSync(temp, { recursive: true, force: true })
}
