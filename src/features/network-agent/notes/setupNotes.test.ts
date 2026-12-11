import { expect, test } from 'vitest'
import { SETUP_NOTES, setupNote } from './setupNotes'

// The elements the design lists for the six setup steps, by the key their note is kept under.
const KEYS = [
  'installMode', 'installRegion', 'installFirewall', 'installProxy', 'installRegistry',
  'installRegistryScope', 'installControlPlane', 'installCopy', 'installConnect', 'installRerun',
  'monitorCredentials', 'monitorSecretManager', 'monitorExclusions', 'monitorVolumes', 'monitorTraps', 'monitorClusters',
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
  expect(keys).toHaveLength(9)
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

// Step 5's notes on the polling defaults in a simple setup, which has no polling per profile (the
// profiles table has no lists there). The notes of an advanced setup are the ones in SETUP_NOTES.
const DEFAULTS_KEYS = ['reviewDefaults', 'reviewPingAlways', 'reviewOfflineAfter', 'reviewEntity'] as const

const wordsOf = (key: (typeof DEFAULTS_KEYS)[number], mode: 'simple' | 'advanced') => {
  const note = setupNote(key, mode)
  return [note.title, ...note.parts.map((part) => part.text)].join(' ')
}

test("in a simple setup the defaults' notes say nothing about a profile's own interval, override or SNMP", () => {
  for (const key of DEFAULTS_KEYS) {
    expect(wordsOf(key, 'simple'), key).not.toMatch(/profile|override|own interval|per profile/i)
  }
})

test("in a simple setup the defaults' notes keep their other sentences and their shape", () => {
  for (const key of DEFAULTS_KEYS) {
    const simple = setupNote(key, 'simple')
    const base = SETUP_NOTES[key]
    expect(simple.id, key).toBe(base.id)
    expect(simple.kind, key).toBe(base.kind)
    expect(simple.parts.map((part) => part.label), key).toEqual(base.parts.map((part) => part.label))
    for (const part of simple.parts) expect(part.text.trim(), `${key} ${part.label}`).not.toBe('')
  }
  expect(setupNote('reviewDefaults', 'simple').title).toBe('Defaults')
  // A simple setup has ping-only devices too, and those are not polled with SNMP.
  expect(setupNote('reviewDefaults', 'simple').parts[0].text).toBe(
    'Every device is pinged, and every device not on ping only is also polled with SNMP, at the ' +
    'intervals chosen here. With SNMP turned off, every device is ping only.',
  )
  expect(setupNote('reviewDefaults', 'simple').parts[1].text).toBe(
    'A change reaches the machines with no restart, and the plan in step 6 re-sizes: ' +
    'polling twice as often doubles the SNMP load.',
  )
  expect(setupNote('reviewPingAlways', 'simple').parts).toEqual([
    SETUP_NOTES.reviewPingAlways.parts[0],
    {
      label: 'Backend',
      text: 'Every monitored device is pinged. SNMP can still be off by default, which makes devices ping only.',
    },
  ])
  expect(setupNote('reviewOfflineAfter', 'simple').parts).toEqual([
    SETUP_NOTES.reviewOfflineAfter.parts[0],
    { label: 'Backend', text: 'One number for the whole setup.' },
  ])
  // The engineering note and the other notes of the step have nothing per profile to leave out.
  expect(setupNote('reviewEntity', 'simple')).toBe(SETUP_NOTES.reviewEntity)
})

test("in an advanced setup the defaults' notes are the ones in SETUP_NOTES, word for word", () => {
  for (const key of DEFAULTS_KEYS) expect(setupNote(key, 'advanced'), key).toBe(SETUP_NOTES[key])
  expect(SETUP_NOTES.reviewDefaults.title).toBe('Defaults and overrides')
  expect(SETUP_NOTES.reviewDefaults.parts.map((part) => part.text)).toEqual([
    "A profile shows Default until it's given its own interval, or has SNMP turned off " +
      'for it, which makes its devices ping only.',
    "Each device's polling comes from its profile's override, else from the defaults. " +
      'A change reaches the machines with no restart, and the plan in step 6 re-sizes: ' +
      'polling twice as often doubles the SNMP load.',
  ])
  expect(SETUP_NOTES.reviewPingAlways.parts[1].text).toBe(
    'Every monitored device is pinged. SNMP can still be off by default or per profile, ' +
      'which makes devices ping only.',
  )
  expect(SETUP_NOTES.reviewOfflineAfter.parts[1].text).toBe(
    'One number for the whole setup. A profile that pings at its own interval goes offline ' +
      'after that interval times the count.',
  )
})

// The note that explains the two setup types keeps its words about polling per profile: it says what
// simple leaves out.
test('the simple-or-advanced note is the same in both setups', () => {
  expect(setupNote('installMode', 'simple')).toBe(SETUP_NOTES.installMode)
  expect(setupNote('installMode', 'advanced')).toBe(SETUP_NOTES.installMode)
  expect(SETUP_NOTES.installMode.parts[0].text).toContain('polling per profile')
})

// Phase 16's notes on the secret manager: two new notes (step 2's choice of where an SNMPv3 credential is
// kept, and step 1's machines that run the command again), and the words of four older ones that now say
// what the secret manager changes.
test("the secret manager's two notes are behaviour notes with the titles and words the design gives", () => {
  expect(SETUP_NOTES.monitorSecretManager.title).toBe('Kept in your secret manager')
  expect(SETUP_NOTES.monitorSecretManager.kind).toBe('behaviour')
  expect(SETUP_NOTES.monitorSecretManager.parts).toEqual([
    {
      label: 'What happens',
      text:
        'Advanced only. Each SNMPv3 user is kept in New Relic, as before, or read from the ' +
        "customer's AWS Secrets Manager, Azure Key Vault or GCP Secret Manager, one per setup, and " +
        'the list shows only where the secret is. Community strings always stay in New Relic: the ' +
        'agent reads only SNMPv3 credentials from a secret manager.',
    },
    {
      label: 'Backend',
      text:
        'New Relic keeps only where the secret is: the manager, the secret\'s name, and Azure\'s ' +
        "vault name or GCP's project ID. Each machine reads the secret when it loads its config, " +
        "with the access settings its install command carries; discovery and the profile builder's " +
        "SNMP walk read it the same way. Today's agent reads an SNMPv3 credential from one secret " +
        'like this: aws.sm.<name>, azure.kv.<name> or gcp.sm.<name> in its SNMP file.',
    },
  ])
  expect(SETUP_NOTES.installRerun.title).toBe('Machines to run the command again')
  expect(SETUP_NOTES.installRerun.kind).toBe('behaviour')
  expect(SETUP_NOTES.installRerun.parts).toEqual([
    {
      label: 'What happens',
      text:
        "Once a credential is kept in a secret manager, every machine's command carries the " +
        "cloud's access settings as placeholders, filled in on the machine, so New Relic never " +
        'sees them. Machines installed before that are listed here and on the Overview until ' +
        "they've run the new command.",
    },
    {
      label: 'Backend',
      text:
        'The setup must know which machines have the access settings it needs now: a machine ' +
        "without them can't read the secret.",
    },
  ])
})

test('the install notes that say what the command carries and what is allowed name the secret manager', () => {
  const text = (key: 'installMode' | 'installFirewall' | 'installCopy' | 'installControlPlane', label: string) =>
    SETUP_NOTES[key].parts.find((part) => part.label === label)?.text
  expect(text('installMode', 'What happens')).toBe(
    'Simple leaves out clusters, the company registry, credentials read from your secret manager, ' +
      'customizing profiles and polling per profile. A simple setup can switch to advanced at any time.',
  )
  expect(text('installFirewall', 'Backend')).toContain(
    "the control plane and the image registry, and the secret manager when a credential is kept in one;",
  )
  expect(text('installCopy', 'Backend')).toMatch(
    /^The command carries this setup's join token and, once a credential is kept in a secret manager, that cloud's access settings as placeholders filled in on the machine\. /,
  )
  expect(text('installControlPlane', 'Must get right')).toContain(
    'A credential kept in a secret manager comes in that config as the secret\'s place only; the machine ' +
      'reads it with the access settings its command carries.',
  )
  // Still the same two parts, and the same engineering note.
  expect(SETUP_NOTES.installControlPlane.parts.map((part) => part.label)).toEqual(['Today', 'Must get right'])
})
