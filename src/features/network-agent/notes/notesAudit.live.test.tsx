import { beforeEach, describe, expect, test } from 'vitest'
import { setNotesOn } from '../../../components/notes/notesStore'
import { initialState, updateAccount, updateState } from '../data/networkAgentStore'
import type { LiveNoteKey } from './liveNotes'
import { LIVE_NOTES } from './liveNotes'
import { networkAgentFeature } from '../networkAgent.feature'
import { expectPinned, once, renderRoutesAt } from '../testing'
import { changeDeviceCredentials } from '../logic/credentialAlerts'
import { refuseFailoverSample } from '../logic/fleetAlerts'
import { raiseFlowVolume } from '../logic/roleCapacity'
import { cutSecretAccess } from '../logic/secretAccess'
import { FLOW_PATH, OVERVIEW_PATH, SETUP_SUMMARY_PATH } from '../logic/setup'
import {
  accountOf, dcLive, dcPartlyLive, labLive, liveCompany, running, secretLive, startedFleet,
  withClustersLive,
} from '../logic/testStates'
import { offerUpgrade, releaseMissingVersion } from '../logic/upgrade'
import type { NetworkAgentState } from '../types'

// The notes audit of LIVE_NOTES, the notes on the running screens: the Overview's, the setup picker's in
// the header of the pages that have it, and the setup summary's. Revision 2's design (§4, "Notes to
// write") lists the notes that sit beside the UI, and the additions' §11 the ones that came with
// clusters, credentials, traps and ping. A note is only any use if a screen pins it, so each key of
// LIVE_NOTES has a case that opens the screen state where its element shows, with the notes on, and
// finds the note's card in the page's rail and its pin on the page. A key whose element moves, goes or
// loses its `Noted` fails its case, and a key with no case fails the check that every key is audited.
// The cases build their states from the Demo's reducers and testStates.ts, which is what the Demo's
// buttons do to a live setup. The other two lists have audits of their own: SETUP_NOTES in
// notes/notesAudit.test.tsx and NM_NOTES in src/features/network-management/notesAudit.test.tsx.

beforeEach(() => {
  localStorage.clear()
  setNotesOn(true)
})

// The feature's own routes, as the app mounts them.
const renderAt = (path: string) => renderRoutesAt(networkAgentFeature.routes, path)

// A screen state to audit: the page it is on, how the state is built, and, for the setup picker, a
// second setup beside it, since the picker is there only while the account has several.
interface Scenario {
  name: string
  path: string
  state: () => NetworkAgentState
  alongside?: () => NetworkAgentState
}

// A state is built once and shared by the cases that need it, since the store takes it by value.
const at = (
  name: string, path: string, state: () => NetworkAgentState, alongside?: () => NetworkAgentState,
): Scenario => ({ name, path, state: once(state), alongside: alongside && once(alongside) })

// Puts the scenario on the page.
function show({ path, state, alongside }: Scenario) {
  if (alongside) updateAccount(() => accountOf(state(), alongside()))
  else updateState(() => state())
  renderAt(path)
}

// The states several scenarios start from, built on first use: the whole fleet the plan asks for (23
// machines, which shares devices with an agent outside the setups), and Data center's setup, live, which
// keeps flow, syslog and traps on machines of its own.
const FLEET = once(startedFleet)
const DATA_CENTER = once(dcLive)

// The Overview, on the states the Demo's buttons bring its elements up in. A plain live setup has the
// machines' table, the devices line and the discovery line. The alerts and the shared devices' section
// need an event or a bigger fleet.
const OVERVIEW = at('the Overview of a live setup on three machines', OVERVIEW_PATH, running)
const UPGRADE_OFFERED = at(
  'the Overview with a new version on offer', OVERVIEW_PATH, () => offerUpgrade(running()),
)
const UPGRADE_WAITING = at(
  "the Overview of an upgrade waiting for the company registry's images", OVERVIEW_PATH,
  () => releaseMissingVersion(liveCompany()),
)
const SHARED_DEVICES = at(
  'the Overview of the whole fleet, which an agent outside the setups also monitors', OVERVIEW_PATH, FLEET,
)
const CAPACITY_ALERT = at(
  'the Overview of the whole fleet with its flow volume raised', OVERVIEW_PATH,
  () => raiseFlowVolume(FLEET()),
)

// Data center's setup: its machines' table names the clusters they work for, and with traps in force the
// Traps line shows. The Demo's events bring up the other alerts on it, and a cluster that is short of
// machines has a capacity alert of its own.
const DATA_CENTER_OVERVIEW = at("the Overview of Data center's setup", OVERVIEW_PATH, DATA_CENTER)
const CLUSTER_ALERT = at(
  "the Overview with a capacity alert for Data center's flow", OVERVIEW_PATH, dcPartlyLive,
)
const CLUSTERS_WAITING = at(
  'the Overview of clusters that wait for their first machines', OVERVIEW_PATH, withClustersLive,
)
const CREDENTIAL_ALERT = at(
  'the Overview after devices change their credential', OVERVIEW_PATH,
  () => changeDeviceCredentials(DATA_CENTER()),
)
const ACCESS_LIST_PROBLEM = at(
  'the Overview with devices that refuse the failover machine', OVERVIEW_PATH,
  () => refuseFailoverSample(DATA_CENTER()),
)
const SECRET_ALERT = at(
  "the Overview with a machine that can't read a secret", OVERVIEW_PATH, () => cutSecretAccess(secretLive()),
)

// The setup picker is in the title row of the Overview, Profiles and Flow, and of the Overview before
// setup is done, while the account has a second setup (the Lab). The setup summary has the Edit links.
const PICKER_OVERVIEW = at('the Overview of an account with two setups', OVERVIEW_PATH, running, labLive)
const PICKER_PROFILES = at(
  'Profiles of an account with two setups', '/network-agent/profiles', running, labLive,
)
const PICKER_FLOW = at('Flow of an account with two setups', FLOW_PATH, running, labLive)
const PICKER_BEFORE_SETUP = at(
  'the Overview before setup, of an account with two setups', OVERVIEW_PATH, initialState, labLive,
)
const SUMMARY = at('the setup summary of a live setup', SETUP_SUMMARY_PATH, running)

// A key and the state where its element shows. The Clusters note has three elements, a cluster's
// capacity alert, which carries it when there is one, else the machines' table, when a row names its
// cluster, else the first problem of a cluster that waits for its machine (clustersNotePin); the
// picker's has one per page.
interface LiveCase {
  key: LiveNoteKey
  at: Scenario
}
const on = (scenario: Scenario, ...keys: LiveNoteKey[]): LiveCase[] =>
  keys.map((key) => ({ key, at: scenario }))

const LIVE_CASES: LiveCase[] = [
  ...on(
    OVERVIEW, 'overviewMachines', 'overviewFailover', 'overviewDiscovery', 'liveDeviceStatus',
    'liveDevicesLine',
  ),
  ...on(UPGRADE_OFFERED, 'overviewUpgrade'),
  ...on(UPGRADE_WAITING, 'liveUpgradeImages'),
  ...on(SHARED_DEVICES, 'overviewShared'),
  ...on(CAPACITY_ALERT, 'overviewCapacity'),
  ...on(DATA_CENTER_OVERVIEW, 'liveClusters', 'liveTraps'),
  ...on(CLUSTER_ALERT, 'liveClusters'),
  ...on(CLUSTERS_WAITING, 'liveClusters'),
  ...on(CREDENTIAL_ALERT, 'liveCredentialAlerts'),
  ...on(ACCESS_LIST_PROBLEM, 'liveAccessLists'),
  ...on(SECRET_ALERT, 'liveSecretAccess'),
  ...on(PICKER_OVERVIEW, 'headerPicker'),
  ...on(PICKER_PROFILES, 'headerPicker'),
  ...on(PICKER_FLOW, 'headerPicker'),
  ...on(PICKER_BEFORE_SETUP, 'headerPicker'),
  ...on(SUMMARY, 'summaryEdit'),
]

// The first case to open a scenario builds its state, which is shared after that: the whole fleet's and
// Data center's join two dozen machines and tick through discovery, which takes longer than vitest's 5 s
// under load on a busy machine, so every case has more.
const SLOW_CASE_MS = 30_000

describe('LIVE_NOTES', () => {
  test.each(LIVE_CASES)('$key is pinned on $at.name', ({ key, at: scenario }) => {
    show(scenario)

    expectPinned(LIVE_NOTES[key])
  }, SLOW_CASE_MS)

  test('every key of LIVE_NOTES has a case, and no case is for a key the list lacks', () => {
    expect(LIVE_CASES.length).toBeGreaterThan(0) // else the comparison below proves nothing
    expect([...new Set(LIVE_CASES.map(({ key }) => key))].sort()).toEqual(Object.keys(LIVE_NOTES).sort())
  })
})
