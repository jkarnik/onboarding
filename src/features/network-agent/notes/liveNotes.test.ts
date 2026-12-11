import { expect, test } from 'vitest'
import { LIVE_NOTES } from './liveNotes'

const entries = Object.entries(LIVE_NOTES)

test('has a note for each element of the running screens', () => {
  // Fourteen on the Overview, one on the setup picker in the header and one on the setup summary.
  // Sorted, so the order the file lists them in doesn't matter.
  expect(Object.keys(LIVE_NOTES).sort()).toEqual([
    'headerPicker',
    'liveAccessLists',
    'liveClusters',
    'liveCredentialAlerts',
    'liveDeviceStatus',
    'liveDevicesLine',
    'liveSecretAccess',
    'liveTraps',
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
    liveDeviceStatus: 'Online or offline comes from ping, not the metrics stream',
    liveDevicesLine: 'Devices',
    liveCredentialAlerts: 'Credential alerts',
    liveSecretAccess: "A machine can't read a secret",
    liveClusters: 'Clusters',
    liveTraps: 'Traps',
    liveAccessLists: 'Access lists',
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
  expect(behaviour).toHaveLength(14)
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

test('overviewFailover and liveDeviceStatus are the engineering notes', () => {
  expect(entries.filter(([, note]) => note.kind === 'engineering').map(([key]) => key)).toEqual([
    'overviewFailover',
    'liveDeviceStatus',
  ])
  // An engineering note says what is true today, what is new, how the backend does it and what is
  // still open, with the labels written as the card shows them.
  expect(LIVE_NOTES.overviewFailover.parts.map((p) => p.label)).toEqual([
    'Today',
    'New',
    'Backend',
    'Open questions',
  ])
  // liveDeviceStatus has no Backend part: it says why, and what must hold.
  expect(LIVE_NOTES.liveDeviceStatus.parts.map((p) => p.label)).toEqual([
    'Today',
    'New',
    'Why',
    'Must get right',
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

test("overviewFailover says a cluster machine's replacement takes its work back", () => {
  const news = LIVE_NOTES.overviewFailover.parts.find((p) => p.label === 'New')!
  expect(news.text).toBe(
    "The failover machine takes over the failed machine's container, its config and any " +
      'address it held, so no device is re-pointed. ' +
      'The replacement joins as the new failover machine. ' +
      "A cluster machine's replacement instead takes its work, and any address it held, back " +
      'from the failover machine. ' +
      'Without a failover machine, the work waits for the replacement.',
  )
})

test('liveDeviceStatus says online or offline comes from ping', () => {
  expect(LIVE_NOTES.liveDeviceStatus).toEqual({
    id: 'liveDeviceStatus',
    title: 'Online or offline comes from ping, not the metrics stream',
    kind: 'engineering',
    parts: [
      {
        label: 'Today',
        text:
          'Online or offline is judged from the metrics stream, so a changed credential, an ' +
          'SNMP timeout or an agent outage looks like the device went down. A ping-only device ' +
          "is a container type of its own and creates an entity of its own, and it's pinged " +
          'once a second.',
      },
      {
        label: 'New',
        text:
          "A device is online while it answers ping, and offline after the customer's number of " +
          'missed pings in a row, 3 unless they change it. Ping goes out once a minute by ' +
          'default. SNMP data stopping while ping answers is a polling problem, not an outage. ' +
          "A ping-only device is the device's one entity, as when SNMP polls it.",
      },
      {
        label: 'Why',
        text:
          "Parity with the API-based integrations, such as Meraki's, which take each device's " +
          "status from the vendor's API. The count is the customer's because ping isn't fully " +
          "reliable: devices and firewalls drop or rate-limit pings, so one lost ping mustn't " +
          'mark a device offline.',
      },
      {
        label: 'Must get right',
        text:
          'No ping-only device ever creates an entity of its own. Moving a device to ping only, ' +
          "or back, keeps its entity and its history. An outage of the agent's own machines " +
          'never marks devices offline. A device that blocks ping is flagged, never shown ' +
          'offline. Only misses in a row count, the first answered ping brings a device back ' +
          'online, and a changed count applies from the next ping.',
      },
      {
        label: 'Open questions',
        text:
          'Can the ping-only work be merged into the SNMP poller? What counts as one missed ' +
          'ping, and how are round-trip time and packet loss measured at one ping a minute? ' +
          'How does a device that has only ever answered ping get its one entity?',
      },
    ],
  })
})

test('liveDevicesLine says the counts come from ping', () => {
  expect(LIVE_NOTES.liveDevicesLine).toEqual({
    id: 'liveDevicesLine',
    title: 'Devices',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          "The counts come from ping: a device is offline after the setup's number of missed " +
          'pings in a row. Devices of a machine that has failed show as unknown until another ' +
          'machine takes over.',
      },
      { label: 'Backend', text: "Each device's status is reported with its entity." },
    ],
  })
})

test('liveCredentialAlerts says polling carries on with another allowed credential', () => {
  expect(LIVE_NOTES.liveCredentialAlerts).toEqual({
    id: 'liveCredentialAlerts',
    title: 'Credential alerts',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'When a device stops answering to its credential, polling carries on with another of ' +
          'its allowed credentials if one works, and an alert says so. If none works, polling ' +
          "stops and ping still says whether it's online.",
      },
      {
        label: 'Backend',
        text: "Only the device's allowed list is tried, never another cluster's.",
      },
    ],
  })
})

test('liveSecretAccess says one alert for each secret, and what a device does without it', () => {
  expect(LIVE_NOTES.liveSecretAccess).toEqual({
    id: 'liveSecretAccess',
    title: "A machine can't read a secret",
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'One alert per secret names the secret manager and the machines that can\'t read it. ' +
          'Their devices go on with their other credentials in order; one left with none stops ' +
          "SNMP polling, and ping still says whether it's online.",
      },
      {
        label: 'Backend',
        text:
          'A machine finds out when it loads its config (no permission, the secret deleted, the ' +
          'secret manager unreachable), reports which secret, and polls each device with the ' +
          'next credential the device accepts.',
      },
    ],
  })
})

test('liveClusters says capacity is per cluster and what a failed machine hands over', () => {
  expect(LIVE_NOTES.liveClusters).toEqual({
    id: 'liveClusters',
    title: 'Clusters',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'Capacity is per cluster, for its SNMP polling and for the flow and syslog it keeps, ' +
          "and a cluster without a machine waits. A failed cluster machine's work goes to the " +
          'failover machine with an alert, its flow, syslog or trap address with it, until the ' +
          "cluster has a machine again. When the failover machine can't take an address, as " +
          "from another network, the alert says that machine's data isn't received until it's " +
          'back or replaced.',
      },
      {
        label: 'Backend',
        text: "Bringing a machine back or setting up another is the customer's job.",
      },
      {
        label: 'Open question',
        text:
          "How does the failover machine take over a cluster's address when the cluster is in " +
          'another region or network?',
      },
    ],
  })
})

test('liveTraps says every trap is counted with its device', () => {
  expect(LIVE_NOTES.liveTraps).toEqual({
    id: 'liveTraps',
    title: 'Traps',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          "Every trap is counted with its device. Traps from devices that aren't monitored are " +
          'listed in New devices.',
      },
      { label: 'Backend', text: 'The SNMP polling machines receive traps.' },
      { label: 'Open question', text: "How is each trap tied to its device's entity?" },
    ],
  })
})

test('liveAccessLists says devices that will not answer a machine show before it matters', () => {
  expect(LIVE_NOTES.liveAccessLists).toEqual({
    id: 'liveAccessLists',
    title: 'Access lists',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          "Devices that won't answer a machine that may poll them are shown before it matters.",
      },
      {
        label: 'Backend',
        text:
          'A device answers SNMP only from the addresses its access list allows, so every ' +
          'machine that may poll it, the failover machine included, must be on it.',
      },
      {
        label: 'Open question',
        text:
          "How does the setup learn which devices won't answer a machine before that machine " +
          'has to poll them?',
      },
    ],
  })
})
