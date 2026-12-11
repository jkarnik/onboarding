import type { Note } from '../../../components/notes/types'

// The text of the notes on the Network Agent's running screens: seven on the Overview, one on the
// setup picker in the header and one on the setup summary. It lives here, apart from the screens,
// so a note is quick to add or reword. A screen hands one of these notes to `Noted`, which pins it
// to its element. Each note explains one element in a What happens part and a Backend part.
// `overviewFailover` is an engineering note: it covers a larger backend piece, so it also says what
// is true today, what is new and what is still open. Notes may name kTranslate where they describe
// today's setup. The text of the screens themselves never does.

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

  // The one engineering note here. Failover is a larger backend piece than the elements around
  // it, so it says what is true today before what is new, and what is still open at the end.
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
}
