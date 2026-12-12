import type { Note } from '../../../components/notes/types'
import type { SetupMode } from '../types'

// The notes pinned to the six setup steps, with all their text in one place so that a note is
// quick to add or reword. A key starts with the step its element is on, and a screen hands the
// note itself to `Noted`. A behaviour note gives what happens, then the backend, then an open
// question only where the vision sets the goal but not the how. The engineering notes,
// reviewEntity, goLiveEndpoints, goLiveClusterMachines, goLiveTraps, installControlPlane,
// installRegistryScope and excludeCredentialScope, are for the backend pieces where the design
// matters most, and they name their own parts. A note may name kTranslate to describe today's setup.

// The element a note is pinned to. A note's id is its key.
export type SetupNoteKey =
  | 'installMode'
  | 'installRegion'
  | 'installFirewall'
  | 'installProxy'
  | 'installRegistry'
  | 'installRegistryScope'
  | 'installControlPlane'
  | 'installCopy'
  | 'installRerun'
  | 'installConnect'
  | 'monitorCredentials'
  | 'monitorSecretManager'
  | 'monitorExclusions'
  | 'monitorVolumes'
  | 'monitorTraps'
  | 'monitorClusters'
  | 'monitorClusterCredentials'
  | 'monitorClusterLists'
  | 'monitorClusterData'
  | 'discoverProgress'
  | 'discoverModels'
  | 'discoverSeparate'
  | 'discoverDraftedProfile'
  | 'excludeDevices'
  | 'excludeShared'
  | 'excludeAnsweredTo'
  | 'excludeCredentialScope'
  | 'excludePingResponders'
  | 'excludePingOnly'
  | 'reviewDefaults'
  | 'reviewPingAlways'
  | 'reviewOfflineAfter'
  | 'reviewEntity'
  | 'reviewCustomize'
  | 'reviewDrafts'
  | 'goLiveSizing'
  | 'goLiveCommand'
  | 'goLiveEndpoints'
  | 'goLiveClusters'
  | 'goLiveClusterMachines'
  | 'goLivePingOnly'
  | 'goLiveTraps'
  | 'goLiveTrapAddresses'
  | 'goLiveAllowList'
  | 'goLiveStart'

export const SETUP_NOTES: Readonly<Record<SetupNoteKey, Note>> = {
  // Step 1: Install
  installMode: {
    id: 'installMode',
    title: 'Simple or advanced',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'Simple leaves out clusters, the company registry, credentials read from your secret ' +
          'manager, customizing profiles and polling per profile. A simple setup can switch to ' +
          'advanced at any time.',
      },
      {
        label: 'Backend',
        text:
          'One setting per setup. Switching to advanced keeps everything; going back is allowed ' +
          'only while nothing advanced is in use.',
      },
    ],
  },
  installRegion: {
    id: 'installRegion',
    title: 'Data region',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'Nothing is picked until the customer chooses, and the command appears once they do. ' +
          "Once a machine has connected, the region can't change.",
      },
      {
        label: 'Backend',
        text:
          "Machines send their data to the chosen region's endpoints, US, US FedRAMP, EU or JP. " +
          "A New Relic organization's region is fixed when it's created.",
      },
      {
        label: 'Open question',
        text: "Should the control plane refuse a setup whose region doesn't match its account's?",
      },
    ],
  },
  installFirewall: {
    id: 'installFirewall',
    title: 'Firewall rules',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'The exact rules for the chosen region, with Copy. Inbound rules appear only for what ' +
          'step 2 turns on.',
      },
      {
        label: 'Backend',
        text:
          "Outbound TCP 443 to the region's endpoints, the control plane and the image registry, " +
          'and the secret manager when a credential is kept in one; ' +
          'UDP 161 and ICMP echo to the devices; inbound UDP 162, 9995 and 514 only for traps, ' +
          'flow and syslog. With a proxy, the 443 rules go through it.',
      },
    ],
  },
  installProxy: {
    id: 'installProxy',
    title: 'Proxy',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'The command gains -e HTTPS_PROXY=…, and the checks on the machine reach New Relic ' +
          'through it.',
      },
      {
        label: 'Backend',
        text: "The agent's documented proxy setting. The proxy must let the same addresses through.",
      },
    ],
  },
  installRegistry: {
    id: 'installRegistry',
    title: 'Company image registry',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          "The setup lists the images and version to copy into the company's registry first, and " +
          'the command pins that version, so every machine runs what the security team approved. ' +
          'The checks look for the images.',
      },
      {
        label: 'Backend',
        text:
          'Machines sign in to the registry with their own login; New Relic keeps no registry ' +
          'password.',
      },
      {
        label: 'Open question',
        text:
          "How does the setup know a version's images are in the registry before an upgrade " +
          'starts?',
      },
    ],
  },
  installRegistryScope: {
    id: 'installRegistryScope',
    title: 'The company registry',
    kind: 'engineering',
    parts: [
      {
        label: 'Must get right',
        text: "Once it's chosen, no machine gets an image from anywhere else.",
      },
    ],
  },
  installControlPlane: {
    id: 'installControlPlane',
    title: 'Config from the control plane',
    kind: 'engineering',
    parts: [
      {
        label: 'Today',
        text:
          'The agent already has a hook for the control plane. Started with ' +
          '-config_provider=new_relic, it checks New Relic for its config on a timer, every 20 ' +
          "minutes by default, and for now gets nothing back (pkg/config/nr/nr.go in the agent's " +
          'repo).',
      },
      {
        label: 'Must get right',
        text:
          'The control plane is what answers that check, so every machine takes its config from ' +
          'New Relic and none needs config files of its own. A credential kept in a secret ' +
          "manager comes in that config as the secret's place only; the machine reads it with " +
          'the access settings its command carries.',
      },
    ],
  },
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
          "The command carries this setup's join token and, once a credential is kept in a " +
          "secret manager, that cloud's access settings as placeholders filled in on the " +
          'machine. It starts the agent, which checks the machine and registers with New Relic ' +
          'over an outbound-only channel, so nothing has to reach the machine from outside.',
      },
      {
        label: 'Open question',
        text:
          'How long does a join token stay valid, and can one token join several machines? The ' +
          'mock shows 24 hours and any number of machines.',
      },
    ],
  },
  // The machines that ran the install command before it carried a secret manager's access settings.
  installRerun: {
    id: 'installRerun',
    title: 'Machines to run the command again',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          "Once a credential is kept in a secret manager, every machine's command carries the " +
          "cloud's access settings as placeholders, filled in on the machine, so New Relic " +
          'never sees them. Machines installed before that are listed here and on the Overview ' +
          "until they've run the new command.",
      },
      {
        label: 'Backend',
        text:
          'The setup must know which machines have the access settings it needs now: a machine ' +
          "without them can't read the secret.",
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
          'Each device keeps the credential it answered to and is polled with only that one, so ' +
          'no credential is tried across the whole network.',
      },
      {
        label: 'Backend',
        text:
          "Today New Relic's discovery accepts the first credential that passes and writes the " +
          "device with it into the agent's device list, which polling reads.",
      },
    ],
  },
  // Today's agent reads an SNMPv3 credential from a secret manager, so the Backend part may say how.
  monitorSecretManager: {
    id: 'monitorSecretManager',
    title: 'Kept in your secret manager',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'Advanced only. Each SNMPv3 user is kept in New Relic, as before, or read from the ' +
          "customer's AWS Secrets Manager, Azure Key Vault or GCP Secret Manager, one per " +
          'setup, and the list shows only where the secret is. Community strings always stay ' +
          'in New Relic: the agent reads only SNMPv3 credentials from a secret manager.',
      },
      {
        label: 'Backend',
        text:
          "New Relic keeps only where the secret is: the manager, the secret's name, and " +
          "Azure's vault name or GCP's project ID. Each machine reads the secret when it loads " +
          'its config, with the access settings its install command carries; discovery and the ' +
          "profile builder's SNMP walk read it the same way. Today's agent reads an SNMPv3 " +
          'credential from one secret like this: aws.sm.<name>, azure.kv.<name> or ' +
          'gcp.sm.<name> in its SNMP file.',
      },
    ],
  },
  monitorExclusions: {
    id: 'monitorExclusions',
    title: 'Never scan and IP exclusions',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'Never scan means no packets at all go to those addresses. An excluded range\'s ' +
          'devices are found by discovery, then left unmonitored, and each range shows how ' +
          'many it caught. Rules by MAC vendor or hostname wait for step 4, since they match ' +
          'what discovery learns about each device.',
      },
      {
        label: 'Backend',
        text:
          'The never-scan list is applied before any probe is sent. IP exclusions are saved ' +
          'with the setup and applied to every device discovery finds in those ranges, now ' +
          'and in later discoveries.',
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
          'The volumes are used only for sizing. Every flow machine takes every flow type, ' +
          'Cisco ASA, NBAR and Palo Alto flow included.',
      },
      {
        label: 'Open question',
        text:
          'Can one flow container take every flow type? Today Cisco ASA, NBAR and Palo Alto ' +
          "flow each need a kTranslate container of their own. If one can't take them all, a " +
          'flow machine needs a container per type, or this step asks which types you send.',
      },
    ],
  },
  monitorTraps: {
    id: 'monitorTraps',
    title: 'SNMP traps',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'Devices send their traps to a trap address shown in step 6, and each trap is tied to ' +
          'its device.',
      },
      {
        label: 'Backend',
        text:
          "The SNMP polling machines receive traps, as today's agent does, so no machines are " +
          'added for them.',
      },
      {
        label: 'Open question',
        text:
          "How is each trap tied to its device's entity, including a trap sent from another of " +
          "the device's addresses?",
      },
    ],
  },
  monitorClusters: {
    id: 'monitorClusters',
    title: 'Clusters',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'A cluster groups the ranges of a site or a team, with its own credentials, Never scan ' +
          'list and IP exclusions if it needs them, and its flow and syslog on machines of its ' +
          'own. Its devices are polled only by the machines set up for it in step 6, named in ' +
          "their command. Clusters can't overlap.",
      },
      {
        label: 'Backend',
        text:
          "The control plane gives a cluster's devices only to machines named for it. Machines " +
          'without a cluster take the devices in no cluster, the flow and syslog no cluster ' +
          "keeps, and failover. Every device carries a cluster tag with its cluster's name, so " +
          'dashboards and alerts can filter by site or team.',
      },
    ],
  },
  monitorClusterCredentials: {
    id: 'monitorClusterCredentials',
    title: "A cluster's credentials",
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          "Its own list replaces the setup's for this cluster: its devices are tried with only " +
          "these, in order, never with the setup's.",
      },
      {
        label: 'Backend',
        text:
          'Discovery records which credential each device answered to, and polling uses only ' +
          'that one.',
      },
    ],
  },
  monitorClusterLists: {
    id: 'monitorClusterLists',
    title: "A cluster's Never scan and IP exclusions",
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          "They cover only this cluster's ranges and add to the setup's, which cover every " +
          "range, this cluster's included. Never scan sends no packets at all; an excluded " +
          "range's devices are found, then left unmonitored.",
      },
      {
        label: 'Backend',
        text:
          "Discovery skips the setup's Never scan list and the cluster's own. The IP exclusions " +
          "are saved with the setup and applied to the cluster's devices, in this discovery and " +
          "later ones. Step 4's rules by MAC vendor or hostname apply to every device, " +
          "clusters' included.",
      },
    ],
  },
  monitorClusterData: {
    id: 'monitorClusterData',
    title: "A cluster's flow and syslog",
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          "With Yes, this cluster's devices send that data to machines set up for the cluster, " +
          'each at its own address shown in step 6, and the cluster gets a trap address of its ' +
          "own. Its volume is part of the setup's total, so the setup's machines are sized for " +
          'the rest.',
      },
      {
        label: 'Backend',
        text:
          "No ranges are asked: the cluster's machines take the flow and syslog of the devices " +
          'in its ranges. The control plane gives them their roles in the order SNMP polling, ' +
          "flow, syslog, each sized by the cluster's own load, and never failover. A machine " +
          "named for several clusters only polls them, so a cluster's flow and syslog run on " +
          'machines named for it alone.',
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
    title: 'Exclusion rules and excluded devices',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'Rules by MAC vendor or hostname are made only here, once discovery has found the ' +
          'devices, and later discoveries apply them. Excluding devices one at a time catches ' +
          'what the rules miss. Excluded devices drop out of the profiles and the plan at ' +
          "once, and can be included again. After go live, the setup summary's Edit opens this " +
          'same step.',
      },
      {
        label: 'Backend',
        text:
          'Rules and single exclusions are saved with the setup, and later discoveries apply ' +
          'them to the devices they find. A MAC vendor rule matches the company that owns the ' +
          "device's MAC address block (OUI), and a hostname rule part of its hostname, both of " +
          "which discovery records. An excluded device isn't polled and isn't counted when " +
          'sizing.',
      },
    ],
  },
  excludeShared: {
    id: 'excludeShared',
    title: 'Monitored by more than one agent',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'Nothing stops another setup, or an agent outside the setups, from monitoring a ' +
          'device this setup monitors. The device is monitored here like any other and can be ' +
          'excluded or included as usual; its row names who else monitors it, and Show lists ' +
          'them together. Today, customers who split their ranges across kTranslate containers ' +
          'by hand get such devices polled twice without being told.',
      },
      {
        label: 'Backend',
        text:
          'The account knows which devices each of its setups monitors, so the warning can ' +
          'name the other setup. Each agent polls the device and sends its data, so its data ' +
          'arrives once from each, and the device must stay one entity whichever setups poll it.',
      },
      {
        label: 'Open question',
        text:
          "What does the device's entity show when two setups poll it, and how does a setup " +
          'learn that an agent outside the Network Agent polls a device too? What happens to ' +
          'its entity and history if it moves from one setup to another?',
      },
    ],
  },
  excludeAnsweredTo: {
    id: 'excludeAnsweredTo',
    title: 'Answered to',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'The credential each device answered to in discovery, by its place in its list; a ' +
          'community string is never shown. From now on the device is polled with only that one.',
      },
      {
        label: 'Backend',
        text:
          "Discovery tries a device's allowed credentials in order, its cluster's own list or " +
          "the setup's, and records the first that answers.",
      },
    ],
  },
  excludeCredentialScope: {
    id: 'excludeCredentialScope',
    title: "Each device's credential",
    kind: 'engineering',
    parts: [
      {
        label: 'Today',
        text:
          "New Relic's discovery accepts the first credential that passes and writes the " +
          "device with it into the agent's device list, which polling reads.",
      },
      {
        label: 'Must get right',
        text:
          "No credential is ever tried outside the devices it's meant for: a cluster's own " +
          "list only on its devices, and the setup's list never on a cluster with its own.",
      },
    ],
  },
  excludePingResponders: {
    id: 'excludePingResponders',
    title: 'Devices that answer only ping',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          "Discovery found these answering ping but not SNMP. They aren't monitored until " +
          'chosen, since many could be servers or printers.',
      },
      {
        label: 'Backend',
        text: 'Each gets one device entity, the one it keeps if it later answers SNMP.',
      },
    ],
  },
  excludePingOnly: {
    id: 'excludePingOnly',
    title: 'Ping only',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'A device moved to ping only is pinged instead of polled over SNMP. Its online or ' +
          'offline status and round-trip time keep coming, and it stays the same entity, with ' +
          'its history. SNMP again moves it back.',
      },
      {
        label: 'Backend',
        text: "Ping-only devices run on the plan's Ping only machines, about 8,750 a machine.",
      },
      {
        label: 'Open question',
        text: 'Can the ping-only work be merged into the SNMP poller?',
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
          "A profile shows Default until it's given its own interval, or has SNMP turned off " +
          'for it, which makes its devices ping only.',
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
  reviewPingAlways: {
    id: 'reviewPingAlways',
    title: 'Ping always on',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          "Ping can't be turned off, since it decides whether a device is online or offline; " +
          'its interval still changes.',
      },
      {
        label: 'Backend',
        text:
          'Every monitored device is pinged. SNMP can still be off by default or per profile, ' +
          'which makes devices ping only.',
      },
    ],
  },
  reviewOfflineAfter: {
    id: 'reviewOfflineAfter',
    title: 'Offline after missed pings',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'A device shows offline after this many missed pings in a row, 3 unless you change it. ' +
          "One answered ping brings it back online. Ping isn't fully reliable, so one lost ping " +
          "doesn't make a device offline.",
      },
      {
        label: 'Backend',
        text:
          'One number for the whole setup. A profile that pings at its own interval goes offline ' +
          'after that interval times the count.',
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
    title: 'An address per flow and syslog machine',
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
          'The plan says how many flow and syslog machines to provision, and each shows its own ' +
          "address as it connects; each device points at one of its kind's machines. When a " +
          'machine fails, the failover machine takes over its address, so no device is ' +
          're-pointed. A machine added for growth gets its own address, and some devices are ' +
          'pointed at it.',
      },
      {
        label: 'Must get right',
        text:
          'The address moves to the failover machine within the short gap the Overview shows. ' +
          "Each machine's measured load shows on the Overview, so the customer can see which " +
          'machine is filling up.',
      },
      {
        label: 'Needs validation',
        text:
          'This is a direction, not a proven design. How far containers scale and what the ' +
          'protocols allow on one machine decide how many flow and syslog machines a large ' +
          'customer needs, and massive scale may not be feasible.',
      },
      {
        label: 'Open questions',
        text:
          'How does an address survive the failure of its machine: a virtual IP the control ' +
          'plane moves to the failover machine, or a DNS name it re-points? What happens to a ' +
          "device's flow when it moves to another machine, after a failover or when it's " +
          'pointed at a new one, before that machine has its NetFlow v9 or IPFIX template, and ' +
          'how long a gap is acceptable? How far does one container scale? What do UDP, flow ' +
          'templates and syslog over UDP allow on one machine? A device that sends more than ' +
          "one machine takes can't be split across machines. Can one flow container take every " +
          'flow type?',
      },
    ],
  },
  goLiveClusters: {
    id: 'goLiveClusters',
    title: "Clusters' rows and commands",
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'Each cluster gets its own rows and command, and its machines do only its work: its ' +
          'SNMP polling and, when it keeps them on its own machines, its flow and syslog, each ' +
          "flow and syslog machine at an address of its own that the cluster's devices are " +
          'pointed at. Small clusters can share a machine for SNMP polling by naming them ' +
          'together. Until a cluster has a machine, its devices wait.',
      },
      {
        label: 'Backend',
        text:
          "The control plane gives a cluster's devices, flow and syslog only to machines named " +
          'for it, in the order SNMP polling, flow, syslog, never failover, shared by capacity. ' +
          "A cluster is split only when it's too big for one machine.",
      },
    ],
  },
  goLiveClusterMachines: {
    id: 'goLiveClusterMachines',
    title: "Clusters' machines",
    kind: 'engineering',
    parts: [
      {
        label: 'Today',
        text: "kTranslate customers run a container per site by hand and give it that site's ranges.",
      },
      {
        label: 'Must get right',
        text:
          "A cluster's devices are polled only by its machines, by the failover machine while it " +
          "stands in, or, after a change, by the machines that polled them until the cluster's " +
          "machine connects. A cluster is split only when it's too big for one machine. The " +
          'flow, syslog and traps a cluster keeps are received only by its machines, or by the ' +
          'failover machine standing in.',
      },
    ],
  },
  goLivePingOnly: {
    id: 'goLivePingOnly',
    title: 'Ping only',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'Ping-only devices run on machines of their own, about 8,750 a machine. ' +
          "A cluster's ping-only devices are pinged by its own machines, each counted as a tenth " +
          'of an SNMP device.',
      },
      { label: 'Backend', text: "Today's ping-only container type." },
      {
        label: 'Open question',
        text:
          'Can it be merged into the SNMP poller? Then this row folds into SNMP polling. The ' +
          "mock assumes it can for a cluster's ping-only devices, since a cluster's machines do " +
          'only its work.',
      },
    ],
  },
  goLiveTraps: {
    id: 'goLiveTraps',
    title: 'The trap addresses',
    kind: 'engineering',
    parts: [
      {
        label: 'Today',
        text:
          "The agent sends traps to New Relic as KSnmpTrap events that aren't tied to the " +
          "devices' entities. Trap collection is part of the SNMP polling job, and v2c and v3 " +
          'traps need separate containers.',
      },
      {
        label: 'Must get right',
        text:
          "Every trap reaches its device's entity, whichever of the device's addresses sent it, " +
          "whichever trap address received it, the setup's or its cluster's, and whichever " +
          'machine polls the device, through failover and changes to the plan. Traps of both ' +
          "versions arrive at the same address. Traps from devices not monitored aren't lost.",
      },
      {
        label: 'Open questions',
        text:
          "How is each trap tied to its device's entity? How do the SNMP polling machines absorb " +
          'a trap storm?',
      },
    ],
  },
  goLiveTrapAddresses: {
    id: 'goLiveTrapAddresses',
    title: 'Trap addresses',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          "Traps start when the machine holding a trap address connects. The setup's address " +
          "takes every other device's traps, those of a cluster with only its own credentials " +
          'included. A cluster that keeps its flow or syslog on its own machines has a trap ' +
          'address of its own, so its traps stay in its region or network.',
      },
      {
        label: 'Backend',
        text:
          "One SNMP polling machine holds each address, the setup's one in no cluster where " +
          'there is one; the failover machine takes an address over with the rest of a failed ' +
          "machine's work.",
      },
    ],
  },
  goLiveAllowList: {
    id: 'goLiveAllowList',
    title: 'Addresses to allow',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          "The machine addresses each device's SNMP access list must allow: every machine of " +
          'its cluster, or every machine for devices in no cluster, whatever its role, since ' +
          'roles change as the plan does, and the failover machine. The list grows as machines ' +
          'connect.',
      },
      {
        label: 'Backend',
        text: 'A device answers SNMP only from the addresses its access list allows.',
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
          'Each flow and syslog machine starts receiving when it connects; its address then ' +
          'shows on its card, and in the diagram with Copy.',
      },
    ],
  },
}

// The notes of step 5's defaults as a simple setup words them. A simple setup has no polling per profile
// (its profiles table has no lists, no Customize or Edit), so these leave out each sentence about a
// profile's own interval, its override, or SNMP turned off for one profile, and keep the rest. Only the
// notes that had such a sentence are here; every other note is the same in both kinds of setup.
const SIMPLE_SETUP_NOTES: Readonly<Partial<Record<SetupNoteKey, Note>>> = {
  reviewDefaults: {
    id: 'reviewDefaults',
    title: 'Defaults',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'Every device is pinged, and every device not on ping only is also polled with SNMP, at the ' +
          'intervals chosen here. With SNMP turned off, every device is ping only.',
      },
      {
        label: 'Backend',
        text:
          'A change reaches the machines with no restart, and the plan in step 6 re-sizes: ' +
          'polling twice as often doubles the SNMP load.',
      },
    ],
  },
  reviewPingAlways: {
    id: 'reviewPingAlways',
    title: 'Ping always on',
    kind: 'behaviour',
    parts: [
      SETUP_NOTES.reviewPingAlways.parts[0],
      {
        label: 'Backend',
        text:
          'Every monitored device is pinged. SNMP can still be off by default, ' +
          'which makes devices ping only.',
      },
    ],
  },
  reviewOfflineAfter: {
    id: 'reviewOfflineAfter',
    title: 'Offline after missed pings',
    kind: 'behaviour',
    parts: [
      SETUP_NOTES.reviewOfflineAfter.parts[0],
      { label: 'Backend', text: 'One number for the whole setup.' },
    ],
  },
}

// The note for an element in a setup of the given kind: the simple wording where a simple setup has one,
// else the note itself. An advanced setup always gets the note in SETUP_NOTES, word for word.
export function setupNote(key: SetupNoteKey, mode: SetupMode): Note {
  return (mode === 'simple' ? SIMPLE_SETUP_NOTES[key] : undefined) ?? SETUP_NOTES[key]
}
