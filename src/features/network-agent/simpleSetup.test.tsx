import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { setNotesOn } from '../../components/notes/notesStore'
import { updateState } from './data/networkAgentStore'
import { SAMPLE_CREDENTIALS, SAMPLE_SECRET } from './data/sampleData'
import { startRoles } from './logic/containers'
import { skipDiscovery, startDiscovery } from './logic/discovery'
import { draftedProfilePath } from './logic/draftedProfile'
import { mergeDraftPr } from './logic/drafts'
import { failMachine } from './logic/failover'
import { addEveryMachine } from './logic/joining'
import { saveCustomizedProfile } from './logic/profileEditor'
import { startReplacement } from './logic/recovery'
import {
  OVERVIEW_PATH, SETUP_STEPS, SETUP_SUMMARY_PATH, completeStep, setupPath,
} from './logic/setup'
import { advance } from './logic/simulation'
import {
  COMPANY_REGISTRY, customizedOf, dcJoined, nameOf, sampleReady, settle,
} from './logic/testStates'
import { FleetOverview } from './overview/FleetOverview'
import { SetupSummaryPage } from './overview/SetupSummaryPage'
import { DraftedProfilePage } from './review/DraftedProfilePage'
import { ProfilesPage } from './review/ProfilesPage'
import { SetupPage } from './setup/SetupPage'
import type { Cluster, NetworkAgentState } from './types'

// Spec §10: a simple setup shows none of advanced's parts, not even folded away, and an advanced setup
// with a cluster and the company's registry shows them. This walks the screens of the sample in each
// kind of setup: the six setup steps, the Profiles page, the screen of a drafted profile and, once the
// setup is live, its summary. Each screen is read as the text it shows with the notes off, the words of
// an advanced part are looked for in it, and the buttons and lists that are not words are looked for in
// the DOM.

// With the notes off a screen has only its own words, and the Notes switch says so.
beforeEach(() => {
  localStorage.clear()
  setNotesOn(false)
})

const FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true }
const PROFILES = '/network-agent/profiles'
const STEPS = SETUP_STEPS.map(({ key }) => key)
// The draft whose pull request is #482, in use and not yet merged, so its screen has View pull request
// and, in an advanced setup, Edit in profile builder.
const DRAFT = draftedProfilePath('ruckus-icx-8200-48pf', PROFILES)

// The pages the test opens, at the addresses the app routes them to.
function open(state: NetworkAgentState, path: string) {
  updateState(() => state)
  return render(
    <MemoryRouter initialEntries={[path]} future={FUTURE}>
      <Routes>
        <Route path="/network-agent/setup/:step" element={<SetupPage />} />
        <Route path={SETUP_SUMMARY_PATH} element={<SetupSummaryPage />} />
        <Route path={OVERVIEW_PATH} element={<FleetOverview />} />
        <Route path={PROFILES} element={<ProfilesPage />} />
        <Route path="/network-agent/profiles/:profileId/draft" element={<DraftedProfilePage />} />
      </Routes>
    </MemoryRouter>,
  )
}

// Everything a screen says: its text and the names its parts carry for a reader that doesn't see them.
function wordsOf(container: HTMLElement): string {
  const names = [...container.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label'))
  return [container.textContent, ...names].join('\n')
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

// What phase 11 will fill on top of Data center: its own SNMPv3 user, a Never scan list and an IP
// exclusion of its own. Its flow (4,000 records a second) and syslog (800 messages a second) are the
// ones withDataCenter gives it.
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
  expect(screen.getByRole('columnheader', { name: 'Vendor and model' })).toBeInTheDocument()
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
