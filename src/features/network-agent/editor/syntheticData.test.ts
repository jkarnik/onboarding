import { afterEach, expect, test } from 'vitest'
import { DRAFT_MODELS } from '../data/profiles'
import type { Editor, Section } from './editorTestHarness'
import { RUCKUS, closeEditors, openEditor, readOidData } from './editorTestHarness'

// The repo has no type definitions for Node, so its modules are loaded without types.
const node = (name: string): Promise<any> => import(/* @vite-ignore */ name)
const { execFileSync } = await node('node:child_process')
const { readFileSync, statSync } = await node('node:fs')
const { dirname, resolve } = await node('node:path')
const { fileURLToPath } = await node('node:url')

// The repo root, four folders above this test.
const ROOT: string = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
const DATA_DIR: string = resolve(ROOT, 'public/profile-editor/oid-data')
const SCRIPT = 'scripts/build-synthetic-oid-data.mjs'

afterEach(closeEditors)

type Oid = Record<string, unknown>

const LTE = {
  dataFile: 'northlink-lte-200.json',
  device: { name: 'Northlink LTE-200', detail: 'sysObjectID: 1.3.6.1.4.1.65001.1.200' },
}
const PDU = {
  dataFile: 'voltrix-pdu-24.json',
  device: { name: 'Voltrix PDU-24', detail: 'sysObjectID: 1.3.6.1.4.1.65002.2.24' },
}

// The OIDs a data file holds from one origin: the device's own ('device'), or a base profile's.
const oidsFrom = (data: Section[], origin: string): Oid[] =>
  data.flatMap((section) => section.oids).filter((oid) => (oid.origin ?? 'device') === origin)
const sectionsFrom = (data: Section[], origin: string): Section[] =>
  data.filter((section) => section.oids.some((oid) => (oid.origin ?? 'device') === origin))
const named = (oids: Oid[]): string[] => oids.map((oid) => String(oid.name))
const unitsOf = (oids: Oid[]): string[] => [...new Set(oids.map((oid) => oid.units).filter(Boolean))].map(String).sort()

// The two base profiles the Ruckus data applies that these models apply as well.
const appliedRuckus = (): Section[] =>
  sectionsFrom(readOidData(RUCKUS.dataFile), 'extends').filter((section) =>
    ['_general/system-mib.yml', '_general/if-mib.yml'].includes(section.mib),
  )

test('LTE data', () => {
  const data = readOidData(LTE.dataFile)
  const device = oidsFrom(data, 'device')
  const unlocked = device.filter((oid) => oid.locked === false)

  expect(device).toHaveLength(80)
  expect(new Set(sectionsFrom(data, 'device').map((section) => section.mib))).toEqual(new Set(['NORTHLINK-LTE-MIB']))
  expect(device.every((oid) => String(oid.oid).startsWith('1.3.6.1.4.1.65001.'))).toBe(true)
  expect(device.filter((oid) => oid.confirmed === true)).toHaveLength(62)
  expect(device.filter((oid) => oid.auto_selected === true)).toHaveLength(27)
  expect(device.filter((oid) => oid.auto_selected === true && oid.confirmed !== true)).toHaveLength(0)

  // A few the agent left for the person to decide: the band, operator and cell tags.
  expect(unlocked).toHaveLength(3)
  expect(named(unlocked).sort()).toEqual(['nlModemBand', 'nlModemCellId', 'nlModemOperator'])
  expect(unlocked.every((oid) => oid.suggested_role === 'metric_tag')).toBe(true)
  expect(unlocked.some((oid) => oid.auto_selected === true)).toBe(false)

  // The signal readings carry their units, and the system and IF-MIB profiles are applied as for Ruckus.
  expect(unitsOf(device)).toEqual(expect.arrayContaining(['dB', 'dBm', '°C']))
  const signal = device.filter((oid) => /^nlModem(Rsrp|Rsrq|Sinr|Rssi)$/.test(String(oid.name)))
  expect(signal.map((oid) => [oid.name, oid.units])).toEqual([
    ['nlModemRsrp', 'dBm'],
    ['nlModemRsrq', 'dB'],
    ['nlModemSinr', 'dB'],
    ['nlModemRssi', 'dBm'],
  ])
  expect(signal.every((oid) => oid.confirmed === true && oid.auto_selected === true)).toBe(true)
  expect(sectionsFrom(data, 'extends')).toEqual(appliedRuckus())
  expect(oidsFrom(data, 'extends')).toHaveLength(25)
  expect(oidsFrom(data, 'extends_available')).toHaveLength(0)
})

test('PDU data', () => {
  const data = readOidData(PDU.dataFile)
  const device = oidsFrom(data, 'device')

  expect(device).toHaveLength(50)
  expect(new Set(sectionsFrom(data, 'device').map((section) => section.mib))).toEqual(new Set(['VOLTRIX-PDU-MIB']))
  expect(device.every((oid) => String(oid.oid).startsWith('1.3.6.1.4.1.65002.'))).toBe(true)
  expect(device.filter((oid) => oid.confirmed === true)).toHaveLength(38)
  expect(device.filter((oid) => oid.auto_selected === true)).toHaveLength(19)
  expect(device.filter((oid) => oid.auto_selected === true && oid.confirmed !== true)).toHaveLength(0)
  expect(device.filter((oid) => oid.locked === false)).toHaveLength(0)

  expect(unitsOf(device)).toEqual(expect.arrayContaining(['%RH', 'A', 'V', 'W', 'kWh', '°C']))
  expect(sectionsFrom(data, 'extends')).toEqual(appliedRuckus())
  expect(oidsFrom(data, 'extends')).toHaveLength(25)
  expect(oidsFrom(data, 'extends_available')).toHaveLength(0)
})

test('the counts match the draft models', () => {
  for (const model of DRAFT_MODELS) {
    const device = oidsFrom(readOidData(`${model.id}.json`), 'device')

    expect(device.filter((oid) => oid.confirmed === true), `${model.id} answered`).toHaveLength(model.oidsAnswered)
    expect(device.filter((oid) => oid.auto_selected === true), `${model.id} picked`).toHaveLength(model.oidsPicked)
  }
})

test("both files have the Ruckus data's shape", () => {
  const ruckus = oidsFrom(readOidData(RUCKUS.dataFile), 'device')

  for (const file of [LTE.dataFile, PDU.dataFile]) {
    const data = readOidData(file)
    const device = oidsFrom(data, 'device')
    const text: string = readFileSync(resolve(DATA_DIR, file), 'utf8')

    expect(text, file).toBe(`${JSON.stringify(JSON.parse(text), null, 2)}\n`)
    expect(data.every((section) => Object.keys(section).join() === 'mib,group,table,oids'), file).toBe(true)
    expect(device.every((oid) => Object.keys(oid).join() === Object.keys(ruckus[0]).join()), file).toBe(true)
    expect(new Set(device.map((oid) => oid.oid)).size, `${file} OIDs`).toBe(device.length)
    expect(new Set(named(device)).size, `${file} names`).toBe(device.length)
    expect(device.every((oid) => typeof oid.confirmed === 'boolean' && typeof oid.locked === 'boolean'), file).toBe(true)
    expect(device.every((oid) => oid.suggested_role === 'metric' || oid.suggested_role === 'metric_tag'), file).toBe(true)
    // A table's columns sit under its entry; a scalar group's OIDs end in the instance .0.
    expect(
      sectionsFrom(data, 'device').every((section) =>
        section.oids.every((oid) =>
          section.table === null ? String(oid.oid).endsWith('.0') : String(oid.oid).startsWith(`${section.table}.1.`),
        ),
      ),
      file,
    ).toBe(true)
  }
})

// The tick box beside a device OID in the tree.
function tick(editor: Editor, name: string): void {
  const rows = [...editor.document.querySelectorAll('.oid-row')]
  const row = rows.find((candidate) => candidate.querySelector('.oid-name')?.textContent === name && candidate.querySelector('.oid-checkbox'))
  const box = row?.querySelector<HTMLInputElement>('.oid-checkbox')
  if (!box) throw new Error(`Nothing on the page matches a tick box for ${name}`)
  box.click()
}
// The picked OIDs that offer a Convert button, with the button's words.
const converts = (editor: Editor): string[][] =>
  [...editor.document.querySelectorAll('#selected-list .sel-item')]
    .filter((item) => item.querySelector('.move-btn'))
    .map((item) => [String(item.querySelector('.sel-item-info div')?.textContent), String(item.querySelector('.move-btn')?.textContent)])
const count = (editor: Editor, selector: string): number => editor.document.querySelectorAll(selector).length
const picked = (editor: Editor): string | null | undefined => editor.document.getElementById('sel-count')?.textContent

test('the editor opens each file with its walk and picks', async () => {
  for (const [file, model] of [[LTE, DRAFT_MODELS[1]], [PDU, DRAFT_MODELS[2]]] as const) {
    const editor = await openEditor(file)

    expect(picked(editor), model.id).toBe(String(model.oidsPicked))
    expect(count(editor, '.oid-row .confirmed-dot:not(.none)'), model.id).toBe(model.oidsAnswered)
    expect(count(editor, '.avail-cb'), model.id).toBe(2)
    expect(count(editor, '.avail-cb:checked'), model.id).toBe(2)
    expect(editor.errors).toEqual([])
  }
})

test('the editor shows the LTE convert buttons', async () => {
  const lte = await openEditor(LTE)
  const unlocked = named(oidsFrom(readOidData(LTE.dataFile), 'device').filter((oid) => oid.locked === false))

  // The 27 picks start locked, so nothing offers a Convert button yet.
  expect(picked(lte)).toBe('27')
  expect(converts(lte)).toEqual([])

  unlocked.forEach((name) => tick(lte, name))

  expect(picked(lte)).toBe('30')
  expect(converts(lte).sort()).toEqual(unlocked.map((name) => [name, 'Convert OID to Metric']).sort())
  expect(count(lte, '.move-btn')).toBe(3)

  // The Ruckus data locks every OID, so with all 41 picked none does; neither does the PDU's.
  const ruckus = await openEditor(RUCKUS)
  expect(picked(ruckus)).toBe('41')
  expect(count(ruckus, '.move-btn')).toBe(0)
  const pdu = await openEditor(PDU)
  expect(picked(pdu)).toBe('19')
  expect(count(pdu, '.move-btn')).toBe(0)
})

test('the script is repeatable', () => {
  const files: string[] = [LTE.dataFile, PDU.dataFile].map((file) => resolve(DATA_DIR, file))
  const before = files.map((file) => ({ bytes: readFileSync(file), time: statSync(file).mtimeMs }))

  const report: string = execFileSync('node', [SCRIPT], { cwd: ROOT, encoding: 'utf8' })

  files.forEach((file, index) => {
    expect(readFileSync(file).equals(before[index].bytes), file).toBe(true)
    expect(statSync(file).mtimeMs, `${file} was left as it was`).toBe(before[index].time)
  })
  expect(report.match(/unchanged/g)).toHaveLength(2)
})
