import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { failMachine } from '../logic/failover'
import {
  NETWORK_AGENT_KEY, getState, initialState, resetNetworkAgent, subscribe, updateAccount, updateState,
  useNetworkAgent,
} from './networkAgentStore'
import {
  ACCOUNTS, FIRST_MACHINE, FLOW_PORT, JOIN_TOKEN, MASKED_JOIN_TOKEN,
  DATA_REGIONS, PROXY_EXAMPLE, REGISTRY_EXAMPLE, SAMPLE_CREDENTIALS, SAMPLE_TARGETS_TEXT, SYSLOG_PORT,
  installCommand,
} from './sampleData'
import { CONTAINER_START_TICKS, containerStatus, startRoles } from '../logic/containers'
import {
  AUTH_PROTOCOLS, PRIV_PROTOCOLS, credentialProblem, newCredential, type SnmpCredential,
} from '../logic/credentials'
import { foundDevices, profileNameOf, skipDiscovery, startDiscovery } from '../logic/discovery'
import { draftStages, mergeDraftPr } from '../logic/drafts'
import {
  addExclusionRule, excludeCounts, excludeDevices, exclusionOf, includeDevice, removeExclusionRule,
  ruleMatches,
} from '../logic/exclusions'
import { flowDevices, setDeviceKept, setInterfaceKept } from '../logic/flowSources'
import { connectAgentNow, setInstallRegion } from '../logic/install'
import { joinMachine } from '../logic/joining'
import { fillSampleMonitor } from '../logic/monitor'
import { setDefault, setOverride } from '../logic/polling'
import { saveCustomizedProfile } from '../logic/profileEditor'
import { profileRows } from '../logic/profiles'
import { REPLACE_WAIT_TICKS, REPLACEMENT_TOKEN, startReplacement } from '../logic/recovery'
import { rerunMachines, settleSecretAccess } from '../logic/secretAccess'
import { buildSenders } from '../logic/senders'
import { SETUP_STEPS, startSetup, stepIndex } from '../logic/setup'
import { TICK_MS, advance } from '../logic/simulation'
import { connectInRegion, filledSample, settle, withMachines } from '../logic/testStates'
import { AGENT_VERSION, UPGRADE_TICKS, UPGRADE_VERSION } from '../logic/upgrade'
import type {
  CustomizedProfile, DiscoverySnapshot, DraftStage, ExclusionRule, FleetState,
  HistoryState, MonitorState, NetworkAgentState, RecoveryState, ReviewState, SavedSelection,
  SavedVersion, ScheduledState,
} from '../types'
import {
  AGENT_STATUSES, DISCOVERY_STATUSES, DRAFT_STAGES, MACHINE_STATUSES, PREFLIGHT_STATUSES,
  SCHEDULED_DECISIONS,
} from './normalize'

// A new upgrade's registry fields, which these tests don't change: both images found, no failed pull.
const IMAGES_OK = { imagesFound: 1, imageTicks: 0, pullFailed: null }

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

test('starts empty', () => {
  expect(getState()).toEqual(initialState())
})

test('initialState is empty, simple, on the install step, with every check pending, the command not copied, the first account chosen and no region, nothing to monitor, discovery idle, no exclusion rules or excluded devices, every draft waiting, no customized profiles, no profile intervals, monitoring not started, no upgrade offered, discovery after go live with nothing found, the last discovery the one in setup at 02:14 and no run in progress, and no machine failed, being replaced or replaced so far, with sharing with Support off, no versions in the setup history, and no machine holding a role, none joining, flow volume not raised and no container started', () => {
  expect(initialState()).toEqual({
    id: 'setup-1',
    name: 'Acme Retail – Production',
    status: 'empty',
    mode: 'simple',
    currentStep: 'install',
    machines: [],
    install: {
      waitTicks: 0,
      preflight: {
        docker: 'pending', permissions: 'pending', outbound: 'pending',
        ports: 'pending', resources: 'pending', clock: 'pending', registry: 'pending',
      },
      clockRechecked: false,
      copied: false,
      account: 'Acme Retail – Production',
      region: null,
      proxy: '',
      registry: { source: 'new-relic', address: '' },
    },
    monitor: {
      targetsText: '',
      neverScanText: '',
      credentials: [],
      nextCredentialSeq: 1,
      flow: false,
      syslog: false,
      flowRate: '',
      syslogRate: '',
      clusters: [],
      nextClusterSeq: 1,
      secretManager: { kind: 'aws', vaultName: '', projectId: '' },
    },
    discovery: { status: 'idle', ticks: 0, snapshot: null, extraScan: null },
    review: {
      rules: [], nextRuleSeq: 1, excluded: [], included: [], droppedInterfaces: [], pingOnly: [],
    },
    drafts: {
      'ruckus-icx-8200-48pf': { stage: 'waiting', ticksInStage: 0, merged: false },
      'northlink-lte-200': { stage: 'waiting', ticksInStage: 0, merged: false },
      'voltrix-pdu-24': { stage: 'waiting', ticksInStage: 0, merged: false },
      'linkwave-ax3000': { stage: 'waiting', ticksInStage: 0, merged: false },
    },
    profiles: { customized: {} },
    polling: {
      defaults: { ping: { on: true, seconds: 60 }, snmp: { on: true, seconds: 60 } },
      overrides: {},
      offlineAfter: 3,
    },
    golive: { started: false, baseline: null },
    upgrade: { offered: false, queue: [], current: null, ticks: 0, done: [], ...IMAGES_OK },
    scheduled: {
      found: false,
      decisions: {},
      lastRun: { kind: 'setup', time: '02:14', found: 0 },
      running: null,
    },
    recovery: {
      failed: [], replacing: null, shareWithSupport: false, restored: null, replaced: [], takeovers: [],
    },
    history: { versions: [] },
    fleet: {
      roles: { snmp: [], ping: [], flow: [], syslog: [], failover: [] },
      joining: 0,
      flowRaised: false,
      containers: {},
      grownClusters: [],
      otherNetwork: [],
      commandRerun: {},
      secretUnreadable: [],
      removedClusters: {},
      heldKinds: {},
    },
    devices: {
      offline: [],
      snmpStopped: [],
      pingBlocked: [],
      credentialChanged: {},
      refuseFailover: [],
      traps: { today: 0, unknownSenders: [] },
    },
  })
})

// A setup is told apart by its id, `setup-N`, and by the name the customer gave it. The first one a
// customer has is the production one.
test('initialState is setup-1, named Acme Retail – Production', () => {
  expect(initialState()).toMatchObject({ id: 'setup-1', name: 'Acme Retail – Production' })
})

test('updateState persists and notifies once; returning the same state is a no-op', () => {
  const listener = vi.fn()
  const unsubscribe = subscribe(listener)
  const setItem = vi.spyOn(Storage.prototype, 'setItem')

  updateState((s) => ({ ...s, status: 'setup' }))
  expect(listener).toHaveBeenCalledTimes(1)
  expect(setItem).toHaveBeenCalledTimes(1)
  expect(getState().status).toBe('setup')
  expect(JSON.parse(localStorage.getItem(NETWORK_AGENT_KEY) ?? '{}').setups[0].status).toBe('setup')

  updateState((s) => s)
  expect(listener).toHaveBeenCalledTimes(1)
  expect(setItem).toHaveBeenCalledTimes(1)

  unsubscribe()
  updateState((s) => ({ ...s, currentStep: 'monitor' }))
  expect(listener).toHaveBeenCalledTimes(1)
})

// The saved state is under a key of its own version. A save from the build before step 2's exclusion
// ranges and each cluster's exclusion list went (key v1) is not read, so the app starts fresh: it
// would load with those exclusions dropped, and devices the customer excluded would be monitored.
test('does not read a save from the build before the exclusion ranges went, and starts fresh', () => {
  localStorage.setItem('onboarding.networkAgent.v1', JSON.stringify({ ...initialState(), status: 'setup', currentStep: 'monitor' }))

  expect(NETWORK_AGENT_KEY).not.toBe('onboarding.networkAgent.v1')
  expect(getState()).toEqual(initialState())
  expect(getState().status).not.toBe('setup')
})

test('loads defaults for corrupt or partial saved state', () => {
  localStorage.setItem(NETWORK_AGENT_KEY, '{not json')
  expect(getState()).toEqual(initialState())

  for (const notAnObject of ['null', '[]', '42', '"setup"']) {
    localStorage.setItem(NETWORK_AGENT_KEY, notAnObject)
    expect(getState()).toEqual(initialState())
  }

  localStorage.setItem(NETWORK_AGENT_KEY, '{"status":"setup"}')
  expect(getState().status).toBe('setup')
  expect(getState().install.waitTicks).toBe(0)
})

// Saves `json` straight to storage, the way an older version or a hand edit would, and loads it.
// updateState can't stand in for this: it keeps what it saves as it is, so nothing is repaired.
function loadSaved(json: string): NetworkAgentState {
  localStorage.setItem(NETWORK_AGENT_KEY, json)
  return getState()
}

test('repairs wrong-shaped slices', () => {
  const defaults = initialState()

  // A save with no mode loads as advanced, not as the simple a new setup starts at.
  expect(loadSaved('{"status":"setup","machines":null}')).toEqual({
    ...defaults, status: 'setup', machines: [], mode: 'advanced',
  })
  expect(loadSaved('{"status":"bogus"}').status).toBe('empty')
  expect(loadSaved('{"status":"setup","currentStep":"nope"}')).toMatchObject({
    status: 'setup', currentStep: 'install',
  })
  expect(loadSaved('{"install":null}').install).toEqual(defaults.install)
  expect(loadSaved('{"install":{"preflight":{"clock":"weird"}}}').install.preflight).toEqual({
    docker: 'pending', permissions: 'pending', outbound: 'pending',
    ports: 'pending', resources: 'pending', clock: 'pending', registry: 'pending',
  })
})

// typeof says an array is an object, and null is too, so a check on typeof alone lets them in. A
// normalizer that threw on one would cost the whole save, so the status beside them must survive.
test.each(['[]', '{}', '"x"', '5', 'true', 'null'])(
  'loads defaults for machines and install saved as %s',
  (value) => {
    const state = loadSaved(`{"status":"setup","machines":${value},"install":${value}}`)

    expect(state.status).toBe('setup')
    expect(state.machines).toEqual([])
    expect(state.install).toEqual(initialState().install)
  },
)

// A bad field must not cost the customer the good ones saved beside it: a normalizer that throws
// would drop the whole save, so each field is repaired on its own. This save has no discovery
// snapshot, so step 2 is as far as its saved step can be.
test('repairs a bad field without touching the good ones around it', () => {
  const state = loadSaved(JSON.stringify({
    status: 'bogus',
    currentStep: 'monitor',
    machines: [FIRST_MACHINE],
    install: {
      waitTicks: -1,
      preflight: { docker: 'pass', clock: 'weird' },
      clockRechecked: 'yes',
      copied: 'yes',
      region: 'EU',
    },
  }))

  expect(state).toEqual({
    id: initialState().id, // this save has no id or name, so the defaults
    name: initialState().name,
    status: 'empty',
    mode: 'advanced', // this save has no mode, so it is advanced, not the new setup's simple
    currentStep: 'monitor',
    machines: [FIRST_MACHINE],
    install: {
      waitTicks: 0,
      preflight: { ...initialState().install.preflight, docker: 'pass' },
      clockRechecked: false,
      copied: false,
      account: ACCOUNTS[0], // not in this save, so the default
      region: 'EU', // the one good field among the bad
      proxy: '', // not in this save, so none
      registry: { source: 'new-relic', address: '' }, // nor this, so New Relic's
    },
    monitor: initialState().monitor, // not in this save, so the defaults
    discovery: initialState().discovery,
    review: initialState().review,
    drafts: initialState().drafts,
    profiles: initialState().profiles,
    polling: initialState().polling,
    golive: initialState().golive,
    upgrade: initialState().upgrade,
    scheduled: initialState().scheduled,
    recovery: initialState().recovery,
    history: initialState().history,
    fleet: initialState().fleet,
    devices: initialState().devices,
  })
})

// A setup's id and name are kept as saved, and the name as typed, with any spaces around it: the
// next load runs what the store saved back through the normalizer, which must not change it. The
// store saves them through updateAccount, because updateState keeps the picked setup's id.
test("keeps a saved setup's id and name", () => {
  expect(loadSaved('{"id":"setup-3","name":"Acme Retail – Lab"}')).toMatchObject({
    id: 'setup-3', name: 'Acme Retail – Lab',
  })

  updateAccount((a) => ({
    ...a,
    setups: [{ ...a.setups[0], id: 'setup-12', name: ' Plant 7 ' }],
    pickedId: 'setup-12',
    nextSetupSeq: 13,
  }))
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  // The store keeps the state it saved in memory, so loading an empty store first makes the next
  // load a real reload.
  resetNetworkAgent()
  getState()
  expect(loadSaved(raw)).toMatchObject({ id: 'setup-12', name: ' Plant 7 ' })
})

// Only an id or a name that is no good is replaced: an id by the first one free, which is the first
// setup's in a save of one setup, and a name by the one for the setup's own number. The rest of the
// save is kept.
test('repairs a bad id or a blank name', () => {
  const production = 'Acme Retail – Production'
  const lab = 'Acme Retail – Lab'

  for (const badId of ['x', 'setup-0', 'setup-01', 'setup-', 'Setup-2', '', 7, null, {}]) {
    const saved = JSON.stringify({ id: badId, name: 'Lab', status: 'setup' })
    expect(loadSaved(saved)).toMatchObject({ id: 'setup-1', name: 'Lab', status: 'setup' })
  }
  for (const blankName of ['  ', '', '\t\n', 7, null, ['Lab'], {}]) {
    const saved = JSON.stringify({ id: 'setup-2', name: blankName, status: 'setup' })
    expect(loadSaved(saved)).toMatchObject({ id: 'setup-2', name: lab, status: 'setup' })
  }
  expect(loadSaved('{"status":"setup"}')).toMatchObject({ id: 'setup-1', name: production })
})

test.each<[string, string]>([
  ['a negative number', '-1'],
  ['text', '"7"'],
  ['null', 'null'],
  ['infinity', '1e999'], // JSON.parse turns this into Infinity
])('loads waitTicks saved as %s as 0', (_name, value) => {
  expect(loadSaved(`{"install":{"waitTicks":${value}}}`).install.waitTicks).toBe(0)
})

// Whether Copy was pressed is a yes or no, and the account and the region are kept when they are ones
// step 1 offers. Anything else, and a save from before step 1 kept them, loads as the default: not copied,
// the first account and no region picked. Each is repaired alone, so a good one beside a bad one is kept.
test('repairs copied, account and region', () => {
  const chosen = '{"copied":true,"account":"Acme Retail – Staging","region":"EU"}'
  expect(loadSaved(`{"install":${chosen}}`).install).toMatchObject({
    copied: true, account: ACCOUNTS[1], region: DATA_REGIONS[2],
  })
  expect(loadSaved('{"install":{"waitTicks":5}}').install).toMatchObject({
    waitTicks: 5, copied: false, account: ACCOUNTS[0], region: null,
  })

  for (const bad of ['"true"', '1', 'null', '[]', '{}']) {
    expect(loadSaved(`{"install":{"copied":${bad}}}`).install.copied).toBe(false)
  }
  // A name the step does not offer is no good, however close: the lists are matched exactly.
  for (const bad of ['"Acme Retail - Staging"', '"acme retail – staging"', '""', '1', 'null', '["Acme Retail – Staging"]']) {
    expect(loadSaved(`{"install":{"account":${bad}}}`).install.account).toBe(ACCOUNTS[0])
  }
  for (const bad of ['"eu"', '"APAC"', '""', '1', 'null', '["EU"]']) {
    expect(loadSaved(`{"install":{"region":${bad}}}`).install.region).toBeNull()
  }

  const mixed = loadSaved('{"install":{"copied":"yes","account":"Acme Retail – Staging","region":"APAC"}}')
  expect(mixed.install).toMatchObject({ copied: false, account: ACCOUNTS[1], region: null })
})

const SECOND_MACHINE = { ...FIRST_MACHINE, name: 'nyc-netagent-02', status: 'offline' as const }

// JSON.stringify leaves out a key whose value is undefined, so those cases are machines missing a
// field.
test.each<[string, unknown]>([
  ['no name', { ...FIRST_MACHINE, name: undefined }],
  ['a number for its name', { ...FIRST_MACHINE, name: 7 }],
  ['no dockerVersion', { ...FIRST_MACHINE, dockerVersion: undefined }],
  ['a number for its dockerVersion', { ...FIRST_MACHINE, dockerVersion: 26.1 }],
  ['vcpu as text', { ...FIRST_MACHINE, vcpu: '4' }],
  ['memoryGb as null', { ...FIRST_MACHINE, memoryGb: null }],
  ['a status that is not connected or offline', { ...FIRST_MACHINE, status: 'broken' }],
  ['no status', { ...FIRST_MACHINE, status: undefined }],
  ['null in its place', null],
  ['text in its place', 'nyc-netagent-03'],
])('drops a machine with %s and keeps the rest', (_name, broken) => {
  const state = loadSaved(JSON.stringify({ machines: [FIRST_MACHINE, broken, SECOND_MACHINE] }))

  expect(state.machines).toEqual([FIRST_MACHINE, SECOND_MACHINE])
})

// Infinity and NaN turn into null the next time the state is saved, so a size that is not a
// finite number is not a size.
test('drops a machine whose size is not a finite number', () => {
  const infiniteMemory =
    '{"name":"a","vcpu":4,"memoryGb":1e999,"dockerVersion":"26.1","status":"connected"}'

  expect(loadSaved(`{"machines":[${infiniteMemory}]}`).machines).toEqual([])
})

// Every machine is 1 vCPU / 1 GB now. Round 1 made its machines 4 vCPU / 8 GB, so a save from then
// loads them at the size every machine has.
test('a first machine saved at round 1\'s size, 4 vCPU / 8 GB, loads as 1 vCPU / 1 GB', () => {
  const first = { ...FIRST_MACHINE, vcpu: 4, memoryGb: 8 }
  const state = loadSaved(JSON.stringify({ machines: [first, SECOND_MACHINE] }))

  expect(state.machines).toEqual([FIRST_MACHINE, SECOND_MACHINE])
})

// Round 1's "Add a machine" made every machine 4 vCPU / 8 GB, so each one loads at the size every
// machine has now. The damaged record before them is dropped, which must not move which machines are
// converted.
test('every machine saved at 4 vCPU / 8 GB loads as 1 vCPU / 1 GB, with a damaged record before them', () => {
  const big = (machine: typeof FIRST_MACHINE) => ({ ...machine, vcpu: 4, memoryGb: 8 })
  const damaged = { name: 'broken', vcpu: 4 }
  const saved = { machines: [damaged, big(FIRST_MACHINE), big(SECOND_MACHINE)] }

  expect(loadSaved(JSON.stringify(saved)).machines).toEqual([FIRST_MACHINE, SECOND_MACHINE])
})

// Only round 1's size is changed. A first machine of another size is not round 1's, and loads as saved.
test.each<[string, number, number]>([
  ['4 vCPU / 4 GB', 4, 4],
  ['8 vCPU / 8 GB', 8, 8],
  ['2 vCPU / 8 GB', 2, 8],
  ['1 vCPU / 1 GB', 1, 1],
])('a first machine saved as %s loads as it was saved', (_size, vcpu, memoryGb) => {
  const machine = { ...FIRST_MACHINE, vcpu, memoryGb }

  expect(loadSaved(JSON.stringify({ machines: [machine] })).machines).toEqual([machine])
})

// The statuses a saved value is checked against. Each list is built from a record keyed by its
// type, so a status added to the type and not to the record fails to compile. Without that, a
// demo saved with the new status would load back at its default. These pin what the lists hold now.
test('accepts the agent statuses empty, setup and live', () => {
  expect(AGENT_STATUSES).toEqual(['empty', 'setup', 'live'])
})

test('accepts the machine statuses connected and offline', () => {
  expect(MACHINE_STATUSES).toEqual(['connected', 'offline'])
})

test('accepts the preflight statuses pending, running, pass and warn', () => {
  expect(PREFLIGHT_STATUSES).toEqual(['pending', 'running', 'pass', 'warn'])
})

// Step 2 filled in: two credentials, flow and syslog on with their expected volumes.
const FILLED_MONITOR: MonitorState = {
  targetsText: SAMPLE_TARGETS_TEXT,
  neverScanText: '10.10.250.0/24',
  credentials: SAMPLE_CREDENTIALS,
  nextCredentialSeq: 3,
  flow: true,
  syslog: true,
  flowRate: '12,000',
  syslogRate: '3,000',
  clusters: [],
  nextClusterSeq: 1,
  secretManager: { kind: 'aws', vaultName: '', projectId: '' },
}

// Step 2 as FILLED_MONITOR has it, taken when Start discovery was pressed. Its 196,352 addresses
// are 60 ticks of discovery.
const SNAPSHOT: DiscoverySnapshot = {
  targetsText: SAMPLE_TARGETS_TEXT,
  neverScanText: '10.10.250.0/24',
  credentialIds: ['cred-1', 'cred-2'],
  flow: true,
  syslog: true,
}

// The three models the first discovery finds, part of the way through the pipeline: one still
// waiting, one drafting, and one monitoring with its pull request merged. And the three models once
// all of them are monitoring. The fourth model, the Linkwave, is found only by scheduled discovery, so
// it is waiting in both.
const DRAFTS_MIDWAY: NetworkAgentState['drafts'] = {
  'ruckus-icx-8200-48pf': { stage: 'waiting', ticksInStage: 0, merged: false },
  'northlink-lte-200': { stage: 'draft', ticksInStage: 2, merged: false },
  'voltrix-pdu-24': { stage: 'monitoring', ticksInStage: 0, merged: true },
  'linkwave-ax3000': { stage: 'waiting', ticksInStage: 0, merged: false },
}
const DRAFTS_MONITORING: NetworkAgentState['drafts'] = {
  'ruckus-icx-8200-48pf': { stage: 'monitoring', ticksInStage: 0, merged: false },
  'northlink-lte-200': { stage: 'monitoring', ticksInStage: 0, merged: false },
  'voltrix-pdu-24': { stage: 'monitoring', ticksInStage: 0, merged: false },
  'linkwave-ax3000': { stage: 'waiting', ticksInStage: 0, merged: false },
}

// A save that is already valid has to come back as it went in. Between them these states hold
// every preflight status, a machine of each status, both values of clockRechecked and of copied, both
// accounts and both regions, step 2 both empty and filled in, discovery idle, part of the way
// through and finished, the drafts all waiting, part of the way through and all monitoring,
// monitoring not started and started, an upgrade not offered and one part of the way through, a
// recovery with a machine replaced twice, and a setup history that is empty and one with versions, a
// repeat among them. They are the first setup and the second, each with its own id and name.
test('keeps valid saved state as it is', () => {
  const midPreflight: NetworkAgentState = {
    id: 'setup-1',
    name: 'Acme Retail – Production',
    status: 'setup',
    mode: 'simple',
    currentStep: 'install',
    machines: [FIRST_MACHINE],
    install: {
      waitTicks: 12,
      preflight: {
        docker: 'pass', permissions: 'pass', outbound: 'running',
        ports: 'pending', resources: 'pending', clock: 'pending', registry: 'pending',
      },
      clockRechecked: false,
      copied: true,
      account: ACCOUNTS[0],
      region: DATA_REGIONS[0],
      proxy: '',
      registry: { source: 'new-relic', address: '' },
    },
    monitor: initialState().monitor,
    discovery: initialState().discovery,
    review: initialState().review,
    drafts: initialState().drafts,
    profiles: initialState().profiles,
    polling: initialState().polling,
    golive: initialState().golive,
    upgrade: initialState().upgrade,
    scheduled: initialState().scheduled,
    recovery: initialState().recovery,
    history: initialState().history,
    fleet: initialState().fleet,
    devices: initialState().devices,
  }
  const clockWarning: NetworkAgentState = {
    id: 'setup-2',
    name: 'Acme Retail – Lab',
    status: 'setup',
    mode: 'advanced',
    currentStep: 'monitor',
    machines: [FIRST_MACHINE, SECOND_MACHINE],
    install: {
      waitTicks: 12,
      preflight: {
        docker: 'pass', permissions: 'pass', outbound: 'pass',
        ports: 'pass', resources: 'pass', clock: 'warn', registry: 'pending',
      },
      clockRechecked: false,
      // The Demo connected this agent, so nobody copied the command here, and the other account and region
      // are chosen.
      copied: false,
      account: ACCOUNTS[1],
      region: DATA_REGIONS[2],
      // A proxy and the company's own registry, so the next load has something to keep.
      proxy: PROXY_EXAMPLE,
      registry: { source: 'company', address: REGISTRY_EXAMPLE },
    },
    monitor: FILLED_MONITOR,
    discovery: initialState().discovery,
    review: initialState().review,
    drafts: initialState().drafts,
    profiles: initialState().profiles,
    // Polling that is not the default, so the next load has something to keep: Ping every 10 s beside
    // SNMP every 2 min, one profile with its own intervals and one with SNMP off, and a device offline
    // after 5 missed pings.
    polling: {
      defaults: { ping: { on: true, seconds: 10 }, snmp: { on: true, seconds: 120 } },
      overrides: { 'ruckus-icx': { ping: 120, snmp: 30 }, 'poly-vvx': { snmp: 'off' } },
      offlineAfter: 5,
    },
    golive: initialState().golive,
    upgrade: initialState().upgrade,
    scheduled: initialState().scheduled,
    recovery: initialState().recovery,
    history: initialState().history,
    fleet: initialState().fleet,
    devices: initialState().devices,
  }
  const rechecking: NetworkAgentState = {
    ...clockWarning,
    install: {
      ...clockWarning.install,
      preflight: { ...clockWarning.install.preflight, clock: 'running' },
      clockRechecked: true,
    },
  }

  const discovering: NetworkAgentState = {
    ...clockWarning,
    currentStep: 'discover',
    discovery: { status: 'running', ticks: 12, snapshot: SNAPSHOT, extraScan: null },
    drafts: DRAFTS_MIDWAY,
  }
  const finished: NetworkAgentState = {
    ...clockWarning,
    currentStep: 'review',
    discovery: { status: 'done', ticks: 60, snapshot: SNAPSHOT, extraScan: null },
    drafts: DRAFTS_MONITORING,
  }
  const live: NetworkAgentState = {
    ...finished,
    status: 'live',
    currentStep: 'go-live',
    golive: { started: true, baseline: SNAPSHOT },
  }
  // A live demo that has added a range: the scan of it is under way.
  const scanning: NetworkAgentState = {
    ...live,
    discovery: { ...live.discovery, extraScan: { ranges: ['10.20.0.0/16'], ticks: 3 } },
  }
  const upgrading: NetworkAgentState = {
    ...live,
    upgrade: {
      offered: true,
      queue: ['nyc-netagent-03'],
      current: 'nyc-netagent-02',
      ticks: 2,
      done: ['nyc-netagent-01'],
      ...IMAGES_OK,
    },
  }
  const recovering: NetworkAgentState = {
    ...live,
    recovery: {
      failed: ['nyc-netagent-02'],
      replacing: { name: 'nyc-netagent-02', token: REPLACEMENT_TOKEN, ticks: 3 },
      shareWithSupport: true,
      restored: { version: 14, machine: 'nyc-netagent-02' },
      replaced: ['nyc-netagent-02', 'nyc-netagent-02'],
      takeovers: [{
        failed: 'nyc-netagent-04', by: 'nyc-netagent-03', role: 'syslog', slot: 0, version: 12,
        when: '3 days ago',
      }],
    },
  }
  const versioned: NetworkAgentState = {
    ...recovering,
    history: {
      versions: [
        { step: 'excluded', key: 'rule-1', what: 'Excluded phones by MAC vendor Polycom', today: false },
        { step: 'replaced', key: 'nyc-netagent-02', what: 'Replaced nyc-netagent-02', today: true },
        { step: 'replaced', key: 'nyc-netagent-02', what: 'Replaced nyc-netagent-02', today: true },
      ],
    },
  }

  const states = [
    midPreflight, clockWarning, rechecking, discovering, finished, live, scanning, upgrading,
    recovering, versioned,
  ]
  for (const saved of states) {
    expect(loadSaved(JSON.stringify(saved))).toEqual(saved)
  }
})

test('loads the default monitor for a saved demo that has none', () => {
  const state = loadSaved('{"status":"setup","currentStep":"monitor"}')

  expect(state.monitor).toEqual(initialState().monitor)
  expect(state).toMatchObject({ status: 'setup', currentStep: 'monitor' })
})

test.each(['[]', '{}', '"x"', '5', 'true', 'null'])('loads the default monitor saved as %s', (value) => {
  const state = loadSaved(`{"status":"setup","monitor":${value}}`)

  expect(state.status).toBe('setup')
  expect(state.monitor).toEqual(initialState().monitor)
})

test('repairs a bad monitor field without touching the good ones around it', () => {
  const state = loadSaved(JSON.stringify({
    monitor: {
      targetsText: 7,
      neverScanText: '10.10.250.0/24',
      credentials: 'x',
      nextCredentialSeq: 0,
      flow: 'yes',
      syslog: true,
    },
  }))

  expect(state.monitor).toEqual({ ...initialState().monitor, neverScanText: '10.10.250.0/24', syslog: true })
})

test.each<[string, string]>([['a number', '7'], ['null', 'null'], ['a list', '[]'], ['an object', '{}']])(
  'loads the targets and never-scan text saved as %s as empty text',
  (_name, value) => {
    const state = loadSaved(`{"monitor":{"targetsText":${value},"neverScanText":${value}}}`)

    expect(state.monitor).toMatchObject({ targetsText: '', neverScanText: '' })
  },
)

test.each(['"yes"', '1', 'null', '[]'])(
  'loads flow and syslog saved as %s as off',
  (value) => {
    const state = loadSaved(`{"monitor":{"flow":${value},"syslog":${value}}}`)

    expect(state.monitor).toMatchObject({ flow: false, syslog: false })
  },
)

test.each<[string, string]>([
  ['zero', '0'],
  ['negative', '-2'],
  ['a fraction', '2.5'],
  ['text', '"3"'],
  ['null', 'null'],
  ['infinity', '1e999'], // JSON.parse turns this into Infinity
  ['too big to count on', '1e300'],
])('loads nextCredentialSeq saved as %s as 1', (_name, value) => {
  expect(loadSaved(`{"monitor":{"nextCredentialSeq":${value}}}`).monitor.nextCredentialSeq).toBe(1)
})

const [V2C, V3] = SAMPLE_CREDENTIALS
// The credentials the next test breaks. They have ids of their own, so a broken one can only be
// dropped for being broken and not for sharing an id with a good one.
const BROKEN_V2C = { id: 'cred-3', version: 'v2c', community: 'public' }
const BROKEN_V3 = { ...V3, id: 'cred-4' }

// JSON.stringify leaves out a key whose value is undefined, so those cases are credentials missing a
// field.
test.each<[string, unknown]>([
  ['no id', { ...BROKEN_V2C, id: undefined }],
  ['a number for its id', { ...BROKEN_V2C, id: 3 }],
  ['no version', { ...BROKEN_V2C, version: undefined }],
  ['a version that is not v2c or v3', { ...BROKEN_V2C, version: 'v1' }],
  ['no community', { ...BROKEN_V2C, community: undefined }],
  ['a number for its community', { ...BROKEN_V2C, community: 7 }],
  ['v2c fields under version v3', { ...BROKEN_V2C, version: 'v3' }],
  ['v3 fields under version v2c', { ...BROKEN_V3, version: 'v2c' }],
  ['a version that is not v2c or v3, with every v3 field', { ...BROKEN_V3, version: 'v4' }],
  ['no version, with every v3 field', { ...BROKEN_V3, version: undefined }],
  ['no user', { ...BROKEN_V3, user: undefined }],
  ['a number for its user', { ...BROKEN_V3, user: 7 }],
  ['an auth protocol that is not on the list', { ...BROKEN_V3, authProtocol: 'SHA-1' }],
  ['no auth protocol', { ...BROKEN_V3, authProtocol: undefined }],
  ['a privacy protocol that is not on the list', { ...BROKEN_V3, privProtocol: '3DES' }],
  ['a number for its privacy protocol', { ...BROKEN_V3, privProtocol: 256 }],
  ['an auth passphrase that is null', { ...BROKEN_V3, authPassphrase: null }],
  ['a privacy passphrase that is a number', { ...BROKEN_V3, privPassphrase: 12345678 }],
  ['null in its place', null],
  ['text in its place', 'cred-3'],
  ['a list in its place', []],
])('drops a credential with %s and keeps the rest', (_name, broken) => {
  const credentials = [V2C, broken, V3]
  const state = loadSaved(JSON.stringify({ monitor: { credentials, nextCredentialSeq: 3 } }))

  expect(state.monitor.credentials).toEqual([V2C, V3])
  expect(state.monitor.nextCredentialSeq).toBe(3)
})

test('keeps a v3 credential with any listed auth and privacy protocol', () => {
  const credentials = AUTH_PROTOCOLS.flatMap((authProtocol, i) =>
    PRIV_PROTOCOLS.map((privProtocol, j) => ({
      ...V3, id: `cred-${i * PRIV_PROTOCOLS.length + j + 1}`, authProtocol, privProtocol,
    })),
  )
  const saved = { monitor: { credentials, nextCredentialSeq: credentials.length + 1 } }

  expect(credentials).toHaveLength(12)
  expect(loadSaved(JSON.stringify(saved)).monitor.credentials).toEqual(credentials)
})

test('keeps the order of the credentials, and drops a repeat of an earlier id', () => {
  const copy = { ...V2C, community: 'other' }
  const saved = { monitor: { credentials: [V3, V2C, copy], nextCredentialSeq: 3 } }

  // The second cred-1 would share its id with the first, and ids tell the rows apart.
  expect(loadSaved(JSON.stringify(saved)).monitor.credentials).toEqual([V3, V2C])
})

test('keeps only the known fields of a saved credential', () => {
  const credentials = [{ ...V2C, note: 'old' }, { ...V3, extra: 1 }]
  const saved = { monitor: { credentials, nextCredentialSeq: 3 } }

  expect(loadSaved(JSON.stringify(saved)).monitor.credentials).toStrictEqual([V2C, V3])
})

// A customer who reloads in the middle of typing credentials must find their rows where they left
// them. A blank community string or a short passphrase is unfinished, not malformed, so the
// normalizer keeps it. Only the Start discovery gate cares whether a credential is complete.
test('keeps unfinished credentials across a reload', () => {
  const blankV2c = newCredential('cred-1', 'v2c')
  const shortV3: SnmpCredential = {
    id: 'cred-2',
    version: 'v3',
    user: 'nr-poller',
    authProtocol: 'SHA-256',
    authPassphrase: '1234567', // 7 characters, one short
    privProtocol: 'AES-256',
    privPassphrase: '1234567',
  }
  updateState((s) => ({
    ...s, monitor: { ...s.monitor, credentials: [blankV2c, shortV3], nextCredentialSeq: 3 },
  }))
  const cached = getState()
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''

  // updateState keeps the state it saved in memory, and the store reads a string again only when it
  // differs from the one it holds. Loading an empty store first makes the next load a real reload.
  resetNetworkAgent()
  getState()
  const reloaded = loadSaved(raw)

  expect(reloaded).not.toBe(cached) // read back from the string and run through the normalizer
  expect(reloaded.monitor.credentials).toStrictEqual([blankV2c, shortV3])
  expect(reloaded.monitor.nextCredentialSeq).toBe(3)
  // Both rows are still unfinished, which is the case a stricter normalizer would be tempted to drop.
  expect(credentialProblem(reloaded.monitor.credentials[0])).not.toBeNull()
  expect(credentialProblem(reloaded.monitor.credentials[1])).not.toBeNull()
})

// New credentials are given ids from the counter, so it has to stay past every id in the list.
test('keeps the credential counter past every saved cred-N id', () => {
  const saved = (seq: unknown) => JSON.stringify({
    monitor: { credentials: [V2C, { ...V3, id: 'cred-5' }], nextCredentialSeq: seq },
  })

  expect(loadSaved(saved(2)).monitor.nextCredentialSeq).toBe(6) // behind the ids, so moved past them
  expect(loadSaved(saved('x')).monitor.nextCredentialSeq).toBe(6) // not a counter, so 1, then moved past
  expect(loadSaved(saved(6)).monitor.nextCredentialSeq).toBe(6) // just past them already
  expect(loadSaved(saved(40)).monitor.nextCredentialSeq).toBe(40) // far past them, as after removals
})

// There is no extra flow listener any more, so a save from before that, which may have it on, loads
// without it, with flow on or off.
test('a save with the extra listener on loads without it', () => {
  const monitorOf = (json: string) => loadSaved(json).monitor

  expect(monitorOf('{"monitor":{"flow":true,"extraFlowListener":true}}')).toStrictEqual({
    ...initialState().monitor, flow: true,
  })
  expect(monitorOf('{"monitor":{"flow":false,"extraFlowListener":true}}')).toStrictEqual(initialState().monitor)
  expect(monitorOf('{"monitor":{"extraFlowListener":true}}')).not.toHaveProperty('extraFlowListener')
  expect(monitorOf('{"monitor":{"flow":"yes","extraFlowListener":true}}')).toStrictEqual(initialState().monitor)
})

// The expected volumes are text the customer typed, so a save keeps them as they are, even half typed
// or not a number: step 2 says what is wrong with one, and a volume that is not text is the only thing
// the load puts right.
test('keeps the volumes as typed', () => {
  const volumesOf = (json: string) => {
    const { flowRate, syslogRate } = loadSaved(json).monitor
    return { flowRate, syslogRate }
  }

  expect(volumesOf('{"monitor":{"flowRate":"12,000","syslogRate":" 3000 "}}')).toEqual({
    flowRate: '12,000', syslogRate: ' 3000 ',
  })
  expect(volumesOf('{"monitor":{"flowRate":"12,0","syslogRate":"-3"}}')).toEqual({
    flowRate: '12,0', syslogRate: '-3',
  })
  // They are kept with the answers around them, and with the answer off too.
  expect(loadSaved('{"monitor":{"flow":false,"syslog":true,"flowRate":"500","syslogRate":"40"}}').monitor)
    .toMatchObject({ flow: false, syslog: true, flowRate: '500', syslogRate: '40' })
  // A save made before the volumes were asked for has none typed.
  expect(volumesOf('{"monitor":{"flow":true,"syslog":true}}')).toEqual({ flowRate: '', syslogRate: '' })
})

test.each<[string, string]>([['a number', '7'], ['null', 'null'], ['a list', '[]'], ['an object', '{}']])(
  'loads the volumes saved as %s as empty text',
  (_name, value) => {
    const state = loadSaved(`{"monitor":{"flowRate":${value},"syslogRate":${value}}}`)

    expect(state.monitor).toMatchObject({ flowRate: '', syslogRate: '' })
  },
)

// Step 3's progress is repaired on its own, field by field, like every other slice. These tests
// read the discovery slice back from a save, with step 2 and the current step left at their defaults.
const discoveryOf = (discovery: unknown) => loadSaved(JSON.stringify({ discovery })).discovery

test('accepts the discovery statuses idle, running and done', () => {
  expect(DISCOVERY_STATUSES).toEqual(['idle', 'running', 'done'])
})

test('loads discovery as idle for a saved demo that has none', () => {
  expect(loadSaved('{"status":"setup"}').discovery).toEqual({
    status: 'idle', ticks: 0, snapshot: null, extraScan: null,
  })
})

test.each(['[]', '{}', '"x"', '5', 'true', 'null'])('loads discovery saved as %s as idle', (value) => {
  const state = loadSaved(`{"status":"setup","discovery":${value}}`)

  expect(state.status).toBe('setup')
  expect(state.discovery).toEqual(initialState().discovery)
})

test('keeps a running discovery, with its tick and snapshot, across a reload', () => {
  const running = { status: 'running', ticks: 12, snapshot: SNAPSHOT, extraScan: null }

  expect(discoveryOf(running)).toEqual(running)
  expect(discoveryOf({ ...running, ticks: 0 })).toEqual({ ...running, ticks: 0 })
})

test.each<[string, unknown]>([
  ['a number', 7],
  ['null', null],
  ['text', 'taken'],
  ['a list', []],
  ['an object with no targets text', { ...SNAPSHOT, targetsText: undefined }],
  ['an object with a number for its targets text', { ...SNAPSHOT, targetsText: 7 }],
])('loads a discovery with a snapshot of %s as idle', (_name, snapshot) => {
  expect(discoveryOf({ status: 'running', ticks: 12, snapshot })).toEqual(initialState().discovery)
})

// A snapshot that has its targets keeps what is whole in it. JSON.stringify leaves out a key whose
// value is undefined, so those cases are fields that are missing.
test.each<[string, Partial<Record<keyof DiscoverySnapshot, unknown>>, Partial<DiscoverySnapshot>]>([
  ['no never-scan text', { neverScanText: undefined }, { neverScanText: '' }],
  ['never-scan text as a number', { neverScanText: 7 }, { neverScanText: '' }],
  ['no credential ids', { credentialIds: undefined }, { credentialIds: [] }],
  ['credential ids as text', { credentialIds: 'cred-1' }, { credentialIds: [] }],
  [
    'a credential id that is a number',
    { credentialIds: ['cred-1', 2, 'cred-2'] },
    { credentialIds: ['cred-1', 'cred-2'] },
  ],
  ['flow as text', { flow: 'yes' }, { flow: false }],
  ['syslog as null', { syslog: null }, { syslog: false }],
])('repairs a snapshot with %s and keeps the rest', (_name, broken, repaired) => {
  const saved = { status: 'running', ticks: 12, snapshot: { ...SNAPSHOT, ...broken } }

  expect(discoveryOf(saved)).toEqual({
    status: 'running', ticks: 12, snapshot: { ...SNAPSHOT, ...repaired }, extraScan: null,
  })
})

test('keeps only the known fields of a saved snapshot', () => {
  const saved = { status: 'running', ticks: 12, snapshot: { ...SNAPSHOT, credentials: [V2C] } }

  expect(discoveryOf(saved).snapshot).toStrictEqual(SNAPSHOT)
})

// A snapshot also keeps what tells apart a credential edited in place: a fingerprint of the complete
// credentials, which the live step 2 compares. A save made before it was kept has none, which that
// comparison reads as unchanged, so it is never made up: one that is missing or damaged is left out,
// and the rest of the snapshot is kept.
const FINGERPRINT = '1a2b3c4d'
const WITH_FINGERPRINT = { ...SNAPSHOT, credentialsFingerprint: FINGERPRINT }
const snapshotOf = (snapshot: unknown) => discoveryOf({ status: 'running', ticks: 12, snapshot }).snapshot

test('keeps the credentials fingerprint of a snapshot', () => {
  expect(snapshotOf(WITH_FINGERPRINT)).toStrictEqual(WITH_FINGERPRINT)
})

test('a snapshot saved without it comes back without it', () => {
  expect(snapshotOf(SNAPSHOT)).toStrictEqual(SNAPSHOT)
})

test.each<[string, unknown]>([
  ['a number', 7],
  ['null', null],
  ['a list', [FINGERPRINT]],
  ['empty text', ''],
  ['text that is not a fingerprint', 'not a fingerprint'],
  ['a fingerprint too long', '1a2b3c4d5'],
])('a credentials fingerprint saved as %s is left out, and the rest is kept', (_name, fingerprint) => {
  expect(snapshotOf({ ...SNAPSHOT, credentialsFingerprint: fingerprint })).toStrictEqual(SNAPSHOT)
})

// There is no extra flow listener any more: a snapshot saved with its answer, of any kind, comes back
// without it, and keeps the rest.
test.each<[string, unknown]>([
  ['on', true],
  ['off', false],
  ['text', 'yes'],
  ['null', null],
])('a snapshot saved with the extra flow listener %s loads without it', (_name, answer) => {
  const loaded = snapshotOf({ ...WITH_FINGERPRINT, extraFlowListener: answer })

  expect(loaded).not.toHaveProperty('extraFlowListener')
  expect(loaded).toStrictEqual(WITH_FINGERPRINT)
})

// The expected volumes are kept in a snapshot the same way, as typed. One saved before they were kept
// has neither, and is not given one.
const WITH_VOLUMES = { ...SNAPSHOT, flowRate: '12,000', syslogRate: '3,000' }

test('keeps the expected volumes of a snapshot as typed', () => {
  expect(snapshotOf(WITH_VOLUMES)).toStrictEqual(WITH_VOLUMES)
  expect(snapshotOf({ ...WITH_VOLUMES, flowRate: ' 12000 ', syslogRate: 'lots' })).toStrictEqual({
    ...SNAPSHOT, flowRate: ' 12000 ', syslogRate: 'lots',
  })
  // Each is kept on its own, and beside the other two answers a snapshot may hold.
  expect(snapshotOf({ ...SNAPSHOT, flowRate: '5' })).toStrictEqual({ ...SNAPSHOT, flowRate: '5' })
  expect(snapshotOf({ ...WITH_FINGERPRINT, ...WITH_VOLUMES })).toStrictEqual({
    ...WITH_FINGERPRINT, ...WITH_VOLUMES,
  })
})

test.each<[string, unknown]>([
  ['a number', 12000],
  ['null', null],
  ['a list', ['12,000']],
  ['an object', {}],
])('an expected volume saved as %s is left out, and the rest is kept', (_name, volume) => {
  expect(snapshotOf({ ...WITH_VOLUMES, flowRate: volume })).toStrictEqual({
    ...SNAPSHOT, syslogRate: '3,000',
  })
  expect(snapshotOf({ ...WITH_VOLUMES, syslogRate: volume })).toStrictEqual({
    ...SNAPSHOT, flowRate: '12,000',
  })
})

test.each<[string, unknown]>([
  ['a status that is not one of the three', 'paused'],
  ['a status as a number', 1],
  ['no status', undefined],
  ['idle, which has no snapshot', 'idle'],
])('loads a discovery with %s as idle, without its snapshot', (_name, status) => {
  expect(discoveryOf({ status, ticks: 12, snapshot: SNAPSHOT })).toEqual(initialState().discovery)
})

test.each<[string, string]>([
  ['a negative number', '-1'],
  ['negative zero', '-0'], // JSON.parse keeps the sign, and -0 is not below 0
  ['a fraction', '2.5'],
  ['text', '"7"'],
  ['null', 'null'],
  ['infinity', '1e999'], // JSON.parse turns this into Infinity
  ['too big to count on', '1e300'],
])('loads the ticks of a running discovery saved as %s as 0', (_name, ticks) => {
  const saved = `{"discovery":{"status":"running","ticks":${ticks},"snapshot":${JSON.stringify(SNAPSHOT)}}}`
  const { discovery } = loadSaved(saved)

  expect(discovery).toEqual({ status: 'running', ticks: 0, snapshot: SNAPSHOT, extraScan: null })
  expect(Object.is(discovery.ticks, 0)).toBe(true) // 0 itself and not -0, which prints as "-0"
})

// How many ticks a discovery takes follows from its snapshot (60 for SNAPSHOT, 20 for a single /16),
// and a discovery is never further along than that: a running one that has made them all is done,
// and a done one is at its last tick.
const ONE_SLASH_16 = { ...SNAPSHOT, targetsText: '10.64.0.0/16', neverScanText: '' }

test.each<[string, number, number]>([
  ['the last tick of the sample', 60, 60],
  ['more ticks than the sample takes', 500, 60],
  ['the last tick of a single /16', 20, 20],
  ['more ticks than a single /16 takes', 21, 20],
])('a running discovery saved at %s is done', (_name, ticks, total) => {
  const snapshot = total === 20 ? ONE_SLASH_16 : SNAPSHOT

  expect(discoveryOf({ status: 'running', ticks, snapshot })).toEqual({
    status: 'done', ticks: total, snapshot, extraScan: null,
  })
})

test.each<[number, number]>([[0, 60], [12, 60], [59, 60], [61, 60], [5000, 60]])(
  'a done discovery saved at tick %i is at its last tick, %i',
  (ticks, total) => {
    expect(discoveryOf({ status: 'done', ticks, snapshot: SNAPSHOT })).toEqual({
      status: 'done', ticks: total, snapshot: SNAPSHOT, extraScan: null,
    })
  },
)

test('a running discovery one tick short of its total stays running', () => {
  expect(discoveryOf({ status: 'running', ticks: 59, snapshot: SNAPSHOT }).status).toBe('running')
  expect(discoveryOf({ status: 'running', ticks: 19, snapshot: ONE_SLASH_16 }).status).toBe('running')
})

// The scan of the ranges added after go live (extraScan) is repaired on its own as well. It belongs to
// a discovery that is done, because only a live demo adds ranges. A save from before there was one has
// none. Its ranges are kept one by one, as lines that read as one range or address each, and its ticks
// stop at the 6 a scan takes.
const EXTRA = { ranges: ['10.20.0.0/16'], ticks: 3 }
const doneWith = (extraScan: unknown) =>
  discoveryOf({ status: 'done', ticks: 60, snapshot: SNAPSHOT, extraScan })

test('keeps the scan of added ranges across a reload, whatever its progress', () => {
  expect(doneWith(EXTRA)).toEqual({ status: 'done', ticks: 60, snapshot: SNAPSHOT, extraScan: EXTRA })
  const finished = { ranges: ['10.20.0.0/16', '10.30.5.7'], ticks: 6 }
  expect(doneWith(finished).extraScan).toEqual(finished)
  expect(doneWith({ ...EXTRA, ticks: 0 }).extraScan).toEqual({ ...EXTRA, ticks: 0 })
})

test('a save made before scans of added ranges loads with none', () => {
  expect(discoveryOf({ status: 'done', ticks: 60, snapshot: SNAPSHOT }).extraScan).toBeNull()
  expect(discoveryOf({ status: 'running', ticks: 12, snapshot: SNAPSHOT }).extraScan).toBeNull()
})

test.each<[string, unknown]>([
  ['text', 'x'],
  ['a number', 5],
  ['null', null],
  ['a list', []],
  ['an object with no ranges', { ticks: 2 }],
  ['ranges as text', { ranges: '10.20.0.0/16', ticks: 2 }],
  ['no ranges', { ranges: [], ticks: 2 }],
  ['ranges none of which can be read', { ranges: ['banana', 7, null, '10.20.0.0/99'], ticks: 2 }],
])('a scan of added ranges saved as %s loads as none', (_name, extraScan) => {
  expect(doneWith(extraScan).extraScan).toBeNull()
})

test('repairs the ranges of a scan one at a time', () => {
  const ranges = [
    '10.20.0.0/16', 'banana', 7, ' 10.30.0.0-10.30.0.9 ', '10.20.0.0/16', '10.1.0.0/16\n10.2.0.0/16',
  ]

  expect(doneWith({ ranges, ticks: 2 }).extraScan).toEqual({
    ranges: ['10.20.0.0/16', '10.30.0.0-10.30.0.9'], ticks: 2,
  })
})

test.each<[string, unknown, number]>([
  ['missing', undefined, 0],
  ['text', '3', 0],
  ['negative', -1, 0],
  ['a fraction', 2.5, 0],
  ['past the last tick', 7, 6],
  ['far past the last tick', 5000, 6],
])('the ticks of a scan of added ranges saved as %s are repaired', (_name, ticks, loaded) => {
  expect(doneWith({ ranges: EXTRA.ranges, ticks }).extraScan).toEqual({
    ranges: EXTRA.ranges, ticks: loaded,
  })
})

test('a discovery that is not done has no scan of added ranges', () => {
  const running = { status: 'running', ticks: 12, snapshot: SNAPSHOT, extraScan: EXTRA }

  expect(discoveryOf(running)).toEqual({ ...running, extraScan: null })
})

// The pipeline of unrecognized devices: where each model with no profile is. Each model is repaired
// on its own, field by field, so one that is damaged costs the others nothing.
const draftsOf = (drafts: unknown) => loadSaved(JSON.stringify({ drafts })).drafts
const LTE_ID = 'northlink-lte-200'

test('accepts the draft stages waiting, walk, draft and monitoring', () => {
  expect(DRAFT_STAGES).toEqual(['waiting', 'walk', 'draft', 'monitoring'])
})

test('loads every model as waiting for a saved demo that has no drafts', () => {
  expect(loadSaved('{"status":"setup"}').drafts).toEqual(initialState().drafts)
})

test.each(['[]', '{}', '"x"', '5', 'true', 'null'])('loads the drafts saved as %s as all waiting', (value) => {
  const state = loadSaved(`{"status":"setup","drafts":${value}}`)

  expect(state.status).toBe('setup')
  expect(state.drafts).toEqual(initialState().drafts)
})

test.each<[DraftStage, number]>([
  ['waiting', 0], ['walk', 0], ['walk', 3], ['draft', 0], ['draft', 3], ['monitoring', 0],
])('keeps a model saved at the %s stage with %i ticks in it', (stage, ticksInStage) => {
  const saved = { stage, ticksInStage, merged: true }

  expect(draftsOf({ [LTE_ID]: saved })[LTE_ID]).toEqual(saved)
})

test.each<[DraftStage, number, number]>([
  ['walk', 4, 3], ['walk', 99, 3], ['draft', 4, 3], // a stage is on its last tick at most
  ['waiting', 5, 0], ['monitoring', 5, 0], // and these two do not count ticks
])('a model saved at the %s stage with %i ticks in it has %i', (stage, ticksInStage, expected) => {
  expect(draftsOf({ [LTE_ID]: { stage, ticksInStage, merged: false } })[LTE_ID].ticksInStage).toBe(expected)
})

// The ticks are JSON text, because JSON.stringify would save -0 as 0 and infinity as null, and
// neither would reach the normalizer.
test.each<[string, string]>([
  ['a negative number', '-1'],
  ['negative zero', '-0'], // JSON.parse keeps the sign, and -0 is not below 0
  ['a fraction', '1.5'],
  ['text', '"2"'],
  ['null', 'null'],
  ['infinity', '1e999'], // JSON.parse turns this into Infinity
  ['too big to count on', '1e300'],
])('a model saved with ticks in its stage as %s has 0, and keeps its stage', (_name, ticks) => {
  const saved = `{"drafts":{"${LTE_ID}":{"stage":"walk","ticksInStage":${ticks},"merged":false}}}`
  const progress = loadSaved(saved).drafts[LTE_ID]

  expect(progress).toEqual({ stage: 'walk', ticksInStage: 0, merged: false })
  expect(Object.is(progress.ticksInStage, 0)).toBe(true) // 0 itself and not -0, which prints as "-0"
})

test.each<[string, unknown]>([
  ['an unknown stage', { stage: 'building', ticksInStage: 1, merged: false }],
  ['a stage of the wrong kind', { stage: 3, ticksInStage: 1, merged: false }],
  ['text', 'walk'],
  ['null', null],
  ['a list', []],
])('a model saved with %s is waiting, and the other two models are kept', (_name, damaged) => {
  const drafts = draftsOf({
    'ruckus-icx-8200-48pf': damaged,
    [LTE_ID]: { stage: 'draft', ticksInStage: 2, merged: false },
    'voltrix-pdu-24': { stage: 'monitoring', ticksInStage: 0, merged: true },
  })

  expect(drafts['ruckus-icx-8200-48pf']).toEqual({ stage: 'waiting', ticksInStage: 0, merged: false })
  expect(drafts[LTE_ID]).toEqual({ stage: 'draft', ticksInStage: 2, merged: false })
  expect(drafts['voltrix-pdu-24']).toEqual({ stage: 'monitoring', ticksInStage: 0, merged: true })
})

test.each<[string, unknown]>([['text', 'yes'], ['a number', 1], ['null', null]])(
  'a model saved with merged as %s has merged false, and keeps its stage',
  (_name, merged) => {
    expect(draftsOf({ [LTE_ID]: { stage: 'monitoring', ticksInStage: 0, merged } })[LTE_ID]).toEqual({
      stage: 'monitoring', ticksInStage: 0, merged: false,
    })
  },
)

// A merge records, in changedAtMerge, that the customer had changed the draft by then, which keeps it
// their Local profile. A save made before it was recorded has none, and loads as a draft that was not
// changed at its merge, with the shape it always had.
test('keeps the record of a draft changed at its merge, and loads an older save without one', () => {
  const plain = { stage: 'monitoring', ticksInStage: 0, merged: true }
  const changed = { ...plain, changedAtMerge: true }

  expect(draftsOf({ [LTE_ID]: changed })[LTE_ID]).toEqual(changed)
  expect(draftsOf({ [LTE_ID]: plain })[LTE_ID]).toEqual(plain)
  expect('changedAtMerge' in draftsOf({ [LTE_ID]: plain })[LTE_ID]).toBe(false)
  // False is the same as none, so a draft that was not changed is saved the way it always was.
  expect('changedAtMerge' in draftsOf({ [LTE_ID]: { ...plain, changedAtMerge: false } })[LTE_ID]).toBe(false)
})

test.each<[string, unknown]>([['text', 'yes'], ['a number', 1], ['null', null]])(
  'a model saved with changedAtMerge as %s loads as not changed at its merge',
  (_name, changedAtMerge) => {
    const saved = { stage: 'monitoring', ticksInStage: 0, merged: true, changedAtMerge }

    expect(draftsOf({ [LTE_ID]: saved })[LTE_ID]).toEqual({ stage: 'monitoring', ticksInStage: 0, merged: true })
  },
)

test('a record of a change at the merge means nothing for a draft whose pull request has not merged', () => {
  for (const progress of [
    { stage: 'monitoring', ticksInStage: 0, merged: false },
    { stage: 'draft', ticksInStage: 1, merged: true }, // a merged flag at an earlier stage is no merge
  ]) {
    expect(draftsOf({ [LTE_ID]: { ...progress, changedAtMerge: true } })[LTE_ID]).toEqual(progress)
  }
})

test('keeps only the models and the fields that are known', () => {
  const drafts = draftsOf({
    [LTE_ID]: { stage: 'walk', ticksInStage: 1, merged: false, pr: 999 },
    'made-up-model': { stage: 'monitoring', ticksInStage: 0, merged: true },
  })

  expect(Object.keys(drafts).sort()).toEqual(Object.keys(initialState().drafts).sort())
  expect(drafts[LTE_ID]).toEqual({ stage: 'walk', ticksInStage: 1, merged: false })
})

// A demo saved before the Linkwave AX3000 model was added has three models in its drafts. The fourth
// loads as waiting, as every model does before discovery finds a device of it, and the three are kept.
test('a save made with three draft models loads the Linkwave as waiting and keeps the three', () => {
  const saved = {
    'ruckus-icx-8200-48pf': { stage: 'monitoring', ticksInStage: 0, merged: true },
    [LTE_ID]: { stage: 'draft', ticksInStage: 2, merged: false },
    'voltrix-pdu-24': { stage: 'monitoring', ticksInStage: 0, merged: false },
  }
  const drafts = draftsOf(saved)

  expect(drafts).toEqual({ ...saved, 'linkwave-ax3000': { stage: 'waiting', ticksInStage: 0, merged: false } })
  expect(Object.keys(drafts).sort()).toEqual(
    ['linkwave-ax3000', 'northlink-lte-200', 'ruckus-icx-8200-48pf', 'voltrix-pdu-24'],
  )
})

test('the Linkwave is repaired on its own like the other models', () => {
  const stage = (value: unknown) => draftsOf({ 'linkwave-ax3000': value })['linkwave-ax3000']

  expect(stage({ stage: 'walk', ticksInStage: 2, merged: false })).toEqual({ stage: 'walk', ticksInStage: 2, merged: false })
  expect(stage({ stage: 'building', ticksInStage: 2, merged: false })).toEqual({
    stage: 'waiting', ticksInStage: 0, merged: false,
  })
  expect(stage('walk')).toEqual({ stage: 'waiting', ticksInStage: 0, merged: false })
})

// What the customer chose about the devices found: the rules, the devices excluded one by one and the
// exceptions to the rules, and the flow interfaces dropped. A device has no choices of its own about
// how it is monitored, so a save from before that, with a choice for each device (`settings`) and a
// "Do this later" (`deferred`), loads without them.
const reviewOf = (review: unknown) => loadSaved(JSON.stringify({ review })).review
const EMPTY_REVIEW: ReviewState = {
  rules: [], nextRuleSeq: 1, excluded: [], included: [], droppedInterfaces: [], pingOnly: [],
}

test('a save from before step 4 loads with an empty review', () => {
  const state = loadSaved(JSON.stringify({
    status: 'setup',
    currentStep: 'review',
    monitor: FILLED_MONITOR,
    discovery: { status: 'done', ticks: 60, snapshot: SNAPSHOT },
    drafts: DRAFTS_MONITORING,
  }))

  expect(state.review).toEqual(EMPTY_REVIEW)
  expect(state).toMatchObject({ currentStep: 'review', discovery: { status: 'done', ticks: 60 } })
})

test('repairs a hand-edited review', () => {
  const state = loadSaved(
    '{"review":{"rules":[{"id":"rule-1","kind":"mac","value":"x"},' +
      '{"id":"rule-2","kind":"hostname","value":"kiosk"}],"excluded":["dev-2","x"],' +
      '"included":"dev-3","droppedInterfaces":["dev-1:2","dev-1:9"]}}',
  )

  expect(state.review).toEqual({
    rules: [{ id: 'rule-2', kind: 'hostname', value: 'kiosk' }],
    nextRuleSeq: 3,
    excluded: ['dev-2'],
    included: [],
    droppedInterfaces: ['dev-1:2'],
    pingOnly: [],
  })
})

test('keeps a valid review as it is', () => {
  const chosen: ReviewState = {
    rules: [
      { id: 'rule-1', kind: 'mac-vendor', value: 'Axis Communications' },
      { id: 'rule-2', kind: 'mac-vendor', value: 'Polycom' },
      { id: 'rule-4', kind: 'hostname', value: '_Printer' },
    ],
    nextRuleSeq: 5,
    excluded: ['dev-10', 'dev-2', 'dev-9871'],
    included: ['dev-1', 'dev-9999'],
    droppedInterfaces: ['dev-1:6', 'dev-2921:6', 'dev-641:2', 'dev-641:6'],
    pingOnly: ['dev-9', 'dev-10229'],
  }

  expect(reviewOf(chosen)).toEqual(chosen)
})

test.each(['[]', '{}', '"x"', '5', 'true', 'null'])('loads the default review saved as %s', (value) => {
  const state = loadSaved(`{"status":"setup","review":${value}}`)

  expect(state.status).toBe('setup')
  expect(state.review).toEqual(initialState().review)
})

// The choices a device used to have are not part of the review any more, whatever shape they were
// saved in, and the rest of the review is kept.
test.each(['{}', '[]', '"x"', '5', 'true', 'null', '{"dev-3":{"mode":"ping","pollingSeconds":null}}'])(
  'a review saved with settings as %s and "Do this later" loads without them',
  (settings) => {
    const state = loadSaved(`{"review":{"settings":${settings},"deferred":true,"nextRuleSeq":4}}`)

    expect(state.review).toEqual({ ...EMPTY_REVIEW, nextRuleSeq: 4 })
    expect(state.review).not.toHaveProperty('settings')
    expect(state.review).not.toHaveProperty('deferred')
  },
)

// The exclusion rules are repaired one rule at a time: a rule needs a known kind, a string id and a
// value that is whole for its kind, and a rule without them is left out while the others are kept.
const rulesOf = (rules: unknown) => reviewOf({ rules }).rules
const VENDOR_RULE: ExclusionRule = { id: 'rule-1', kind: 'mac-vendor', value: 'Axis Communications' }
const KIOSK_RULE: ExclusionRule = { id: 'rule-3', kind: 'hostname', value: 'kiosk' }

test('repairs saved rules', () => {
  const state = loadSaved(JSON.stringify({
    review: {
      rules: [
        { id: 'rule-1', kind: 'mac-vendor', value: 'Axis Communications' },
        { id: 'rule-2', kind: 'mac', value: 'Polycom' }, // not a kind of rule
        { id: 'rule-3', kind: 'hostname', value: '   ' }, // nothing to look for
        { id: 'rule-4', kind: 'range', value: '10.64.0.0/24' }, // a kind that earlier saves had and the app no longer does
        { id: 'rule-1', kind: 'mac-vendor', value: 'Polycom' }, // an id that is taken
        { id: 'rule-7', kind: 'hostname', value: 'kiosk' },
      ],
      nextRuleSeq: 1,
    },
  }))

  expect(state.review.rules).toEqual([
    { id: 'rule-1', kind: 'mac-vendor', value: 'Axis Communications' },
    { id: 'rule-7', kind: 'hostname', value: 'kiosk' },
  ])
  expect(state.review.nextRuleSeq).toBe(8) // past rule-7, so the next rule's id is free
})

test.each<[string, unknown]>([
  ['an unknown kind', { id: 'rule-1', kind: 'mac', value: 'Polycom' }],
  ['no kind', { id: 'rule-1', value: 'kiosk' }],
  ['a kind of the wrong type', { id: 'rule-1', kind: 3, value: 'kiosk' }],
  ['no id', { kind: 'hostname', value: 'kiosk' }],
  ['an id that is a number', { id: 1, kind: 'hostname', value: 'kiosk' }],
  ['no value', { id: 'rule-1', kind: 'hostname' }],
  ['a value that is a number', { id: 'rule-1', kind: 'hostname', value: 5 }],
  ['a blank hostname', { id: 'rule-1', kind: 'hostname', value: ' ' }],
  ['no vendor', { id: 'rule-1', kind: 'mac-vendor', value: '' }],
  ['a range rule, which earlier saves had and the app no longer does', { id: 'rule-1', kind: 'range', value: '10.64.60.0/24' }],
  ['a range rule with a single IP address', { id: 'rule-1', kind: 'range', value: '10.10.24.164' }],
  ['text', 'x'],
  ['a number', 1],
  ['null', null],
  ['a list', []],
])('a rule saved with %s is left out, and the others are kept', (_name, damaged) => {
  expect(rulesOf([damaged, KIOSK_RULE])).toEqual([KIOSK_RULE])
  expect(rulesOf([KIOSK_RULE, damaged])).toEqual([KIOSK_RULE])
})

test('trims a value that has spaces around it', () => {
  expect(rulesOf([{ ...VENDOR_RULE, value: ' Axis Communications ' }])).toEqual([VENDOR_RULE])
  expect(rulesOf([{ ...KIOSK_RULE, value: '  kiosk\t' }])).toEqual([KIOSK_RULE])
})

test('drops a rule with an id or a kind and value that an earlier rule has', () => {
  expect(rulesOf([
    VENDOR_RULE,
    { id: 'rule-1', kind: 'mac-vendor', value: 'Polycom' }, // the id again
    { id: 'rule-5', kind: 'mac-vendor', value: ' axis communications ' }, // the same vendor, with spaces and in another case
    { id: 'rule-6', kind: 'hostname', value: 'Kiosk' },
    { id: 'rule-7', kind: 'hostname', value: 'KIOSK' }, // the same hostname, in another case
    { id: 'rule-8', kind: 'mac-vendor', value: 'kiosk' }, // the same text, for another kind
  ])).toEqual([
    VENDOR_RULE,
    { id: 'rule-6', kind: 'hostname', value: 'Kiosk' },
    { id: 'rule-8', kind: 'mac-vendor', value: 'kiosk' },
  ])
})

// A save from before step 2 lost "Exclude IP ranges" still holds `range` rules and a cluster's
// `excludeText`. Neither loads: the range rule is left out and the other rules and the rule counter are
// kept, and the cluster loads with its other lists as they were.
test('a save that still holds a range rule and a cluster\'s exclude text loads without them', () => {
  const kept = {
    id: 'west', name: 'West', seq: 1, targetsText: '10.30.0.0/24', neverScanText: '10.30.0.0/28',
    credentials: 'setup', ownCredentials: [], nextCredentialSeq: 1,
    flow: false, flowRate: '', syslog: false, syslogRate: '',
  }
  const cluster = { ...kept, excludeText: '10.30.0.128/25' }
  const state = loadSaved(JSON.stringify({
    monitor: { ...initialState().monitor, clusters: [cluster], nextClusterSeq: 2 },
    review: {
      rules: [
        { id: 'rule-1', kind: 'range', value: '10.10.30.0/24' },
        { id: 'rule-2', kind: 'hostname', value: 'printer' },
        { id: 'rule-3', kind: 'mac-vendor', value: 'Axis Communications' },
        { id: 'rule-4', kind: 'range', value: '10.64.60.0/24' },
      ],
      nextRuleSeq: 5,
    },
  }))

  expect(state.review.rules).toEqual([
    { id: 'rule-2', kind: 'hostname', value: 'printer' },
    { id: 'rule-3', kind: 'mac-vendor', value: 'Axis Communications' },
  ])
  expect(state.review.nextRuleSeq).toBe(5) // the counter stays past the ids the range rules had
  expect(state.monitor.clusters).toEqual([kept])
  expect(state.monitor.clusters[0]).not.toHaveProperty('excludeText')
  expect(state.monitor.nextClusterSeq).toBe(2)
})

test.each(['{}', '"x"', '5', 'true', 'null'])('loads no rules saved as %s, and keeps the rest', (v) => {
  const excluded = '["dev-3"]'

  expect(loadSaved(`{"review":{"excluded":${excluded},"rules":${v}}}`).review).toEqual({
    ...EMPTY_REVIEW, excluded: ['dev-3'],
  })
})

test.each<[saved: string, loads: number, nextRuleSeq: unknown]>([
  ['missing', 4, undefined],
  ['text', 4, '9'],
  ['null', 4, null],
  ['0', 4, 0],
  ['negative', 4, -2],
  ['a fraction', 4, 2.5],
  ['too large to count on', 4, 1e300],
  ['below what the rules need', 4, 2],
  ['past what the rules need', 9, 9],
])('a rule counter saved as %s loads as %i beside rule-3', (_saved, loads, nextRuleSeq) => {
  expect(reviewOf({ rules: [KIOSK_RULE], nextRuleSeq }).nextRuleSeq).toBe(loads)
})

test.each<[string, unknown]>([
  ['text', '9'], ['null', null], ['0', 0], ['negative', -2], ['a fraction', 2.5],
  ['too large to count on', 1e300],
])('with no rules, a rule counter saved as %s loads as 1', (_saved, nextRuleSeq) => {
  expect(reviewOf({ nextRuleSeq }).nextRuleSeq).toBe(1)
})

test('the rule counter starts at 1 and ignores ids that are not rule-<number>', () => {
  expect(reviewOf({}).nextRuleSeq).toBe(1)
  expect(reviewOf({ nextRuleSeq: 6 }).nextRuleSeq).toBe(6) // no rules, and the counter is kept
  const odd = ['custom', 'Rule-40', 'rule-5x', 'rule-', 'rule-12345678901234567890']
  const rules = odd.map((id, i) => ({ id, kind: 'hostname', value: `host${i}` }))
  expect(reviewOf({ rules }).nextRuleSeq).toBe(1)
  expect(reviewOf({ rules: [{ ...KIOSK_RULE, id: 'rule-007' }] }).nextRuleSeq).toBe(8)
})

test('keeps the rules that are added on the screen as they are', () => {
  let s = initialState()
  s = addExclusionRule(s, 'mac-vendor', ' Axis Communications ')
  s = addExclusionRule(s, 'mac-vendor', 'Hewlett Packard')
  s = addExclusionRule(s, 'hostname', '  _Printer ')
  s = removeExclusionRule(s, 'rule-2')
  s = addExclusionRule(s, 'mac-vendor', 'Polycom')

  expect(s.review.rules.map(({ id }) => id)).toEqual(['rule-1', 'rule-3', 'rule-4'])
  expect(loadSaved(JSON.stringify(s)).review).toEqual(s.review)
})

// The flow interfaces the customer dropped are kept as their ids, `dev-<n>:<1 to 6>`, once each and
// in text order. An id of any other shape is left out, and the rest of the list is kept.
const droppedOf = (droppedInterfaces: unknown) => reviewOf({ droppedInterfaces }).droppedInterfaces

test('repairs dropped interfaces', () => {
  expect(droppedOf([5, 'dev-1:2', 'dev-1:2', 'dev-1:9', 'x'])).toEqual(['dev-1:2'])
})

test('keeps dropped interfaces once each, sorted', () => {
  const saved = ['dev-641:6', 'dev-1:6', 'dev-2921:6', 'dev-1:6', 'dev-641:2', 'dev-1:1']

  expect(droppedOf(saved)).toEqual(['dev-1:1', 'dev-1:6', 'dev-2921:6', 'dev-641:2', 'dev-641:6'])
})

test.each([
  'dev-1:0', 'dev-1:7', 'dev-1:01', 'dev-1:-1', 'dev-0:1', 'dev-01:1', 'dev-1', 'dev-1:', ':1',
  'dev-1:1:1', 'Dev-1:1', ' dev-1:1', 'dev-1:1 ', '', '__proto__',
])('a dropped interface saved as "%s" is not kept, and the others are', (id) => {
  expect(droppedOf([id, 'dev-2:3', id])).toEqual(['dev-2:3'])
})

test.each<[string, unknown]>([
  ['a number', 5], ['null', null], ['true', true], ['a list', ['dev-1:1']],
  ['an object', { id: 'dev-1:1' }],
])('a dropped interface saved as %s is not kept, and the others are', (_name, damaged) => {
  expect(droppedOf([damaged, 'dev-3:4'])).toEqual(['dev-3:4'])
})

test.each(['{}', '"x"', '5', 'true', 'null'])('loads no dropped interfaces saved as %s', (v) => {
  const saved = `{"review":{"droppedInterfaces":${v},"nextRuleSeq":4}}`

  expect(loadSaved(saved).review).toEqual({ ...EMPTY_REVIEW, nextRuleSeq: 4 })
})

test('a review saved before the dropped interfaces were kept loads with none', () => {
  expect(reviewOf({ rules: [KIOSK_RULE], nextRuleSeq: 4, excluded: ['dev-9'] })).toEqual({
    rules: [KIOSK_RULE],
    nextRuleSeq: 4,
    excluded: ['dev-9'],
    included: [],
    droppedInterfaces: [],
    pingOnly: [],
  })
  expect(initialState().review.droppedInterfaces).toEqual([])
})

test('repairs dropped interfaces without touching the rules and exclusions beside them', () => {
  const review = {
    rules: [KIOSK_RULE],
    nextRuleSeq: 4,
    excluded: ['dev-9'],
    included: ['dev-8'],
    droppedInterfaces: ['dev-2:1', 5, 'dev-1:9', 'dev-1:3', 'dev-2:1'],
  }

  expect(reviewOf(review)).toEqual({
    ...review, droppedInterfaces: ['dev-1:3', 'dev-2:1'], pingOnly: [],
  })
})

test('keeps the dropped interfaces that are chosen on the screen as they are', () => {
  let s = initialState()
  s = setInterfaceKept(s, 'dev-641:6', false)
  s = setDeviceKept(s, 'dev-5', false)
  s = setInterfaceKept(s, 'dev-1:2', false)
  s = setInterfaceKept(s, 'dev-5:3', true)

  expect(s.review.droppedInterfaces).toEqual([
    'dev-1:2', 'dev-5:1', 'dev-5:2', 'dev-5:4', 'dev-5:5', 'dev-5:6', 'dev-641:6',
  ])
  expect(loadSaved(JSON.stringify(s)).review).toEqual(s.review)
})

test('keeps the dropped interfaces of all 37 flow senders as they are', () => {
  const flowSenders = buildSenders().filter(({ kind }) => kind === 'flow')
  const ids = flowSenders.flatMap(({ deviceId }) => (deviceId === null ? [] : [deviceId]))
  const s = ids.reduce((next, id) => setDeviceKept(next, id, false), initialState())

  expect(ids).toHaveLength(37)
  expect(s.review.droppedInterfaces).toHaveLength(37 * 6)
  expect(loadSaved(JSON.stringify(s)).review).toEqual(s.review)
})

// A demo in setup with the agent connected, the presenter's sample in step 2 and discovery run to
// the end, so the 10,156 devices outside the Never scan list are found. The region is picked first, as a machine cannot join
// before it is, and a save with machines and none loads as US.
const discovered = (): NetworkAgentState =>
  skipDiscovery(startDiscovery(filledSample(
    connectAgentNow(setInstallRegion(startSetup(initialState()), 'US')),
  )))

// All of the review at the size of the sample. The reducers each take every id at once, so the state
// is built in a few calls and not in 10,156, and it is read back from its saved text as a reload does.
test('keeps the devices excluded and the rules through a reload at full scale', () => {
  const found = discovered()
  const ids = foundDevices(found).map(({ id }) => id)
  expect(ids).toHaveLength(10156) // the lab's 64 of the 10,214 are on the Never scan list, so never found

  let s = excludeDevices(found, ids.filter((_id, i) => i % 10 === 9)) // every tenth device
  s = excludeDevices(s, ids.slice(0, 100)) // and the first 100
  s = addExclusionRule(s, 'hostname', 'kiosk')
  s = addExclusionRule(s, 'mac-vendor', 'Polycom')
  s = addExclusionRule(s, 'hostname', '_Printer')
  for (const device of flowDevices(s)) s = setInterfaceKept(s, device.interfaces[5].id, false)

  // The state is the size it should be: the tenth devices and the first 100 overlap in 10 of them.
  expect(s.review.excluded).toHaveLength(1015 + 100 - 10)
  // The sample's two rules, hostname and MAC vendor, and the three added here.
  expect(s.review.rules.map(({ kind }) => kind)).toEqual([
    'hostname', 'mac-vendor', 'hostname', 'mac-vendor', 'hostname',
  ])
  expect(s.review.droppedInterfaces).toHaveLength(37)

  updateState(() => s)
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  // Loading an empty store first makes the next load read the string, as the credentials test does.
  resetNetworkAgent()
  getState()
  const reloaded = loadSaved(raw)

  expect(reloaded).not.toBe(s)
  expect(reloaded).toEqual(s)
})

// Step 4's exclusions: devices the customer excluded, and exceptions to the rules. A reload with
// devices excluded by the customer and an exception keeps both, and what they do to the counts.
test('keeps the devices excluded by the customer, and the exceptions, through a reload', () => {
  const found = discovered()
  const [printer] = foundDevices(found).filter((d) => ruleMatches(found.review.rules[0], d))
  let s = excludeDevices(found, ['dev-30', 'dev-4', 'dev-100'])
  s = includeDevice(s, printer.id)
  expect(s.review).toMatchObject({
    excluded: ['dev-100', 'dev-30', 'dev-4'], included: [printer.id],
  })

  updateState(() => s)
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  resetNetworkAgent()
  getState()
  const reloaded = loadSaved(raw)

  expect(reloaded).not.toBe(s)
  expect(reloaded.review).toEqual(s.review)
  expect(excludeCounts(reloaded)).toEqual({ found: 10156, monitored: 9868, excluded: 288 })
  expect(exclusionOf(reloaded, printer)).toEqual({ kind: 'monitored' })
  expect(exclusionOf(reloaded, foundDevices(reloaded)[29])).toEqual({ kind: 'you' }) // dev-30
})

// The Customized profiles: what the customer saved from the profile editor, keyed by profile id. A
// selection is the editor's save payload, and the two counts are worked out when it is saved.
const profilesOf = (profiles: unknown) => loadSaved(JSON.stringify({ profiles })).profiles
const GOOD_SELECTION: SavedSelection = {
  version: 1,
  device: 'RUCKUS ICX 7150-48P',
  sys_object_id: '',
  selected_oids: [{
    oid: '1.3.6.1.2.1.31.1.1.1.3', name: 'ifInBroadcastPkts', role: 'metric', selected: true,
    tag: 'in_bcast', poll_time_sec: 120,
  }],
  extends: ['_general/system-mib.yml', '_general/if-mib.yml'],
  static_tags: [{ tag: 'site', value: 'dal' }],
}
const GOOD_PROFILE: CustomizedProfile = { selection: GOOD_SELECTION, metrics: 111, customMetrics: 1 }
const withSelection = (more: object) => ({ ...GOOD_PROFILE, selection: { ...GOOD_SELECTION, ...more } })

test('a save from before this phase loads with no customized profiles', () => {
  const state = loadSaved(JSON.stringify({
    status: 'setup',
    currentStep: 'review',
    monitor: FILLED_MONITOR,
    discovery: { status: 'done', ticks: 60, snapshot: SNAPSHOT },
    drafts: DRAFTS_MONITORING,
  }))

  expect(state.profiles).toEqual({ customized: {} })
  expect(state).toMatchObject({ currentStep: 'review', drafts: DRAFTS_MONITORING })
})

test('repairs saved profiles', () => {
  const { customized } = profilesOf({
    customized: {
      'ruckus-icx': GOOD_PROFILE,
      'northlink-lte-200': withSelection({ version: 2 }),
      'voltrix-pdu-24': withSelection({ selected_oids: 'x' }),
      'ruckus-icx-8200-48pf': { ...GOOD_PROFILE, metrics: -1 },
    },
  })

  expect(customized).toEqual({ 'ruckus-icx': GOOD_PROFILE })
})

const BAD_PROFILES: Array<[string, unknown]> = [
  ['no selection', { metrics: 111, customMetrics: 1 }],
  ['a selection that is not an object', { ...GOOD_PROFILE, selection: 'x' }],
  ['a selection of version 2', withSelection({ version: 2 })],
  ['a version written as text', withSelection({ version: '1' })],
  ['a device that is not text', withSelection({ device: 5 })],
  ['a sys_object_id that is not text', withSelection({ sys_object_id: null })],
  ['selected_oids written as text', withSelection({ selected_oids: 'x' })],
  ['extends that is an object', withSelection({ extends: {} })],
  ['static_tags that is a number', withSelection({ static_tags: 3 })],
  ['a count below 0', { ...GOOD_PROFILE, customMetrics: -1 }],
  ['a count with a fraction', { ...GOOD_PROFILE, metrics: 1.5 }],
  ['a count written as text', { ...GOOD_PROFILE, metrics: '111' }],
  ['a count that cannot be counted on', { ...GOOD_PROFILE, metrics: 2 ** 60 }],
  ['no count', { selection: GOOD_SELECTION, metrics: 111 }],
  ['no value at all', null],
]

test.each(BAD_PROFILES)('drops a saved profile with %s and keeps the one beside it', (_what, bad) => {
  const { customized } = profilesOf({ customized: { 'ruckus-icx': bad, 'northlink-lte-200': GOOD_PROFILE } })

  expect(customized).toEqual({ 'northlink-lte-200': GOOD_PROFILE })
})

test('keeps a saved profile only under the id of a profile', () => {
  const text = JSON.stringify(GOOD_PROFILE)
  // The first key is written as text, because an object literal would take "__proto__" for its parent.
  const state = loadSaved(
    `{"profiles":{"customized":{"__proto__":${text},"banana":${text},"cisco-asa":${text},` +
      `"constructor":${text},"ruckus-icx":${text}}}}`,
  )

  expect(Object.keys(state.profiles.customized)).toEqual(['cisco-asa', 'ruckus-icx'])
  expect(Object.getPrototypeOf(state.profiles.customized)).toBe(Object.prototype)
})

test.each(['[]', 'null', '"x"', '5', '{}', '{"customized":[]}', '{"customized":null}', '{"customized":"x"}'])(
  'loads no customized profiles for profiles saved as %s',
  (value) => {
    const state = loadSaved(`{"status":"setup","profiles":${value}}`)

    expect(state.status).toBe('setup')
    expect(state.profiles).toEqual({ customized: {} })
  },
)

test('keeps only the known fields of a saved profile, and only the entries of a list that fit it', () => {
  const [oid] = GOOD_SELECTION.selected_oids
  const { customized } = profilesOf({
    customized: {
      'ruckus-icx': {
        ...GOOD_PROFILE,
        note: 'x',
        selection: {
          ...GOOD_SELECTION,
          generated_at: '2026-10-31',
          selected_oids: [oid, 5, null, 'x', [], { ...oid, oid: '1.3.6.1.2.1.31.1.1.1.2' }],
          extends: ['_general/if-mib.yml', 5, null, {}],
          static_tags: [{ tag: 'site', value: 'dal', note: 'x' }, { tag: 'rack' }, 'x', { tag: 1, value: 'x' }, null],
        },
      },
    },
  })

  expect(customized['ruckus-icx']).toEqual({
    selection: {
      ...GOOD_SELECTION,
      selected_oids: [oid, { ...oid, oid: '1.3.6.1.2.1.31.1.1.1.2' }],
      extends: ['_general/if-mib.yml'],
      static_tags: [{ tag: 'site', value: 'dal' }],
    },
    metrics: 111,
    customMetrics: 1,
  })
})

test('loads a count saved as -0 as 0', () => {
  const text = JSON.stringify(GOOD_PROFILE).replace('"metrics":111', '"metrics":-0')
  const loaded = loadSaved(`{"profiles":{"customized":{"ruckus-icx":${text}}}}`).profiles.customized['ruckus-icx']

  expect(Object.is(loaded.metrics, 0)).toBe(true)
  expect(loaded.customMetrics).toBe(1)
})

test('keeps the profiles the customer saved through a reload', () => {
  const second: CustomizedProfile = { selection: { ...GOOD_SELECTION, extends: [] }, metrics: 24, customMetrics: 0 }
  updateState((s) => saveCustomizedProfile(saveCustomizedProfile(s, 'ruckus-icx', GOOD_PROFILE), 'northlink-lte-200', second))
  const saved = getState()
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  // Loading an empty store first makes the next load read the string, as the credentials test does.
  resetNetworkAgent()
  getState()
  const reloaded = loadSaved(raw)

  expect(reloaded).not.toBe(saved)
  expect(reloaded.profiles).toEqual({
    customized: { 'ruckus-icx': GOOD_PROFILE, 'northlink-lte-200': second },
  })
  expect(reloaded).toEqual(saved)
})

// The polling of the setup: the Ping and SNMP defaults and the overrides of single profiles. The repairs
// of each field are in normalizePolling.test.ts. Here the whole save is loaded.
const pollingOf = (polling: unknown) => loadSaved(JSON.stringify({ polling })).polling

test('repairs saved polling', () => {
  const saved = {
    defaults: { ping: { on: true, seconds: 45 }, snmp: { on: false, seconds: 120 } },
    overrides: { 'ruckus-icx': { snmp: 120 }, nope: { snmp: 30 }, 'cisco-asa': { snmp: 45 } },
    offlineAfter: 11,
  }

  expect(pollingOf(saved)).toEqual({
    defaults: { ping: { on: true, seconds: 60 }, snmp: { on: false, seconds: 120 } },
    overrides: { 'ruckus-icx': { snmp: 120 } },
    offlineAfter: 3,
  })
})

test('a save without polling loads with the defaults and no overrides', () => {
  const state = loadSaved(JSON.stringify({ profiles: { customized: { 'ruckus-icx': GOOD_PROFILE } } }))

  expect(state.profiles).toEqual({ customized: { 'ruckus-icx': GOOD_PROFILE } })
  expect(state.polling).toEqual(initialState().polling)
})

test('keeps every interval that is a choice, for a standard profile and for a draft', () => {
  const overrides = {
    'ruckus-icx': { snmp: 30 }, 'cisco-asa': { ping: 10, snmp: 120 }, 'juniper-mx': { snmp: 300 },
    'northlink-lte-200': { ping: 300, snmp: 300 }, 'voltrix-pdu-24': { snmp: 'off' },
  }

  expect(pollingOf({ defaults: initialState().polling.defaults, overrides }).overrides).toEqual(overrides)
})

// Round 1 kept the interval of a profile in `profiles.polling` and a choice for each device in
// `review.settings`. The interval is the profile's SNMP override now, and the device choices are gone.
test('a round-1 save loads a profile polled every 120 s as an SNMP override, with no device choices', () => {
  const state = loadSaved(JSON.stringify({
    status: 'setup',
    review: { settings: { 'dev-3': { mode: 'ping', pollingSeconds: null } }, deferred: true, nextRuleSeq: 4 },
    profiles: { customized: {}, polling: { 'ruckus-icx': 120 } },
  }))

  expect(state.polling).toEqual({
    defaults: initialState().polling.defaults, overrides: { 'ruckus-icx': { snmp: 120 } }, offlineAfter: 3,
  })
  expect(state.profiles).toEqual({ customized: {} })
  expect(state.review).toEqual({ ...initialState().review, nextRuleSeq: 4 })
})

test.each(['[]', 'null', '"x"', '5', '{}'])('loads the default polling for polling saved as %s', (value) => {
  const state = loadSaved(`{"status":"setup","polling":${value}}`)

  expect(state.status).toBe('setup')
  expect(state.polling).toEqual(initialState().polling)
})

test('repairs the customized profiles and the polling on their own', () => {
  const polling = {
    defaults: initialState().polling.defaults, overrides: { 'ruckus-icx': { snmp: 120 } }, offlineAfter: 3,
  }
  const withProfiles = (profiles: unknown, saved: unknown) =>
    loadSaved(JSON.stringify({ profiles, polling: saved }))

  const damagedProfiles = withProfiles({ customized: 'x' }, polling)
  expect(damagedProfiles.profiles).toEqual({ customized: {} })
  expect(damagedProfiles.polling).toEqual(polling)
  const damagedPolling = withProfiles({ customized: { 'ruckus-icx': GOOD_PROFILE } }, 'x')
  expect(damagedPolling.profiles).toEqual({ customized: { 'ruckus-icx': GOOD_PROFILE } })
  expect(damagedPolling.polling).toEqual(initialState().polling)
})

test('keeps the polling the customer set through a reload', () => {
  updateState((s) => {
    const slower = setOverride(setOverride(s, 'ruckus-icx', 'snmp', 120), 'northlink-lte-200', 'snmp', 'off')
    // Overrides belong to an advanced setup: a simple save that holds them loads as advanced.
    return setDefault({ ...slower, mode: 'advanced' }, 'ping', { on: true, seconds: 10 })
  })
  const saved = getState()
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  // Loading an empty store first makes the next load read the string, as the test above does.
  resetNetworkAgent()
  getState()
  const reloaded = loadSaved(raw)

  expect(reloaded).not.toBe(saved)
  expect(reloaded.polling).toEqual({
    defaults: { ping: { on: true, seconds: 10 }, snmp: { on: true, seconds: 60 } },
    overrides: { 'ruckus-icx': { snmp: 120 }, 'northlink-lte-200': { snmp: 'off' } },
    offlineAfter: 3,
  })
  expect(reloaded).toEqual(saved)
})

// The Demo menu merges the pull request of a draft that is monitoring. The merge is saved with the
// model's progress, and every screen that shows the draft reads it from there.
test('a merge survives a reload', () => {
  const RUCKUS_DRAFT = 'ruckus-icx-8200-48pf'
  const found = discovered()
  updateState(() => ({
    ...found,
    drafts: { ...found.drafts, [RUCKUS_DRAFT]: { stage: 'monitoring', ticksInStage: 0, merged: false } },
  }))
  updateState((s) => mergeDraftPr(s, RUCKUS_DRAFT))
  const merged = getState()
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  // Loading an empty store first makes the next load read the string, as the test above does.
  resetNetworkAgent()
  getState()
  const reloaded = loadSaved(raw)

  expect(reloaded).not.toBe(merged)
  expect(reloaded.drafts[RUCKUS_DRAFT]).toEqual({ stage: 'monitoring', ticksInStage: 0, merged: true })
  expect(reloaded.drafts['northlink-lte-200'].merged).toBe(false) // the other models are not merged
  expect(reloaded).toEqual(merged)

  // The merge reads as one wherever it shows: the lines of draftStages, the profile a device is listed
  // with, and the Profiles row.
  expect(draftStages(RUCKUS_DRAFT, reloaded.drafts[RUCKUS_DRAFT])[2].label).toBe(
    'PR #482 merged · now a standard profile',
  )
  const device = foundDevices(reloaded).find(({ draftModelId }) => draftModelId === RUCKUS_DRAFT)
  expect(device).toBeDefined()
  expect(device && profileNameOf(device, reloaded.drafts)).toBe('RUCKUS ICX 8200-48PF')
  expect(profileRows(reloaded).find((row) => row.id === RUCKUS_DRAFT)).toMatchObject({
    name: 'RUCKUS ICX 8200-48PF', type: 'standard', detail: null, action: 'customize',
  })
})

// A draft the customer had changed when its pull request merged stays their Local profile, and the
// merge saves that. A copy saved after the merge customizes the Standard profile instead, which is also
// how a save made before the merge recorded anything loads.
test('a draft changed at its merge stays Local through a reload, and an older save reads as a customization', () => {
  const RUCKUS_DRAFT = 'ruckus-icx-8200-48pf'
  const found = discovered()
  updateState(() => ({
    ...found,
    drafts: { ...found.drafts, [RUCKUS_DRAFT]: { stage: 'monitoring', ticksInStage: 0, merged: false } },
  }))
  updateState((s) => saveCustomizedProfile(s, RUCKUS_DRAFT, GOOD_PROFILE))
  updateState((s) => mergeDraftPr(s, RUCKUS_DRAFT))
  const merged = getState()
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  resetNetworkAgent()
  getState()
  const reloaded = loadSaved(raw)
  const rowOf = (s: NetworkAgentState) => profileRows(s).find((row) => row.id === RUCKUS_DRAFT)

  expect(reloaded.drafts[RUCKUS_DRAFT]).toEqual({
    stage: 'monitoring', ticksInStage: 0, merged: true, changedAtMerge: true,
  })
  expect(reloaded).toEqual(merged)
  expect(rowOf(reloaded)).toMatchObject({
    name: 'RUCKUS ICX 8200-48PF', type: 'local', resettable: false,
    detail: 'drafted for you from an SNMP walk · changed by you',
  })

  // The same save from before the merge recorded it: the copy is taken as saved after the merge. The
  // account is what is saved, and each of its setups holds its own drafts.
  const saved = JSON.parse(raw)
  expect(saved.setups[0].drafts[RUCKUS_DRAFT].changedAtMerge).toBe(true)
  for (const setup of saved.setups) delete setup.drafts[RUCKUS_DRAFT].changedAtMerge
  const older = loadSaved(JSON.stringify(saved))
  expect(older.drafts[RUCKUS_DRAFT]).toEqual({ stage: 'monitoring', ticksInStage: 0, merged: true })
  expect(rowOf(older)).toMatchObject({ name: 'RUCKUS ICX 8200-48PF (Acme)', type: 'local', resettable: true })
})

// Scheduled discovery: whether the one event it simulates has found its 14 new devices, what the
// customer decided about each, the last discovery that ran and the run in progress. Each field is
// repaired on its own, and the decisions are repaired one at a time. The last discovery and the run
// have their own tests in normalizeScheduled.test.ts.
const scheduledOf = (scheduled: unknown) => loadSaved(JSON.stringify({ scheduled })).scheduled
const DEFAULT_SCHEDULED: ScheduledState = {
  found: false,
  decisions: {},
  lastRun: { kind: 'setup', time: '02:14', found: 0 },
  running: null,
}
// Two of the 14 devices, one added and one ignored.
const DECIDED: ScheduledState['decisions'] = { 'dev-9871': 'added', 'dev-9880': 'ignored' }
// A last discovery that is not the default, to show that the one saved is the one that loads.
const RAN: ScheduledState['lastRun'] = { kind: 'manual', time: '10:42', found: 5 }

// What a run in progress stands on: monitoring has started and the first discovery is done, so there is
// a snapshot to look at again. A save without them loads with no run (stopRunWithoutStartOrSnapshot in
// normalize.ts, tested after the reload test below), so the saves in this part that hold a run are live.
const LIVE_BASE: Pick<NetworkAgentState, 'golive' | 'discovery'> = {
  golive: { started: true, baseline: null },
  discovery: { status: 'done', ticks: 60, snapshot: SNAPSHOT, extraScan: null },
}
const liveScheduledOf = (scheduled: unknown) =>
  loadSaved(JSON.stringify({ ...LIVE_BASE, scheduled })).scheduled

test('accepts the decisions added and ignored', () => {
  expect(SCHEDULED_DECISIONS).toEqual(['added', 'ignored'])
})

test('a save without scheduled loads at the default: not found, no decisions, last run in setup, none running', () => {
  expect(loadSaved('{"status":"setup"}').scheduled).toEqual(DEFAULT_SCHEDULED)
})

test.each(['[]', '{}', '"x"', '5', 'true', 'null'])('loads scheduled saved as %s at the default', (value) => {
  const state = loadSaved(`{"status":"setup","scheduled":${value}}`)

  expect(state.status).toBe('setup')
  expect(state.scheduled).toEqual(DEFAULT_SCHEDULED)
})

// Discovery runs every 24 hours, so a schedule saved by an earlier version is not part of the state
// any more. What is saved beside it is kept.
test.each(['hourly', 'every-6-hours', 'daily'])('the schedule saved as %s is not kept, and found and the decisions are', (schedule) => {
  const loaded = scheduledOf({ schedule, found: true, decisions: DECIDED })

  expect(loaded).toEqual({ ...DEFAULT_SCHEDULED, found: true, decisions: DECIDED })
  expect(loaded).not.toHaveProperty('schedule')
})

// A found that is not true or false is not an event that happened, so it is false, and nothing is
// decided before the event. The last discovery beside it is kept.
test.each<[string, unknown]>([
  ['text', 'yes'], ['a number', 1], ['null', null], ['a list', [true]], ['no value at all', undefined],
])('found saved as %s loads as false with no decisions, and the last discovery is kept', (_name, found) => {
  expect(scheduledOf({ found, decisions: DECIDED, lastRun: RAN })).toEqual({
    ...DEFAULT_SCHEDULED, lastRun: RAN,
  })
})

// Nothing can be decided about a device before the event finds it, so decisions saved with no event
// are a hand edit or a mistake, and they go.
test('no decisions before the event: a save with found false loads with none, and keeps the last discovery', () => {
  expect(scheduledOf({ found: false, decisions: DECIDED, lastRun: RAN })).toEqual({
    ...DEFAULT_SCHEDULED, lastRun: RAN,
  })
})

test('keeps the decisions of an event that was found, whether there are any or not', () => {
  expect(scheduledOf({ found: true, decisions: DECIDED }).decisions).toEqual(DECIDED)
  expect(scheduledOf({ found: true, decisions: {} }).decisions).toEqual({})
})

// A device that is not one of the event's 14 can't be decided here: the devices of the first
// discovery are chosen in step 4. The names every object has are in the list too, and none of them
// may reach the decisions or change what they inherit.
test.each(['dev-1', 'dev-9870', 'dev-9885', 'dev-09871', 'dev-9871 ', 'x', '', '__proto__', 'constructor'])(
  'a decision for %j, which is not one of the 14 devices, is dropped and the one beside it is kept',
  (id) => {
    const saved = { found: true, decisions: { [id]: 'added', 'dev-9872': 'ignored' } }
    const { decisions } = scheduledOf(saved)

    expect(decisions).toEqual({ 'dev-9872': 'ignored' })
    expect(Object.keys(decisions)).toEqual(['dev-9872'])
    expect(Object.getPrototypeOf(decisions)).toBe(Object.prototype)
  },
)

test.each<[string, unknown]>([
  ['an unknown decision', 'removed'],
  ['a decision in another case', 'Added'],
  ['the empty text', ''],
  ['a number', 1],
  ['true', true],
  ['null', null],
  ['a list', ['added']],
  ['an object', { decision: 'added' }],
])('a decision saved as %s is dropped, and the one beside it is kept', (_name, bad) => {
  const saved = { found: true, decisions: { 'dev-9871': bad, 'dev-9872': 'added' } }

  expect(scheduledOf(saved).decisions).toEqual({ 'dev-9872': 'added' })
})

test.each(['[]', '"x"', '5', 'true', 'null'])('loads no decisions saved as %s, and keeps found', (value) => {
  const state = loadSaved(`{"scheduled":{"found":true,"decisions":${value}}}`)

  expect(state.scheduled).toEqual({ ...DEFAULT_SCHEDULED, found: true })
})

// One save with a bad value of each kind: a last discovery whose kind, time and count are none of
// them valid, a run in progress that is not a count, a decision for a device that is not one of the
// 14, and a decision that is neither added nor ignored. Each is repaired on its own, and what is good
// beside them is kept.
test('scheduled is repaired field by field', () => {
  const saved = {
    found: true,
    decisions: {
      'dev-1': 'added', 'dev-9871': 'added', 'dev-9872': 'removed', 'dev-9873': 'ignored', 'dev-9885': 'ignored',
    },
    lastRun: { kind: 'yesterday', time: '25:00', found: 99 },
    running: 'half way',
  }

  expect(scheduledOf(saved)).toEqual({
    found: true,
    decisions: { 'dev-9871': 'added', 'dev-9873': 'ignored' },
    lastRun: DEFAULT_SCHEDULED.lastRun,
    running: null,
  })
})

test('keeps only the fields that are known', () => {
  const saved = { found: true, decisions: DECIDED, lastRun: RAN, running: 3, nextRun: 'in 3 hours' }

  expect(liveScheduledOf(saved)).toEqual({ found: true, decisions: DECIDED, lastRun: RAN, running: 3 })
  expect(Object.keys(liveScheduledOf(saved)).sort()).toEqual(['decisions', 'found', 'lastRun', 'running'])
})

// A save that is valid already has to come back as it went in, and so does what comes back.
const ALL_DECIDED: ScheduledState['decisions'] = Object.fromEntries(
  Array.from({ length: 14 }, (_, i) => [`dev-${9871 + i}`, i % 2 === 0 ? 'added' : 'ignored'] as const),
)

test.each<[string, ScheduledState]>([
  ['the default', DEFAULT_SCHEDULED],
  ['a run in progress with nothing found', { ...DEFAULT_SCHEDULED, running: 4 }],
  ['an event found and nothing decided yet', {
    ...DEFAULT_SCHEDULED, found: true, lastRun: { kind: 'scheduled', time: '02:14', found: 14 },
  }],
  ['an event with two of the 14 decided', { ...DEFAULT_SCHEDULED, found: true, decisions: DECIDED, lastRun: RAN }],
  ['an event with all 14 decided and a run in progress', {
    found: true, decisions: ALL_DECIDED, lastRun: RAN, running: 9,
  }],
])('keeps valid scheduled state as it is: %s', (_name, scheduled) => {
  const saved = { ...initialState(), ...LIVE_BASE, scheduled }
  const loaded = loadSaved(JSON.stringify(saved))

  expect(loaded).toEqual(saved)
  expect(loadSaved(JSON.stringify(loaded))).toEqual(saved)
})

// A demo saved before scheduled discovery was added has three draft models and no scheduled slice.
// The slice loads at its default, the fourth model loads as waiting, and the rest of the save is kept.
test('a save made before scheduled discovery loads it at the default and keeps the rest', () => {
  const drafts = {
    'ruckus-icx-8200-48pf': { stage: 'monitoring', ticksInStage: 0, merged: true },
    'northlink-lte-200': { stage: 'draft', ticksInStage: 2, merged: false },
    'voltrix-pdu-24': { stage: 'monitoring', ticksInStage: 0, merged: false },
  }
  const state = loadSaved(
    JSON.stringify({ status: 'setup', currentStep: 'monitor', monitor: FILLED_MONITOR, drafts }),
  )

  expect(state.scheduled).toEqual(DEFAULT_SCHEDULED)
  expect(state.drafts['linkwave-ax3000']).toEqual({ stage: 'waiting', ticksInStage: 0, merged: false })
  expect(state).toMatchObject({ status: 'setup', currentStep: 'monitor', monitor: FILLED_MONITOR, drafts })
})

// The decisions, the last discovery and the run in progress are saved with the rest of the state, and
// a reload gives them back.
test('the decisions, the last discovery and the run in progress survive a reload', () => {
  const scheduled: ScheduledState = { found: true, decisions: DECIDED, lastRun: RAN, running: 6 }
  updateState((s) => ({ ...s, ...LIVE_BASE, scheduled }))
  const saved = getState()
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  // Loading an empty store first makes the next load read the string, as the tests above do.
  resetNetworkAgent()
  getState()
  const reloaded = loadSaved(raw)

  expect(reloaded).not.toBe(saved)
  expect(reloaded.scheduled).toEqual(scheduled)
  expect(reloaded).toEqual(saved)
})

// A run of discovery the customer started can't be in progress before monitoring has started, nor with
// no snapshot of a discovery to look at again, because Run discovery now works only once both hold
// (canRunDiscoveryNow). Neither slice sees the other, so the normalizer decides it after all are
// repaired: a save that holds a run in progress without them, or whose `started` was damaged and so
// loads as not started, loads with no run, and the rest of the scheduled part is kept. A save with both
// keeps its run, and a state that comes back loads again as it is.
test('a run in progress needs monitoring started and a snapshot, or the save loads with no run', () => {
  const scheduled: ScheduledState = { found: true, decisions: DECIDED, lastRun: RAN, running: 4 }
  const notStarted = { ...LIVE_BASE.golive, started: false }
  const noSnapshot = { ...LIVE_BASE.discovery, snapshot: null }

  for (const [what, base, keepsRun] of [
    ['monitoring started and a snapshot', {}, true],
    ['monitoring not started', { golive: notStarted }, false],
    ['started saved as text, which loads as not started', { golive: { ...notStarted, started: 'yes' } }, false],
    ['no snapshot of a discovery', { discovery: noSnapshot }, false],
    ['neither', { golive: notStarted, discovery: noSnapshot }, false],
  ] as const) {
    const loaded = loadSaved(JSON.stringify({ ...LIVE_BASE, ...base, scheduled }))

    expect(loaded.scheduled, what).toEqual({ ...scheduled, running: keepsRun ? 4 : null })
    expect(loadSaved(JSON.stringify(loaded)), what).toEqual(loaded)
  }
  // Only the run goes: the snapshot and the start beside it are as they were saved.
  expect(loadSaved(JSON.stringify({ ...LIVE_BASE, golive: notStarted, scheduled })).discovery)
    .toEqual(LIVE_BASE.discovery)
  expect(loadSaved(JSON.stringify({ ...LIVE_BASE, discovery: noSnapshot, scheduled })).golive)
    .toEqual(LIVE_BASE.golive)
})

// Step 6's choices: whether the customer pressed Start monitoring, and the step 2 answers it started
// with. Round 1 also saved how far each collector that had started had got, keyed by the collector's
// ranges and the machine it runs on, and a save from then loads without them: the containers of the
// roles (the fleet part, below) are what start now. The fields are repaired on their own. Nothing has
// started before the start, so the baseline is kept only when it has.
const goliveOf = (golive: unknown) => loadSaved(JSON.stringify({ golive })).golive
const ONE_RANGE = '10.10.0.0/21@nyc-netagent-01'
const TWO_RANGES = '10.10.24.0/22,10.64.60.0/24@nyc-netagent-01'
const NOT_STARTED = { started: false, baseline: null }

test('a save without golive loads as not started', () => {
  const state = loadSaved('{"status":"setup"}')

  expect(state.status).toBe('setup')
  expect(state.golive).toEqual(NOT_STARTED)
})

test.each(['[]', '{}', '"x"', '5', 'true', 'null'])('loads golive saved as %s as not started', (value) => {
  const state = loadSaved(`{"status":"setup","golive":${value}}`)

  expect(state.status).toBe('setup')
  expect(state.golive).toEqual(NOT_STARTED)
})

// A started that is not true or false is not started. Nothing has started then, so the collectors
// of a round 1 save beside it go too, and the whole of it is the default.
test.each<[string, unknown]>([
  ['text', 'yes'],
  ['a number', 1],
  ['null', null],
  ['a list', []],
  ['an object', {}],
])('golive saved with started as %s is the default', (_what, started) => {
  expect(goliveOf({ started, collectors: { [ONE_RANGE]: 1 } })).toEqual(NOT_STARTED)
})

// Collectors that are not a record are left out like any others, and the start beside them is kept.
test.each<[string, unknown]>([
  ['text', 'x'],
  ['a number', 5],
  ['true', true],
  ['null', null],
  ['a list', [ONE_RANGE]],
])('golive saved with collectors as %s loads without them and keeps the start', (_what, collectors) => {
  expect(goliveOf({ started: true, collectors })).toEqual({ started: true, baseline: null })
})

test('golive saved without collectors keeps the start', () => {
  expect(goliveOf({ started: true })).toEqual({ started: true, baseline: null })
})

test('nothing has started before the start', () => {
  const collectors = { [ONE_RANGE]: 1, [TWO_RANGES]: 2 }

  expect(goliveOf({ started: false, collectors })).toEqual(NOT_STARTED)
  expect(goliveOf({ collectors })).toEqual(NOT_STARTED) // the start is missing
  expect(goliveOf({ started: true, collectors })).toEqual({ started: true, baseline: null })
})

// What loads is valid, so loading it again changes nothing. That holds when a save is not started
// because its started was damaged, and not only when it said false.
test.each<[string, unknown]>([
  ['started as text, with collectors', { started: 'yes', collectors: { [ONE_RANGE]: 1 } }],
  ['started false, with collectors', { started: false, collectors: { [ONE_RANGE]: 1 } }],
  ['a collector past its last tick', { started: true, collectors: { [ONE_RANGE]: 9, bad: 1 } }],
  ['collectors as text', { started: true, collectors: 'x' }],
])('golive saved with %s loads the same when it is loaded again', (_what, golive) => {
  const first = goliveOf(golive)

  // What loads first is a whole go-live state, so the second load has something to be compared with.
  expect(first).toEqual({ started: expect.any(Boolean), baseline: null })
  expect(goliveOf(first)).toEqual(first)
})

// The collectors round 1 saved are left out, whatever they hold: keys of any shape, ticks of any kind,
// or none that is valid. The start beside them is kept, and so is the save.
test.each<[string, unknown]>([
  ['collectors of round 1', {
    [ONE_RANGE]: 0, [TWO_RANGES]: 2, '10.64.4.0/22@nyc-netagent-02': 6,
  }],
  ['a collector past its last tick', { [ONE_RANGE]: 9 }],
  ['a collector with ticks that are not a count', { [ONE_RANGE]: -1, [TWO_RANGES]: 1.5, bad: '2' }],
  ['a key that is not a collector', { 'nyc-netagent-01': 1 }],
])('golive saved with %s loads without collectors', (_what, collectors) => {
  expect(goliveOf({ started: true, collectors })).toEqual({ started: true, baseline: null })
})

test('keeps only the fields that are known, and none of the collectors', () => {
  // Written as text, because an object literal would take "__proto__" for its parent.
  const state = loadSaved(
    `{"golive":{"started":true,"extra":1,"collectors":{"__proto__":2,"constructor":1,"${ONE_RANGE}":1}}}`,
  )

  expect(state.golive).toEqual({ started: true, baseline: null })
  expect(Object.keys(state.golive).sort()).toEqual(['baseline', 'started'])
})

test('keeps the go-live state through a reload', () => {
  const golive = { started: true, baseline: null }
  updateState((s) => ({ ...s, status: 'live', golive }))
  const saved = getState()
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  // Loading an empty store first makes the next load read the string, as the tests above do.
  resetNetworkAgent()
  getState()
  const reloaded = loadSaved(raw)

  expect(reloaded).not.toBe(saved)
  expect(reloaded.golive).toEqual(golive)
  expect(reloaded).toEqual(saved)
})

// The baseline is the step 2 answers monitoring started with, a snapshot like the discovery's and
// repaired by the same rules. Nothing has started before the start, so it is kept only once it has.
const STARTED = { started: true }

test('keeps the baseline of a demo whose monitoring has started, across a reload', () => {
  const golive = { ...STARTED, baseline: SNAPSHOT }
  updateState((s) => ({ ...s, status: 'live', golive }))
  const saved = getState()
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  resetNetworkAgent()
  getState()
  const reloaded = loadSaved(raw)

  expect(reloaded).not.toBe(saved) // read back from the saved string
  expect(reloaded.golive).toEqual(golive)
  expect(reloaded.golive.baseline).toStrictEqual(SNAPSHOT)
})

test('a save made before the baseline existed loads with none', () => {
  expect(goliveOf(STARTED)).toEqual({ ...STARTED, baseline: null })
  expect(goliveOf({ started: true })).toEqual({ started: true, baseline: null })
  expect(goliveOf({ ...STARTED, baseline: undefined }).baseline).toBeNull()
})

test.each<[string, unknown]>([
  ['a number', 7],
  ['null', null],
  ['text', 'taken'],
  ['a list', []],
  ['an object with no targets text', { ...SNAPSHOT, targetsText: undefined }],
  ['an object with a number for its targets text', { ...SNAPSHOT, targetsText: 7 }],
])('a baseline saved as %s loads as none, and the start beside it is kept', (_name, baseline) => {
  expect(goliveOf({ ...STARTED, baseline })).toEqual({ ...STARTED, baseline: null })
})

test.each<[string, Partial<Record<keyof DiscoverySnapshot, unknown>>, Partial<DiscoverySnapshot>]>([
  ['no never-scan text', { neverScanText: undefined }, { neverScanText: '' }],
  ['credential ids as text', { credentialIds: 'cred-1' }, { credentialIds: [] }],
  ['a credential id that is a number', { credentialIds: ['cred-1', 2] }, { credentialIds: ['cred-1'] }],
  ['flow as text', { flow: 'yes' }, { flow: false }],
  ['syslog as null', { syslog: null }, { syslog: false }],
])('repairs a baseline with %s and keeps the rest', (_name, broken, repaired) => {
  expect(goliveOf({ ...STARTED, baseline: { ...SNAPSHOT, ...broken } }).baseline).toEqual({
    ...SNAPSHOT, ...repaired,
  })
})

test('the baseline keeps the fingerprint the same way, and drops a saved extra flow listener', () => {
  expect(goliveOf({ ...STARTED, baseline: WITH_FINGERPRINT }).baseline).toStrictEqual(WITH_FINGERPRINT)
  const withExtra = { ...WITH_FINGERPRINT, extraFlowListener: true }

  expect(goliveOf({ ...STARTED, baseline: withExtra }).baseline).toStrictEqual(WITH_FINGERPRINT)
  const damaged = { ...SNAPSHOT, credentialsFingerprint: 7 }

  expect(goliveOf({ ...STARTED, baseline: damaged }).baseline).toStrictEqual(SNAPSHOT)
})

test('keeps only the known fields of a saved baseline', () => {
  const baseline = { ...SNAPSHOT, credentials: [SAMPLE_CREDENTIALS[0]], extra: 1 }

  expect(goliveOf({ ...STARTED, baseline }).baseline).toStrictEqual(SNAPSHOT)
})

test('nothing has started before the start, so there is no baseline either', () => {
  expect(goliveOf({ started: false, baseline: SNAPSHOT })).toEqual(NOT_STARTED)
  expect(goliveOf({ baseline: SNAPSHOT })).toEqual(NOT_STARTED) // the start is missing
  expect(goliveOf({ started: 'yes', baseline: SNAPSHOT })).toEqual(NOT_STARTED)
})

test('Reset empties it: monitoring is not started', () => {
  updateState((s) => ({
    ...s, golive: { started: true, baseline: SNAPSHOT },
  }))
  expect(getState().golive.started).toBe(true)

  resetNetworkAgent()

  expect(getState().golive).toEqual(NOT_STARTED)
  expect(localStorage.getItem(NETWORK_AGENT_KEY)).toBeNull()
})

// A save from round 1, which kept the collectors that had started under their ranges and machines, made
// its machines 4 vCPU / 8 GB, and had no roles or containers (no `fleet`). It loads: the collectors are
// left out, each machine is the size every machine is, and the ticks give each machine its role and
// start its container.
test('a round-1 save with collectors loads, and its machines settle into roles', () => {
  const found = withMachines(discovered(), 2)
  const { fleet: _fleet, ...withoutFleet } = found
  const save = {
    ...withoutFleet,
    status: 'live',
    currentStep: 'go-live',
    machines: found.machines.map((machine) => ({ ...machine, vcpu: 4, memoryGb: 8 })),
    golive: {
      started: true,
      collectors: { [ONE_RANGE]: 6, [TWO_RANGES]: 3, '10.64.0.0/22@nyc-netagent-02': 0 },
      baseline: found.discovery.snapshot,
    },
  }
  const loaded = loadSaved(JSON.stringify(save))

  expect(loaded.golive).toEqual({ started: true, baseline: found.discovery.snapshot })
  // Every machine is 1 vCPU / 1 GB.
  expect(loaded.machines.map(({ vcpu, memoryGb }) => `${vcpu} vCPU / ${memoryGb} GB`)).toEqual([
    '1 vCPU / 1 GB', '1 vCPU / 1 GB', '1 vCPU / 1 GB',
  ])
  expect(loaded.fleet).toEqual(initialState().fleet)

  // Each machine has a role once the ticks have settled it, and its container has come up. Nothing
  // brings the collectors back.
  const up = settle(loaded)
  expect(up.fleet.roles.snmp).toEqual(['nyc-netagent-01', 'nyc-netagent-02', 'nyc-netagent-03'])
  expect(up.golive).toEqual({ started: true, baseline: found.discovery.snapshot })
  for (const name of up.fleet.roles.snmp) expect(containerStatus(up, name)).toBe('running')
})

// The rolling upgrade (step 7): whether the presenter offered the new version, and how far the
// upgrade has come, by machine name. The five fields are repaired on their own, and so is each name
// in the two lists. A name is in one place only (done, being upgraded or waiting), and nothing is
// under way before the offer, or before monitoring has started (see the end of this section). The
// saves here say monitoring has started, so that an upgrade under way is kept.
const LIVE_GOLIVE = { started: true, baseline: null }
const STARTED_JSON = JSON.stringify(LIVE_GOLIVE)
const upgradeOf = (upgrade: unknown) =>
  loadSaved(JSON.stringify({ golive: LIVE_GOLIVE, upgrade })).upgrade
const NYC_01 = 'nyc-netagent-01'
const NYC_02 = 'nyc-netagent-02'
const NYC_03 = 'nyc-netagent-03'
const NYC_04 = 'nyc-netagent-04'
const NOT_OFFERED = {
  offered: false, queue: [], current: null, ticks: 0, done: [], ...IMAGES_OK,
}

test('a save without upgrade loads as not offered', () => {
  const state = loadSaved('{"status":"setup"}')

  expect(state.status).toBe('setup')
  expect(state.upgrade).toEqual(NOT_OFFERED)
})

test.each(['[]', '{}', '"x"', '5', 'true', 'null'])('loads upgrade saved as %s as not offered', (value) => {
  const state = loadSaved(`{"status":"setup","upgrade":${value}}`)

  expect(state.status).toBe('setup')
  expect(state.upgrade).toEqual(NOT_OFFERED)
})

test('a save with an upgrade under way keeps it whole', () => {
  const upgrade = { offered: true, queue: [NYC_03, NYC_04], current: NYC_02, ticks: 2, done: [NYC_01], ...IMAGES_OK }

  expect(upgradeOf(upgrade)).toEqual(upgrade)
})

// Each field is repaired on its own, so a field that is damaged does not cost the good ones beside
// it. Every test below damages one field of an upgrade that is under way.
const UNDER_WAY = { offered: true, queue: [NYC_03], current: NYC_02, ticks: 2, done: [NYC_01], ...IMAGES_OK }

// The offer is repaired first, and nothing is under way before it, so the machine being upgraded and
// the ones waiting go with an offer that is damaged, as they do with one that says false. What is
// done stays, as it does for false (below).
test.each(['yes', 1, null, [], {}])('upgrade saved with offered as %j is not offered', (offered) => {
  expect(upgradeOf({ ...UNDER_WAY, offered })).toEqual({ ...NOT_OFFERED, done: [NYC_01] })
})

test.each(['x', 5, true, null, {}])('upgrade saved with queue as %j has nobody waiting', (queue) => {
  expect(upgradeOf({ ...UNDER_WAY, queue })).toEqual({ ...UNDER_WAY, queue: [] })
})

test.each(['x', 5, true, null, {}])('upgrade saved with done as %j has none done', (done) => {
  expect(upgradeOf({ ...UNDER_WAY, done })).toEqual({ ...UNDER_WAY, done: [] })
})

// Nobody is being upgraded then, so there are no ticks to count either.
test.each([7, '', true, null, [], {}])('upgrade saved with current as %j has nobody upgrading', (current) => {
  expect(upgradeOf({ ...UNDER_WAY, current })).toEqual({ ...UNDER_WAY, current: null, ticks: 0 })
})

// The ticks are JSON text, because JSON.stringify would save infinity as null and -0 as 0, and
// neither would reach the normalizer.
test.each<[string, string]>([
  ['a negative number', '-1'],
  ['a fraction', '1.5'],
  ['text', '"2"'],
  ['null', 'null'],
  ['true', 'true'],
  ['a list', '[2]'],
  ['an object', '{"ticks":2}'],
  ['infinity', '1e999'], // JSON.parse turns this into Infinity
  ['too big to count on', '1e300'],
])('upgrade saved with ticks as %s has 0 ticks, and the rest is kept', (_what, ticks) => {
  const saved =
    `{"golive":${STARTED_JSON},"upgrade":{"offered":true,"queue":["${NYC_03}"],` +
    `"current":"${NYC_02}","ticks":${ticks},"done":["${NYC_01}"]}}`

  expect(loadSaved(saved).upgrade).toEqual({ ...UNDER_WAY, ticks: 0 })
})

test('a field that is missing takes its default, and the others are kept', () => {
  expect(upgradeOf({ offered: true })).toEqual({ ...NOT_OFFERED, offered: true })
  expect(upgradeOf({ offered: true, done: [NYC_01] })).toEqual({
    ...NOT_OFFERED, offered: true, done: [NYC_01],
  })
  expect(upgradeOf({ offered: true, current: NYC_02 })).toEqual({
    ...NOT_OFFERED, offered: true, current: NYC_02,
  })
})

// Each name in the two lists is kept or dropped on its own. A name is text that is not empty. Any
// other entry is dropped and the good names around it are kept, in their order. A name listed twice
// is kept once, where it first is. The lists hold names, not machines: whether a joined machine has
// that name is for the logic to ask, which skips a name it does not know.
const LISTS = ['queue', 'done'] as const

test.each(LISTS)('entries of %s that are not names are dropped, and the names are kept', (list) => {
  const entries = [NYC_02, 7, '', null, NYC_03, [], {}, true, NYC_04]

  expect(upgradeOf({ offered: true, [list]: entries })[list]).toEqual([NYC_02, NYC_03, NYC_04])
})

test.each(LISTS)('a name listed twice in %s is kept once, where it first is', (list) => {
  const entries = [NYC_03, NYC_02, NYC_03, NYC_04, NYC_02]

  expect(upgradeOf({ offered: true, [list]: entries })[list]).toEqual([NYC_03, NYC_02, NYC_04])
})

// A name is in one place only. Done comes first: a machine on the new version is not upgraded again,
// so it leaves the queue and is not the one upgrading, and with nobody upgrading there are no ticks.
// Then the one upgrading: it is not also waiting.
test.each<[string, Record<string, unknown>, Record<string, unknown>]>([
  [
    'in done and in the queue is only in done',
    { queue: [NYC_01, NYC_03], current: null, ticks: 0, done: [NYC_01] },
    { queue: [NYC_03], current: null, ticks: 0, done: [NYC_01] },
  ],
  [
    'in done and upgrading is only in done, and its ticks go',
    { queue: [NYC_03], current: NYC_01, ticks: 2, done: [NYC_01] },
    { queue: [NYC_03], current: null, ticks: 0, done: [NYC_01] },
  ],
  [
    'upgrading and in the queue is only upgrading, and its ticks stay',
    { queue: [NYC_03, NYC_02, NYC_04], current: NYC_02, ticks: 1, done: [] },
    { queue: [NYC_03, NYC_04], current: NYC_02, ticks: 1, done: [] },
  ],
  [
    'in all three places is only in done',
    { queue: [NYC_01, NYC_03], current: NYC_01, ticks: 3, done: [NYC_01] },
    { queue: [NYC_03], current: null, ticks: 0, done: [NYC_01] },
  ],
])('a name %s', (_what, saved, expected) => {
  expect(upgradeOf({ offered: true, ...saved })).toEqual({ offered: true, ...expected, ...IMAGES_OK })
})

// The version every machine runs, the version on offer, and how long one machine takes to upgrade:
// UPGRADE_TICKS ticks, which is 5 seconds. The count is why the ticks saved here stop one short of
// it.
test('machines run 2.4.0, the offer is 2.4.1, and one machine takes 5 seconds to upgrade', () => {
  const seconds = (UPGRADE_TICKS * TICK_MS) / 1000
  expect([AGENT_VERSION, UPGRADE_VERSION, seconds]).toEqual(['2.4.0', '2.4.1', 5])
})

// The ticks of the machine being upgraded go from 0 up to one less than UPGRADE_TICKS. At
// UPGRADE_TICKS it is done and leaves, so no saved state holds that many. A count that is too high
// is taken as the last, and with nobody upgrading there is nothing to count.
const LAST_TICK = UPGRADE_TICKS - 1

test.each([0, 1, LAST_TICK - 1, LAST_TICK])('keeps an upgrade saved with %i ticks', (ticks) => {
  expect(upgradeOf({ ...UNDER_WAY, ticks }).ticks).toBe(ticks)
})

test.each([UPGRADE_TICKS, UPGRADE_TICKS + 5, 99, Number.MAX_SAFE_INTEGER])(
  'an upgrade saved with %i ticks has the last',
  (ticks) => {
    expect(upgradeOf({ ...UNDER_WAY, ticks })).toEqual({ ...UNDER_WAY, ticks: LAST_TICK })
  },
)

test.each([1, 3, 9])('an upgrade with nobody upgrading and %i ticks has none', (ticks) => {
  expect(upgradeOf({ ...UNDER_WAY, current: null, ticks })).toEqual({ ...UNDER_WAY, current: null, ticks: 0 })
})

test('an upgrade saved with negative zero ticks has 0, and not -0, which prints as "-0"', () => {
  // JSON.parse keeps the sign.
  const saved = `{"golive":${STARTED_JSON},"upgrade":{"offered":true,"current":"${NYC_02}","ticks":-0}}`
  const { ticks } = loadSaved(saved).upgrade

  expect(Object.is(ticks, 0)).toBe(true)
})

// Nothing is under way before the offer: nobody is waiting or upgrading and there are no ticks.
// What is done is kept. A save that says nothing about the offer is not offered.
test.each<[string, Record<string, unknown>]>([
  ['offered false', { offered: false }],
  ['no offered at all', {}],
])('with %s, nobody is waiting or upgrading, and done is kept', (_what, offer) => {
  const saved = { ...offer, queue: [NYC_03], current: NYC_02, ticks: 2, done: [NYC_01] }

  expect(upgradeOf(saved)).toEqual({ offered: false, queue: [], current: null, ticks: 0, done: [NYC_01], ...IMAGES_OK })
})

// What loads is valid, so loading it again changes nothing. That holds when a save is not offered
// because its offer was damaged, and not only when it said false.
test.each<[string, unknown]>([
  ['offered as text, with an upgrade under way', { ...UNDER_WAY, offered: 'yes' }],
  ['offered false, with an upgrade under way', { ...UNDER_WAY, offered: false }],
  [
    'a machine in all three places',
    { ...UNDER_WAY, queue: [NYC_01, NYC_02], current: NYC_01, done: [NYC_01] },
  ],
  ['ticks past the last', { ...UNDER_WAY, ticks: UPGRADE_TICKS + 5 }],
  ['ticks and nobody upgrading', { ...UNDER_WAY, current: null }],
  ['names that are not names', { ...UNDER_WAY, queue: [NYC_03, 7, '', NYC_03], done: [null, NYC_01] }],
  ['queue as text', { ...UNDER_WAY, queue: 'x' }],
])('upgrade saved with %s loads the same when it is loaded again', (_what, upgrade) => {
  const first = upgradeOf(upgrade)

  // What loads first is a whole upgrade state, so the second load has something to be compared with.
  expect(Object.keys(first).sort()).toEqual([
    'current', 'done', 'imageTicks', 'imagesFound', 'offered', 'pullFailed', 'queue', 'ticks',
  ])
  expect(upgradeOf(first)).toEqual(first)
})

test('keeps only the fields that are known, and a name like __proto__ is just a name', () => {
  // Written as text, because an object literal would take "__proto__" for its parent. The names
  // are ones a plain object already has, which a list that tracked names in one would take as seen.
  const state = loadSaved(
    `{"golive":${STARTED_JSON},"upgrade":{"offered":true,"extra":1,` +
      '"queue":["__proto__","constructor","toString","constructor"],' +
      '"current":"valueOf","done":["hasOwnProperty"]}}',
  )

  expect(state.upgrade).toEqual({
    offered: true, queue: ['__proto__', 'constructor', 'toString'], current: 'valueOf', ticks: 0,
    done: ['hasOwnProperty'], ...IMAGES_OK,
  })
})

test('keeps the upgrade through a reload', () => {
  const upgrade = {
    offered: true, queue: [NYC_03, NYC_04], current: NYC_02, ticks: 3, done: [NYC_01], ...IMAGES_OK,
  }
  updateState((s) => ({ ...s, golive: LIVE_GOLIVE, upgrade }))
  const saved = getState()
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  // Loading an empty store first makes the next load read the string, as the tests above do.
  resetNetworkAgent()
  getState()
  const reloaded = loadSaved(raw)

  expect(reloaded).not.toBe(saved)
  expect(reloaded.upgrade).toEqual(upgrade)
  expect(reloaded).toEqual(saved)
})

test('Reset empties it: nothing is offered and nobody is waiting, upgrading or done', () => {
  const upgrade = {
    offered: true, queue: [NYC_03], current: NYC_02, ticks: 1, done: [NYC_01], ...IMAGES_OK,
  }
  updateState((s) => ({ ...s, upgrade }))
  expect(getState().upgrade.offered).toBe(true)

  resetNetworkAgent()

  expect(getState().upgrade).toEqual(NOT_OFFERED)
  expect(localStorage.getItem(NETWORK_AGENT_KEY)).toBeNull()
})

// Recovery from a machine that stops responding (step 8): which machines have failed, the
// replacement that is waiting to join, whether Support may read the saved setup, the version of
// it that the last replacement restored, with the machine it replaced, the machines replaced so far,
// and the failed machines whose work a failover machine took over. The six fields are repaired on
// their own, and so is each name in the lists, each field of the replacement and each takeover.
const recoveryOf = (recovery: unknown) => loadSaved(JSON.stringify({ recovery })).recovery
const NO_RECOVERY: RecoveryState = {
  failed: [], replacing: null, shareWithSupport: false, restored: null, replaced: [], takeovers: [],
}
const REPLACING_02 = { name: NYC_02, token: REPLACEMENT_TOKEN, ticks: 2 }
const RESTORED_02 = { version: 14, machine: NYC_02 }
const TAKEOVER_04 = {
  failed: NYC_04, by: NYC_03, role: 'flow' as const, slot: 0, version: 14, when: '2 days ago',
}
const RECOVERING: RecoveryState = {
  failed: [NYC_02, NYC_04], replacing: REPLACING_02, shareWithSupport: true, restored: RESTORED_02,
  replaced: [NYC_02, NYC_02], takeovers: [TAKEOVER_04],
}

test('a save without recovery loads at the default', () => {
  const state = loadSaved('{"status":"setup"}')

  expect(state.status).toBe('setup')
  expect(state.recovery).toEqual(NO_RECOVERY)
})

test.each(['[]', '{}', '"x"', '5', 'true', 'null'])('loads recovery saved as %s at the default', (value) => {
  const state = loadSaved(`{"status":"setup","recovery":${value}}`)

  expect(state.status).toBe('setup')
  expect(state.recovery).toEqual(NO_RECOVERY)
})

test('a save with failed machines and a replacement keeps it whole', () => {
  expect(recoveryOf(RECOVERING)).toEqual(RECOVERING)
})

// The two values the mocks use for a replacement: it takes 6 ticks to join, and the command for the
// new machine has a token of its own, which is not the one the first machine joined with.
test('a replacement takes 6 ticks to join, with the token nrjt-acme-2b6d90e4c1f7', () => {
  expect([REPLACE_WAIT_TICKS, REPLACEMENT_TOKEN]).toEqual([6, 'nrjt-acme-2b6d90e4c1f7'])
  expect(REPLACEMENT_TOKEN).not.toBe(JOIN_TOKEN)
})

// The list of failed machines. Each entry is kept or dropped on its own, and a value that is not a
// list has nobody in it. A name is text that is not empty. The list holds names, not machines:
// whether a joined machine has that name is for the logic to ask, which skips a name it does not know.
// Every test from here damages one field of a recovery that has two machines failed and a
// replacement on its way, so the others show they are kept.
test.each(['x', 5, true, null, {}])('recovery saved with failed as %j has none failed', (failed) => {
  expect(recoveryOf({ ...RECOVERING, failed })).toEqual({ ...RECOVERING, failed: [] })
})

test.each<[string, unknown[], string[]]>([
  ['names are kept, in the order they failed', [NYC_04, NYC_01, NYC_03], [NYC_04, NYC_01, NYC_03]],
  [
    'entries that are not names are dropped, and the names are kept',
    [NYC_02, 7, '', null, NYC_03, [], {}, true, NYC_04],
    [NYC_02, NYC_03, NYC_04],
  ],
  [
    'a name listed twice is kept once, where it first is',
    [NYC_03, NYC_02, NYC_03, NYC_04, NYC_02],
    [NYC_03, NYC_02, NYC_04],
  ],
  ['a list of nothing but entries that are not names is empty', [7, '', null, [], {}, true], []],
])('failed: %s', (_what, failed, expected) => {
  expect(recoveryOf({ ...RECOVERING, failed }).failed).toEqual(expected)
})

// The machines replaced so far. Each entry is kept or dropped on its own, as in the list of failed
// machines, and a value that is not a list has none replaced. Unlike that list, this one is a record
// of what happened, oldest first, and not a set of names: a machine that was replaced twice is
// listed twice, so a name that comes again is kept where it comes.
test.each(['x', 5, true, null, {}])('recovery saved with replaced as %j has none replaced', (replaced) => {
  expect(recoveryOf({ ...RECOVERING, replaced })).toEqual({ ...RECOVERING, replaced: [] })
})

test.each<[string, unknown[], string[]]>([
  ['a machine replaced twice is listed twice', [NYC_02, NYC_02], [NYC_02, NYC_02]],
  [
    'names are kept in the order they were replaced, repeats and all',
    [NYC_04, NYC_02, NYC_04, NYC_01, NYC_02, NYC_02],
    [NYC_04, NYC_02, NYC_04, NYC_01, NYC_02, NYC_02],
  ],
  [
    'entries that are not names are dropped, and the names are kept',
    [NYC_02, 7, '', null, NYC_03, [], {}, true, NYC_02],
    [NYC_02, NYC_03, NYC_02],
  ],
  ['a list of nothing but entries that are not names is empty', [7, '', null, [], {}, true], []],
  ['an empty list stays empty', [], []],
])('replaced: %s', (_what, replaced, expected) => {
  expect(recoveryOf({ ...RECOVERING, replaced }).replaced).toEqual(expected)
})

test('a recovery saved before replaced existed loads with none replaced, and the rest is kept', () => {
  const saved = {
    failed: [NYC_04], replacing: REPLACING_02, shareWithSupport: true, restored: RESTORED_02,
  }

  expect(recoveryOf(saved)).toEqual({ ...saved, replaced: [], takeovers: [] })
})

// The takeovers: for each failed machine whose work a failover machine took over, the machine that
// took it (`by`), the role and slot it took, and the saved version it was restored from with when
// that version was saved. Each entry is kept or dropped on its own, and a value that is not a list
// has none, as a save made before takeovers existed has. An entry needs both names, a role with work
// to take over (a failover machine has none) and a slot that is a whole number from 0 up. A failed
// machine is taken over once, so a name listed again is kept where it first is. Only the six fields
// are kept.
test.each([undefined, 'x', 5, true, null, {}])('takeovers saved as %j load as none', (takeovers) => {
  expect(recoveryOf({ ...RECOVERING, takeovers })).toEqual({ ...RECOVERING, takeovers: [] })
})

test.each<[string, unknown[], RecoveryState['takeovers']]>([
  ['entries that are not objects are dropped', [7, 'x', null, [], TAKEOVER_04], [TAKEOVER_04]],
  [
    'an entry without both names is dropped',
    [{ ...TAKEOVER_04, failed: '' }, { ...TAKEOVER_04, by: 7 }, { slot: 0 }, TAKEOVER_04],
    [TAKEOVER_04],
  ],
  [
    'an entry whose role has no work to take over is dropped',
    [{ ...TAKEOVER_04, role: 'failover' }, { ...TAKEOVER_04, role: 'poller' }, TAKEOVER_04],
    [TAKEOVER_04],
  ],
  [
    'an entry whose slot is not a whole number from 0 up is dropped',
    [{ ...TAKEOVER_04, slot: -1 }, { ...TAKEOVER_04, slot: 1.5 }, { ...TAKEOVER_04, slot: '0' }],
    [],
  ],
  [
    'a failed machine listed again is kept where it first is',
    [TAKEOVER_04, { failed: NYC_04, by: NYC_01, role: 'snmp', slot: 3 }],
    [TAKEOVER_04],
  ],
  ['only the six fields are kept', [{ ...TAKEOVER_04, ticks: 3 }], [TAKEOVER_04]],
  ['every role with work is kept', [
    { ...TAKEOVER_04, failed: NYC_01, role: 'snmp', slot: 11 },
    { ...TAKEOVER_04, failed: NYC_02, role: 'syslog', slot: 1 },
  ], [
    { ...TAKEOVER_04, failed: NYC_01, role: 'snmp', slot: 11 },
    { ...TAKEOVER_04, failed: NYC_02, role: 'syslog', slot: 1 },
  ]],
])('takeovers are repaired: %s', (_what, takeovers, expected) => {
  expect(recoveryOf({ ...RECOVERING, takeovers }).takeovers).toEqual(expected)
})

// The version is a whole number from 1 up and when it was saved is text. One without the other can't
// be told, so a takeover with either one damaged, or saved before they were kept, loads with neither,
// and its banner cites the latest saved version (failover.ts).
test.each<[string, Record<string, unknown>]>([
  ['version 0', { version: 0 }],
  ['a version that is not whole', { version: 1.5 }],
  ['a version as text', { version: '14' }],
  ['no time', { when: '' }],
  ['a time that is not text', { when: 5 }],
  ['neither, as before they were kept', { version: undefined, when: undefined }],
])('a takeover saved with %s loads with no version', (_what, damage) => {
  const takeovers = [{ ...TAKEOVER_04, ...damage }]
  expect(recoveryOf({ ...RECOVERING, takeovers }).takeovers).toEqual([
    { ...TAKEOVER_04, version: null, when: null },
  ])
})

// A replacement is the name of the failed machine it takes the place of, with a token and the ticks
// it has waited. Without a name there is nobody it could be for, so it is no replacement, whether
// the whole of it is damaged or only its name.
test.each<[string, unknown]>([
  ['text', 'x'],
  ['a number', 5],
  ['true', true],
  ['null', null],
  ['a list', [NYC_02]],
  ['an empty object', {}],
  ['an object with no name', { token: REPLACEMENT_TOKEN, ticks: 2 }],
  ['a name that is a number', { ...REPLACING_02, name: 7 }],
  ['a name that is null', { ...REPLACING_02, name: null }],
  ['a name that is a list', { ...REPLACING_02, name: [NYC_02] }],
  ['a name that is empty text', { ...REPLACING_02, name: '' }],
])('recovery saved with replacing as %s has no replacement, and the rest is kept', (_what, replacing) => {
  expect(recoveryOf({ ...RECOVERING, replacing })).toEqual({ ...RECOVERING, replacing: null })
})

// The token is the one of the replacement whatever the save holds, because the mocks have only that.
test.each<[string, Record<string, unknown>]>([
  ['another token', { token: 'nrjt-acme-0123456789ab' }],
  ['the token the first machine joined with', { token: JOIN_TOKEN }],
  ['a token that is a number', { token: 7 }],
  ['a token that is null', { token: null }],
  ['a token that is empty text', { token: '' }],
  ['no token', {}],
])('a replacement saved with %s has the token of the replacement', (_what, token) => {
  const replacing = { name: NYC_02, ticks: 2, ...token }

  expect(recoveryOf({ ...RECOVERING, replacing }).replacing).toEqual(REPLACING_02)
})

// The ticks of a replacement that is waiting go from 0 up to 5. At the sixth tick (REPLACE_WAIT_TICKS)
// the machine has joined and there is no replacement, so no saved state holds 6. A count that is too
// high is taken as the last.
test.each([0, 1, 2, 3, 4, 5])('keeps a replacement saved with %i ticks', (ticks) => {
  const { replacing } = recoveryOf({ ...RECOVERING, replacing: { ...REPLACING_02, ticks } })

  expect(replacing).toEqual({ ...REPLACING_02, ticks })
})

test.each([6, 9, 99, Number.MAX_SAFE_INTEGER])('a replacement saved with %i ticks has 5, the last', (ticks) => {
  const { replacing } = recoveryOf({ ...RECOVERING, replacing: { ...REPLACING_02, ticks } })

  expect(replacing).toEqual({ ...REPLACING_02, ticks: 5 })
})

// The ticks are JSON text, because JSON.stringify would save infinity as null and -0 as 0, and
// neither would reach the normalizer.
test.each<[string, string]>([
  ['a negative number', '-1'],
  ['a fraction', '1.5'],
  ['text', '"2"'],
  ['null', 'null'],
  ['true', 'true'],
  ['a list', '[2]'],
  ['an object', '{"ticks":2}'],
  ['infinity', '1e999'], // JSON.parse turns this into Infinity
  ['too big to count on', '1e300'],
])('a replacement saved with ticks as %s has 0 ticks, and the rest is kept', (_what, ticks) => {
  const saved = `{"recovery":{"failed":["${NYC_02}"],"replacing":{"name":"${NYC_02}","ticks":${ticks}}}}`

  expect(loadSaved(saved).recovery).toEqual({
    ...NO_RECOVERY, failed: [NYC_02], replacing: { ...REPLACING_02, ticks: 0 },
  })
})

test('a replacement saved with negative zero ticks has 0, and not -0, which prints as "-0"', () => {
  const saved = `{"recovery":{"replacing":{"name":"${NYC_02}","ticks":-0}}}` // JSON.parse keeps the sign
  const ticks = loadSaved(saved).recovery.replacing?.ticks

  expect(Object.is(ticks, 0)).toBe(true)
})

// "Share with New Relic Support" is off until the customer turns it on, so a value that is not true
// or false is off.
test.each([true, false])('keeps shareWithSupport saved as %j', (shareWithSupport) => {
  expect(recoveryOf({ ...RECOVERING, shareWithSupport }).shareWithSupport).toBe(shareWithSupport)
})

test.each(['yes', 'true', 1, 0, null, [], {}])('shareWithSupport saved as %j is off', (value) => {
  expect(recoveryOf({ ...RECOVERING, shareWithSupport: value })).toEqual({
    ...RECOVERING, shareWithSupport: false,
  })
})

// The last replacement is the version of the saved setup it was restored from, and the machine it
// replaced. The version is one in the history, which starts at 1, so it is a whole number from 1 up that
// can be counted on, and the machine is named by text that is not empty. One without the other is not a
// replacement that can be told about, so it is none. The values that JSON.stringify would change
// (infinity, -0) are JSON text.
test.each([1, 2, 14, 9999, Number.MAX_SAFE_INTEGER])('keeps restored saved with version %i', (version) => {
  const restored = { version, machine: NYC_03 }

  expect(recoveryOf({ ...RECOVERING, restored }).restored).toEqual(restored)
})

test.each<[string, string]>([
  ['the old shape, a number', '14'],
  ['text', '"14"'],
  ['null', 'null'],
  ['true', 'true'],
  ['a list', '[14]'],
  ['an empty object', '{}'],
  ['a version and no machine', '{"version":14}'],
  ['a machine and no version', `{"machine":"${NYC_02}"}`],
])('recovery saved with restored as %s has none restored, and the rest is kept', (_what, restored) => {
  const saved = `{"recovery":{"failed":["${NYC_02}"],"shareWithSupport":true,"restored":${restored}}}`

  expect(loadSaved(saved).recovery).toEqual({ ...NO_RECOVERY, failed: [NYC_02], shareWithSupport: true })
})

test.each<[string, string]>([
  ['zero', '0'],
  ['negative zero', '-0'],
  ['a negative number', '-3'],
  ['a fraction', '14.5'],
  ['text', '"14"'],
  ['null', 'null'],
  ['true', 'true'],
  ['a list', '[14]'],
  ['an object', '{"number":14}'],
  ['infinity', '1e999'], // JSON.parse turns this into Infinity
  ['too big to count on', '1e300'],
])('restored saved with version as %s has none restored, even with a machine', (_what, version) => {
  const saved = `{"recovery":{"failed":["${NYC_02}"],"restored":{"version":${version},"machine":"${NYC_02}"}}}`

  expect(loadSaved(saved).recovery).toEqual({ ...NO_RECOVERY, failed: [NYC_02] })
})

test.each<[string, unknown]>([
  ['a number', 2],
  ['null', null],
  ['true', true],
  ['a list', [NYC_02]],
  ['an object', { name: NYC_02 }],
  ['empty text', ''],
])('restored saved with machine as %s has none restored, even with a version', (_what, machine) => {
  const restored = { version: 14, machine }

  expect(recoveryOf({ ...RECOVERING, restored })).toEqual({ ...RECOVERING, restored: null })
})

test('a field that is missing takes its default, and the others are kept', () => {
  expect(recoveryOf({ shareWithSupport: true })).toEqual({ ...NO_RECOVERY, shareWithSupport: true })
  expect(recoveryOf({ failed: [NYC_02] })).toEqual({ ...NO_RECOVERY, failed: [NYC_02] })
  expect(recoveryOf({ restored: RESTORED_02 })).toEqual({ ...NO_RECOVERY, restored: RESTORED_02 })
  expect(recoveryOf({ replaced: [NYC_03, NYC_03] })).toEqual({
    ...NO_RECOVERY, replaced: [NYC_03, NYC_03],
  })
  expect(recoveryOf({ replacing: { name: NYC_02 } })).toEqual({
    ...NO_RECOVERY, replacing: { name: NYC_02, token: REPLACEMENT_TOKEN, ticks: 0 },
  })
})

// The fields do not depend on one another. Whether the machine a replacement is for is listed as
// failed, or is a joined machine at all, is for the logic to ask, which skips a name it does not know.
test('a replacement is kept whether or not its machine is listed as failed', () => {
  const saved = { failed: [NYC_04], replacing: REPLACING_02 }

  expect(recoveryOf(saved)).toEqual({ ...NO_RECOVERY, ...saved })
})

// What loads is valid, so loading it again changes nothing.
test.each<[string, unknown]>([
  ['failed as text', { ...RECOVERING, failed: 'x' }],
  ['names that are not names', { ...RECOVERING, failed: [NYC_03, 7, '', NYC_03, null] }],
  ['a replacement with no name', { ...RECOVERING, replacing: { ticks: 2 } }],
  ['a replacement with another token', { ...RECOVERING, replacing: { ...REPLACING_02, token: 'x' } }],
  ['a replacement with ticks past the last', { ...RECOVERING, replacing: { ...REPLACING_02, ticks: 9 } }],
  ['shareWithSupport as text', { ...RECOVERING, shareWithSupport: 'yes' }],
  ['restored as the old shape, a number', { ...RECOVERING, restored: 14 }],
  ['restored with version 0', { ...RECOVERING, restored: { ...RESTORED_02, version: 0 } }],
  ['restored with no machine', { ...RECOVERING, restored: { version: 14, machine: '' } }],
  ['replaced as text', { ...RECOVERING, replaced: 'x' }],
  ['replaced with names that are not names', { ...RECOVERING, replaced: [NYC_03, 7, '', NYC_03, null] }],
  ['damaged takeovers', { ...RECOVERING, takeovers: [7, { ...TAKEOVER_04, version: 0 }] }],
])('recovery saved with %s loads the same when it is loaded again', (_what, recovery) => {
  const first = recoveryOf(recovery)

  // What loads first is a whole recovery state, so the second load has something to be compared with.
  expect(Object.keys(first).sort()).toEqual([
    'failed', 'replaced', 'replacing', 'restored', 'shareWithSupport', 'takeovers',
  ])
  expect(recoveryOf(first)).toEqual(first)
})

test('keeps only the fields that are known, and a name like __proto__ is just a name', () => {
  // Written as text, because an object literal would take "__proto__" for its parent. The names are
  // ones a plain object already has, which a list that tracked names in one would take as seen.
  const state = loadSaved(
    '{"recovery":{"extra":1,"failed":["__proto__","constructor","toString","constructor"],' +
      '"replacing":{"name":"valueOf","extra":1,"ticks":1},"shareWithSupport":true,' +
      '"restored":{"version":3,"machine":"hasOwnProperty","extra":1},' +
      '"replaced":["__proto__","constructor","constructor"],' +
      '"takeovers":[{"failed":"__proto__","by":"constructor","role":"snmp","slot":0,"version":3,' +
      '"when":"today","extra":1}]}}',
  )

  expect(state.recovery).toEqual({
    failed: ['__proto__', 'constructor', 'toString'],
    replacing: { name: 'valueOf', token: REPLACEMENT_TOKEN, ticks: 1 },
    shareWithSupport: true,
    restored: { version: 3, machine: 'hasOwnProperty' },
    replaced: ['__proto__', 'constructor', 'constructor'],
    takeovers: [
      { failed: '__proto__', by: 'constructor', role: 'snmp', slot: 0, version: 3, when: 'today' },
    ],
  })
})

test('keeps the recovery through a reload', () => {
  updateState((s) => ({ ...s, recovery: RECOVERING }))
  const saved = getState()
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  // Loading an empty store first makes the next load read the string, as the tests above do.
  resetNetworkAgent()
  getState()
  const reloaded = loadSaved(raw)

  expect(reloaded).not.toBe(saved)
  expect(reloaded.recovery).toEqual(RECOVERING)
  expect(reloaded).toEqual(saved)
})

test('Reset empties it: nothing has failed, nothing is being replaced and sharing is off', () => {
  updateState((s) => ({ ...s, recovery: RECOVERING }))
  expect(getState().recovery.failed).toEqual([NYC_02, NYC_04])

  resetNetworkAgent()

  expect(getState().recovery).toEqual(NO_RECOVERY)
  expect(localStorage.getItem(NETWORK_AGENT_KEY)).toBeNull()
})

// The setup history (step 8): the versions of the saved setup, oldest first, as a log that only grows.
// A version is the journey step that made it, the item within that step (a rule's id, a profile's id,
// a machine's name, or the step's own id), its text, and whether it was saved today. Each version is
// repaired on its own, so one that is damaged is dropped and the others are kept.
const historyOf = (history: unknown) => loadSaved(JSON.stringify({ history })).history
const NO_HISTORY: HistoryState = { versions: [] }
const EXCLUDED_1: SavedVersion = {
  step: 'excluded', key: 'rule-1', what: 'Excluded phones by MAC vendor Polycom', today: false,
}
const CUSTOMIZED_RUCKUS: SavedVersion = {
  step: 'customized', key: 'ruckus-icx', what: 'Customized the Ruckus ICX profile', today: false,
}
const REPLACED_02: SavedVersion = { step: 'replaced', key: NYC_02, what: `Replaced ${NYC_02}`, today: true }
const VERSIONS: SavedVersion[] = [EXCLUDED_1, CUSTOMIZED_RUCKUS, REPLACED_02, REPLACED_02]

test('a save without a history loads with no versions', () => {
  const state = loadSaved('{"status":"setup"}')

  expect(state.status).toBe('setup')
  expect(state.history).toEqual(NO_HISTORY)
})

test.each(['[]', '{}', '"x"', '5', 'true', 'null'])('loads history saved as %s with no versions', (value) => {
  const state = loadSaved(`{"status":"setup","history":${value}}`)

  expect(state.status).toBe('setup')
  expect(state.history).toEqual(NO_HISTORY)
})

test('a save with versions keeps them as saved, in the order saved, with the repeat', () => {
  expect(historyOf({ versions: VERSIONS })).toEqual({ versions: VERSIONS })
})

test.each(['x', 5, true, null, {}])('history saved with versions as %j has no versions', (versions) => {
  expect(historyOf({ versions })).toEqual(NO_HISTORY)
})

// A version is kept when it is an object whose step, key and what are text that is not empty. Any
// other entry is dropped, and the good ones beside it stay, in their order.
test.each<[string, unknown]>([
  ['text', 'x'],
  ['a number', 7],
  ['true', true],
  ['null', null],
  ['a list', [EXCLUDED_1.step, EXCLUDED_1.key, EXCLUDED_1.what]],
  ['an empty object', {}],
  ['an object with an empty what', { ...EXCLUDED_1, what: '' }],
  ['an object with no what', { step: EXCLUDED_1.step, key: EXCLUDED_1.key, today: false }],
  ['an object with a what that is a list', { ...EXCLUDED_1, what: [EXCLUDED_1.what] }],
  ['an object with an empty key', { ...EXCLUDED_1, key: '' }],
  ['an object with no key', { step: EXCLUDED_1.step, what: EXCLUDED_1.what, today: false }],
  ['an object with a key that is null', { ...EXCLUDED_1, key: null }],
  ['an object with an empty step', { ...EXCLUDED_1, step: '' }],
  ['an object with no step', { key: EXCLUDED_1.key, what: EXCLUDED_1.what, today: false }],
  ['an object with a step that is a number', { ...EXCLUDED_1, step: 3 }],
])('a version saved as %s is dropped, and the others are kept', (_what, damaged) => {
  const versions = [CUSTOMIZED_RUCKUS, damaged, REPLACED_02]

  expect(historyOf({ versions })).toEqual({ versions: [CUSTOMIZED_RUCKUS, REPLACED_02] })
})

test('a list of nothing but versions that are damaged has no versions', () => {
  const versions = ['x', 7, null, {}, [], { ...EXCLUDED_1, what: '' }, { ...EXCLUDED_1, key: 4 }]

  expect(historyOf({ versions })).toEqual(NO_HISTORY)
})

// Whether a version was saved today is true or false, and false when the save holds anything else,
// or nothing. The version is kept either way, because it was saved, whatever the save says of when.
test.each([true, false])('keeps a version saved with today as %j', (today) => {
  expect(historyOf({ versions: [{ ...REPLACED_02, today }] })).toEqual({
    versions: [{ ...REPLACED_02, today }],
  })
})

test.each(['yes', 'true', 1, 0, null, [], {}])(
  'a version saved with today as %j is kept, as not today',
  (today) => {
    expect(historyOf({ versions: [{ ...REPLACED_02, today }] })).toEqual({
      versions: [{ ...REPLACED_02, today: false }],
    })
  },
)

test('a version saved without today is kept, as not today', () => {
  const { step, key, what } = REPLACED_02

  expect(historyOf({ versions: [{ step, key, what }] })).toEqual({
    versions: [{ ...REPLACED_02, today: false }],
  })
})

// The log only grows, so the order the versions were saved in is the order they load in. A version
// the same as an earlier one is a version of its own, because the same change can be saved twice, so
// no repeat is dropped.
test('versions load in the order saved, and a repeat is kept where it comes', () => {
  const versions = [REPLACED_02, EXCLUDED_1, REPLACED_02, REPLACED_02, CUSTOMIZED_RUCKUS, EXCLUDED_1]

  expect(historyOf({ versions }).versions).toEqual(versions)
  expect(historyOf({ versions }).versions).toHaveLength(6)
})

test('keeps only the fields that are known, and a step like __proto__ is just a step', () => {
  // Written as text, because an object literal would take "__proto__" for its parent.
  const state = loadSaved(
    '{"history":{"extra":1,"versions":[{"step":"__proto__","key":"constructor","what":"toString",' +
      '"today":true,"extra":1}]}}',
  )

  expect(state.history).toEqual({
    versions: [{ step: '__proto__', key: 'constructor', what: 'toString', today: true }],
  })
})

// What loads is valid, so loading it again changes nothing.
test.each<[string, unknown]>([
  ['versions as text', { versions: 'x' }],
  [
    'versions that are damaged among good ones',
    { versions: [EXCLUDED_1, 7, { ...REPLACED_02, what: '' }, REPLACED_02] },
  ],
  ['a version with today as text', { versions: [{ ...REPLACED_02, today: 'yes' }] }],
  ['a version with a field that is not known', { versions: [{ ...EXCLUDED_1, extra: 1 }] }],
])('history saved with %s loads the same when it is loaded again', (_what, history) => {
  const first = historyOf(history)

  // What loads first is a whole history, so the second load has something to be compared with.
  expect(Object.keys(first)).toEqual(['versions'])
  expect(historyOf(first)).toEqual(first)
})

test('keeps the history through a reload', () => {
  updateState((s) => ({ ...s, history: { versions: VERSIONS } }))
  const saved = getState()
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  // Loading an empty store first makes the next load read the string, as the tests above do.
  resetNetworkAgent()
  getState()
  const reloaded = loadSaved(raw)

  expect(reloaded).not.toBe(saved)
  expect(reloaded.history).toEqual({ versions: VERSIONS })
  expect(reloaded).toEqual(saved)
})

test('Reset empties it: the log has no versions and nothing is saved', () => {
  updateState((s) => ({ ...s, history: { versions: VERSIONS } }))
  expect(getState().history.versions).toHaveLength(4)

  resetNetworkAgent()

  expect(getState().history).toEqual(NO_HISTORY)
  expect(localStorage.getItem(NETWORK_AGENT_KEY)).toBeNull()
})

// The store saves every change after it has gone past the recorder (recordVersions in
// logic/history.ts), so from go live on, any change that makes a version adds it to the log, whichever
// screen made the change. The sample setup is taken to the press of Start monitoring a change at a
// time, as the screens do it.
// The region is picked before the agent connects, as no machine joins before one is.
const pickRegion = (s: NetworkAgentState): NetworkAgentState => setInstallRegion(s, 'US')

function startMonitoringInTheStore(): void {
  for (const change of [
    startSetup, pickRegion, connectAgentNow, filledSample, startDiscovery, skipDiscovery,
    // The ticks give the first machine its role, which the start needs.
    (s: NetworkAgentState) => startRoles(settle(s)),
  ]) updateState(change)
}

test('a change saved while live adds its version to the log, and the versions before it stay', () => {
  startMonitoringInTheStore()
  const before = getState().history.versions
  // The sample's two rules are versions too, between the discovery and the start.
  expect(before.map(({ step }) => step)).toEqual([
    'installed', 'chose', 'discovered', 'excluded', 'excluded', 'started',
  ])

  updateState((s) => addExclusionRule(s, 'mac-vendor', 'Polycom'))

  const after = getState().history.versions
  expect(after).toHaveLength(before.length + 1)
  expect(after.slice(0, before.length)).toEqual(before)
  expect(after[after.length - 1].what).toMatch(/^Excluded /)
  expect(after[after.length - 1].today).toBe(true)
  // It is what was saved, and not only what the store holds.
  expect(JSON.parse(localStorage.getItem(NETWORK_AGENT_KEY) ?? '{}').setups[0].history.versions).toEqual(after)
})

test('the log stays a draft until go live: a change before Start monitoring is no version', () => {
  const changes = [startSetup, pickRegion, connectAgentNow, filledSample, startDiscovery, skipDiscovery]
  for (const change of changes) updateState(change)
  updateState((s) => addExclusionRule(s, 'mac-vendor', 'Polycom'))

  expect(getState().golive.started).toBe(false)
  expect(getState().history.versions).toEqual([])
})

test('an update that changes nothing leaves the very state, and one that makes no version leaves the log', () => {
  startMonitoringInTheStore()
  const live = getState()
  const listener = vi.fn()
  const unsubscribe = subscribe(listener)

  updateState((s) => s)
  expect(getState()).toBe(live)
  expect(listener).not.toHaveBeenCalled()

  // A tick changes the state (the containers count up) and makes no version.
  updateState(advance)
  expect(listener).toHaveBeenCalledTimes(1)
  expect(getState()).not.toBe(live)
  expect(getState().history).toBe(live.history)
  unsubscribe()
})

test('Reset empties the log the store recorded, and the next go live starts it again', () => {
  startMonitoringInTheStore()
  updateState((s) => addExclusionRule(s, 'mac-vendor', 'Polycom'))
  expect(getState().history.versions).toHaveLength(7)

  resetNetworkAgent()
  expect(getState().history.versions).toEqual([])
  expect(localStorage.getItem(NETWORK_AGENT_KEY)).toBeNull()

  startMonitoringInTheStore()
  expect(getState().history.versions.map(({ step }) => step)).toEqual([
    'installed', 'chose', 'discovered', 'excluded', 'excluded', 'started',
  ])
})

// A replacement that joins is saved by the store as "Replaced ...", after the version it was restored
// from, which is the newest one before it and stays where it is.
test('a replacement saved through the store adds "Replaced ..." after the version it cites', () => {
  const second = 'nyc-netagent-02'
  startMonitoringInTheStore()
  updateState(joinMachine)
  const cited = getState().history.versions.length
  updateState((s) => failMachine(s, second))
  updateState((s) => startReplacement(s, second))
  for (let i = 0; i < REPLACE_WAIT_TICKS; i++) updateState(advance)

  const { history, recovery } = getState()
  expect(recovery.restored).toEqual({ version: cited, machine: second })
  expect(recovery.replaced).toEqual([second])
  expect(history.versions).toHaveLength(cited + 1)
  expect(history.versions[cited]).toEqual({
    step: 'replaced', key: '0', what: `Replaced ${second}`, today: true,
  })
})

// The fleet: which machine holds which role (SNMP polling, ping only, flow, syslog or failover), how
// many machines "Add every machine the plan needs" has still to join, whether the Demo's "Raise flow
// volume" is on, how far each machine's container has got since monitoring started, and which
// clusters the Demo has grown or put in another network. `roles` lists machine names in slot order,
// and a name is in one list only. The eight fields are repaired on their own, and so is each name. That
// every name is a saved machine is for the normalizer to decide after the slices (see the end of the
// cross-slice tests below).
const machineNamed = (name: string) => ({ ...FIRST_MACHINE, name })
const THREE_MACHINES = [NYC_01, NYC_02, NYC_03].map(machineNamed)
const NO_FLEET: FleetState = {
  roles: { snmp: [], ping: [], flow: [], syslog: [], failover: [] },
  joining: 0,
  flowRaised: false,
  containers: {},
  grownClusters: [],
  otherNetwork: [],
  commandRerun: {},
  secretUnreadable: [],
  removedClusters: {},
  heldKinds: {},
}
// These save the three machines beside the fleet, so that every name in it is a saved machine, and
// say monitoring has started, so that the containers in it are kept (see the cross-slice tests
// below).
const fleetOf = (fleet: unknown) =>
  loadSaved(JSON.stringify({ machines: THREE_MACHINES, golive: LIVE_GOLIVE, fleet })).fleet
const rolesOf = (roles: unknown) => fleetOf({ roles }).roles

test('a save from before the fleet loads with an empty fleet', () => {
  const state = loadSaved(JSON.stringify({
    status: 'setup', currentStep: 'monitor', machines: THREE_MACHINES, monitor: FILLED_MONITOR,
  }))

  expect(state.fleet).toEqual(NO_FLEET)
  // The rest of the save is kept.
  expect(state).toMatchObject({ status: 'setup', currentStep: 'monitor', machines: THREE_MACHINES })
  expect(state.monitor).toEqual(FILLED_MONITOR)
})

// Revision 2's additions put new fields in the state: the setup's mode, the data region, the proxy and
// the image registry, the upgrade's images found and failed pull, the clusters and their counter, the
// machines' clusters, the snapshot's clusters, the traps answer, the ping-only list, the Demo's device
// events, the ping only role, the grown clusters, the offline count, the secret manager and the two
// lists of machines it adds (to run the command again, and cut off from their secret). A save from before them has
// none, and loads with each at its default while everything it did save is kept. A save with no mode
// is advanced, and one with machines and no region is in US (the defaults of phase 01's Task 2 and 3).
test('a save from before the additions loads every new field at its default', () => {
  const kept: NetworkAgentState = {
    ...initialState(),
    status: 'setup',
    mode: 'advanced',
    currentStep: 'monitor',
    machines: THREE_MACHINES,
    install: { ...initialState().install, region: 'US' },
    monitor: FILLED_MONITOR,
    // The snapshot of a save from before has no clusters: the key is absent, not an empty list.
    discovery: { status: 'done', ticks: 60, snapshot: SNAPSHOT, extraScan: null },
    review: { ...EMPTY_REVIEW, nextRuleSeq: 4 },
    polling: {
      defaults: { ping: { on: true, seconds: 30 }, snmp: { on: true, seconds: 120 } },
      overrides: { 'ruckus-icx': { snmp: 30 } },
      offlineAfter: 3,
    },
    golive: LIVE_GOLIVE,
    fleet: {
      ...NO_FLEET, roles: { ...NO_FLEET.roles, snmp: [NYC_01], flow: [NYC_02], failover: [NYC_03] },
    },
  }
  // The save as the version before had it: none of the new fields.
  const before = JSON.parse(JSON.stringify(kept))
  delete before.mode
  delete before.install.region
  delete before.install.proxy
  delete before.install.registry
  delete before.upgrade.imagesFound
  delete before.upgrade.pullFailed
  delete before.monitor.clusters
  delete before.monitor.nextClusterSeq
  delete before.monitor.secretManager
  for (const machine of before.machines) delete machine.clusters
  delete before.review.pingOnly
  delete before.devices
  delete before.polling.offlineAfter
  delete before.fleet.roles.ping
  delete before.fleet.grownClusters
  delete before.fleet.otherNetwork
  delete before.fleet.commandRerun
  delete before.fleet.secretUnreadable
  const state = loadSaved(JSON.stringify(before))

  expect(state.mode).toBe('advanced')
  expect(state.install.region).toBe('US')
  // The same save with no machine has not picked one.
  expect(loadSaved('{"status":"setup"}').install.region).toBeNull()
  expect(state.install.proxy).toBe('')
  expect(state.install.registry).toEqual({ source: 'new-relic', address: '' })
  expect(state.upgrade.imagesFound).toBe(1)
  expect(state.upgrade.pullFailed).toBeNull()
  expect(state.monitor.clusters).toEqual([])
  expect(state.monitor.nextClusterSeq).toBe(1)
  expect(state.machines.map((m) => m.clusters)).toEqual([[], [], []])
  expect(state.discovery.snapshot).not.toHaveProperty('clusters')
  expect(state.review.pingOnly).toEqual([])
  expect(state.devices).toEqual({
    offline: [], snmpStopped: [], pingBlocked: [], credentialChanged: {}, refuseFailover: [],
    traps: { today: 0, unknownSenders: [] },
  })
  expect(state.polling.offlineAfter).toBe(3)
  expect(state.fleet.roles.ping).toEqual([])
  expect(state.fleet.grownClusters).toEqual([])
  expect(state.fleet.otherNetwork).toEqual([])
  expect(state.monitor.secretManager).toEqual({ kind: 'aws', vaultName: '', projectId: '' })
  expect([state.fleet.commandRerun, state.fleet.secretUnreadable]).toEqual([{}, []])
  expect(state).toEqual(kept)
})

test.each(['[]', '{}', '"x"', '5', 'true', 'null'])('a fleet saved as %s loads empty', (value) => {
  const state = loadSaved(`{"status":"setup","fleet":${value}}`)

  expect(state.status).toBe('setup')
  expect(state.fleet).toEqual(NO_FLEET)
})

test('keeps a valid fleet as it is', () => {
  const fleet: FleetState = {
    roles: { snmp: [NYC_01], ping: [], flow: [NYC_02], syslog: [], failover: [NYC_03] },
    joining: 4,
    flowRaised: true,
    containers: { [`snmp-0@${NYC_01}`]: 6, [`flow-0@${NYC_02}`]: 2, [`failover-0@${NYC_03}`]: 0 },
    grownClusters: ['stores', 'stores-north'],
    otherNetwork: [],
    commandRerun: { [NYC_01]: 'none', [NYC_02]: 'azure:acme-netops' },
    secretUnreadable: [NYC_03],
    removedClusters: {},
    heldKinds: {},
  }

  expect(fleetOf(fleet)).toEqual(fleet)
})

// The ping only role is given after SNMP polling, so a machine in both is kept in SNMP polling, and
// a ping only machine's container is saved as `ping-<slot>@<machine>`.
test('keeps a ping only machine and its container', () => {
  const fleet = fleetOf({
    roles: { snmp: [NYC_01], ping: [NYC_01, NYC_02] },
    containers: { [`ping-0@${NYC_02}`]: 3, [`ping-0@${NYC_01}`]: 1 },
  })

  expect(fleet.roles).toEqual({ ...NO_FLEET.roles, snmp: [NYC_01], ping: [NYC_02] })
  expect(fleet.containers).toEqual({ [`ping-0@${NYC_02}`]: 3, [`ping-0@${NYC_01}`]: 1 })
})

// The names of a role are in slot order, which is the order they were given. They are not sorted,
// and a role can have several machines.
test('keeps the names of a role in the order saved', () => {
  const roles = { snmp: [NYC_03, NYC_01], ping: [], flow: [NYC_02], syslog: [], failover: [] }

  expect(rolesOf(roles)).toEqual(roles)
})

// A save with the defects a hand edit can leave, all at once. A role that is not a list, or is
// missing, has nobody. In a list, an entry that is not a name is dropped, and so is a name that is
// repeated, or that an earlier role has already: a machine is kept in the first role it is in, the
// roles ranking in the order they are given. Each of the five fields is repaired on its own.
test('repairs a hand-edited fleet', () => {
  const state = loadSaved(JSON.stringify({
    machines: THREE_MACHINES,
    fleet: {
      roles: {
        snmp: [NYC_01, '', 7, null, NYC_01, NYC_02], // an empty name, a number, null, a repeat
        flow: [NYC_02, NYC_03], // NYC_02 is in snmp already, so only NYC_03 stays
        syslog: NYC_03, // not a list
        // no failover
      },
      joining: -1,
      flowRaised: 'yes',
      containers: [3],
    },
  }))

  expect(state.fleet).toEqual({
    roles: { snmp: [NYC_01, NYC_02], ping: [], flow: [NYC_03], syslog: [], failover: [] },
    joining: 0,
    flowRaised: false,
    containers: {},
    grownClusters: [],
    otherNetwork: [],
    commandRerun: {},
    secretUnreadable: [],
    removedClusters: {},
    heldKinds: {},
  })
})

test.each(['x', 5, true, null, {}])(
  'a role saved as %j has no machine, and the others are kept',
  (list) => {
    const roles = { snmp: [NYC_01], flow: list, syslog: [NYC_02], failover: [NYC_03] }

    expect(rolesOf(roles)).toEqual({
      snmp: [NYC_01], ping: [], flow: [], syslog: [NYC_02], failover: [NYC_03],
    })
  },
)

test.each(['x', 5, true, null, []])(
  'roles saved as %j are empty, and joining and flowRaised are kept',
  (roles) => {
    expect(fleetOf({ roles, joining: 3, flowRaised: true })).toEqual({
      ...NO_FLEET, joining: 3, flowRaised: true,
    })
  },
)

// A name is text that is not empty. An entry that is not one is dropped, and the names beside it
// stay in their order.
test.each<[string, unknown]>([
  ['an empty name', ''],
  ['a number', 7],
  ['true', true],
  ['null', null],
  ['a list', [NYC_01]],
  ['an object', { name: NYC_01 }],
])('drops %s from a role and keeps the names beside it', (_what, bad) => {
  expect(rolesOf({ snmp: [NYC_03, bad, NYC_01] }).snmp).toEqual([NYC_03, NYC_01])
})

test('keeps a name that is repeated in its list once, where it first is', () => {
  expect(rolesOf({ snmp: [NYC_02, NYC_01, NYC_02] }).snmp).toEqual([NYC_02, NYC_01])
})

// The saved order of the keys does not matter: the roles rank as they are given, snmp, ping, flow,
// syslog, failover, so a machine in several keeps its place in the first of them.
test('a machine in several roles is kept in the first one given, not the first saved', () => {
  const roles = rolesOf({
    failover: [NYC_01, NYC_02, NYC_03],
    syslog: [NYC_02, NYC_03],
    flow: [NYC_03],
  })

  expect(roles).toEqual({ ...NO_FLEET.roles, flow: [NYC_03], syslog: [NYC_02], failover: [NYC_01] })
})

// How many machines still have to join is a whole number from 0 up that can be counted on.
test.each([0, 1, 4, 99, Number.MAX_SAFE_INTEGER])('keeps joining saved as %i', (joining) => {
  expect(fleetOf({ joining }).joining).toBe(joining)
})

test.each<[string, string]>([
  ['below zero', '-1'],
  ['a fraction', '2.5'],
  ['text', '"3"'],
  ['null', 'null'],
  ['true', 'true'],
  ['a list', '[3]'],
  ['an object', '{}'],
  ['too big to count on', '9007199254740992'],
  ['too big to be a number, which saves as null', '1e999'],
])('joining saved as %s is 0', (_what, joining) => {
  expect(loadSaved(`{"fleet":{"joining":${joining}}}`).fleet.joining).toBe(0)
})

test('joining saved as negative zero is 0, and not -0, which prints as "-0"', () => {
  const { joining } = loadSaved('{"fleet":{"joining":-0}}').fleet // JSON.parse keeps the sign

  expect(Object.is(joining, 0)).toBe(true)
})

test.each([true, false])('keeps flowRaised saved as %j', (flowRaised) => {
  expect(fleetOf({ flowRaised }).flowRaised).toBe(flowRaised)
})

test.each(['yes', 'true', 1, 0, null, [], {}])('flowRaised saved as %j is off', (flowRaised) => {
  expect(fleetOf({ flowRaised }).flowRaised).toBe(false)
})

// The containers: once monitoring has started, each machine that holds a role runs a container, and
// `containers` counts the ticks each has run, by the key `<role>-<slot>@<machine>`, as in
// `snmp-0@nyc-netagent-01`. Each entry is repaired on its own, so one that is damaged is left out
// and the others are kept: a key that is not shaped like that, or ticks that are not a whole number
// from 0 up. Only the shape of a key is checked, not whether a machine holds that slot.
const containersOf = (containers: unknown) => fleetOf({ containers }).containers
const containerKey = (n: number) => `snmp-${n}@${NYC_01}`
const SOME_CONTAINERS = {
  [`snmp-0@${NYC_01}`]: 6, [`flow-0@${NYC_02}`]: 3, [`failover-0@${NYC_03}`]: 0,
}

test('keeps containers as they are saved', () => {
  expect(containersOf(SOME_CONTAINERS)).toEqual(SOME_CONTAINERS)
})

test.each(['x', 5, true, null, []])(
  'containers saved as %j are none, and the rest of the fleet is kept',
  (containers) => {
    expect(fleetOf({ joining: 3, containers })).toEqual({ ...NO_FLEET, joining: 3 })
  },
)

test('repairs containers: ticks that are not a whole number from 0 up are dropped', () => {
  expect(containersOf({
    [containerKey(0)]: 3,
    [containerKey(1)]: -1, // below zero
    [containerKey(2)]: 2.5, // a fraction
    [containerKey(3)]: '4', // text
    [containerKey(4)]: null,
    [containerKey(5)]: true,
    [containerKey(6)]: [1],
    [containerKey(7)]: {},
    [containerKey(8)]: 9007199254740992, // too big to count on
    [containerKey(9)]: 0,
  })).toEqual({ [containerKey(0)]: 3, [containerKey(9)]: 0 })
})

// A container is never further along than the last tick (CONTAINER_START_TICKS), where it stays, so
// a count that is too high is taken as the last.
test.each([0, 1, CONTAINER_START_TICKS - 1, CONTAINER_START_TICKS])(
  'keeps a container saved with %i ticks',
  (ticks) => {
    expect(containersOf({ [containerKey(0)]: ticks })).toEqual({ [containerKey(0)]: ticks })
  },
)

test.each([CONTAINER_START_TICKS + 1, 9, 99, Number.MAX_SAFE_INTEGER])(
  'a container saved with %i ticks has the last, CONTAINER_START_TICKS',
  (ticks) => {
    expect(containersOf({ [containerKey(0)]: ticks, [containerKey(1)]: 2 })).toEqual({
      [containerKey(0)]: CONTAINER_START_TICKS, [containerKey(1)]: 2,
    })
  },
)

test('a count saved as negative zero is 0 and one too big to be a number is dropped', () => {
  // JSON.parse keeps the sign of -0, which prints as "-0", and 1e999 is Infinity.
  const saved =
    `{"golive":${STARTED_JSON},"fleet":{"containers":` +
    `{"${containerKey(0)}":-0,"${containerKey(1)}":1e999}}}`
  const { containers } = loadSaved(saved).fleet

  expect(Object.keys(containers)).toEqual([containerKey(0)])
  expect(Object.is(containers[containerKey(0)], 0)).toBe(true)
})

test.each<[what: string, key: string]>([
  ['no role', `0@${NYC_01}`],
  ['a role that is not one', `cashier-0@${NYC_01}`],
  ['no slot', `snmp@${NYC_01}`],
  ['a slot that is not a number', `snmp-x@${NYC_01}`],
  ['a slot below zero', `snmp--1@${NYC_01}`],
  ['no machine', 'snmp-0@'],
  ['no @', `snmp-0-${NYC_01}`],
  ['no text', ''],
  ['a name an object inherits', 'constructor'],
])('a container keyed with %s is dropped, and the others are kept', (_what, key) => {
  expect(containersOf({ [key]: 3, ...SOME_CONTAINERS })).toEqual(SOME_CONTAINERS)
})

test('a container keyed __proto__ is dropped, and the prototype is left alone', () => {
  const saved =
    `{"golive":${STARTED_JSON},"fleet":{"containers":{"__proto__":3,"${containerKey(0)}":1}}}`
  const { containers } = loadSaved(saved).fleet

  expect(Object.keys(containers)).toEqual([containerKey(0)])
  expect(Object.getPrototypeOf(containers)).toBe(Object.prototype)
})

test('a field that is missing takes its default, and the others are kept', () => {
  expect(fleetOf({ joining: 3 })).toEqual({ ...NO_FLEET, joining: 3 })
  expect(fleetOf({ flowRaised: true })).toEqual({ ...NO_FLEET, flowRaised: true })
  expect(fleetOf({ roles: { flow: [NYC_02] } })).toEqual({
    ...NO_FLEET, roles: { ...NO_FLEET.roles, flow: [NYC_02] },
  })
  expect(fleetOf({ containers: { [`snmp-0@${NYC_01}`]: 2 } })).toEqual({
    ...NO_FLEET, containers: { [`snmp-0@${NYC_01}`]: 2 },
  })
})

test('keeps only the fields and the roles that are known, and __proto__ is just a key', () => {
  const saved =
    `{"machines":${JSON.stringify(THREE_MACHINES)},"fleet":{"roles":{"snmp":["${NYC_01}"],` +
    `"cashier":["${NYC_02}"],"__proto__":["${NYC_03}"]},"joining":1,"flowRaised":true,"extra":1}}`

  expect(loadSaved(saved).fleet).toEqual({
    ...NO_FLEET, roles: { ...NO_FLEET.roles, snmp: [NYC_01] }, joining: 1, flowRaised: true,
  })
})

test('keeps the fleet through a reload', () => {
  const fleet: FleetState = {
    roles: { snmp: [NYC_01, NYC_02], ping: [], flow: [NYC_03], syslog: [], failover: [] },
    joining: 2,
    flowRaised: true,
    containers: { [`snmp-0@${NYC_01}`]: 6, [`snmp-1@${NYC_02}`]: 3, [`flow-0@${NYC_03}`]: 0 },
    grownClusters: ['stores'],
    otherNetwork: [],
    commandRerun: { [NYC_02]: 'none' },
    secretUnreadable: [NYC_01],
    removedClusters: {},
    heldKinds: {},
  }
  // A region is picked before any machine joins, and a save with machines and none loads as US.
  updateState((s) => ({
    ...s, install: { ...s.install, region: 'US' }, machines: THREE_MACHINES, golive: LIVE_GOLIVE, fleet,
  }))
  const saved = getState()
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  // Loading an empty store first makes the next load read the string, as the tests above do.
  resetNetworkAgent()
  getState()
  const reloaded = loadSaved(raw)

  expect(reloaded).not.toBe(saved)
  expect(reloaded.fleet).toEqual(fleet)
  expect(reloaded).toEqual(saved)
})

test('Reset empties it: no role held, none joining, flow volume not raised, no container', () => {
  updateState((s) => ({
    ...s,
    machines: THREE_MACHINES,
    fleet: {
      roles: { ...NO_FLEET.roles, snmp: [NYC_01] },
      joining: 2,
      flowRaised: true,
      containers: { [`snmp-0@${NYC_01}`]: 4 },
      grownClusters: ['stores'],
      otherNetwork: ['stores'],
      commandRerun: { [NYC_01]: 'none' },
      secretUnreadable: [NYC_01],
      removedClusters: {},
      heldKinds: {},
    },
  }))
  expect(getState().fleet.roles.snmp).toEqual([NYC_01])

  resetNetworkAgent()

  expect(getState().fleet).toEqual(NO_FLEET)
  expect(localStorage.getItem(NETWORK_AGENT_KEY)).toBeNull()
})

// The machines that must run their command again are settled after every change the store takes
// (settleSecretAccess), whatever reducer made it. Each test writes one fixture: an advanced setup
// whose first machine has joined, with no credential kept in a secret manager.
const JOINED_FIRST = (): NetworkAgentState =>
  connectInRegion(startSetup({ ...initialState(), mode: 'advanced' }))

test('a change that keeps a credential in a secret manager lists the machine that joined before it', () => {
  updateState(JOINED_FIRST)
  expect(getState().machines.map((m) => m.name)).toEqual([NYC_01])
  expect(rerunMachines(getState())).toEqual([])

  updateState(fillSampleMonitor)

  expect(getState().fleet.commandRerun).toEqual({ [NYC_01]: 'none' })
  expect(rerunMachines(getState())).toEqual([NYC_01])
  // The list is saved with the setup, and comes back with it.
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  resetNetworkAgent()
  getState()
  expect(loadSaved(raw).fleet.commandRerun).toEqual({ [NYC_01]: 'none' })
})

test('a state written whole in one update keeps the list it holds', () => {
  const before = JOINED_FIRST()
  const listed = settleSecretAccess(before, fillSampleMonitor(before))
  expect(rerunMachines(listed)).toEqual([NYC_01])

  // The store holds a new setup with no machine and no secret manager, so the settings differ from
  // the fixture's and the setup it replaces has no machine to list: the list the fixture holds stays.
  updateState(() => listed)

  expect(getState().fleet.commandRerun).toEqual({ [NYC_01]: 'none' })
  expect(rerunMachines(getState())).toEqual([NYC_01])
})

// An upgrade can't be under way before monitoring has started, because the Demo offers it only
// after "Start monitoring". Neither slice sees the other, so the normalizer decides it after both
// are repaired: a save whose go-live part says monitoring has not started, or says it in a way that
// is damaged, which loads as not started, has nobody waiting or upgrading and no ticks, whatever
// its upgrade part holds. What was offered and what is done stay, as they do for an offer that says
// false.
test.each<[string, unknown]>([
  ['monitoring not started', { started: false, collectors: {} }],
  ['no go-live part', undefined],
  ['a go-live part as text', 'started'],
  ['started as text', { started: 'yes', collectors: {} }],
  ['started as null', { started: null, collectors: {} }],
])('a save with %s has nobody waiting or upgrading, offered and done kept', (_what, golive) => {
  const state = loadSaved(JSON.stringify({ golive, upgrade: UNDER_WAY }))

  expect(state.golive.started).toBe(false)
  expect(state.upgrade).toEqual({
    offered: true, queue: [], current: null, ticks: 0, done: [NYC_01], ...IMAGES_OK,
  })
})

test('a save with monitoring started keeps an upgrade that is under way', () => {
  const state = loadSaved(JSON.stringify({ golive: LIVE_GOLIVE, upgrade: UNDER_WAY }))

  expect(state.golive.started).toBe(true)
  expect(state.upgrade).toEqual(UNDER_WAY)
})

test('an upgrade cleared for want of a start loads the same when it is loaded again', () => {
  const first = loadSaved(JSON.stringify({ upgrade: UNDER_WAY }))
  expect(first.upgrade.current).toBeNull()

  expect(loadSaved(JSON.stringify(first))).toEqual(first)
})

// Nothing under way means nothing to clear: an offer and a list of machines done, saved before the
// start, load as they are.
test('a save that is not started but has nothing under way loads as it is', () => {
  const upgrade = { offered: true, queue: [], current: null, ticks: 0, done: [NYC_01], ...IMAGES_OK }

  expect(loadSaved(JSON.stringify({ upgrade })).upgrade).toEqual(upgrade)
})

// Step 3 works from a snapshot of step 2 taken when discovery starts, so a save that is past step 2
// without one has nothing for the later steps to stand on. It reopens on step 2 and starts again.
// The snapshot is the one the discovery slice holds once it is repaired, so a snapshot that is not
// whole counts as none. The steps after step 2 come from the setup steps themselves.
const PAST_STEP_2 = SETUP_STEPS.slice(stepIndex('monitor') + 1).map(({ key }) => key)

test('the steps after step 2 are discover, exclude, review and go-live', () => {
  expect(PAST_STEP_2).toEqual(['discover', 'exclude', 'review', 'go-live'])
})

test.each(PAST_STEP_2)('an old save on %s without a snapshot reopens on step 2', (step) => {
  const state = loadSaved(
    JSON.stringify({ status: 'setup', currentStep: step, monitor: FILLED_MONITOR }),
  )

  expect(state.currentStep).toBe('monitor')
  // Only the step moves back. What the customer filled in on step 2 stays.
  expect(state.monitor).toEqual(FILLED_MONITOR)
  expect(state.status).toBe('setup')
})

test('the state an old save reopens as is valid, so loading it again changes nothing', () => {
  const repaired = loadSaved('{"status":"setup","currentStep":"review"}')

  expect(repaired.currentStep).toBe('monitor')
  expect(loadSaved(JSON.stringify(repaired))).toEqual(repaired)
})

// An older version had a fifth step, "Unrecognized devices", between Review and customize and Go live.
// It is gone, and Review and customize is the fifth step now. A save left on the old step loads on
// Review and customize, with the rest of the save kept.
test('a save on the Unrecognized devices step loads on Review and customize', () => {
  const discovery = { status: 'done', ticks: 60, snapshot: SNAPSHOT, extraScan: null }
  const state = loadSaved(JSON.stringify({
    status: 'setup', currentStep: 'unrecognized', monitor: FILLED_MONITOR, discovery,
  }))

  expect(state.currentStep).toBe('review')
  expect(state.status).toBe('setup')
  expect(state.monitor).toEqual(FILLED_MONITOR)
  expect(state.discovery).toEqual(discovery)
  // What it loads as is a real step, so loading it again changes nothing.
  expect(loadSaved(JSON.stringify(state))).toEqual(state)
})

// The old step is past step 2 like the step it becomes, so it reopens on step 2 as that one does when
// the save has no discovery snapshot to stand on.
test('a save on the Unrecognized devices step without a snapshot reopens on step 2', () => {
  const state = loadSaved(JSON.stringify({ status: 'setup', currentStep: 'unrecognized' }))

  expect(state.currentStep).toBe('monitor')
})

// What a save holds under `discovery` when there is no usable snapshot in it. JSON.stringify leaves
// out a key whose value is undefined, so the first case is a save with no discovery key at all.
test.each<[string, unknown]>([
  ['no discovery', undefined],
  ['discovery as null', null],
  ['discovery as text', 'started'],
  ['discovery as a list', []],
  ['discovery without a snapshot', {}],
  ['a running discovery with a snapshot of null', { status: 'running', ticks: 3, snapshot: null }],
  ['a snapshot as text', { status: 'running', ticks: 3, snapshot: 'taken' }],
  [
    'a snapshot with no targets',
    { status: 'running', ticks: 3, snapshot: { ...SNAPSHOT, targetsText: undefined } },
  ],
  ['an idle discovery', { status: 'idle', ticks: 0, snapshot: SNAPSHOT }],
  ['a status that is not one of the three', { status: 'paused', ticks: 3, snapshot: SNAPSHOT }],
])('a save past step 2 with %s reopens on step 2', (_name, discovery) => {
  const saved = JSON.stringify({ status: 'setup', currentStep: 'review', discovery })

  expect(loadSaved(saved).currentStep).toBe('monitor')
})

// Every step past step 2, with a discovery that is running and with one that is done.
const STEP_AND_DISCOVERY = PAST_STEP_2.flatMap((step) => [
  [step, 'running', { status: 'running', ticks: 12, snapshot: SNAPSHOT, extraScan: null }] as const,
  [step, 'done', { status: 'done', ticks: 60, snapshot: SNAPSHOT, extraScan: null }] as const,
])

test.each(STEP_AND_DISCOVERY)(
  'keeps %s when discovery is %s and holds its snapshot',
  (step, _status, discovery) => {
    const state = loadSaved(JSON.stringify({ status: 'setup', currentStep: step, discovery }))

    expect(state.currentStep).toBe(step)
    expect(state.discovery).toEqual(discovery)
  },
)

// A role is held by a machine, so every name in a role has to be a machine of the save. The fleet
// slice can't see the machines, so the normalizer decides it after both are repaired: a name that
// no machine has is dropped from its role, and the names beside it stay in their order. Joining
// and the flow volume are not about machines, so they are kept.
test('drops role names that are not saved machines', () => {
  const state = loadSaved(JSON.stringify({
    machines: [machineNamed(NYC_01), machineNamed(NYC_02)],
    fleet: {
      roles: { snmp: [NYC_01, 'ghost'], flow: [NYC_03, NYC_02], syslog: [NYC_04], failover: [] },
      joining: 2,
      flowRaised: true,
    },
  }))

  expect(state.fleet).toEqual({
    ...NO_FLEET, roles: { ...NO_FLEET.roles, snmp: [NYC_01], flow: [NYC_02] },
    joining: 2,
    flowRaised: true,
  })
})

test('a save with no machines has nobody in a role, and keeps joining and the flow volume', () => {
  const roles = { snmp: [NYC_01], flow: [NYC_02], syslog: [], failover: [NYC_03] }
  const state = loadSaved(JSON.stringify({ fleet: { roles, joining: 3, flowRaised: true } }))

  expect(state.machines).toEqual([])
  expect(state.fleet).toEqual({ ...NO_FLEET, joining: 3, flowRaised: true })
})

// A machine that is dropped for being damaged is not a saved machine, so its role goes with it.
test('a machine dropped for being damaged loses its role', () => {
  const damaged = { ...machineNamed(NYC_02), vcpu: '4' }
  const roles = { snmp: [NYC_01], flow: [NYC_02], syslog: [], failover: [] }
  const state = loadSaved(JSON.stringify({ machines: [FIRST_MACHINE, damaged], fleet: { roles } }))

  expect(state.machines).toEqual([FIRST_MACHINE])
  expect(state.fleet.roles).toEqual({ ...NO_FLEET.roles, snmp: [NYC_01] })
})

// No container runs before monitoring has started, because the containers come up with the start
// ("Start monitoring", startRoles in logic/containers.ts). Neither slice sees the other, so the
// normalizer decides it after both are repaired: a save whose go-live part says monitoring has not
// started, or says it in a way that is damaged, which loads as not started, has no containers,
// whatever its fleet holds. The roles, joining and the flow volume are kept.
const FLEET_WITH_CONTAINERS = {
  roles: { snmp: [NYC_01], ping: [], flow: [], syslog: [], failover: [NYC_03] },
  joining: 2,
  flowRaised: true,
  containers: SOME_CONTAINERS,
  grownClusters: [],
  otherNetwork: [],
  commandRerun: {},
  secretUnreadable: [],
  removedClusters: {},
  heldKinds: {},
}

test.each<[string, unknown]>([
  ['monitoring not started', { started: false, collectors: {}, baseline: null }],
  ['no go-live part', undefined],
  ['a go-live part as text', 'started'],
  ['started as text', { started: 'yes', collectors: {} }],
  ['started as null', { started: null, collectors: {} }],
])('a save with %s has no containers, and the rest of the fleet is kept', (_what, golive) => {
  const saved = JSON.stringify({ machines: THREE_MACHINES, golive, fleet: FLEET_WITH_CONTAINERS })
  const state = loadSaved(saved)

  expect(state.golive.started).toBe(false)
  expect(state.fleet).toEqual({ ...FLEET_WITH_CONTAINERS, containers: {} })
})

test('a save with monitoring started keeps its containers', () => {
  const saved = JSON.stringify({
    machines: THREE_MACHINES, golive: LIVE_GOLIVE, fleet: FLEET_WITH_CONTAINERS,
  })
  const state = loadSaved(saved)

  expect(state.golive.started).toBe(true)
  expect(state.fleet).toEqual(FLEET_WITH_CONTAINERS)
})

test('containers cleared for want of a start load the same when loaded again', () => {
  const saved = JSON.stringify({ machines: THREE_MACHINES, fleet: FLEET_WITH_CONTAINERS })
  const first = loadSaved(saved)
  expect(first.fleet.containers).toEqual({})

  expect(loadSaved(JSON.stringify(first))).toEqual(first)
})

test('the fleet a save is repaired to is valid, so loading it again changes nothing', () => {
  const roles = { snmp: [NYC_01, 'ghost'], flow: [NYC_01, NYC_02], syslog: 'x', failover: [NYC_04] }
  const containers = { [`snmp-0@${NYC_01}`]: 2, [`flow-0@${NYC_02}`]: -1, junk: 3 }
  const fleet = { roles, joining: 2, containers }
  const saved = JSON.stringify({ machines: THREE_MACHINES, golive: LIVE_GOLIVE, fleet })
  const repaired = loadSaved(saved)

  expect(repaired.fleet.roles).toEqual({ ...NO_FLEET.roles, snmp: [NYC_01], flow: [NYC_02] })
  expect(repaired.fleet.containers).toEqual({ [`snmp-0@${NYC_01}`]: 2 })
  expect(loadSaved(JSON.stringify(repaired))).toEqual(repaired)
})

test('getState returns the same object until the saved state changes', () => {
  const first = getState()
  expect(getState()).toBe(first)

  updateState((s) => ({ ...s, status: 'setup' }))
  const second = getState()
  expect(second).not.toBe(first)
  expect(getState()).toBe(second)

  localStorage.setItem(NETWORK_AGENT_KEY, '{"status":"live"}')
  const third = getState()
  expect(third).not.toBe(second)
  expect(third.status).toBe('live')
  expect(getState()).toBe(third)
})

test('resetNetworkAgent clears the key and notifies', () => {
  updateState((s) => ({ ...s, status: 'live' }))
  const listener = vi.fn()
  const unsubscribe = subscribe(listener)

  resetNetworkAgent()

  expect(localStorage.getItem(NETWORK_AGENT_KEY)).toBeNull()
  expect(listener).toHaveBeenCalledTimes(1)
  expect(getState()).toEqual(initialState())
  unsubscribe()
})

test('useNetworkAgent re-renders on updates', () => {
  const { result } = renderHook(() => useNetworkAgent())
  expect(result.current.status).toBe('empty')

  act(() => updateState((s) => ({ ...s, status: 'setup' })))
  expect(result.current.status).toBe('setup')

  const before = result.current
  act(() => updateState((s) => s))
  expect(result.current).toBe(before)

  act(() => resetNetworkAgent())
  expect(result.current.status).toBe('empty')
})

test('installCommand builds the four-line docker run command', () => {
  expect(installCommand('nrjt-acme-7f3a91c2e8d4')).toBe([
    'docker run -d --name nr-network-agent --restart unless-stopped \\',
    '  -v /var/run/docker.sock:/var/run/docker.sock \\',
    '  -e NR_JOIN_TOKEN=nrjt-acme-7f3a91c2e8d4 \\',
    '  newrelic/network-agent:latest',
  ].join('\n'))
})

test('sample data uses an en dash in account names and eight bullets in the masked token', () => {
  const enDash = String.fromCodePoint(0x2013)
  const bullet = String.fromCodePoint(0x2022)
  expect(ACCOUNTS).toEqual([`Acme Retail ${enDash} Production`, `Acme Retail ${enDash} Staging`])
  expect(MASKED_JOIN_TOKEN).toBe(`nrjt-${bullet.repeat(8)}`)
})

test('sample data for step 2 holds the flow and syslog ports, three ranges and two complete credentials', () => {
  expect([FLOW_PORT, SYSLOG_PORT]).toEqual([9995, 514])
  expect(SAMPLE_TARGETS_TEXT).toBe('10.10.0.0/16\n10.64.0.0/16\n10.200.0.0/16')
  expect(SAMPLE_CREDENTIALS).toEqual([
    { id: 'cred-1', version: 'v2c', community: 'acme-ro-7Rq2' },
    {
      id: 'cred-2',
      version: 'v3',
      user: 'nr-poller',
      authProtocol: 'SHA-256',
      authPassphrase: 'Acme-auth-2026',
      privProtocol: 'AES-256',
      privPassphrase: 'Acme-priv-2026',
    },
  ])
  // The presenter's Fill control must give a customer who can start discovery at once.
  expect(SAMPLE_CREDENTIALS.map(credentialProblem)).toEqual([null, null])
})
