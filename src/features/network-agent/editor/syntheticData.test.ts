import { afterEach, expect, test } from 'vitest'
import { DRAFT_MODELS } from '../data/profiles'
import type { Editor, Section } from './editorTestHarness'
import { RUCKUS, closeEditors, openEditor, readOidData } from './editorTestHarness'

// The repo has no type definitions for Node, so its modules are loaded without types.
const node = (name: string): Promise<any> => import(/* @vite-ignore */ name)
const { execFileSync } = await node('node:child_process')
const { mkdtempSync, readFileSync, rmSync } = await node('node:fs')
const { tmpdir } = await node('node:os')
const { dirname, join, resolve } = await node('node:path')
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
const LINKWAVE = {
  dataFile: 'linkwave-ax3000.json',
  device: { name: 'Linkwave AX3000', detail: 'sysObjectID: 1.3.6.1.4.1.65003.1.3000' },
}
// The files the script writes, in the order of DRAFT_MODELS after the Ruckus switch.
const SYNTHETIC = [LTE, PDU, LINKWAVE]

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
  expect(device.every((oid) => String(oid.oid).startsWith('1.3.6.1.4.1.65001.')), LTE.dataFile).toBe(true)
  expect(device.filter((oid) => oid.confirmed === true)).toHaveLength(62)
  expect(device.filter((oid) => oid.auto_selected === true)).toHaveLength(27)
  expect(device.filter((oid) => oid.auto_selected === true && oid.confirmed !== true)).toHaveLength(0)

  // The band, operator and cell tags are picked and left unlocked, so the person may convert them.
  expect(unlocked).toHaveLength(3)
  expect(named(unlocked).sort()).toEqual(['nlModemBand', 'nlModemCellId', 'nlModemOperator'])
  expect(unlocked.every((oid) => oid.suggested_role === 'metric_tag'), `${LTE.dataFile} unlocked tags`).toBe(true)
  expect(unlocked.every((oid) => oid.auto_selected === true), `${LTE.dataFile} unlocked picks`).toBe(true)

  // The signal readings carry their units, and the system and IF-MIB profiles are applied as for Ruckus.
  expect(unitsOf(device)).toEqual(expect.arrayContaining(['dB', 'dBm', '°C']))
  const signal = device.filter((oid) => /^nlModem(Rsrp|Rsrq|Sinr|Rssi)$/.test(String(oid.name)))
  expect(signal.map((oid) => [oid.name, oid.units])).toEqual([
    ['nlModemRsrp', 'dBm'],
    ['nlModemRsrq', 'dB'],
    ['nlModemSinr', 'dB'],
    ['nlModemRssi', 'dBm'],
  ])
  expect(signal.every((oid) => oid.confirmed === true && oid.auto_selected === true), `${LTE.dataFile} signal`).toBe(true)
  expect(sectionsFrom(data, 'extends')).toEqual(appliedRuckus())
  expect(oidsFrom(data, 'extends')).toHaveLength(25)
  expect(oidsFrom(data, 'extends_available')).toHaveLength(0)
})

test('PDU data', () => {
  const data = readOidData(PDU.dataFile)
  const device = oidsFrom(data, 'device')

  expect(device).toHaveLength(50)
  expect(new Set(sectionsFrom(data, 'device').map((section) => section.mib))).toEqual(new Set(['VOLTRIX-PDU-MIB']))
  expect(device.every((oid) => String(oid.oid).startsWith('1.3.6.1.4.1.65002.')), PDU.dataFile).toBe(true)
  expect(device.filter((oid) => oid.confirmed === true)).toHaveLength(38)
  expect(device.filter((oid) => oid.auto_selected === true)).toHaveLength(19)
  expect(device.filter((oid) => oid.auto_selected === true && oid.confirmed !== true)).toHaveLength(0)
  expect(device.filter((oid) => oid.locked === false)).toHaveLength(0)

  expect(unitsOf(device)).toEqual(expect.arrayContaining(['%RH', 'A', 'V', 'W', 'kWh', '°C']))
  expect(sectionsFrom(data, 'extends')).toEqual(appliedRuckus())
  expect(oidsFrom(data, 'extends')).toHaveLength(25)
  expect(oidsFrom(data, 'extends_available')).toHaveLength(0)
})

test('Linkwave data', () => {
  const data = readOidData(LINKWAVE.dataFile)
  const device = oidsFrom(data, 'device')
  const picks = device.filter((oid) => oid.auto_selected === true)

  expect(device).toHaveLength(40)
  expect(new Set(sectionsFrom(data, 'device').map((section) => section.mib))).toEqual(new Set(['LINKWAVE-AX-MIB']))
  // A Wi-Fi router's MIB: the unit itself, its radios, its SSIDs, the clients on them and the WAN port.
  expect(sectionsFrom(data, 'device').map((section) => section.group)).toEqual([
    'lwSystem', 'lwRadioTable', 'lwSsidTable', 'lwClientTable', 'lwWan',
  ])
  expect(device.every((oid) => String(oid.oid).startsWith('1.3.6.1.4.1.65003.')), LINKWAVE.dataFile).toBe(true)
  expect(device.filter((oid) => oid.confirmed === true)).toHaveLength(34)
  expect(picks).toHaveLength(15)
  expect(picks.every((oid) => oid.confirmed === true), `${LINKWAVE.dataFile} picks`).toBe(true)
  expect(device.filter((oid) => oid.locked === false)).toHaveLength(0)

  // The radio's band and the SSID's name are the picked tags; the other 13 picks are metrics.
  expect(named(picks.filter((oid) => oid.suggested_role === 'metric_tag'))).toEqual(['lwRadioBand', 'lwSsidName'])
  expect(picks.filter((oid) => oid.suggested_role === 'metric')).toHaveLength(13)
  expect(unitsOf(device)).toEqual(expect.arrayContaining(['%', 'Mbit/s', 'bytes', 'dBm', '°C']))
  const radio = device.filter((oid) => /^lwRadio(Utilization|NoiseFloor)$/.test(String(oid.name)))
  expect(radio.map((oid) => [oid.name, oid.units, oid.auto_selected])).toEqual([
    ['lwRadioUtilization', '%', true],
    ['lwRadioNoiseFloor', 'dBm', true],
  ])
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

test("all three files have the Ruckus data's shape", () => {
  const ruckus = oidsFrom(readOidData(RUCKUS.dataFile), 'device')

  for (const file of SYNTHETIC.map(({ dataFile }) => dataFile)) {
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
    // A Counter carries no display hint, and no group is named like one of the file's OIDs.
    expect(named(device.filter((oid) => /^Counter/.test(String(oid.type)) && oid.display_hint !== null)), `${file} Counters with a hint`).toEqual([])
    const alike = sectionsFrom(data, 'device').filter((section) => named(device).includes(section.group))
    expect(alike.map((section) => section.group), `${file} groups named like an OID`).toEqual([])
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

// Clicks the Convert button beside a picked OID.
function convert(editor: Editor, name: string): void {
  const items = [...editor.document.querySelectorAll('#selected-list .sel-item')]
  const item = items.find((candidate) => candidate.querySelector('.sel-item-info div')?.textContent === name)
  const button = item?.querySelector<HTMLButtonElement>('.move-btn')
  if (!button) throw new Error(`Nothing on the page matches a Convert button for ${name}`)
  button.click()
}
// The picked OIDs that offer a Convert button, with the button's words.
const converts = (editor: Editor): string[][] =>
  [...editor.document.querySelectorAll('#selected-list .sel-item')]
    .filter((item) => item.querySelector('.move-btn'))
    .map((item) => [String(item.querySelector('.sel-item-info div')?.textContent), String(item.querySelector('.move-btn')?.textContent)])
const count = (editor: Editor, selector: string): number => editor.document.querySelectorAll(selector).length
const picked = (editor: Editor): string | null | undefined => editor.document.getElementById('sel-count')?.textContent

test('the editor opens each file with its walk and picks', async () => {
  for (const [file, model] of [[LTE, DRAFT_MODELS[1]], [PDU, DRAFT_MODELS[2]], [LINKWAVE, DRAFT_MODELS[3]]] as const) {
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

  // The band, cell id and operator start picked and unlocked, so each offers a Convert button.
  expect(picked(lte)).toBe('27')
  expect(count(lte, '.move-btn')).toBe(3)
  expect(converts(lte).sort()).toEqual([
    ['nlModemBand', 'Convert OID to Metric'],
    ['nlModemCellId', 'Convert OID to Metric'],
    ['nlModemOperator', 'Convert OID to Metric'],
  ])

  // Converting one makes it a metric, and its button then offers the way back. Nothing is added or dropped.
  convert(lte, 'nlModemBand')
  expect(picked(lte)).toBe('27')
  expect(count(lte, '.move-btn')).toBe(3)
  expect(converts(lte).sort()).toEqual([
    ['nlModemBand', 'Convert OID to Tag'],
    ['nlModemCellId', 'Convert OID to Metric'],
    ['nlModemOperator', 'Convert OID to Metric'],
  ])
  expect(lte.errors).toEqual([])

  // The Ruckus data locks every OID, so with all 41 picked none does; neither does the PDU's or the
  // Linkwave's.
  const ruckus = await openEditor(RUCKUS)
  expect(picked(ruckus)).toBe('41')
  expect(count(ruckus, '.move-btn')).toBe(0)
  const pdu = await openEditor(PDU)
  expect(picked(pdu)).toBe('19')
  expect(count(pdu, '.move-btn')).toBe(0)
  const linkwave = await openEditor(LINKWAVE)
  expect(picked(linkwave)).toBe('15')
  expect(count(linkwave, '.move-btn')).toBe(0)
})

// The script builds into a folder of its own, so the tracked files are only read and a stale one
// fails here rather than being rewritten.
test('the script builds the tracked files, and builds them again the same', () => {
  const out: string = mkdtempSync(join(tmpdir(), 'synthetic-oid-data-'))
  const build = (): string => execFileSync('node', [SCRIPT, '--out', out], { cwd: ROOT, encoding: 'utf8' })

  try {
    const first = build()
    for (const { dataFile: file } of SYNTHETIC) {
      const built = readFileSync(resolve(out, file))
      expect(built.equals(readFileSync(resolve(DATA_DIR, file))), `${file} is out of date: run node ${SCRIPT}`).toBe(true)
    }
    expect(first.match(/\(written\)/g)).toHaveLength(3)

    // Into the same folder again, all three files are as they should be, so it writes nothing.
    expect(build().match(/\(unchanged\)/g)).toHaveLength(3)
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
})
