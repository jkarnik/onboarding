import type { Note } from '../../../components/notes/types'

// The notes pinned to the six setup steps, with all their text in one place so that a note is
// quick to add or reword. A key starts with the step its element is on, and a screen hands the
// note itself to `Noted`. A behaviour note gives what happens, then the backend, then an open
// question only where the vision sets the goal but not the how. The two engineering notes,
// reviewEntity and goLiveEndpoints, are for the backend pieces where the design matters most, and
// they name their own parts. A note may name kTranslate to describe today's setup.

// The element a note is pinned to. A note's id is its key.
export type SetupNoteKey =
  | 'installCopy'
  | 'installConnect'
  | 'monitorCredentials'
  | 'monitorExclusions'
  | 'monitorVolumes'
  | 'discoverProgress'
  | 'discoverModels'
  | 'discoverSeparate'
  | 'discoverDraftedProfile'
  | 'excludeDevices'
  | 'reviewDefaults'
  | 'reviewEntity'
  | 'reviewCustomize'
  | 'reviewDrafts'
  | 'goLiveSizing'
  | 'goLiveCommand'
  | 'goLiveEndpoints'
  | 'goLiveStart'

export const SETUP_NOTES: Readonly<Record<SetupNoteKey, Note>> = {
  // Step 1: Install
  installCopy: {
    id: 'installCopy',
    title: 'Copy',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'The panel that waits for the agent appears once Copy is pressed, or as soon as a ' +
          'machine connects.',
      },
      {
        label: 'Backend',
        text:
          "The command carries this setup's join token. It starts the agent, which checks the " +
          'machine and registers with New Relic over an outbound-only channel, so nothing has to ' +
          'reach the machine from outside.',
      },
      {
        label: 'Open question',
        text:
          'How long does a join token stay valid, and can one token join several machines? The ' +
          'mock shows 24 hours and any number of machines.',
      },
    ],
  },
  installConnect: {
    id: 'installConnect',
    title: 'Waiting to connect',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          "Turns to Connected when the agent's first heartbeat arrives, then lists the machine's " +
          'checks one by one.',
      },
      {
        label: 'Backend',
        text:
          'The first heartbeat reports the checks: Docker version, permission to start ' +
          'containers, reach to New Relic, free ports, CPU and memory, and the clock. ' +
          'The backend then marks the install connected.',
      },
    ],
  },
  // Step 2: What to monitor
  monitorCredentials: {
    id: 'monitorCredentials',
    title: 'SNMP credentials',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'List as many as you need. Discovery tries them in order on each device, and each ' +
          'device keeps the first one that works.',
      },
      {
        label: 'Backend',
        text:
          'Discovery takes community strings and SNMPv3 users as lists, accepts the first that ' +
          'passes and records which one answered for each device, so polling uses that one. ' +
          'Credentials are stored encrypted in the account.',
      },
    ],
  },
  monitorExclusions: {
    id: 'monitorExclusions',
    title: 'Never scan and exclusion rules',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'Never scan means no packets at all go to those addresses. An exclusion rule lets ' +
          'discovery find a device, then leaves it unmonitored; step 4 shows what each rule ' +
          'caught.',
      },
      {
        label: 'Backend',
        text:
          'The never-scan list is applied before any probe is sent. Exclusion rules are saved ' +
          'with the setup and applied to every device discovery finds, now and in later ' +
          'discoveries.',
      },
    ],
  },
  monitorVolumes: {
    id: 'monitorVolumes',
    title: 'Expected flow and syslog volumes',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text: "The two numbers size the plan in step 6. There's no question about flow types.",
      },
      {
        label: 'Backend',
        text:
          'The volumes are used only for sizing. The flow address takes every flow type, ' +
          'including Cisco ASA, NBAR and Palo Alto flow, and sends each to a processor that ' +
          'handles it.',
      },
    ],
  },
  // Step 3: Discover
  discoverProgress: {
    id: 'discoverProgress',
    title: 'Discovery progress',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'Discovery splits the ranges among several containers, so that even a /16 finishes ' +
          'in one to two hours. While it runs, each connected machine runs several discovery ' +
          'containers, the one exception to one container per machine, and they stop when it ' +
          'ends.',
      },
      {
        label: 'Backend',
        text:
          'The control plane splits the addresses among the containers and gathers what each ' +
          "finds. Setup's discovery doesn't wait for more machines: it often runs on step 1's " +
          'machine alone, before the plan sizes the rest.',
      },
      {
        label: 'Open question',
        text:
          'Does the split meet one to two hours per /16, when one container takes about ' +
          "13.65 hours for a /16 today? And where do discovery's containers run after go " +
          'live, when every machine already runs its one container?',
      },
    ],
  },
  discoverModels: {
    id: 'discoverModels',
    title: 'Devices by model',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'Devices are grouped by the model they report, filled in as discovery identifies ' +
          'them. A model that no profile matches is marked, and gets a profile drafted from an ' +
          'SNMP walk of one of its devices, used at once.',
      },
      {
        label: 'Backend',
        text:
          "Each device's sysObjectID gives its model and the profile that matches it. For a " +
          "model with none, the control plane pulls one device's SNMP walk, drafts a profile " +
          'from it and raises a pull request to the public profile library.',
      },
    ],
  },
  discoverSeparate: {
    id: 'discoverSeparate',
    title: 'Separate network',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'A machine installed inside the separate network joins this same setup and polls ' +
          'that network.',
      },
      {
        label: 'Backend',
        text:
          'The machine runs the same command with the same join token. The control plane sees ' +
          "which ranges it can reach and gives it that network's SNMP polling.",
      },
      {
        label: 'Open question',
        text:
          'Does a separate network need its own failover machine, and in a simple setup, ' +
          'which has no clusters, its own flow and syslog machines?',
      },
    ],
  },
  discoverDraftedProfile: {
    id: 'discoverDraftedProfile',
    title: 'Drafted profile',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'The draft is used at once, and its pull request to the public profile library is ' +
          'raised automatically. When it merges, an unchanged draft turns Standard; one the ' +
          'customer changed stays Local.',
      },
      {
        label: 'Backend',
        text:
          'The account keeps the draft until the library accepts it, then drops an unchanged ' +
          "draft's local copy. The pull request holds only the profile, never the walk data or " +
          'anything that identifies the customer.',
      },
    ],
  },
  // Step 4: Exclude devices
  excludeDevices: {
    id: 'excludeDevices',
    title: 'Exclude devices',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          "Catches what step 2's rules missed. Excluded devices drop out of the " +
          'profiles and the plan at once, and can be included again. After go live, the setup ' +
          "summary's Edit opens this same step.",
      },
      {
        label: 'Backend',
        text:
          'Rules and single exclusions are saved with the setup, and later discoveries apply ' +
          "them to the devices they find. An excluded device isn't polled and isn't counted " +
          "when sizing. A device another setup monitors can't be included here.",
      },
      {
        label: 'Open question',
        text:
          'Who makes sure two setups never monitor the same device, and what happens to a ' +
          "device's entity and history if it moves from one setup to another?",
      },
    ],
  },
  // Step 5: Review and customize
  reviewDefaults: {
    id: 'reviewDefaults',
    title: 'Defaults and overrides',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          "A profile shows Default until it's given its own interval, or has Ping or SNMP " +
          'turned off for it. SNMP off makes its devices ping only.',
      },
      {
        label: 'Backend',
        text:
          "Each device's polling comes from its profile's override, else from the defaults. " +
          'A change reaches the machines with no restart, and the plan in step 6 re-sizes: ' +
          'polling twice as often doubles the SNMP load.',
      },
    ],
  },
  reviewEntity: {
    id: 'reviewEntity',
    title: 'Ping and SNMP: one entity',
    kind: 'engineering',
    parts: [
      {
        label: 'Today',
        text:
          'A ping-only monitor is a separate kTranslate container that creates its own ping ' +
          'entities, so a device monitored both ways shows up as two entities.',
      },
      {
        label: 'New',
        text:
          'A device monitored with Ping and SNMP maps to a single entity that carries both ' +
          'kinds of data.',
      },
      {
        label: "Engineering's choice",
        text:
          'Whether ping runs in the same container as SNMP polling or in its own. ' +
          "The mock's sizing counts it inside the SNMP machines.",
      },
      {
        label: 'Open question',
        text:
          'If ping gets its own container, does it share the SNMP machine, an exception to one ' +
          'container per machine, or need machines of its own, and how is it sized?',
      },
    ],
  },
  reviewCustomize: {
    id: 'reviewCustomize',
    title: 'Customize and Local profiles',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'Customize makes a Local profile that extends the standard one with the metrics you ' +
          'add, and its devices move to it. The standard row stays, greyed, with 0 devices; ' +
          'Reset to standard moves them back.',
      },
      {
        label: 'Backend',
        text:
          'A local profile stores only what it adds and names its base, so updates to the ' +
          'standard profile still reach it. It lives in the account, so every setup can use it.',
      },
    ],
  },
  reviewDrafts: {
    id: 'reviewDrafts',
    title: 'Drafted profiles',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'A device model no profile matches gets a profile drafted for it. ' +
          "It's listed as Local and used at once.",
      },
      {
        label: 'Backend',
        text:
          'An SNMP walk of one of its devices feeds the profile creator. The draft is proposed ' +
          "to New Relic's public library; once it's accepted, an unchanged draft turns Standard " +
          'and its local copy is removed. A draft you changed stays Local.',
      },
    ],
  },
  // Step 6: Go live
  goLiveSizing: {
    id: 'goLiveSizing',
    title: 'What to provision',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'The plan says how many machines each role needs before anything starts. Changing ' +
          'polling, profiles, exclusions or the expected volumes re-sizes it.',
      },
      {
        label: 'Backend',
        text:
          "Sized from New Relic's figures per CPU core: about 1,000 SNMP devices, 2,000 flow " +
          'records a second or 2,000 syslog messages a second, filled to about 85%. ' +
          "Every machine is 1 vCPU / 1 GB and runs one container doing about one core's work.",
      },
      {
        label: 'Open question',
        text:
          'How far does one container scale? If one can monitor 10,000+ devices, ' +
          'fewer and bigger machines would do, at the cost of an equally big failover machine.',
      },
    ],
  },
  goLiveCommand: {
    id: 'goLiveCommand',
    title: 'One command for every machine',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text: 'Every machine runs the same command, and its card turns Connected as it joins.',
      },
      {
        label: 'Backend',
        text:
          "Each machine registers with the setup's join token. The control plane decides each " +
          "machine's role, container and config, giving roles in order: SNMP polling until it " +
          'has enough machines, then flow, then syslog, then failover.',
      },
    ],
  },
  goLiveEndpoints: {
    id: 'goLiveEndpoints',
    title: 'One address per kind of data',
    kind: 'engineering',
    parts: [
      {
        label: 'Today',
        text:
          'kTranslate customers shard flow and syslog themselves. They run several containers, ' +
          'point different devices at different machines, and re-point devices when volume ' +
          'grows or a machine fails.',
      },
      {
        label: 'New',
        text:
          'Every device points at one address per kind of data. The control plane decides which ' +
          "machine handles each device's data; the address forwards it there and reroutes when " +
          'a machine fails, fills up or joins.',
      },
      {
        label: 'Must get right',
        text:
          "Each device stays on one machine (flow templates are per device, and a device's " +
          "syslog stays in order). The device's own source address is kept when forwarding. " +
          "Balancing goes by each device's measured volume, not device count. Syslog over TCP " +
          "keeps a device's connection on one machine.",
      },
      {
        label: 'Needs validation',
        text:
          'This is a direction, not a proven design. How far containers scale, and what UDP, ' +
          'flow templates, source addresses and syslog over TCP allow, decide whether one ' +
          'address works at large scale. It may not be feasible there; the fallback is more ' +
          'than one address, for example one per region.',
      },
      {
        label: 'Open questions',
        text:
          'How does an address survive the failure of its machine: a virtual IP moved to the ' +
          'failover machine, or a DNS name re-pointed? Does the forwarder need a machine of its ' +
          "own, or can it run beside a processor, as shown? What happens to a device's flow " +
          "while it's rerouted, before the new machine has its NetFlow v9 or IPFIX template?",
      },
    ],
  },
  goLiveStart: {
    id: 'goLiveStart',
    title: 'Start monitoring',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'Monitoring starts for what fits on the machines already connected. The rest waits ' +
          "and starts as machines connect; the failover machine isn't needed to start.",
      },
      {
        label: 'Backend',
        text:
          "Each machine's container starts with its share as soon as the machine has its role. " +
          'Flow and syslog start when the machine holding their address connects; the address ' +
          'then shows here with Copy.',
      },
    ],
  },
}
