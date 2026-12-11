import type { Note } from '../../../components/notes/types'

// The text of the notes on the Network Agent's running screens: fourteen on the Overview, one on
// the setup picker in the header and one on the setup summary. It lives here, apart from the
// screens, so a note is quick to add or reword. A screen hands one of these notes to `Noted`, which
// pins it to its element. Each behaviour note explains one element in a What happens part and a
// Backend part. `overviewFailover` and `liveDeviceStatus` are engineering notes: each covers a
// larger backend piece, so it also says what is true today, what is new and what is still open.
// Notes may name kTranslate in a Today part, where they describe today's setup. The text of the
// screens themselves never does.

// One key for each note, named for the screen and the element the note is pinned to.
export type LiveNoteKey =
  | 'overviewMachines'
  | 'overviewFailover'
  | 'overviewUpgrade'
  | 'liveUpgradeImages'
  | 'overviewCapacity'
  | 'overviewDiscovery'
  | 'overviewShared'
  | 'headerPicker'
  | 'summaryEdit'
  | 'liveDeviceStatus'
  | 'liveDevicesLine'
  | 'liveCredentialAlerts'
  | 'liveSecretAccess'
  | 'liveClusters'
  | 'liveTraps'
  | 'liveAccessLists'

// Each note's `id` is its key.
export const LIVE_NOTES: Readonly<Record<LiveNoteKey, Note>> = {
  overviewMachines: {
    id: 'overviewMachines',
    title: 'Machines',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'Each machine shows its role, the address it holds if any, its one ' +
          "container's share and load, and the host's CPU, memory, disk and network. A flow " +
          "or syslog machine's load shows which one is filling up.",
      },
      {
        label: 'Backend',
        text:
          'The agent on each machine sends heartbeats and host telemetry. ' +
          'A missed heartbeat starts failover.',
      },
    ],
  },

  // An engineering note (liveDeviceStatus is the other). Failover is a larger backend piece than
  // the elements around it, so it says what is true today before what is new, and what is still
  // open at the end.
  overviewFailover: {
    id: 'overviewFailover',
    title: 'Failover and replacement',
    kind: 'engineering',
    parts: [
      {
        label: 'Today',
        text:
          'When a kTranslate machine fails, its devices go unmonitored until someone moves its ' +
          'containers and re-points the devices by hand.',
      },
      {
        label: 'New',
        text:
          "The failover machine takes over the failed machine's container, its config and any " +
          'address it held, so no device is re-pointed. ' +
          'The replacement joins as the new failover machine. ' +
          "A cluster machine's replacement instead takes its work, and any address it held, " +
          'back from the failover machine. ' +
          'Without a failover machine, the work waits for the replacement.',
      },
      {
        label: 'Backend',
        text:
          'The control plane notices the missed heartbeats, re-assigns the work and restores the ' +
          'config from the saved setup, with no re-discovery.',
      },
      {
        label: 'Open questions',
        text:
          "How does an address move with its machine's work: a virtual IP or a DNS name? " +
          "How long a gap in a device's flow is acceptable while it moves, before its next " +
          'template arrives?',
      },
    ],
  },

  overviewUpgrade: {
    id: 'overviewUpgrade',
    title: 'Upgrades',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'Machines upgrade one at a time. ' +
          'The failover machine stands in for each machine while it upgrades, so nothing pauses.',
      },
      {
        label: 'Backend',
        text:
          "The control plane moves a machine's container and config to the failover machine, " +
          'upgrades the machine, then moves the work back. ' +
          "Without a failover machine, each machine's work pauses for its own upgrade.",
      },
    ],
  },

  // Pinned to the banner's waiting line, while an upgrade waits for the company registry's images.
  liveUpgradeImages: {
    id: 'liveUpgradeImages',
    title: 'Waiting for the images',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text: "The upgrade starts once the new version's images are in the company's registry.",
      },
      {
        label: 'Backend',
        text:
          "Machines pull the new version's images from the company's registry with their own " +
          'login. The control plane holds the upgrade until both images are there.',
      },
      {
        label: 'Open question',
        text:
          "How does the setup know a version's images are in the registry before an upgrade " +
          'starts?',
      },
    ],
  },

  overviewCapacity: {
    id: 'overviewCapacity',
    title: 'Capacity alerts',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'Raised for one role before it runs out, for example ' +
          '"Flow is at 92% of what its 2 machines take". ' +
          'Add a machine, or for SNMP polling, poll less often. For flow and syslog it also ' +
          'names the machines near what one machine takes, since you decide which devices send ' +
          'to which machine.',
      },
      {
        label: 'Backend',
        text:
          "The control plane compares each role's load, and each flow and syslog machine's, " +
          'with what the machines take. A new machine joins with the same command and gets that ' +
          'role; a new flow or syslog machine has its own address, and some devices are pointed ' +
          'at it.',
      },
    ],
  },

  overviewShared: {
    id: 'overviewShared',
    title: 'Devices more than one agent monitors',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'Lists the devices this setup monitors that another setup, or an agent outside the ' +
          'setups, monitors too, each with who else does. Nothing blocks it; excluding a ' +
          "device in one setup's step 4 ends it there.",
      },
      {
        label: 'Backend',
        text:
          'Each agent polls the device and sends its data, so its data arrives once from each, ' +
          'and the device must stay one entity whichever setups poll it.',
      },
      {
        label: 'Open question',
        text:
          'How does a setup learn that an agent outside the Network Agent polls a device, and ' +
          "what happens to a device's entity and history if it moves from one setup to another?",
      },
    ],
  },

  overviewDiscovery: {
    id: 'overviewDiscovery',
    title: 'Discovery',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'Discovery runs every 24 hours on its own, or now when you run it. ' +
          'The last one is always shown, with what it found and when the next one runs.',
      },
      {
        label: 'Backend',
        text:
          'The next run is 24 hours after the last, scheduled or not, and one runs at a time. ' +
          'Exclusion rules and tagging rules apply to new devices automatically, and new devices ' +
          'go to the SNMP machine for their subnet.',
      },
    ],
  },

  headerPicker: {
    id: 'headerPicker',
    title: 'Setups',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'An account can have several setups, to split devices by use case. ' +
          'Overview, Profiles and Flow show the picked one.',
      },
      {
        label: 'Backend',
        text:
          'Each machine belongs to one setup, the one whose join token it ran. A device can ' +
          'be monitored by more than one setup, and then shows a warning in each. Profiles ' +
          'belong to the account, and each setup sets its own polling defaults and overrides.',
      },
    ],
  },

  summaryEdit: {
    id: 'summaryEdit',
    title: 'Edit',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'Each Edit opens the step or page where that part is changed. ' +
          'Changes apply live, and each saved change adds a version to the history.',
      },
      {
        label: 'Backend',
        text:
          'Changes reach the machines with no restarts. ' +
          'The control plane re-sizes the plan after any change and raises a capacity alert ' +
          'if a role runs short.',
      },
    ],
  },

  // Pinned round the Overview's devices line. The other engineering note: where a device's online
  // or offline comes from changes, so it says what is true today, why and what must hold.
  liveDeviceStatus: {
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
  },

  liveDevicesLine: {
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
  },

  liveCredentialAlerts: {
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
  },

  liveSecretAccess: {
    id: 'liveSecretAccess',
    title: "A machine can't read a secret",
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          "One alert per secret names the secret manager and the machines that can't read it. " +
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
  },

  liveClusters: {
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
  },

  liveTraps: {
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
  },

  liveAccessLists: {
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
  },
}
