import { expect, test } from 'vitest'
import { SETUP_NOTES } from './setupNotes'

// The elements the design lists for the six setup steps, by the key their note is kept under.
const KEYS = [
  'installMode', 'installRegion', 'installFirewall', 'installProxy', 'installRegistry',
  'installRegistryScope', 'installControlPlane', 'installCopy', 'installConnect',
  'monitorCredentials', 'monitorExclusions', 'monitorVolumes', 'monitorTraps', 'monitorClusters',
  'monitorClusterCredentials', 'monitorClusterLists', 'monitorClusterData',
  'discoverProgress', 'discoverModels', 'discoverSeparate', 'discoverDraftedProfile',
  'excludeDevices', 'excludeShared', 'excludeAnsweredTo', 'excludePingOnly',
  'excludeCredentialScope', 'excludePingResponders',
  'reviewDefaults', 'reviewPingAlways', 'reviewEntity', 'reviewCustomize', 'reviewDrafts',
  'reviewOfflineAfter',
  'goLiveSizing', 'goLiveCommand', 'goLiveEndpoints', 'goLiveClusters', 'goLiveClusterMachines',
  'goLivePingOnly', 'goLiveTraps', 'goLiveTrapAddresses', 'goLiveAllowList', 'goLiveStart',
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

test("excludeDevices has no open question and doesn't say a device can't be included", () => {
  const labels = SETUP_NOTES.excludeDevices.parts.map((part) => part.label)
  expect(labels).toEqual(['What happens', 'Backend'])
  const words = SETUP_NOTES.excludeDevices.parts.map((part) => part.text).join(' ')
  expect(words).not.toMatch(/can't be included/i)
})

test('excludeShared is titled for step 4 and keeps its open question', () => {
  expect(SETUP_NOTES.excludeShared.title).toBe('Monitored by more than one agent')
  expect(SETUP_NOTES.excludeShared.parts.map((part) => part.label)).toEqual(
    ['What happens', 'Backend', 'Open question'],
  )
})

test('the engineering notes are the ones the design names', () => {
  const engineering = notes.filter(([, note]) => note.kind === 'engineering').map(([key]) => key)
  expect(engineering.sort()).toEqual([
    'excludeCredentialScope', 'goLiveClusterMachines', 'goLiveEndpoints', 'goLiveTraps',
    'installControlPlane', 'installRegistryScope', 'reviewEntity',
  ])
})

test('the engineering notes name their parts in full', () => {
  const labelsOf = (parts: readonly { label: string }[]) => parts.map((part) => part.label)
  expect(labelsOf(SETUP_NOTES.reviewEntity.parts)).toEqual(
    ['Today', 'New', "Engineering's choice", 'Open question'],
  )
  expect(labelsOf(SETUP_NOTES.goLiveEndpoints.parts)).toEqual(
    ['Today', 'New', 'Must get right', 'Needs validation', 'Open questions'],
  )
  expect(labelsOf(SETUP_NOTES.installControlPlane.parts)).toEqual(['Today', 'Must get right'])
  expect(labelsOf(SETUP_NOTES.installRegistryScope.parts)).toEqual(['Must get right'])
  expect(labelsOf(SETUP_NOTES.excludeCredentialScope.parts)).toEqual(['Today', 'Must get right'])
  expect(labelsOf(SETUP_NOTES.goLiveClusterMachines.parts)).toEqual(['Today', 'Must get right'])
  expect(labelsOf(SETUP_NOTES.goLiveTraps.parts)).toEqual(['Today', 'Must get right', 'Open questions'])
})

// Step 4's notes on the credential a device answered to and on ping only: three behaviour notes and the
// engineering note on which credential each device is polled with. The open question on ping only is the
// vision's own (spec §14, item 7), so it stays as asked.
test("step 4's credential and ping-only notes carry the titles and parts the design words", () => {
  const titles = ['excludeAnsweredTo', 'excludePingOnly', 'excludeCredentialScope', 'excludePingResponders']
    .map((key) => SETUP_NOTES[key as keyof typeof SETUP_NOTES].title)
  expect(titles).toEqual([
    'Answered to', 'Ping only', "Each device's credential", 'Devices that answer only ping',
  ])
  const labels = (key: 'excludeAnsweredTo' | 'excludePingOnly' | 'excludePingResponders') =>
    SETUP_NOTES[key].parts.map((part) => part.label)
  expect(labels('excludeAnsweredTo')).toEqual(['What happens', 'Backend'])
  expect(labels('excludePingResponders')).toEqual(['What happens', 'Backend'])
  expect(labels('excludePingOnly')).toEqual(['What happens', 'Backend', 'Open question'])
  expect(SETUP_NOTES.excludePingOnly.parts[2].text).toBe(
    'Can the ping-only work be merged into the SNMP poller?',
  )
  expect(SETUP_NOTES.excludeCredentialScope.kind).toBe('engineering')
})

test('no note names Kentik', () => {
  expect(notes.length).toBeGreaterThan(0) // else the loop below proves nothing
  for (const [key, note] of notes) {
    const words = [note.title, ...note.parts.flatMap((part) => [part.label, part.text])].join(' ')
    expect(words, key).not.toMatch(/kentik/i)
  }
})

// The notes on step 2 and the cluster screen are about the product the customer is shown, so they say
// "New Relic's discovery" and "today's agent", and never the name of the agent they are built on. The
// one exception is the volumes note, whose open question is about what today's agent does with each
// flow type and so names it.
test('the step 2 and cluster notes name neither Kentik nor kTranslate', () => {
  const keys = Object.keys(SETUP_NOTES).filter((key) => key.startsWith('monitor'))
  expect(keys).toHaveLength(8)
  for (const key of keys) {
    const note = SETUP_NOTES[key as keyof typeof SETUP_NOTES]
    const words = [note.title, ...note.parts.map((part) => part.text)].join(' ')
    expect(words, key).not.toMatch(key === 'monitorVolumes' ? /kentik/i : /kentik|ktranslate/i)
  }
})

test('only the volumes and traps notes have an open question, and the cluster notes are behaviour notes', () => {
  const withQuestion = notes
    .filter(([key, note]) => key.startsWith('monitor') && note.parts.some((p) => p.label === 'Open question'))
    .map(([key]) => key)
  expect(withQuestion).toEqual(['monitorVolumes', 'monitorTraps'])
  for (const key of ['monitorClusters', 'monitorClusterCredentials', 'monitorClusterLists', 'monitorClusterData'] as const) {
    expect(SETUP_NOTES[key].kind, key).toBe('behaviour')
  }
  expect(SETUP_NOTES.monitorCredentials.title).toBe('SNMP credentials')
})

// What a note says about the addresses: one for each flow and syslog machine, nothing forwarded.
test('no note says one address per kind or forwarding', () => {
  expect(notes.length).toBeGreaterThan(0) // else the loop below proves nothing
  for (const [key, note] of notes) {
    const words = [note.title, ...note.parts.flatMap((part) => [part.label, part.text])].join(' ')
    expect(words, key).not.toMatch(/forward|one address per kind/i)
  }
})

test("the diagrams' engineering note asks §12's questions 1, 5, 6, 7 and 10", () => {
  const open = SETUP_NOTES.goLiveEndpoints.parts.find((part) => part.label === 'Open questions')!
  expect(SETUP_NOTES.goLiveEndpoints.title).toBe('An address per flow and syslog machine')
  for (const word of ['virtual IP', 'template', 'scale', 'UDP', 'every flow type']) {
    expect(open.text, word).toContain(word)
  }
  expect(open.text).not.toMatch(/forwarder/i)
})

// Step 6's notes for clusters, ping only, traps and the access lists: their titles, the open question
// the vision asks about ping only (spec §14, item 7) with the one place the mock assumes the merge, and
// what the setup's trap address takes.
test("step 6's cluster, ping-only, trap and access-list notes carry the titles the design words", () => {
  const titles = [
    'goLiveClusters', 'goLiveClusterMachines', 'goLivePingOnly', 'goLiveTraps', 'goLiveTrapAddresses',
    'goLiveAllowList',
  ].map((key) => SETUP_NOTES[key as keyof typeof SETUP_NOTES].title)
  expect(titles).toEqual([
    "Clusters' rows and commands", "Clusters' machines", 'Ping only', 'The trap addresses',
    'Trap addresses', 'Addresses to allow',
  ])
  const open = SETUP_NOTES.goLivePingOnly.parts.find((part) => part.label === 'Open question')!
  expect(open.text).toContain('Can it be merged into the SNMP poller?')
  expect(open.text).toContain("for a cluster's ping-only devices")
  expect(SETUP_NOTES.goLiveTrapAddresses.parts[0].text).toContain("takes every other device's traps")
})
