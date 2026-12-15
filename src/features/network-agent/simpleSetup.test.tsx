import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { TestRouter } from '../../test/router'
import { setNotesOn } from '../../components/notes/notesStore'
import { getState, updateState } from './data/networkAgentStore'
import { SAMPLE_CREDENTIALS, SAMPLE_SECRET } from './data/sampleData'
import { startRoles } from './logic/containers'
import { changeDeviceCredentials } from './logic/credentialAlerts'
import { stopSnmpOnDevices, takeDevicesOffline } from './logic/deviceStatus'
import { skipDiscovery, startDiscovery } from './logic/discovery'
import { draftedProfilePath } from './logic/draftedProfile'
import { mergeDraftPr } from './logic/drafts'
import { moveToPingOnly } from './logic/exclusions'
import { failMachine } from './logic/failover'
import { refuseFailoverSample } from './logic/fleetAlerts'
import { addEveryMachine } from './logic/joining'
import { removeCredential } from './logic/monitor'
import { saveCustomizedProfile } from './logic/profileEditor'
import { startReplacement } from './logic/recovery'
import {
  FLOW_PATH, OVERVIEW_PATH, SETUP_STEPS, SETUP_SUMMARY_PATH, completeStep, setupPath,
} from './logic/setup'
import { advance } from './logic/simulation'
import type { Change } from './logic/testStates'
import {
  COMPANY_REGISTRY, customizedOf, dcJoined, nameOf, sampleReady, settle, withPingOnly,
} from './logic/testStates'
import { sendTraps } from './logic/traps'
import { NetworkAgentDemoControls } from './NetworkAgentDemoControls'
import { OverviewPage } from './overview/OverviewPage'
import { SetupSummaryPage } from './overview/SetupSummaryPage'
import { DraftedProfilePage } from './review/DraftedProfilePage'
import { FlowPage } from './review/FlowPage'
import { ProfilesPage } from './review/ProfilesPage'
import { SetupPage } from './setup/SetupPage'
import type { Cluster, NetworkAgentState } from './types'

// Spec §10: a simple setup shows none of advanced's parts, not even folded away, and an advanced setup
// with a cluster and the company's registry shows them. This walks the screens of the sample in each
// kind of setup: the six setup steps, the Profiles page, the screen of a drafted profile and, once the
// setup is live, its summary, its Overview and its Flow page, the last two with the Demo's events
// applied. Each screen is read as the text it shows with the notes off, the words of an advanced part
// are looked for in it, and the buttons and lists that are not words are looked for in the DOM.

// With the notes off a screen has only its own words, and the Notes switch says so.
beforeEach(() => {
  localStorage.clear()
  setNotesOn(false)
})

const PROFILES = '/network-agent/profiles'
const STEPS = SETUP_STEPS.map(({ key }) => key)
// The draft whose pull request is #482, in use and not yet merged, so its screen has View pull request
// and, in an advanced setup, Edit in profile builder.
const DRAFT = draftedProfilePath('ruckus-icx-8200-48pf', PROFILES)

// The pages the test opens, at the addresses the app routes them to.
function open(state: NetworkAgentState, path: string) {
  updateState(() => state)
  return render(
    <TestRouter initialEntries={[path]}>
      <Routes>
        <Route path="/network-agent/setup/:step" element={<SetupPage />} />
        <Route path={SETUP_SUMMARY_PATH} element={<SetupSummaryPage />} />
        <Route path={PROFILES} element={<ProfilesPage />} />
        <Route path="/network-agent/profiles/:profileId/draft" element={<DraftedProfilePage />} />
        <Route path={OVERVIEW_PATH} element={<OverviewPage />} />
        <Route path={FLOW_PATH} element={<FlowPage />} />
      </Routes>
    </TestRouter>,
  )
}

// What a part can say besides its text: the names and hints it carries for a reader that doesn't see
// them, and what a field holds.
const NAMING = ['aria-label', 'title', 'placeholder', 'alt']
const FIELDS = 'input, textarea, select'

// Everything a screen says: its text, those names and hints, and the values of its fields.
function wordsOf(container: HTMLElement): string {
  const named = [...container.querySelectorAll(NAMING.map((name) => `[${name}]`).join(', '))]
    .flatMap((e) => NAMING.map((name) => e.getAttribute(name)))
  const held = [...container.querySelectorAll<HTMLInputElement>(FIELDS)].map((field) => field.value)
  return [container.textContent, ...named, ...held].join('\n')
}

// Both setups are the sample with its traps on, discovery run to the end and every draft in use, with
// a Local profile made by customizing (the Ruckus ICX switches') and the Northlink draft merged, so the
// profiles table has a row for each of Customize, Edit and Reset to standard, as ProfilesTable.test.tsx
// builds it. Setup is saved on Go live, so each of the six steps opens.
function customized(s: NetworkAgentState): NetworkAgentState {
  const local = saveCustomizedProfile(s, 'ruckus-icx', customizedOf(114, 4))
  return STEPS.reduce((now, key) => completeStep(now, key), mergeDraftPr(local, 'northlink-lte-200'))
}

// A simple setup, as every new setup is, with every machine its plan asks for joined, so that step 6
// shows each machine's address.
function simpleSetup(): NetworkAgentState {
  const ready = sampleReady()
  const traps = { ...ready, monitor: { ...ready.monitor, traps: true } }
  const discovered = settle(skipDiscovery(startDiscovery(traps)))
  return settle(addEveryMachine(customized(discovered)))
}

// What the Demo's Fill in gives Data center in an advanced setup (SAMPLE_CLUSTERS), written out here on
// top of withDataCenter's cluster: its own SNMPv3 user, a Never scan list and an IP exclusion of its own.
// Its flow (4,000 records a second) and syslog (800 messages a second) are the ones withDataCenter gives it.
const DATA_CENTER_OWN: Partial<Cluster> = {
  credentials: 'own',
  ownCredentials: [{
    id: 'data-center-cred-1', version: 'v3', user: 'dc-poller', authProtocol: 'SHA',
    authPassphrase: 'dc-auth-pass', privProtocol: 'AES', privPassphrase: 'dc-priv-pass',
  }],
  nextCredentialSeq: 2,
  neverScanText: '10.10.8.61-10.10.8.110',
  excludeText: '10.10.19.0/27',
}

// The sample's credentials with the SNMPv3 user, cred-2, kept in the secret manager, which is how the fill
// of an advanced setup has them. The sample is filled as a simple setup here, whose fill types the user in,
// so the advanced setup says it in step 2 before its discovery, where a secret has to be to be in force.
const SECRET_CREDENTIALS = SAMPLE_CREDENTIALS.map((c) =>
  c.id === 'cred-2' ? { id: 'cred-2', version: 'v3' as const, secretName: SAMPLE_SECRET.name } : c)

// An advanced setup: Data center beside the company's registry and cred-2 in AWS Secrets Manager, with
// Data center's machines joined. The mode and the registry come after the fill and discovery, so nothing
// the fills of other phases add comes in under them.
function advancedSetup(): NetworkAgentState {
  const set = customized(dcJoined({ credentials: SECRET_CREDENTIALS }, DATA_CENTER_OWN))
  return {
    ...set, mode: 'advanced', install: { ...set.install, registry: { ...COMPANY_REGISTRY } },
  }
}

// The setup live: every machine joined and monitoring started, as 07 builds its live states. A start
// that is refused fails the test, as a setup that is quietly not live has no summary to look at.
function live(s: NetworkAgentState): NetworkAgentState {
  const started = startRoles(settle(addEveryMachine(s)))
  if (!started.golive.started) throw new Error('the setup could not start monitoring')
  return settle(started)
}

// The words of the advanced parts a simple setup doesn't show, each with what it is. The last looks for
// anything that names a cluster at all, since a simple setup has none, and so catches what the list
// before it doesn't think of.
const ADVANCED_WORDS: Array<[string, RegExp]> = [
  ['the registry section', /Where machines get the agent's images/],
  ['the Clusters section', /Clusters \(optional\)/],
  ['Add cluster', /Add cluster/],
  ['Save cluster', /Save cluster/],
  ['the machines for clusters', /Machines for clusters/],
  [
    'the credentials line about clusters',
    /Tried on devices in no cluster, and in clusters that use the setup's credentials/,
  ],
  ['the command heading for devices in no cluster', /Run this on each machine for devices in no cluster/],
  [
    'a role row split by cluster',
    /(SNMP polling|Flow|Syslog) · (Devices in no cluster|Other devices|Data center)/,
  ],
  ["a cluster's devices to point", /Point [^']+'s devices here/],
  ['the cluster parameter', /NR_CLUSTERS=/],
  // A cluster's addresses are 10.3<r>.<seq>.<h>. The test's setup is the account's first, so every
  // address of a simple setup is 10.20.0.<h>.
  ['a cluster address', /(?<![\d.])10\.3\d\.\d{1,3}\.\d{1,3}/],
  ["a cluster's line in the summary", /Cluster [^:\n]+:/],
  ['an Images line', /Images:/],
  ['Edit in profile builder', /Edit in profile builder/],
  // Phase 16: a credential in a secret manager is advanced only, so a simple setup shows no choice of it,
  // no line about it in the summary, no firewall rule for it and no placeholder in a command.
  ['the secret manager choice', /In your secret manager/],
  ["the summary's secret manager line", /Secret manager:/],
  ['the secret manager rule', /secretsmanager\./],
  ["a secret manager's placeholder in a command", /\$YOUR_/],
  // Customize and Reset to standard are the buttons of a profile's row. "Review and customize", the
  // saved setup's "Customized Ruckus ICX switches" and "customizing" are not them: the capital C and the
  // missing d tell them apart. The text of a page runs its parts together, so no word boundary is asked.
  ['Customize', /Customize(?!d)/],
  ['Reset to standard', /Reset to standard/],
  ['a word about a cluster', /cluster/i],
]

// The parts of ADVANCED_WORDS that these words show, by name.
const advancedIn = (words: string): string[] =>
  ADVANCED_WORDS.filter(([, pattern]) => pattern.test(words)).map(([name]) => name)

// The page's profiles table, which step 5 and the Profiles page both hold.
const profilesTable = (container: HTMLElement) =>
  container.querySelector<HTMLTableElement>('table[aria-label="Profiles"]')

// Each different word on a button in the table's rows, sorted, and how many lists of Ping or SNMP the
// table has. The buttons are found in the DOM and not by role, so a button that is hidden is counted.
const buttonsIn = (table: HTMLElement): string[] =>
  [...new Set([...table.querySelectorAll('button')].map((b) => b.textContent ?? ''))].sort()
const listsIn = (table: HTMLElement) => table.querySelectorAll('select, [role="combobox"]').length

// Each setup is built once for the tests that read it: a state is never changed, only replaced.
const once = <T,>(make: () => T) => {
  let made: T | undefined
  return () => (made ??= make())
}
const simple = once(simpleSetup)
const advanced = once(advancedSetup)

// The pages of the simple half: the six steps, the Profiles page and the drafted profile's screen.
const PAGES: Array<[string, string]> = [
  ...SETUP_STEPS.map(({ key, label }, i): [string, string] => [`step ${i + 1}, ${label}`, setupPath(key)]),
  ['the Profiles page', PROFILES],
  ["a drafted profile's screen", DRAFT],
]

test.each(PAGES)('a simple setup shows no part of an advanced one on %s', (_name, path) => {
  const view = open(simple(), path)
  expect(advancedIn(wordsOf(view.container))).toEqual([])
})

// A simple setup has no clusters, so step 2 has no way to add one and no section to put it in.
test("a simple setup's step 2 has no Add cluster and no Clusters section", () => {
  open(simple(), setupPath('monitor'))
  expect(screen.getByRole('heading', { name: 'Tell us what to monitor' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Add cluster/ })).not.toBeInTheDocument()
  expect(screen.queryByText('Clusters (optional)')).not.toBeInTheDocument()
})

// Step 4's Cluster column is there when a cluster is in force (clustersInForce) and not by the setup's
// mode, so a simple setup, which has none in force, has no column for it.
test("a simple setup's step 4 has no Cluster column", () => {
  open(simple(), setupPath('exclude'))
  expect(screen.getByRole('columnheader', { name: 'Vendor' })).toBeInTheDocument()
  expect(screen.getByRole('columnheader', { name: 'Model' })).toBeInTheDocument()
  expect(screen.queryByRole('columnheader', { name: 'Vendor and model' })).not.toBeInTheDocument()
  expect(screen.queryByRole('columnheader', { name: /Cluster/ })).not.toBeInTheDocument()
})

// The exclusions are in both kinds of setup: step 2 keeps Never scan and Exclude IP ranges, with the line
// that sends rules by MAC vendor or hostname to step 4, and step 4 has the rules with Add rule.
function expectExclusions(state: NetworkAgentState) {
  const step2 = open(state, setupPath('monitor'))
  expect(screen.getByRole('textbox', { name: /^Never scan/ })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Exclude IP ranges (optional)' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Add range' })).toBeInTheDocument()
  expect(screen.getByText('Rules by MAC vendor or hostname come in step 4, once devices are found.'))
    .toBeInTheDocument()
  step2.unmount()
  open(state, setupPath('exclude'))
  expect(screen.getByRole('heading', { name: 'Exclusion rules' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Add rule' })).toBeInTheDocument()
}

test("a simple setup still has step 2's Never scan and IP exclusions and step 4's exclusion rules", () => {
  expectExclusions(simple())
})

// Step 5 and the Profiles page hold one table: a simple setup's says which profile each device got, with
// no Customize, Edit or Reset to standard and no Ping or SNMP list. The Local profile made by customizing
// is in it, read-only, and the draft keeps its View drafted profile. The offline count is in both kinds of
// setup, so the list of missed pings stays.
test.each([['step 5', setupPath('review')], ['the Profiles page', PROFILES]])(
  "a simple setup's table of profiles on %s has no buttons or lists of customizing", (_name, path) => {
    const view = open(simple(), path)
    const table = profilesTable(view.container)
    if (table === null) throw new Error('the page has no table of profiles')
    expect(buttonsIn(table)).toEqual(['View drafted profile'])
    expect(listsIn(table)).toBe(0)
    expect(table).toHaveTextContent('Ruckus ICX switches (Acme)')
    for (const word of ['Customize', 'Reset to standard', 'Default']) {
      expect(table.textContent).not.toContain(word)
    }
    expect(screen.getByRole('combobox', { name: 'Missed pings before offline' })).toBeInTheDocument()
  },
)

// Step 6 of a simple setup: one row for each role, one command for every machine, and the setup's own
// addresses, 10.20.0.<h>, for the traps, the flow machines and the syslog machines.
test("a simple setup's step 6 has a row for each role and the setup's own addresses", () => {
  const view = open(simple(), setupPath('go-live'))
  const roles = [...within(screen.getByRole('table', { name: 'What to provision' })).getAllByRole('row')]
    .slice(1).map((row) => row.firstElementChild?.textContent)
  expect(roles).toEqual(['SNMP polling', 'Flow', 'Syslog', 'Failover'])
  expect(screen.getByRole('region', { name: 'Run this on each machine' })).toBeInTheDocument()
  const words = wordsOf(view.container)
  for (const address of ['10.20.0.23', '10.20.0.31', '10.20.0.38', '10.20.0.41', '10.20.0.42']) {
    expect(words, address).toContain(address)
  }
})

// The summary exists only once monitoring has started. It is Task 4's page too (its Setup type line),
// so this reads only the words that name a cluster, the Images line and the addresses.
test("a simple setup's summary shows no part of an advanced one", () => {
  const view = open(live(simple()), SETUP_SUMMARY_PATH)
  expect(screen.getByRole('heading', { name: 'Setup summary' })).toBeInTheDocument()
  expect(advancedIn(wordsOf(view.container))).toEqual([])
})

// The Overview shows a command only when a machine has stopped and its replacement is asked for, so that
// is the Overview this reads. Its command is the first install's, which carries a secret manager's access
// settings and rule when one is in use, and a simple setup has none.
test("a simple setup's Overview, with a machine being replaced, shows no part of an advanced one", () => {
  const up = live(simple())
  const view = open(startReplacement(advance(failMachine(up, nameOf(2))), nameOf(2)), OVERVIEW_PATH)
  expect(screen.getByText(/^Replacing nyc-netagent-02\./)).toBeInTheDocument()
  expect(view.container.querySelector('pre')).toHaveTextContent('docker run')
  expect(advancedIn(wordsOf(view.container))).toEqual([])
})

// ---- The advanced half

test("an advanced setup's step 1 asks where machines get the agent's images", () => {
  open(advanced(), setupPath('install'))
  expect(screen.getByText("Where machines get the agent's images")).toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: 'Registry address' })).toHaveValue(COMPANY_REGISTRY.address)
})

test("an advanced setup's step 2 lists its clusters with Add cluster, and its credentials line says so", () => {
  open(advanced(), setupPath('monitor'))
  expect(screen.getByText('Clusters (optional)')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '+ Add cluster' })).toBeInTheDocument()
  expect(screen.getByText(/^Data center · 10\.10\.0\.0\/20/)).toBeInTheDocument()
  expect(screen.getByText("Tried on devices in no cluster, and in clusters that use the setup's credentials."))
    .toBeInTheDocument()
})

// Add cluster and Edit open the cluster's screen in place of step 2 (it has no address of its own), and
// the screen of a saved cluster has the cluster's own Never scan and Exclude IP ranges and its own
// SNMPv3 user.
test("an advanced setup's Edit opens Data center's screen with its own lists and user", async () => {
  const user = userEvent.setup()
  open(advanced(), setupPath('monitor'))
  await user.click(screen.getByRole('button', { name: 'Edit Data center' }))
  expect(screen.getByRole('heading', { name: 'What to monitor › Edit cluster' })).toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: /^Never scan/ })).toHaveValue('10.10.8.61-10.10.8.110')
  expect(screen.getByRole('textbox', { name: /^Exclude IP ranges/ })).toHaveValue('10.10.19.0/27')
  expect(screen.getByDisplayValue('dc-poller')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Save cluster' })).toBeInTheDocument()
})

test("an advanced setup's Add cluster opens the screen for a new cluster", async () => {
  const user = userEvent.setup()
  open(advanced(), setupPath('monitor'))
  await user.click(screen.getByRole('button', { name: '+ Add cluster' }))
  expect(screen.getByRole('heading', { name: 'What to monitor › Add cluster' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Save cluster' })).toBeInTheDocument()
})

test("an advanced setup keeps the exclusions of step 2 and step 4", () => {
  expectExclusions(advanced())
})

// Step 4 has a Cluster column once a cluster is in force.
test("an advanced setup's step 4 has a Cluster column", () => {
  open(advanced(), setupPath('exclude'))
  expect(screen.getByRole('columnheader', { name: 'Cluster' })).toBeInTheDocument()
})

// The same table in an advanced setup has the buttons and the lists a simple one hasn't.
test.each([['step 5', setupPath('review')], ['the Profiles page', PROFILES]])(
  "an advanced setup's table of profiles on %s has Customize, Edit, Reset to standard and the lists", (_name, path) => {
    const view = open(advanced(), path)
    const table = profilesTable(view.container)
    if (table === null) throw new Error('the page has no table of profiles')
    expect(buttonsIn(table)).toEqual(['Customize', 'Edit', 'Reset to standard', 'View drafted profile'])
    expect(listsIn(table)).toBeGreaterThan(0)
    expect(screen.getByRole('combobox', { name: 'Missed pings before offline' })).toBeInTheDocument()
  },
)

// Step 6 of an advanced setup with Data center: a row for each of its roles beside the other devices',
// a command for its machines, its addresses once its machines have joined, and its own trap address.
test("an advanced setup's step 6 has Data center's rows, command, addresses and trap address", () => {
  const view = open(advanced(), setupPath('go-live'))
  const roles = [...within(screen.getByRole('table', { name: 'What to provision' })).getAllByRole('row')]
    .slice(1).map((row) => row.firstElementChild?.textContent)
  expect(roles).toEqual([
    'SNMP polling · Data center', 'SNMP polling · Devices in no cluster', 'Flow · Data center',
    'Flow · Other devices', 'Syslog · Data center', 'Syslog · Other devices', 'Failover',
  ])
  const words = wordsOf(view.container)
  expect(words).toContain('Run this on each machine for devices in no cluster')
  expect(words).toContain('Machines for clusters')
  expect(words).toContain('-e NR_CLUSTERS=data-center')
  expect(words).toContain("Point Data center's devices here")
  expect(words).toContain('10.30.1.31')
  expect(words).toContain('10.30.1.23')
})

// The summary of a live advanced setup has the Images line, Data center's line with its own credentials,
// and the command for Data center's machines.
test("an advanced setup's summary has the Images line and Data center's line", () => {
  const view = open(live(advanced()), SETUP_SUMMARY_PATH)
  const words = wordsOf(view.container)
  expect(words).toContain(`Images: ${COMPANY_REGISTRY.address} (version 2.4.0)`)
  expect(words).toContain('Secret manager: AWS Secrets Manager · snmp/acme-retail-v3')
  expect(words).toContain(
    'Cluster Data center: 10.10.0.0/20, 10.10.16.0/21 · its own credentials · Never scan: 10.10.8.61-10.10.8.110 · ' +
    'IP exclusions: 10.10.19.0/27 · Flow on its own machines: 4,000 records a second · ' +
    'Syslog on its own machines: 800 messages a second',
  )
  expect(words).toContain('-e NR_CLUSTERS=data-center')
})

// Edit in profile builder is a link, and only an advanced setup has it on the drafted profile's screen.
test("an advanced setup's drafted profile screen has Edit in profile builder", () => {
  open(advanced(), DRAFT)
  expect(screen.getByRole('link', { name: 'Edit in profile builder' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'View pull request' })).toBeInTheDocument()
})

test("a simple setup's drafted profile screen has View pull request and no Edit in profile builder", () => {
  open(simple(), DRAFT)
  expect(screen.getByRole('button', { name: 'View pull request' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Edit in profile builder' })).not.toBeInTheDocument()
  expect(screen.queryByText('Edit in profile builder')).not.toBeInTheDocument()
})

// Phase 16: cred-2 kept in AWS Secrets Manager (SECRET_CREDENTIALS) is shown in step 2, joins step 1's
// command as the access settings to fill in on the machine and its rule to "Before you start", is in the
// command of step 6 too, and has a line in the summary (the summary's test).
test("an advanced setup's step 2 says where cred-2 is kept, in the manager and the secret's name", () => {
  open(advanced(), setupPath('monitor'))
  expect(screen.getByText('AWS Secrets Manager · snmp/acme-retail-v3')).toBeInTheDocument()
  expect(screen.getAllByRole('radio', { name: 'In your secret manager' })[0]).toBeChecked()
})

test("an advanced setup's step 1 has the AWS settings in its command and the AWS rule in Before you start", () => {
  const view = open(advanced(), setupPath('install'))
  expect(view.container.querySelector('pre')).toHaveTextContent('-e AWS_REGION=$YOUR_AWS_REGION')
  const before = screen.getByRole('heading', { name: 'Before you start' }).parentElement
  expect(before).toHaveTextContent('secretsmanager.<your AWS region>.amazonaws.com (AWS Secrets Manager)')
})

test("an advanced setup's step 6 command has the AWS settings too", () => {
  const view = open(advanced(), setupPath('go-live'))
  expect(wordsOf(view.container)).toContain('-e AWS_REGION=$YOUR_AWS_REGION')
})

// ---- The live Overview and Flow page, with the Demo's events applied

// The Demo's events that a simple setup can reach (07's), each with the words it puts on the Overview.
// The cluster events, "Grow the small store clusters", "Put a cluster in
// another network" and "Connect a cluster's machine", have nothing to act on in a simple setup, and the
// test further down checks that they are off. Offline devices and devices that stopped answering SNMP are
// the first store's and the head office's, the credential alerts are the head office's two, and the
// devices that refuse the failover machine are the first 12 that the setup polls with SNMP.
const EVENTS: Array<{ label: string; apply: Change; shows: RegExp }> = [
  { label: 'Take some devices offline', apply: takeDevicesOffline, shows: /32 devices are offline/ },
  {
    label: 'Stop SNMP on a device that still answers ping', apply: stopSnmpOnDevices,
    shows: /1 device is online but stopped answering SNMP/,
  },
  { label: 'Send traps', apply: sendTraps, shows: /Traps · 1,204 today/ },
  {
    label: 'Change a credential on the devices', apply: changeDeviceCredentials,
    shows: /NY-NYC-HQ01-SW1 stopped answering to SNMPv3 user/,
  },
  {
    label: 'Make some devices refuse the failover machine', apply: refuseFailoverSample,
    shows: /12 devices don't accept SNMP from the failover machine/,
  },
]

// The simple setup live and the advanced one, each built once.
const liveSimple = once(() => live(simple()))
const liveAdvanced = once(() => live(advanced()))

// The simple setup live, with the first `count` of the events applied, one on top of the other. An event
// that changes nothing fails the test: a state that quietly lacks its event would pass for the page it
// was meant to try.
function afterEvents(count: number): NetworkAgentState {
  return EVENTS.slice(0, count).reduce((now, { label, apply }) => {
    const next = apply(now)
    if (next === now) throw new Error(`"${label}" changed nothing in the live simple setup`)
    return next
  }, liveSimple())
}

// The page after each event in turn, so that a leak is named for the first event that brings it.
const LIVE_STEPS: Array<[string, number]> = [
  ['monitoring started', 0], ...EVENTS.map(({ label }, i): [string, number] => [label, i + 1]),
]

// What a live page of a simple setup must not have, over the words of an advanced part: no button or
// link that says only Edit (the page's own are "Edit setup" and "Edit credentials"), and no list of
// profile settings, as the profiles table's Ping and SNMP lists are.
function expectNoAdvancedPart(container: HTMLElement) {
  expect(advancedIn(wordsOf(container))).toEqual([])
  const edit = [...container.querySelectorAll('button, a')].filter((e) => e.textContent === 'Edit')
  expect(edit).toHaveLength(0)
  expect(listsIn(container)).toBe(0)
}

// The Overview is the fleet's page once monitoring has started: the heading and the machines are what
// say the page that opened is the one asked for.
function expectOverviewPage() {
  expect(screen.getByRole('heading', { level: 1, name: 'Network Agent' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Machines' })).toBeInTheDocument()
}

// The Flow page has the senders of flow, each a card named for its device, and the setup's own addresses.
function expectFlowPage() {
  expect(screen.getByRole('heading', { level: 1, name: 'Flow' })).toBeInTheDocument()
  expect(screen.getByText(/arrives at 8 flow machines: 10\.20\.0\.31 to 10\.20\.0\.38 UDP 9995/))
    .toBeInTheDocument()
  expect(screen.getByRole('group', { name: 'NY-NYC-HQ01-RTR1' })).toBeInTheDocument()
}

// Each event so far shows in an alert on the Overview.
test.each(LIVE_STEPS)(
  "a live simple setup's Overview shows no part of an advanced one: %s", (_name, count) => {
    const view = open(afterEvents(count), OVERVIEW_PATH)
    expectOverviewPage()
    for (const { shows } of EVENTS.slice(0, count)) {
      expect(screen.getAllByText(shows)[0]).toBeInTheDocument()
    }
    expectNoAdvancedPart(view.container)
  },
)

// The events change what the Overview says about devices, and the Flow page is read after each of them too.
test.each(LIVE_STEPS)(
  "a live simple setup's Flow page shows no part of an advanced one: %s", (_name, count) => {
    const view = open(afterEvents(count), FLOW_PATH)
    expectFlowPage()
    expectNoAdvancedPart(view.container)
  },
)

// The Demo's cluster events are off in a simple setup, whatever else has happened to it: there is no
// cluster to grow, to put in another network or to connect a machine for. "Put a cluster in another
// network" is on in the advanced setup (Data center keeps flow and syslog on its own machines), so
// the button is off for want of a cluster and not for want of anything the test did.
const CLUSTER_EVENTS = [
  'Grow the small store clusters', 'Put a cluster in another network', "Connect a cluster's machine",
]

test("the Demo's cluster events are off in a live simple setup", () => {
  updateState(() => afterEvents(EVENTS.length))
  render(<NetworkAgentDemoControls />)
  for (const name of CLUSTER_EVENTS) {
    expect(screen.getByRole('button', { name }), name).toBeDisabled()
  }
})

test("the Demo's cluster events can be on in a live advanced setup", () => {
  updateState(() => liveAdvanced())
  render(<NetworkAgentDemoControls />)
  expect(screen.getByRole('button', { name: 'Put a cluster in another network' })).toBeEnabled()
})

// The same pages in an advanced setup show Data center, so the words and the checks above can see
// what a simple setup's pages must not have: Data center's flow addresses on both pages, and on the
// Overview its diagrams and the word cluster itself.
test("an advanced setup's live Overview shows Data center's parts", () => {
  const view = open(liveAdvanced(), OVERVIEW_PATH)
  expect(screen.getByRole('heading', { level: 1, name: 'Network Agent' })).toBeInTheDocument()
  expect(screen.getAllByText(/10\.30\.1\.31/)[0]).toBeInTheDocument()
  expect(advancedIn(wordsOf(view.container))).toEqual(
    expect.arrayContaining(['a cluster address', 'a word about a cluster']),
  )
})

test("an advanced setup's live Flow page shows Data center's flow addresses", () => {
  const view = open(liveAdvanced(), FLOW_PATH)
  expect(screen.getByRole('heading', { level: 1, name: 'Flow' })).toBeInTheDocument()
  expect(screen.getByText(/and Data center's 10\.30\.1\.31 to 10\.30\.1\.33 UDP 9995/)).toBeInTheDocument()
  expect(advancedIn(wordsOf(view.container))).toEqual(['a cluster address'])
})

// ---- The live setup after editing it, and the Overview's folded parts

// The two edits of a live setup that 09 gives alerts of their own, each with the words it puts on the
// Overview: cred-1 removed, so the devices only it answered have no answer left (one alert for them,
// with "See them"), and the 58 PDUs moved to ping only, which their SNMP machines keep pinging until a
// Ping only machine connects (a problem with the setup's own command for that machine). A removal acts
// at once and the setup has no Ping only machine, so neither waits for Save.
const EDITS: Array<{ label: string; apply: Change; shows: RegExp }> = [
  {
    label: 'Remove cred-1', apply: (s) => removeCredential(s, 'cred-1'),
    shows: /no longer answers? to any of the setup's credentials/,
  },
  {
    label: 'Move the 58 PDUs to ping only',
    apply: (s) => moveToPingOnly(s, withPingOnly(s, 58).review.pingOnly),
    shows: /58 devices moved to ping only are pinged by their SNMP machines until a Ping only machine connects/,
  },
]

// `base` with the edits applied one on top of the other. An edit that changes nothing fails the test, as
// with the events.
function afterEdits(base: NetworkAgentState, edits: typeof EDITS): NetworkAgentState {
  return edits.reduce((now, { label, apply }) => {
    const next = apply(now)
    if (next === now) throw new Error(`"${label}" changed nothing in the live simple setup`)
    return next
  }, base)
}

// With cred-1 gone, the device the Demo's credential change switched to cred-1 has no answer left, so
// the removal's alert says it and the switch's own alert is no longer there.
const SWITCHED = 'Change a credential on the devices'
const STILL_SHOWN = EVENTS.filter(({ label }) => label !== SWITCHED)

// The setup after each edit alone, and after both on top of all five events, with the words each shows.
const EDITED: Array<[string, () => NetworkAgentState, RegExp[]]> = [
  [EDITS[0].label, () => afterEdits(liveSimple(), [EDITS[0]]), [EDITS[0].shows]],
  [EDITS[1].label, () => afterEdits(liveSimple(), [EDITS[1]]), [EDITS[1].shows]],
  [
    'every event and both edits', () => afterEdits(afterEvents(EVENTS.length), EDITS),
    [...STILL_SHOWN, ...EDITS].map(({ shows }) => shows),
  ],
]

test.each(EDITED)("an edited live simple setup's Overview shows no part of an advanced one: %s",
  (_name, build, shows) => {
    const view = open(build(), OVERVIEW_PATH)
    expectOverviewPage()
    for (const words of shows) expect(screen.getAllByText(words)[0]).toBeInTheDocument()
    expectNoAdvancedPart(view.container)
  },
)

test.each(EDITED)("an edited live simple setup's Flow page shows no part of an advanced one: %s",
  (_name, build) => {
    const view = open(build(), FLOW_PATH)
    expectFlowPage()
    expectNoAdvancedPart(view.container)
  },
)

// The Overview folds parts away until a button opens them: a problem's devices ("See them"; "See it" for
// one device), and the command of a capacity alert ("Add a machine"). Each is opened, all of them at
// once, on the setup after every event and both edits, which has the most alerts.
const EDITED_ALL = once(() => afterEdits(afterEvents(EVENTS.length), EDITS))
const SEE_THEM = /^See (them|it)$/

test("opening every See them on a live simple setup's Overview shows no part of an advanced one", async () => {
  const user = userEvent.setup()
  const view = open(EDITED_ALL(), OVERVIEW_PATH)
  const buttons = within(view.container).getAllByRole('button', { name: SEE_THEM })
  // The offline devices, the ones that stopped answering SNMP, the credential alerts, the devices that
  // refuse the failover machine and the PDUs moved to ping only each have one.
  expect(buttons.length).toBeGreaterThanOrEqual(5)
  const listed = view.container.querySelectorAll('li').length

  for (const button of buttons) await user.click(button)

  expect(within(view.container).queryAllByRole('button', { name: SEE_THEM })).toHaveLength(0)
  expect(within(view.container).getAllByRole('button', { name: /^Hide (them|it)$/ })).toHaveLength(buttons.length)
  expect(view.container.querySelectorAll('li').length).toBeGreaterThan(listed)
  expectNoAdvancedPart(view.container)
})

// The Demo's Raise flow volume is the only event that raises a capacity alert, and none of 07's five
// reaches it, so it is pressed in the Demo's panel (which holds its own rule for when it is on) and the
// Overview is opened on the state it leaves. The panel has an Add a machine of its own, so the Overview's
// buttons are found within the page.
test("opening Add a machine on a live simple setup's Overview after Raise flow volume shows no advanced part",
  async () => {
    const user = userEvent.setup()
    updateState(() => EDITED_ALL())
    const demo = render(<NetworkAgentDemoControls />)
    await user.click(screen.getByRole('button', { name: 'Raise flow volume' }))
    demo.unmount()
    const view = open(getState(), OVERVIEW_PATH)
    expect(screen.getByText('Flow is at 94% of what its 8 machines take')).toBeInTheDocument()
    const buttons = within(view.container).getAllByRole('button', { name: /^Add a machine for / })
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toContain('Add a machine for flow')
    const commands = view.container.querySelectorAll('pre').length

    for (const button of buttons) await user.click(button)

    for (const button of buttons) expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(view.container.querySelectorAll('pre').length).toBe(commands + buttons.length)
    expect(within(view.container).getAllByText(/^Run this command on the new machine/)).toHaveLength(buttons.length)
    expectNoAdvancedPart(view.container)
  },
)
