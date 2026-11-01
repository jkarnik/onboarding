// Splits the single-file SNMP OID selector into a small editor page and its OID data.
//
//   docs/reference/selector.html (read as lines, never printed)
//     lines 1-655       page, CSS, markup, script start and the schema comment
//     lines 656-30347   `const OID_DATA = [ ... ];`
//     lines 30348-end   the editor's JavaScript and the closing tags
//
// Writes, under public/profile-editor/:
//   editor.html                         lines 1-655, `let OID_DATA = [];`, lines 30348-end
//   oid-data/ruckus-icx-8200-48pf.json  the array, parsed and written back as JSON
//
// Usage: node scripts/split-selector.mjs [--force]
// The data file is rebuilt every run, and a run that changes nothing writes nothing.
// editor.html is edited by hand after the first split, so a run leaves an edited copy alone;
// --force rebuilds it from the selector (and drops those edits).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SOURCE = resolve(ROOT, 'docs/reference/selector.html')
const EDITOR = resolve(ROOT, 'public/profile-editor/editor.html')
const RUCKUS = resolve(ROOT, 'public/profile-editor/oid-data/ruckus-icx-8200-48pf.json')

// 1-based line numbers in the selector: `    const OID_DATA = [` and its closing `];`.
const ARRAY_START = 656
const ARRAY_END = 30347

// A line from the selector, shortened for an error message.
const shown = (line) => JSON.stringify((line ?? '').slice(0, 60))

// Writes the file unless it already holds exactly this text. Returns whether it wrote.
function writeIfChanged(path, text) {
  if (existsSync(path) && readFileSync(path, 'utf8') === text) return false
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
  return true
}

function main() {
  const lines = readFileSync(SOURCE, 'utf8').split('\n')
  const first = lines[ARRAY_START - 1]
  const last = lines[ARRAY_END - 1]
  if (!/^\s*const OID_DATA = \[\s*$/.test(first ?? '')) {
    throw new Error(`line ${ARRAY_START} of the selector does not start the OID_DATA array (found ${shown(first)})`)
  }
  if ((last ?? '').trim() !== '];') {
    throw new Error(`line ${ARRAY_END} of the selector does not end the OID_DATA array (found ${shown(last)})`)
  }

  // The array's own lines (between `[` and `];`) are plain JSON.
  const body = lines.slice(ARRAY_START, ARRAY_END - 1).join('\n')
  let data
  try {
    data = JSON.parse(`[\n${body}\n]`)
  } catch (error) {
    throw new Error(`lines ${ARRAY_START + 1}-${ARRAY_END - 1} of the selector are not valid JSON (${error.message})`)
  }
  if (!data.every((section) => Array.isArray(section?.oids))) {
    throw new Error('the OID_DATA array is not a list of sections that each hold an oids list')
  }
  const oidCount = data.reduce((total, section) => total + section.oids.length, 0)

  // The page keeps its start and end and loses the data; the editor fills the empty list when it opens.
  const page = [...lines.slice(0, ARRAY_START - 1), '    let OID_DATA = [];', ...lines.slice(ARRAY_END)]
  while (page[page.length - 1] === '') page.pop()
  const editor = `${page.join('\n')}\n`

  const dataState = writeIfChanged(RUCKUS, `${JSON.stringify(data, null, 2)}\n`) ? 'written' : 'unchanged'
  console.log(`${relative(ROOT, RUCKUS)}: ${data.length} sections, ${oidCount} OIDs (${dataState})`)

  const handEdited = existsSync(EDITOR) && !process.argv.includes('--force') && readFileSync(EDITOR, 'utf8') !== editor
  if (handEdited) {
    console.log(`${relative(ROOT, EDITOR)}: edited by hand, left as it is (--force rebuilds it from the selector)`)
  } else {
    const editorState = writeIfChanged(EDITOR, editor) ? 'written' : 'unchanged'
    console.log(`${relative(ROOT, EDITOR)}: ${page.length} lines (${editorState})`)
  }
}

try {
  main()
} catch (error) {
  console.error(`split-selector: ${error.message}`)
  process.exitCode = 1
}
