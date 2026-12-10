import { expect, test } from 'vitest'
import { SETUP_NOTES } from './setupNotes'

// The 21 elements the design lists for the six setup steps, by the key their note is kept under.
const KEYS = [
  'installCopy', 'installConnect',
  'monitorCredentials', 'monitorExclusions', 'monitorVolumes', 'monitorTraps', 'monitorClusters',
  'monitorClusterCredentials', 'monitorClusterLists', 'monitorClusterData',
  'discoverProgress', 'discoverSeparate',
  'excludeDevices',
  'reviewDefaults', 'reviewEntity', 'reviewCustomize', 'reviewDrafts',
  'goLiveSizing', 'goLiveCommand', 'goLiveEndpoints', 'goLiveStart',
]

const notes = Object.entries(SETUP_NOTES)

test('has a note for each setup element §4 lists', () => {
  expect(Object.keys(SETUP_NOTES).sort()).toEqual([...KEYS].sort())
})

test("each note's id is its key and every part has text", () => {
  expect(notes.length).toBeGreaterThan(0) // else the loop below proves nothing
  for (const [key, note] of notes) {
    expect(note.id, key).toBe(key)
    expect(note.title.trim(), `${key} title`).not.toBe('')
    expect(note.parts.length, `${key} parts`).toBeGreaterThan(0)
    for (const part of note.parts) {
      expect(part.label.trim(), `${key} label`).not.toBe('')
      expect(part.text.trim(), `${key} ${part.label}`).not.toBe('')
    }
  }
})

test('behaviour notes start with What happens, then Backend', () => {
  const behaviour = notes.filter(([, note]) => note.kind === 'behaviour')
  expect(behaviour.length).toBeGreaterThan(0) // else the loop below proves nothing
  for (const [key, note] of behaviour) {
    const labels = note.parts.map((part) => part.label)
    expect(labels.slice(0, 2), key).toEqual(['What happens', 'Backend'])
    // Only an open question may follow them, and a note that needs none leaves it out.
    expect(labels.slice(2), key).toEqual(labels.length === 3 ? ['Open question'] : [])
  }
})

test('the two engineering notes are reviewEntity and goLiveEndpoints', () => {
  const engineering = notes.filter(([, note]) => note.kind === 'engineering').map(([key]) => key)
  expect(engineering.sort()).toEqual(['goLiveEndpoints', 'reviewEntity'])
})

test('the engineering notes name their parts in full', () => {
  const labelsOf = (parts: readonly { label: string }[]) => parts.map((part) => part.label)
  expect(labelsOf(SETUP_NOTES.reviewEntity.parts)).toEqual(
    ['Today', 'New', "Engineering's choice", 'Open question'],
  )
  expect(labelsOf(SETUP_NOTES.goLiveEndpoints.parts)).toEqual(
    ['Today', 'New', 'Must get right', 'Needs validation', 'Open questions'],
  )
})

test('no note names Kentik', () => {
  expect(notes.length).toBeGreaterThan(0) // else the loop below proves nothing
  for (const [key, note] of notes) {
    const words = [note.title, ...note.parts.flatMap((part) => [part.label, part.text])].join(' ')
    expect(words, key).not.toMatch(/kentik/i)
  }
})

// The notes on step 2 and the cluster screen are about the product the customer is shown, so they say
// "New Relic's discovery" and "today's agent", and never the name of the agent they are built on.
test('the step 2 and cluster notes name neither Kentik nor kTranslate', () => {
  const keys = Object.keys(SETUP_NOTES).filter((key) => key.startsWith('monitor'))
  expect(keys).toHaveLength(8)
  for (const key of keys) {
    const note = SETUP_NOTES[key as keyof typeof SETUP_NOTES]
    const words = [note.title, ...note.parts.map((part) => part.text)].join(' ')
    expect(words, key).not.toMatch(/kentik|ktranslate/i)
  }
})

test('only the traps note has an open question, and the cluster notes are behaviour notes', () => {
  const withQuestion = notes
    .filter(([key, note]) => key.startsWith('monitor') && note.parts.some((p) => p.label === 'Open question'))
    .map(([key]) => key)
  expect(withQuestion).toEqual(['monitorTraps'])
  for (const key of ['monitorClusters', 'monitorClusterCredentials', 'monitorClusterLists', 'monitorClusterData'] as const) {
    expect(SETUP_NOTES[key].kind, key).toBe('behaviour')
  }
  expect(SETUP_NOTES.monitorCredentials.title).toBe('SNMP credentials')
})
