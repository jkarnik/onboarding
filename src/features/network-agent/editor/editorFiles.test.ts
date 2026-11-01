import { expect, test } from 'vitest'

// The repo has no type definitions for Node, so its modules are loaded without types.
const node = (name: string): Promise<any> => import(/* @vite-ignore */ name)
const { execFileSync, spawnSync } = await node('node:child_process')
const { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = await node('node:fs')
const { tmpdir } = await node('node:os')
const { dirname, join, resolve } = await node('node:path')
const { fileURLToPath } = await node('node:url')

// The repo root, four folders above this test.
const ROOT: string = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
const SPLIT = 'scripts/split-selector.mjs'
const SELECTOR = 'docs/reference/selector.html'
const EDITOR: string = resolve(ROOT, 'public/profile-editor/editor.html')
const RUCKUS: string = resolve(ROOT, 'public/profile-editor/oid-data/ruckus-icx-8200-48pf.json')

interface Oid {
  suggested_role: string
  confirmed?: boolean
  locked?: boolean
  auto_selected?: boolean
  origin?: string
  extends_profile?: string
}
interface Section { mib: string; group: string; oids: Oid[] }
interface Bytes { equals(other: Bytes): boolean }

const text = (path: string): string => readFileSync(path, 'utf8')
const bytes = (path: string): Bytes => readFileSync(path)

// How many distinct base profiles these OIDs come from.
const profileCount = (oids: Oid[]) => new Set(oids.map((oid) => oid.extends_profile)).size

test("the Ruckus data is the selector's", () => {
  const sections: Section[] = JSON.parse(text(RUCKUS))
  const oids = sections.flatMap((section) => section.oids)
  const picked = oids.filter((oid) => oid.auto_selected === true)
  const applied = oids.filter((oid) => oid.origin === 'extends')
  const available = oids.filter((oid) => oid.origin === 'extends_available')

  expect(sections).toHaveLength(146)
  expect(oids).toHaveLength(1396)
  expect(oids.filter((oid) => oid.confirmed === true)).toHaveLength(84)
  expect(picked).toHaveLength(41)
  expect(picked.filter((oid) => oid.suggested_role === 'metric')).toHaveLength(23)
  expect(oids.filter((oid) => oid.locked === false)).toHaveLength(0)
  expect(profileCount(applied)).toBe(6)
  expect(applied).toHaveLength(100)
  expect(profileCount(available)).toBe(5)
  expect(available).toHaveLength(69)
})

test('the editor holds no data', () => {
  const editor = text(EDITOR)
  const lines = editor.split('\n')

  expect(editor).toContain('let OID_DATA = [];')
  expect(lines.filter((line) => line.includes('"oid": "1.3.6.1')).length).toBe(0)
  expect(lines.length).toBeLessThan(1700)
  expect(editor).toContain('function saveSelections')
  expect(editor).toContain('<style>')
})

test('the split is repeatable', () => {
  const before = [bytes(EDITOR), bytes(RUCKUS)]
  execFileSync('node', [SPLIT], { cwd: ROOT })
  const after = [bytes(EDITOR), bytes(RUCKUS)]

  expect(after[0].equals(before[0]), `${EDITOR} was left as it was`).toBe(true)
  expect(after[1].equals(before[1]), `${RUCKUS} was left as it was`).toBe(true)
})

// The script finds its folders from where it sits. A copy of it in a folder of its own therefore reads
// a copy of the selector there and writes there, so nothing in the repo is rewritten.
test('the split stops with its message, and writes nothing, when line 656 does not start the array', () => {
  const dir: string = mkdtempSync(join(tmpdir(), 'split-selector-'))

  try {
    mkdirSync(join(dir, 'scripts'))
    mkdirSync(join(dir, 'docs/reference'), { recursive: true })
    copyFileSync(resolve(ROOT, SPLIT), join(dir, SPLIT))
    const lines = text(resolve(ROOT, SELECTOR)).split('\n')
    lines[655] = '    const SOMETHING_ELSE = ['
    writeFileSync(join(dir, SELECTOR), lines.join('\n'))

    const run = spawnSync('node', [SPLIT], { cwd: dir, encoding: 'utf8' })

    expect(run.status, `${SPLIT} exit code (it said: ${run.stderr})`).toBe(1)
    expect(run.stderr).toContain('line 656 of the selector does not start the OID_DATA array')
    expect(run.stderr).toContain('SOMETHING_ELSE')
    expect(existsSync(join(dir, 'public')), `${SPLIT} wrote under ${dir}/public`).toBe(false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
