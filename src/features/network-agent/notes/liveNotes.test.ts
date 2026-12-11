import { expect, test } from 'vitest'
import { LIVE_NOTES } from './liveNotes'

const entries = Object.entries(LIVE_NOTES)

test('has a note for each element of the running screens', () => {
  // Seven on the Overview, one on the setup picker in the header and one on the setup summary.
  // Sorted, so the order the file lists them in doesn't matter.
  expect(Object.keys(LIVE_NOTES).sort()).toEqual([
    'headerPicker',
    'liveUpgradeImages',
    'overviewCapacity',
    'overviewDiscovery',
    'overviewFailover',
    'overviewMachines',
    'overviewShared',
    'overviewUpgrade',
    'summaryEdit',
  ])
})

test('each note is titled for its element', () => {
  // The title is what names the note's card on the page, so a screen's test finds the card by it.
  expect(Object.fromEntries(entries.map(([key, note]) => [key, note.title]))).toEqual({
    overviewMachines: 'Machines',
    overviewFailover: 'Failover and replacement',
    overviewUpgrade: 'Upgrades',
    liveUpgradeImages: 'Waiting for the images',
    overviewCapacity: 'Capacity alerts',
    overviewDiscovery: 'Discovery',
    overviewShared: 'Devices more than one agent monitors',
    headerPicker: 'Setups',
    summaryEdit: 'Edit',
  })
})

test("each note's id is its key and every part has text", () => {
  // Both lists name the notes that fail, so a failure points at them.
  const wrongId = entries.filter(([key, note]) => note.id !== key).map(([key]) => key)
  const blank = entries
    .filter(
      ([, note]) =>
        note.parts.length === 0 || note.parts.some((p) => !p.label.trim() || !p.text.trim()),
    )
    .map(([key]) => key)
  expect(wrongId).toEqual([])
  expect(blank).toEqual([])
})

test('behaviour notes start with What happens, then Backend', () => {
  const behaviour = entries.filter(([, note]) => note.kind === 'behaviour')
  expect(behaviour).toHaveLength(8)
  for (const [key, note] of behaviour) {
    // The key goes into both sides, so a failure names the note.
    expect([key, note.parts.slice(0, 2).map((p) => p.label)]).toEqual([
      key,
      ['What happens', 'Backend'],
    ])
  }
})

test('headerPicker says a device can be monitored by more than one setup', () => {
  const backend = LIVE_NOTES.headerPicker.parts.find((p) => p.label === 'Backend')?.text ?? ''
  expect(backend).toMatch(/monitored by more than one setup/)
  expect(backend).not.toMatch(/each device .* belongs to one setup/i)
})

test('overviewShared has the three parts of a note with an open question', () => {
  expect(LIVE_NOTES.overviewShared.parts.map((p) => p.label)).toEqual([
    'What happens',
    'Backend',
    'Open question',
  ])
})

test('liveUpgradeImages has an open question about how the setup knows the images are there', () => {
  const [what, backend, open] = LIVE_NOTES.liveUpgradeImages.parts
  expect(what).toEqual({
    label: 'What happens',
    text: "The upgrade starts once the new version's images are in the company's registry.",
  })
  expect(backend.label).toBe('Backend')
  expect(open).toEqual({
    label: 'Open question',
    text: "How does the setup know a version's images are in the registry before an upgrade starts?",
  })
})

test('overviewFailover is the only engineering note', () => {
  expect(entries.filter(([, note]) => note.kind === 'engineering').map(([key]) => key)).toEqual([
    'overviewFailover',
  ])
  // An engineering note says what is true today, what is new, how the backend does it and what is
  // still open, with the labels written as the card shows them.
  expect(LIVE_NOTES.overviewFailover.parts.map((p) => p.label)).toEqual([
    'Today',
    'New',
    'Backend',
    'Open questions',
  ])
})

test('no note names Kentik', () => {
  const everything = entries
    .flatMap(([, note]) => [note.title, ...note.parts.flatMap((p) => [p.label, p.text])])
    .join('\n')
  expect(everything).not.toMatch(/kentik/i)
})

test('no note says the address forwards devices', () => {
  const everything = entries.flatMap(([, note]) => note.parts.map((p) => p.text)).join('\n')
  expect(everything).not.toMatch(/forward|one address per kind/i)
})

test('the capacity note says flow and syslog alerts name machines', () => {
  const what = LIVE_NOTES.overviewCapacity.parts.find((p) => p.label === 'What happens')!
  expect(what.text).toContain('names the machines near what one machine takes')
})
