import type { DraftModelId } from './data/profiles'
import type { SnmpCredential } from './logic/credentials'
import type { DataKind } from './logic/sizing'

export type SetupStepKey = 'install' | 'monitor' | 'discover' | 'exclude' | 'review' | 'go-live'

export type AgentStatus = 'empty' | 'setup' | 'live'

// How much of a setup the customer is shown. A simple setup hides clusters, the company registry,
// profile customizing and polling overrides per profile; an advanced one shows everything.
export type SetupMode = 'simple' | 'advanced'

export interface Machine {
  name: string
  vcpu: number
  memoryGb: number
  dockerVersion: string
  status: 'connected' | 'offline'
  // The ids of the clusters whose devices the machine is set up for: its `NR_CLUSTERS`. `[]` is a
  // machine of no cluster, which does the setup's own work.
  clusters: string[]
}

// 'registry' is the check of the company's image registry, and only runs with it (preflightChecks).
export type PreflightCheckId =
  'docker' | 'permissions' | 'outbound' | 'ports' | 'resources' | 'clock' | 'registry'

export type PreflightStatus = 'pending' | 'running' | 'pass' | 'warn'

// The data regions step 1 offers (DATA_REGIONS, data/sampleData.ts).
export type DataRegion = 'US' | 'US FedRAMP' | 'EU' | 'JP'

// Where the machines pull the agent's images from: New Relic's registry, or one of the company's
// own, which `address` names as typed ('' until something is typed).
export interface ImageRegistry {
  source: 'new-relic' | 'company'
  address: string
}

// Step 1, "Install the agent". The agent is waited for from the press of Copy, and `waitTicks` counts
// that wait: `copied` is whether Copy has been pressed, and it is kept, so coming back to the step or
// reloading the page finds the wait where it was. The account and the data region are what the
// customer chose on the step, each one of the lists in sampleData.ts. `region` is null until one is
// picked, and is locked once a machine has connected (regionLocked, logic/install.ts). `proxy` is the
// address the machines reach New Relic through, as typed, '' for none (trimmed where it is used), and
// `registry` is where they pull the agent's images from.
export interface InstallState {
  waitTicks: number
  preflight: Record<PreflightCheckId, PreflightStatus>
  clockRechecked: boolean
  copied: boolean
  account: string
  region: DataRegion | null
  proxy: string
  registry: ImageRegistry
}

// A cluster, a named part of the network that the setup's machines treat on its own: `targetsText` is
// its ranges, as typed in step 2. `seq` is its number, 1, 2, 3… in the order the setup's clusters
// were added (MonitorState.nextClusterSeq), and it is never reused, because a removed cluster's
// machines may still hold its addresses. It only builds the cluster's addresses. `neverScanText` and
// `excludeText` are the cluster's own Never scan and Exclude IP ranges, one CIDR, dash range or IP
// per line as typed, covering only its ranges and added to the setup's. `credentials` says whether
// the cluster tries the setup's credentials or its own: `ownCredentials`, whose ids come from
// `nextCredentialSeq`, `${id}-cred-${n}`. `flow` and `syslog` say whether the cluster keeps that kind
// on machines of its own, and `flowRate` and `syslogRate` are its expected volume as typed, as
// MonitorState has them.
export interface Cluster {
  id: string
  name: string
  seq: number
  targetsText: string
  neverScanText: string
  excludeText: string
  credentials: 'setup' | 'own'
  ownCredentials: SnmpCredential[]
  nextCredentialSeq: number
  flow: boolean
  flowRate: string
  syslog: boolean
  syslogRate: string
}

// The secret managers an SNMPv3 credential can be kept in: AWS Secrets Manager, Azure Key Vault or GCP
// Secret Manager (SECRET_MANAGERS, logic/secretManagers.ts).
export type SecretManagerKind = 'aws' | 'azure' | 'gcp'

// The secret manager the setup uses, and what step 2 asks about it. `kind` is which one. `vaultName` is
// the name of the Azure key vault and `projectId` the ID of the GCP project, each as typed and '' until
// something is typed. Only the one that goes with `kind` is read, and the other is kept as a volume is
// when its answer goes back to "no". AWS needs neither: its access settings come from the machine.
export interface SecretManagerSettings {
  kind: SecretManagerKind
  vaultName: string
  projectId: string
}

// What the customer has told us in step 2, "Tell us what to monitor". The two texts are what was
// typed, one entry per line. Credentials are tried in list order, and each one's id comes from the
// counter: `cred-${nextCredentialSeq}`. Flow and syslog are the two yes/no questions, and each
// "yes" asks for machines that take that data. A "yes" also asks how much to expect: `flowRate` is the
// flow records a second and `syslogRate` the syslog messages a second, each the text as typed (a
// whole number above 0, commas allowed, so "12,000"), and '' until something is typed. The text is
// kept when its answer goes back to "no", and only a "yes" reads it (parseVolume, logic/targets.ts).
// `clusters` are the setup's clusters, in the order they were added, and `nextClusterSeq` is the
// number the next one gets: past every cluster's own and never moved back.
// `traps` is the third yes/no question: whether the devices send SNMP traps to the setup, false until
// the customer says so. `secretManager` is where the setup's SNMPv3 credentials are kept when the
// customer keeps them in a secret manager and not in New Relic: the one for the whole setup, AWS until
// another is picked.
export interface MonitorState {
  targetsText: string
  neverScanText: string
  credentials: SnmpCredential[]
  nextCredentialSeq: number
  flow: boolean
  syslog: boolean
  flowRate: string
  syslogRate: string
  clusters: Cluster[]
  nextClusterSeq: number
  traps: boolean
  secretManager: SecretManagerSettings
}

// The answers of step 2 about the listeners. Once the first discovery is done, live or not, the
// rest of the app reads the ones in force (listenersInForce, logic/discovery.ts) and not step 2's own,
// which may hold an edit that is not saved yet.
export type ListenerAnswers = Pick<MonitorState, 'flow' | 'syslog'>

// A cluster as a snapshot keeps it: its id, its number (`seq`, which its addresses are built from, so
// a cluster removed and added again before step 2 is saved keeps the one it was saved with), its
// ranges, its own Never scan and Exclude IP lines as typed, and its flow and syslog answers and
// volumes as typed. `credentialIds` is null while the cluster tries the setup's credentials, else the
// ids of its complete own credentials in the order they are tried, so that no secret is kept, as with
// the setup's list. Its name is not kept.
export interface SnapshotCluster {
  id: string
  seq: number
  targetsText: string
  neverScanText: string
  excludeText: string
  credentialIds: string[] | null
  flow: boolean
  flowRate: string
  syslog: boolean
  syslogRate: string
}

// What step 3 works from: step 2 as it stood when Start discovery was pressed, so editing step 2
// afterwards leaves a discovery that has started alone. `credentialIds` are the ids of the
// credentials that were complete, in the order they are tried. `flow` and `syslog` are the two
// yes/no answers, which are the ones in force once the first discovery is done (listenersInForce,
// logic/discovery.ts).
//
// The next four tell apart what the ids and answers above cannot, for the step 2 that is edited once
// the first discovery is done (logic/discovery.ts, "Live editing of step 2"). `credentialsFingerprint`
// is a short text that changes when any complete credential is edited in place (its community string,
// say) or the list is reordered, so the secrets are not kept twice. `flowRate` and `syslogRate` are the
// expected volumes as typed, which the plan is sized by once the first discovery is done
// (expectedVolumes, logic/discovery.ts). A save made before they were kept has none of them, and a
// snapshot without one compares as unchanged in that respect.
//
// `clusters` keeps each of step 2's clusters, in their order (SnapshotCluster), and is `[]` for a
// setup with none. A save made before it was kept has none, and a snapshot without it compares as
// unchanged in that respect.
//
// `traps` is step 2's traps answer, which once the first discovery is done is the one in force, as flow
// and syslog are (trapsAnswerInForce, logic/discovery.ts): it waits for Save changes. A save made before
// it was kept has none, and loads with step 2's own answer, which was in force then (normalizeDiscovery).
//
// `credentialMatches` keeps which of the sample's credentials each of the credentials in `credentialIds`
// and in the clusters' own lists is (credentialMatch, logic/deviceCredentials.ts), by the key matchKey
// makes from the credential's id and its cluster: the name of a credential the sample knows, never its
// community string. It is what the last discovery found, so the devices found and each device's answer
// come from it, and a credential edited in place after the first discovery moves nothing before step 2
// is saved. A save made before it was kept has none, and then every device in the ranges is found.
//
// `credentialFingerprints` keeps a fingerprint of each of those credentials alone, by the same key, so
// the history can tell which list was edited in place when one save changes several: the setup's, or
// a cluster's own beside a cluster that switches, comes or goes (credentialsDiffer, logic/history.ts). The
// fingerprint of a credential kept in a secret manager has the manager's settings in it, so changing the
// manager is told as an edit of it.
// `credentialsFingerprint` holds all of them together, and is what the live step 2 compares. A save
// made before it was kept has none, and then a switch or a cluster that comes or goes hides an edit
// made beside it.
//
// `foundWith` keeps, from go live on, the credentials the snapshots before this one held and this one no
// longer does, because one was removed or edited in place to another: the owner of its list (a cluster's
// id, empty for the setup's), a bar, and the sample's credential it matches (the `credentialMatches`
// value). A device found stays found (spec §5): one that accepts a match kept for the list it is tried
// with is found as one that accepts a credential the list holds, while its address is scanned, and it
// goes through the list it has now (answeredTo), only pinged when none works. Left out when none is kept.
export interface DiscoverySnapshot {
  targetsText: string
  neverScanText: string
  credentialIds: string[]
  flow: boolean
  syslog: boolean
  traps?: boolean
  credentialsFingerprint?: string
  flowRate?: string
  syslogRate?: string
  clusters?: SnapshotCluster[]
  credentialMatches?: Record<string, string>
  credentialFingerprints?: Record<string, string>
  foundWith?: string[]
}

// The scan of the ranges and addresses added to step 2 once the first discovery is done, live or not.
// `ranges` are the lines to scan, each one range or address as step 2 reads it. `ticks` counts the
// ticks of the scan, from 0 up to EXTRA_SCAN_TICKS (logic/discovery.ts), where it stays: the devices
// inside the ranges are found when it gets there, and the result is kept until the next change is saved.
export interface ExtraScan {
  ranges: string[]
  ticks: number
}

// Step 3's progress, and nothing else is saved: the devices found are worked out from the snapshot
// and the tick count each time they are shown. `idle` is before Start discovery, with no snapshot
// and no ticks. `ticks` counts the ticks done, and a discovery is `done` once it has made all the
// ticks its size needs, which the snapshot decides.
//
// Once the first discovery is done, live or not, that discovery is not run again when step 2 is saved:
// it stays `done`, with the ticks its new snapshot needs, and `extraScan` is the scan of only what
// was added (logic/discovery.ts, "Live editing of step 2"). It is null when no such scan has been
// made, and always null while the discovery is not done.
export interface DiscoveryState {
  status: 'idle' | 'running' | 'done'
  ticks: number
  snapshot: DiscoverySnapshot | null
  extraScan: ExtraScan | null
}

// The seconds between the pings and between the SNMP polls a customer can choose (PollingState). Ping
// has the 10 seconds that SNMP does not, because a ping is far lighter than an SNMP poll.
export type PingSeconds = 10 | 30 | 60 | 120 | 300
export type SnmpSeconds = 30 | 60 | 120 | 300

// How many pings in a row a device has to miss to show as offline (PollingState.offlineAfter).
export type MissedPings = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10

// The two ways a device is monitored, which step 5 sets the defaults of and a profile can override.
export type PollKind = 'ping' | 'snmp'

// What an exclusion rule looks at in step 4: the address of a device (`range`), the company that
// owns the MAC address block (OUI) of its vendor (`mac-vendor`) or a part of its hostname
// (`hostname`).
export type ExclusionRuleKind = 'range' | 'mac-vendor' | 'hostname'

// One exclusion rule: it takes the devices it matches out of monitoring, both those found already
// and those found later. `value` is what the customer entered, without the spaces around it: one
// CIDR such as 10.64.60.0/24 or one IP address for a range, a company such as Polycom for a MAC
// vendor, and the text to look for in the hostname, in any case, for a hostname. `id` is
// `rule-${nextRuleSeq}` of the review slice, as it was when the rule was added.
export interface ExclusionRule {
  id: string
  kind: ExclusionRuleKind
  value: string
}

// What the customer has chosen about the devices discovery found, and nothing else is saved: the
// devices that are monitored are worked out from the devices found and these choices. A device has no
// choices of its own about how it is monitored: its profile says (ProfilesState). `rules` are the
// exclusion rules in the order they were added, and a device is removed by the first one that
// matches it. `nextRuleSeq` is the counter behind their ids. It never moves back, so the id of a rule
// that was removed is not used again. `excluded` are the devices the customer excluded one by one,
// and `included` the devices that a rule excluded and the customer included, each of which is an
// exception to the rules: every rule leaves it, one added later too. Both hold device ids, sorted as
// text, each id once, and no id is in both. An id is kept whether or not its device is found, for a
// later discovery may find it. `droppedInterfaces` are the flow interfaces the customer chose to drop
// at the edge, in the Flow tab. Each is a device id and the place of the interface on the device, 1
// to 6, as in `dev-1:2`. They are sorted as text and each is there once, and every other interface is
// kept. `pingOnly` are the devices the customer moved to ping only, or chose to monitor with ping
// only among those that answer ping but not SNMP: device ids, each once, in the order they were
// chosen. A monitored device is ping only when it is listed here or its profile has SNMP off.
export interface ReviewState {
  rules: ExclusionRule[]
  nextRuleSeq: number
  excluded: string[]
  included: string[]
  droppedInterfaces: string[]
  pingOnly: string[]
}

// Where one device model with no profile is in the automatic pipeline that gives it one (step 5).
// `waiting` is until discovery finds one of its devices. Then come `walk` (pulling an SNMP walk from
// one of them), `draft` (drafting a profile from the walk with the SNMP profile creation skill) and
// `monitoring` (monitoring with the draft while its pull request is open), where it stays.
export type DraftStage = 'waiting' | 'walk' | 'draft' | 'monitoring'

// One model's progress, and nothing else about it is saved: its vendor, host, counts and pull
// request are fixed data (DRAFT_MODELS), and what the stage lines say is worked out from the stage.
// `ticksInStage` counts the ticks done in `walk` or `draft` and is 0 in the other two stages.
// `merged` is whether its pull request has been merged. The ticks leave it as it is.
// `changedAtMerge` is set by the merge, to true, when the customer had already changed the draft (saved
// a copy of it): that draft stays their Local profile, with its pull request merged. A copy saved after
// the merge is not that. It customizes the Standard profile the draft turned into, so the state keeps
// the two apart here. It is absent for every other model, and in a save made before it was recorded,
// which loads as a draft that was not changed at its merge.
export interface DraftProgress {
  stage: DraftStage
  ticksInStage: number
  merged: boolean
  changedAtMerge?: boolean
}

// One extra tag the customer added in the profile editor: a name and a value put on everything the
// profile collects.
export interface SavedTag {
  tag: string
  value: string
}

// What the profile editor saves ("Save to your account"): its save payload without a timestamp,
// because the app keeps no clock. `device` is the device line's name. `sys_object_id` is the OID the
// editor was opened with for a draft, or "" when it was opened for a walk from a device. The
// editor's own records of the OIDs the customer picked are `selected_oids`: each names its `oid`
// and `role` (`metric` or `metric_tag`), and may carry a rename label (`tag`) and a polling interval
// (`poll_time_sec`). `extends` are the base profiles that are in, and `static_tags` the additional
// tags. Only the shape is checked when it is saved, not what is in a record, because the editor
// drops what it cannot use when it opens the selection again.
export interface SavedSelection {
  version: 1
  device: string
  sys_object_id: string
  selected_oids: Array<Record<string, unknown>>
  extends: string[]
  static_tags: SavedTag[]
}

// A profile the customer has changed in the editor, kept beside the standard one. `selection` is
// what the editor saved. The counts are worked out when it is saved, from the data the editor was
// opened with, so the Profiles table does not need that data: `metrics` is every metric the
// profile now collects, and `customMetrics` is how many of those the customer added.
export interface CustomizedProfile {
  selection: SavedSelection
  metrics: number
  customMetrics: number
}

// What the customer has changed about the profiles, keyed by profile id (`ruckus-icx`, or the id of a
// draft model such as `northlink-lte-200`). A profile with no entry is as it ships. `customized`
// holds the profiles they changed in the editor. A draft that is changed is copied under its own id,
// and the draft and its pull request stay as they were. How a profile polls is not here: that is the
// setup's `polling`, and a polling override is not a change to the profile.
export interface ProfilesState {
  customized: Record<string, CustomizedProfile>
}

// One of the two defaults, Ping or SNMP: whether it is on, and how often it runs. `seconds` is kept
// while `on` is false, so turning it on again brings back the interval it had. Ping's `on` is always
// true. It is a plain number here, and PING_CHOICES and SNMP_CHOICES (logic/polling.ts) say which
// numbers a kind accepts.
export interface PollSetting {
  on: boolean
  seconds: number
}

// What one profile does differently from the defaults. `ping` is the seconds that profile uses, since
// Ping is always on, and `snmp` is `off` or its seconds. A kind that is missing follows the default. An
// override with neither is not kept.
export interface ProfileOverride {
  ping?: PingSeconds
  snmp?: 'off' | SnmpSeconds
}

// How a setup polls (spec §6, step 5), and all of it that is saved. `defaults` say how every device is
// monitored: Ping, which is always on, beside SNMP, which can be off, each every so many seconds.
// `overrides` are the profiles that do otherwise, by profile id, and a profile with no entry
// follows the defaults. An override is a setting on a profile's row and not a change to the profile,
// so it does not make the profile Local. `offlineAfter` is how many pings in a row a device has to
// miss to show as offline: one number for the whole setup, whatever the profile's own interval.
export interface PollingState {
  defaults: { ping: PollSetting; snmp: PollSetting }
  overrides: Record<string, ProfileOverride>
  offlineAfter: MissedPings
}

// What the customer decided about a device scheduled discovery found. `added` puts it on the
// collector for its subnet, monitored with the defaults, and `ignored` excludes it, as the customer's
// own exclusion in step 4 (`review.excluded`), where it can be included again. A device with no
// decision is still waiting in the review list.
export type ScheduledDecision = 'added' | 'ignored'

// Which discovery ran last: `setup` is the discovery of setup, which is the last one until a later one
// runs, `scheduled` is one that ran every 24 hours on its own, and `manual` is one the customer
// started with "Run discovery now".
export type DiscoveryRunKind = 'setup' | 'scheduled' | 'manual'

// The last discovery, as the Overview describes it in a line. `time` is the time of day it ran, like
// `02:14` (there is no clock, so it is fixed text), and the next one runs 24 hours after it, at the
// same time of day. `found` is how many new devices it found, from 0 to the event's 14.
export interface DiscoveryRun {
  kind: DiscoveryRunKind
  time: string
  found: number
}

// What is saved about discovery after go live, and nothing else: the 14 new devices it finds, their
// profiles, the alert and the line that describes the last discovery are all worked out from this and
// from fixed data. Discovery runs every 24 hours on its own, so there is no schedule to save.
// `found` is whether its one simulated event has happened, which the Demo menu triggers once
// monitoring has started and which a run the customer starts brings about too. `decisions` is keyed
// by device id (`dev-9871`) and holds only the devices the customer has added or ignored, so it is
// partial: a device with no entry is undecided. It holds ids of the event's 14 devices only, and
// nothing at all until `found`, because there is nothing to decide before the event finds the
// devices. `lastRun` is the last discovery that ran. `running` is how many ticks a run the customer
// started has made, from 0, and null when none is in progress: one runs at a time.
export interface ScheduledState {
  found: boolean
  decisions: Partial<Record<string, ScheduledDecision>>
  lastRun: DiscoveryRun
  running: number | null
}

// What the customer has done in step 6, "Go live", and nothing else about it is saved: the plan is
// worked out each time, so only the choices are kept. `started` is whether they pressed "Start
// monitoring". Nothing has started before the start; the containers of the roles
// (`fleet.containers`) are what start. Round 1 also kept how far each collector had come, and a save
// that still has it loads without it (normalizeGoLive.ts).
//
// `baseline` is the discovery's snapshot as it was when monitoring started: the step 2 answers the
// setup went live with. What the customer changes in step 2 afterwards moves the snapshot on, and the
// baseline stays, so the setup history can tell what has changed since the start. It is null before the
// start, and in a save made before it was kept.
export interface GoLiveState {
  started: boolean
  baseline: DiscoverySnapshot | null
}

// How far the rolling upgrade of the machines has come, and nothing else about it is saved: the
// version a machine runs and whether it is upgrading are worked out from these lists. Machines are
// named as they are in `machines`. `offered` is whether the Demo's "Offer an upgrade" has made the
// new version (UPGRADE_VERSION in logic/upgrade.ts) available. `queue` holds the machines waiting
// for their turn, in order. `current` is the machine being upgraded, or null, and `ticks` is how
// many ticks it has had, from 0 up to UPGRADE_TICKS - 1, because at UPGRADE_TICKS it is done. `done`
// holds the machines now on the new version: those that were upgraded, and those that joined on it
// (with New Relic's registry once the new version was offered, with the company's once the upgrade
// had finished: joinsOnNewVersion in logic/upgrade.ts). A name is in only one of `done`, `current` and
// `queue`. A name that is not a joined machine stays in the save as it is, but the logic does not
// ignore it. When its turn comes, in `queue` or as `current`, the logic consumes it: it leaves the
// list without being upgraded and is not counted as done. Nothing is under way before the offer:
// until `offered` is true, `queue` is empty, `current` is null and `ticks` is 0. `ticks` is also 0
// while `current` is null. `imagesFound` is how many of the upgrade's two images are in the company's
// registry, 0 to 2, and always 2 with New Relic's. `imageTicks` is how many ticks the wait for the
// next image has had, from 0 up to IMAGE_ARRIVES_TICKS - 1, because at IMAGE_ARRIVES_TICKS the image
// is there: `ticks` can't count it, as it is 0 while `current` is null, which is the whole wait.
// `pullFailed` is the machine that can't get an image, by name, or null when none can.
export interface UpgradeState {
  offered: boolean
  queue: string[]
  current: string | null
  ticks: number
  done: string[]
  imagesFound: number
  imageTicks: number
  pullFailed: string | null
}

// What is saved about recovering from a machine that has failed, and nothing else about it: whether a
// machine shows Offline, where its collectors went and what the banner says are all worked out from
// this and from the plan. Machines are named as they are in `machines`. `failed` holds the names of
// the machines that have stopped responding, each once, in the order they failed. A name leaves the
// list when its replacement joins. `replacing` is the replacement that is waiting to join, or null
// when there is none. Its `name` is the failed machine it takes the place of, its `token` is the one
// in the install command the customer runs on the new machine (always REPLACEMENT_TOKEN in
// logic/recovery.ts), and its `ticks` is how long it has waited, from 0 up to REPLACE_WAIT_TICKS - 1,
// because at REPLACE_WAIT_TICKS the machine joins and `replacing` is null again. `shareWithSupport`
// is whether "Share with New Relic Support" is on, which gives Support read-only access to the saved
// setup. It is off until the customer turns it on. `restored` is the last replacement that joined: the
// `version` of the saved setup it was restored from, a whole number from 1 up, and the `machine` it
// replaced, named as in `machines`. It is null before any replacement, and again from the next failure,
// because the message about it lasts until then. `replaced` holds the machines replaced so far, oldest
// first, a name for each time its machine was replaced, so a machine replaced twice is listed twice.
// A name that is not a joined machine is not removed from the save, and the logic ignores it.
// `takeovers` holds, oldest first, each failed machine whose work a failover machine took over: the
// machine that `failed`, the failover machine that took the work (`by`), and the `role` and `slot` it
// took, which are the failed machine's (logic/failover.ts). `version` and `when` are the saved version
// of the setup the work was restored from and when it was saved, as the history gave them when the
// takeover happened, so a version saved later never changes what the banner cites. They are both
// null for a takeover saved without them, whose banner cites the latest saved version. A failed
// machine is in the list once, and its entry goes when its replacement joins, when the plan gives the
// place up (settleRoles, roles.ts), or when another machine of its cluster takes the place back from
// the failover machine that stands in (handBack, roles.ts). A failed machine without an entry keeps
// its own role and slot while it is down, and the work of that slot waits.
export interface RecoveryState {
  failed: string[]
  replacing: { name: string; token: string; ticks: number } | null
  shareWithSupport: boolean
  restored: { version: number; machine: string } | null
  replaced: string[]
  takeovers: ReadonlyArray<{
    failed: string; by: string; role: MachineRole; slot: number
    version: number | null; when: string | null
  }>
}

// One version of the saved setup, as the history keeps it. `step` is the step of the journey that
// made it (`excluded`, for example), and `key` is the item within that step: a rule's id, a profile's
// id, a machine's name, or the step's own id when the step has one item. `what` is the text of the
// version, and `today` is whether it was saved today.
export interface SavedVersion {
  step: string
  key: string
  what: string
  today: boolean
}

// What is saved about the setup history, and nothing else about it: the versions of the saved setup,
// oldest first. Versions are only ever added, so one keeps its place and its text for good, and a
// Reset empties the list with the rest of the state.
export interface HistoryState {
  versions: SavedVersion[]
}

// The one kind of work a machine does: SNMP polling, ping only, flow, syslog or failover. The roles
// are given out in that order (MACHINE_ROLES in logic/roles.ts).
export type MachineRole = 'snmp' | 'ping' | 'flow' | 'syslog' | 'failover'

// Which machine holds which role, the two Demo choices that go with it, and how far the containers
// on the machines have got. `roles` lists the names of the machines that hold each role, named as
// in `machines`, in slot order: the order the machines took the role in. A name is in one list
// only, and every name is a saved machine. `joining` is how many machines "Add every machine the
// plan needs" has still to join, a whole number from 0 up. `flowRaised` is whether the Demo's
// "Raise flow volume" is on. `containers` is the ticks the container of each machine that does
// work has run since monitoring started, a whole number from 0 up to CONTAINER_START_TICKS
// (logic/containers.ts), where it stays, by the key `<role>-<slot>@<machine>` such as
// `snmp-0@nyc-netagent-01`, so a machine that takes another slot starts a container again. The
// failover machine runs nothing until it is needed, so it has none, and there is none before the
// start. `grownClusters` are the ids of the clusters the Demo's "Grow the small store clusters" has
// grown: their devices load four times as much, so the capacity alert of the machine they share
// shows. `otherNetwork` are the ids of the clusters the Demo's "Put a cluster in another network" has
// put in a network other than the failover machine's, each id once, so the failover machine can't
// take the cluster's addresses. `commandRerun` records the settings each machine's command was made
// with, by the machine's name, so that a later change to them knows who must run it again: the value
// is the key of those settings, and a machine is there only if it joined before a change.
// `secretUnreadable` are the machines the Demo has cut off from the secret manager, so that they can no
// longer read their credentials. `removedClusters` are the clusters removed after go live while a
// machine was still named for them, by id: what each was, so the machine can be told what it was set
// up for, and so its id is never given to a new cluster. `heldKinds` are, for each cluster in force, the
// kinds of data (flow, syslog) that machines of its own have held since monitoring started, in that
// order, which settling writes (settleRoles) and a removal clears with the cluster: the baseline says what
// a cluster kept when monitoring started, and this says what it kept at any time after, so the Overview
// can say where its devices point once a kind moves back. Nothing is held, joining, raised, grown, moved,
// started, to run again, cut off or removed before the customer or the Demo does it, so a new setup has
// empty lists, 0, false, no containers, no settings of any command, no removed cluster and no kind held.
export interface FleetState {
  roles: Record<MachineRole, string[]>
  joining: number
  flowRaised: boolean
  containers: Record<string, number>
  grownClusters: string[]
  otherNetwork: string[]
  commandRerun: Record<string, string>
  secretUnreadable: string[]
  removedClusters: Record<string, RemovedCluster>
  heldKinds: Record<string, DataKind[]>
}

// A cluster removed after go live that a machine is still named for: its `name`, and the `kept` kinds
// of data it kept on machines of its own when it was removed, in the order flow, syslog, so the
// Overview can say where its devices point now (spec §4, "Editing later").
export interface RemovedCluster {
  name: string
  kept: DataKind[]
}

// What the Demo has made happen to devices, by device id (`dev-<n>`), each id once. `offline` are the
// devices that are down, which answer neither ping nor SNMP, `snmpStopped` those that stopped answering
// SNMP, `pingBlocked` those that answer SNMP but no longer ping, and `refuseFailover` those the
// failover machine can't reach. `credentialChanged` has the devices whose credential was changed on
// the device: 'switched' when another of the allowed credentials still works, 'none' when none does,
// which stops their SNMP polling (answeredTo, deviceCredentials.ts). `traps.today` is how
// many traps the setup has taken today, a whole number from 0 up, and `traps.unknownSenders` the
// addresses that sent traps and are no device the setup monitors, as dotted IP addresses. A new setup
// has empty lists, `{}`, and `{ today: 0, unknownSenders: [] }`.
export interface DeviceEventsState {
  offline: string[]
  snmpStopped: string[]
  pingBlocked: string[]
  credentialChanged: Record<string, 'switched' | 'none'>
  refuseFailover: string[]
  traps: { today: number; unknownSenders: string[] }
}

// One Network Agent setup, and everything the customer has done in it. A customer can have several,
// to split their devices by use case. `id` tells them apart (`setup-N`, see logic/setupNames.ts), and
// `name` is what the customer calls the setup, kept as typed.
export interface NetworkAgentState {
  id: string
  name: string
  status: AgentStatus
  mode: SetupMode
  currentStep: SetupStepKey
  machines: Machine[]
  install: InstallState
  monitor: MonitorState
  discovery: DiscoveryState
  review: ReviewState
  drafts: Record<DraftModelId, DraftProgress>
  profiles: ProfilesState
  polling: PollingState
  golive: GoLiveState
  upgrade: UpgradeState
  scheduled: ScheduledState
  recovery: RecoveryState
  history: HistoryState
  fleet: FleetState
  devices: DeviceEventsState
}

// Everything the customer has saved about Network Agent: their setups, and what the setups share.
// `setups` is never empty and is in the order they were added. `pickedId` is the id of the setup the
// customer is working in, and it is always one of them. `nextSetupSeq` is the N of the next setup's
// id, always past every id in use, so a new setup never takes an id that is taken. `localProfiles`
// holds the profiles the customer has changed in the profile editor, keyed by profile id as
// ProfilesState.customized is. They belong to the account, so a profile made in one setup can be used
// in the others, and each setup keeps its own `profiles.customized` empty. Each setup still sets its
// own `polling`.
export interface NetworkAgentAccount {
  setups: NetworkAgentState[]
  pickedId: string
  nextSetupSeq: number
  localProfiles: Record<string, CustomizedProfile>
}
