# Revision 2 additions, phase 02: Step 1 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Step 1 gets the simple or advanced choice, four data regions with none picked, firewall
rules for the chosen region, a proxy, and (advanced only) the company image registry.

**Architecture:** Logic in `logic/install.ts`, `logic/firewall.ts` and `data/sampleData.ts`
(`installCommand`); screens in `setup/StepInstall.tsx` and new section components beside it; notes
in `notes/setupNotes.ts`. Runs in its own worktree after phase 01.

**Tech Stack:** React 18, TypeScript, Vitest, Testing Library (the style of `setup/StepInstall.test.tsx`).

**Spec:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-design.md` §7 and §10. **Index:**
`2026-11-13-network-agent-r2-gaps-00-index.md` (Global Constraints, Review Focus, Cross-phase
decisions). Paths are under `src/features/network-agent/`.

**Amended 2026-12-09:** Task 6 also pins a blue engineering note, `installControlPlane`, to the
install command's box: the agent already has a hook for the control plane, and the control plane is
what answers it (revision 2 spec §4, the table row "Step 1 | The install command", added by that
spec's "Updated 2026-12-09" note). Its Today part was checked against the agent's repo on
2026-12-09 (`/Users/jkarnik/Code/newrelic-network-agent` at `ceead53`: `pkg/config/config.go`
takes `-config_provider=new_relic`; `pkg/config/nr/nr.go` checks on a `PollTimeSec` ticker,
1200 seconds by default in `config.go`, and its `getConfig` returns nothing). Task 6 now also
updates `notes/setupNotes.test.ts`, which pins the note keys and the engineering notes. Tasks 1–5
are unchanged.

---

### Task 1: The region control and the command waiting for it

**Controller's ruling (2026-12-09, from 01 T2's review):** a machine must not join before a region is
picked, or the region locks empty: the Demo's "Connect the agent now" and step 1's wait after Copy stay
off until a region is picked, with the reason ("Choose a data region first"), with tests.

**Files:**
- Modify: `setup/StepInstall.tsx`, `setup/InstallCommand.tsx`
- Test: `setup/StepInstall.test.tsx`, `setup/InstallCommand.test.tsx`

**Interfaces:**
- Consumes: `DATA_REGIONS`, `InstallState.region: DataRegion | null`, `setInstallRegion`,
  `regionLocked` (phase 01 Task 2).
- Produces: `REGION_NEEDED = 'Choose a data region to see the command.'` and
  `REGION_LOCKED = "The region can't change once a machine has connected, since machines send their data there."`
  (exported from `setup/StepInstall.tsx`).

- [ ] **Step 1: Write the failing tests**

```ts
test('no region is picked, and the command waits for one', () => {
  render(<StepInstall onBack={() => {}} onContinue={() => {}} />)
  expect(screen.getByLabelText('Data region')).toHaveValue('')
  expect(screen.getByText(REGION_NEEDED)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /copy/i })).not.toBeInTheDocument()
})
test('the four regions are offered in order', () => {
  render(<StepInstall onBack={() => {}} onContinue={() => {}} />)
  const options = within(screen.getByLabelText('Data region')).getAllByRole('option').map((o) => o.textContent)
  expect(options).toEqual(['Choose a region', 'US', 'US FedRAMP', 'EU', 'JP'])
})
test('picking a region shows the command', async () => {
  render(<StepInstall onBack={() => {}} onContinue={() => {}} />)
  await userEvent.selectOptions(screen.getByLabelText('Data region'), 'EU')
  expect(getState().install.region).toBe('EU')
  expect(screen.getByRole('button', { name: /copy/i })).toBeInTheDocument()
})
test('once a machine has connected the region is locked, and says why', () => {
  updateState((s) => connectAgentNow(setInstallRegion(markCopied(s), 'US')))
  render(<StepInstall onBack={() => {}} onContinue={() => {}} />)
  expect(screen.getByLabelText('Data region')).toBeDisabled()
  expect(screen.getByText(REGION_LOCKED)).toBeInTheDocument()
})
```

- [ ] **Step 2: Run them:** `npx vitest run src/features/network-agent/setup/StepInstall.test.tsx 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Implement.** The `Select` gets a first, empty option "Choose a region"; with no
  region, `InstallCommand` shows `REGION_NEEDED` in the command's place and no Copy, and the
  footer's reason is `REGION_NEEDED` before any other. Fix older tests that copied without a region
  by picking `US` first.
- [ ] **Step 4: Run the file and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 1 waits for a data region, locked once a machine joins"`

### Task 2: Firewall rules for the chosen region

**Files:**
- Create: `logic/firewall.ts`, `setup/FirewallRules.tsx`
- Modify: `setup/StepInstall.tsx` ("Before you start")
- Test: `logic/firewall.test.ts` (create), `setup/StepInstall.test.tsx`

**Interfaces:**
- Produces: `export interface FirewallRule { direction: 'out' | 'in'; text: string }`;
  `firewallRules(s: NetworkAgentState): FirewallRule[]` (empty with no region);
  `REGION_ENDPOINTS: Readonly<Record<DataRegion, readonly string[]>>`;
  `CONTROL_PLANE: Readonly<Record<DataRegion, string>>` (sample names, my call:
  `network-agent.service.newrelic.com`, `gov-network-agent.service.newrelic.com`,
  `network-agent.service.eu.newrelic.com`, `network-agent.service.jp.nr-data.net`);
  `RULES_NEED_REGION = 'Choose a data region to see the exact firewall rules.'`.

- [ ] **Step 1: Write the failing tests** (`logic/firewall.test.ts`)

```ts
const withRegion = (region: DataRegion, monitor: Partial<MonitorState> = {}, proxy = '') => {
  const s = initialState()
  return { ...s, install: { ...s.install, region, proxy }, monitor: { ...s.monitor, ...monitor } }
}
test('the outbound rules name the region\'s endpoints, the control plane and the registry', () => {
  expect(firewallRules(withRegion('EU')).map((r) => r.text)).toEqual([
    'Outbound TCP 443 to metric-api.eu.newrelic.com, insights-collector.eu01.nr-data.net, log-api.eu.newrelic.com',
    'Outbound TCP 443 to network-agent.service.eu.newrelic.com',
    'Outbound TCP 443 to Docker Hub and Quay.io',
    'Outbound UDP 161 and ICMP echo (ping) to the devices',
  ])
})
test.each([
  ['US', 'metric-api.newrelic.com, insights-collector.newrelic.com, log-api.newrelic.com'],
  ['JP', 'metric-api.jp.nr-data.net, insights-collector.jp.nr-data.net, log-api.jp.nr-data.net'],
  ['US FedRAMP', 'gov-metric-api.newrelic.com, gov-log-api.newrelic.com'],
] as const)('%s sends to its own endpoints', (region, endpoints) => {
  expect(firewallRules(withRegion(region))[0].text).toBe(`Outbound TCP 443 to ${endpoints}`)
})
test('inbound rules come only for what step 2 turns on', () => {
  const rules = firewallRules(withRegion('US', { traps: true, flow: true, syslog: false }))
  expect(rules.filter((r) => r.direction === 'in').map((r) => r.text))
    .toEqual(['Inbound UDP 162 from the devices (traps)', 'Inbound UDP 9995 from the devices (flow)'])
})
test('with a proxy every 443 rule goes through it', () => {
  const rules = firewallRules(withRegion('US', {}, ' http://proxy.acme.com:3128 '))
  expect(rules[0].text).toBe('Outbound TCP 443 through the proxy (http://proxy.acme.com:3128) to metric-api.newrelic.com, insights-collector.newrelic.com, log-api.newrelic.com')
  expect(rules[2].text).toBe('Outbound TCP 443 through the proxy (http://proxy.acme.com:3128) to Docker Hub and Quay.io')
})
test('with a company registry the registry rule names it', () => {
  const s = withRegion('US')
  const company = { ...s, install: { ...s.install, registry: { source: 'company' as const, address: 'artifactory.acme.com/netops-mirror' } } }
  expect(firewallRules(company)[2].text).toBe('Outbound TCP 443 to artifactory.acme.com/netops-mirror')
})
test('no region, no rules', () => expect(firewallRules(initialState())).toEqual([]))
```

- [ ] **Step 2: Run them** — FAIL.
- [ ] **Step 3: Implement** `firewallRules` and `FirewallRules` (the list with one Copy for all of
  it, or `RULES_NEED_REGION` with no region). "Before you start" keeps "A machine that runs Docker"
  and shows `FirewallRules` in place of the two general network lines.
- [ ] **Step 4: Run them, add a StepInstall test that picking JP shows its first rule, run
  `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 1's firewall rules for the chosen region"`

### Task 3: The proxy, and the command's options

**Files:**
- Modify: `data/sampleData.ts` (`installCommand`), `logic/install.ts`, `setup/StepInstall.tsx`,
  `setup/InstallCommand.tsx`, and every other caller of `installCommand(` (`grep -rn "installCommand("
  src/features/network-agent`; today `overview/CapacityAlerts.tsx`)
- Test: `data/sampleData.test.ts` (create), `logic/install.test.ts`, `setup/StepInstall.test.tsx`

**Interfaces:**
- Produces: `export interface InstallCommandOptions { proxy?: string; registry?: ImageRegistry; version?: string; clusters?: readonly string[] }`;
  `installCommand(token: string, options?: InstallCommandOptions): string`;
  `commandOptions(s: NetworkAgentState, clusters?: readonly string[]): InstallCommandOptions`
  (`logic/install.ts`: the setup's proxy and registry, and the version its machines run now,
  `UPGRADE_VERSION` once the upgrade has finished, else `AGENT_VERSION`);
  `setInstallProxy(s: NetworkAgentState, text: string): NetworkAgentState`.

- [ ] **Step 1: Write the failing tests**

```ts
// data/sampleData.test.ts
test('the command without options is revision 2\'s', () => {
  expect(installCommand('t').split('\n')).toEqual([
    'docker run -d --name nr-network-agent --restart unless-stopped \\',
    '  -v /var/run/docker.sock:/var/run/docker.sock \\',
    '  -e NR_JOIN_TOKEN=t newrelic/network-agent:latest',
  ])
})
test('a proxy and clusters add their lines, the proxy first', () => {
  const lines = installCommand('t', { proxy: ' http://proxy.acme.com:3128 ', clusters: ['stores-north', 'stores-south'] }).split('\n')
  expect(lines.slice(2, 4)).toEqual(['  -e HTTPS_PROXY=http://proxy.acme.com:3128 \\', '  -e NR_CLUSTERS=stores-north,stores-south \\'])
})
test('a blank proxy adds nothing', () => expect(installCommand('t', { proxy: '  ' })).toBe(installCommand('t')))
// setup/StepInstall.test.tsx
test('a typed proxy goes into the command', async () => {
  updateState((s) => setInstallRegion(s, 'US'))
  render(<StepInstall onBack={() => {}} onContinue={() => {}} />)
  await userEvent.type(screen.getByLabelText('Send data through a proxy (optional)'), 'http://proxy.acme.com:3128')
  expect(screen.getByText(/-e HTTPS_PROXY=http:\/\/proxy\.acme\.com:3128/)).toBeInTheDocument()
  expect(getState().install.proxy).toBe('http://proxy.acme.com:3128')
})
```

- [ ] **Step 2: Run them** — FAIL.
- [ ] **Step 3: Implement.** The proxy field sits after the region, with `PROXY_EXAMPLE` as its
  placeholder. Every caller passes `commandOptions(state)`. With a proxy, the outbound check's line
  once passed reads "Reached New Relic over HTTPS through the proxy".
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 1's proxy, and the command's options"`

### Task 4: The company image registry (advanced)

**Files:**
- Create: `setup/RegistrySection.tsx`
- Modify: `types.ts` (`PreflightCheckId` gains `'registry'`), `data/normalizeInstall.ts`
  (preflight), `data/sampleData.ts` (the image in `installCommand`), `logic/install.ts`
  (`PREFLIGHT_CHECKS`, `preflightChecks`, setters), `setup/PreflightList.tsx`, `setup/StepInstall.tsx`
- Test: `setup/RegistrySection.test.tsx` (create), `logic/install.test.ts`, `data/sampleData.test.ts`

**Interfaces:**
- Produces: `setRegistrySource(s, source: ImageRegistry['source'])`, `setRegistryAddress(s, text: string)`;
  `preflightChecks(s): typeof PREFLIGHT_CHECKS` (the registry check only with the company's registry;
  `advanceInstall` and `preflightDone` use it); `imageList(version: string): string`
  (`newrelic/network-agent:<v>\nnewrelic/ktranslate:<v>`, the list Copy the list copies);
  `REGISTRY_NEEDED = "Enter your registry's address to see the command."`.
- The image line names kTranslate because the spec's list does ("Network Agent 2.4.0 · kTranslate
  2.4.0"): the spec wins over revision 2's rule here.

- [ ] **Step 1: Write the failing tests**

```ts
// data/sampleData.test.ts
test('a company registry pins the version in the image', () => {
  const registry = { source: 'company' as const, address: 'artifactory.acme.com/netops-mirror' }
  expect(installCommand('t', { registry, version: '2.4.0' }).split('\n').at(-1))
    .toBe('  -e NR_JOIN_TOKEN=t artifactory.acme.com/netops-mirror/network-agent:2.4.0')
})
// setup/RegistrySection.test.tsx — in an advanced setup with region US
test('the company registry lists the images to copy first, and the command uses it', async () => {
  updateState((s) => setInstallRegion({ ...s, mode: 'advanced' }, 'US'))
  render(<StepInstall onBack={() => {}} onContinue={() => {}} />)
  await userEvent.click(screen.getByLabelText("Your company's registry"))
  expect(screen.getByText(REGISTRY_NEEDED)).toBeInTheDocument()
  await userEvent.type(screen.getByLabelText('Registry address'), 'artifactory.acme.com/netops-mirror')
  expect(screen.getByText('Copy these 2 images, version 2.4.0, into your registry first')).toBeInTheDocument()
  expect(screen.getByText('Network Agent 2.4.0 · kTranslate 2.4.0')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Copy the list' })).toBeInTheDocument()
  expect(screen.getByText(/artifactory\.acme\.com\/netops-mirror\/network-agent:2\.4\.0/)).toBeInTheDocument()
  expect(screen.getByText('The version is fixed, so every machine runs exactly what your security team approved.')).toBeInTheDocument()
})
test('a simple setup has no registry choice', () => {
  updateState((s) => setInstallRegion(s, 'US'))
  render(<StepInstall onBack={() => {}} onContinue={() => {}} />)
  expect(screen.queryByText("Where machines get the agent's images")).not.toBeInTheDocument()
})
// logic/install.test.ts
test('the registry check runs only with the company\'s registry', () => {
  const s = initialState()
  expect(preflightChecks(s).map((c) => c.id)).not.toContain('registry')
  const company = { ...s, install: { ...s.install, registry: { source: 'company' as const, address: 'r' } } }
  expect(preflightChecks(company).at(-1)).toMatchObject({ id: 'registry', label: 'Images found in your registry' })
})
```

- [ ] **Step 2: Run them** — FAIL.
- [ ] **Step 3: Implement.** The section shows only when `state.mode === 'advanced'`, after the proxy,
  with "New Relic's registry" checked by default. With the company's registry and no address, the
  command's place says `REGISTRY_NEEDED` and there's nothing to copy. The registry check passes with
  "Network Agent 2.4.0 and kTranslate 2.4.0 found".
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 1's company image registry"`

### Task 5: The simple or advanced choice

**Files:**
- Create: `setup/SetupModeChoice.tsx`
- Modify: `logic/setup.ts` (`setSetupMode`), `setup/StepInstall.tsx`
- Test: `setup/SetupModeChoice.test.tsx` (create)

**Interfaces:**
- Produces: `setSetupMode(s: NetworkAgentState, mode: SetupMode): NetworkAgentState` (phase 10 adds the
  rule for going back to simple; here it only sets the mode); `SetupModeChoice` (no props; reads and
  updates the picked setup).

- [ ] **Step 1: Write the failing tests**

```ts
test('the choice comes first, with Simple picked for a new setup', () => {
  render(<StepInstall onBack={() => {}} onContinue={() => {}} />)
  const group = screen.getByRole('radiogroup', { name: 'How do you want to set this up?' })
  expect(within(group).getByRole('radio', { name: /Simple/ })).toBeChecked()
  expect(within(group).getByText('One list of SNMP credentials for all your devices. New Relic decides which machine does what, and every machine runs the same command.')).toBeInTheDocument()
  expect(within(group).getByText("For sites or teams with their own credentials and machines, your company's image registry, and profiles and polling tuned your way.")).toBeInTheDocument()
  expect(screen.getByText("You can switch a simple setup to advanced at any time, and nothing you've set up is lost.")).toBeInTheDocument()
  expect(screen.getByText('(recommended)')).toBeInTheDocument()
})
test('picking Advanced sets the mode', async () => {
  render(<StepInstall onBack={() => {}} onContinue={() => {}} />)
  await userEvent.click(screen.getByRole('radio', { name: /Advanced/ }))
  expect(getState().mode).toBe('advanced')
})
```

- [ ] **Step 2: Run them** — FAIL.
- [ ] **Step 3: Implement** two radio cards in a `radiogroup` labelled by the heading, above the
  setup name, styled like revision 2's panels (`PANEL`), the picked card with the accent border.
- [ ] **Step 4: Run them and `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the simple or advanced choice in step 1"`

### Task 6: Step 1's notes (amended 2026-12-09)

**Files:**
- Modify: `notes/setupNotes.ts` (keys `installMode`, `installRegion`, `installFirewall`,
  `installProxy`, `installRegistry`, `installRegistryScope`, `installControlPlane`; the file's
  opening comment, which names the engineering notes), `setup/InstallCommand.tsx` (a
  `commandNote` prop), `setup/StepInstall.tsx`, `setup/SetupModeChoice.tsx`,
  `setup/FirewallRules.tsx`, `setup/RegistrySection.tsx` (pins with `Noted`)
- Test: `setup/StepInstall.test.tsx`, `setup/InstallCommand.test.tsx`, `notes/setupNotes.test.ts`

**Interfaces:**
- Consumes: `InstallCommand` as Tasks 1, 3 and 4 leave it (the command's box shows `REGION_NEEDED`
  or `REGISTRY_NEEDED` in the command's place while one is missing); `setSetupMode` (Task 5).
- Produces: the seven `SetupNoteKey`s above, behaviour notes unless marked, with these parts (the text to use):
  - `installMode`, title "Simple or advanced". *What happens:* "Simple leaves out clusters, the
    company registry, customizing profiles and polling per profile. A simple setup can switch to
    advanced at any time." *Backend:* "One setting per setup. Switching to advanced keeps everything;
    going back is allowed only while nothing advanced is in use."
  - `installRegion`, title "Data region". *What happens:* "Nothing is picked until the customer
    chooses, and the command appears once they do. Once a machine has connected, the region can't
    change." *Backend:* "Machines send their data to the chosen region's endpoints, US, US FedRAMP,
    EU or JP. A New Relic organization's region is fixed when it's created." *Open question:*
    "Should the control plane refuse a setup whose region doesn't match its account's?"
  - `installFirewall`, title "Firewall rules". *What happens:* "The exact rules for the chosen
    region, with Copy. Inbound rules appear only for what step 2 turns on." *Backend:* "Outbound TCP
    443 to the region's endpoints, the control plane and the image registry; UDP 161 and ICMP echo
    to the devices; inbound UDP 162, 9995 and 514 only for traps, flow and syslog. With a proxy, the
    443 rules go through it."
  - `installProxy`, title "Proxy". *What happens:* "The command gains -e HTTPS_PROXY=…, and the
    checks on the machine reach New Relic through it." *Backend:* "The agent's documented proxy
    setting. The proxy must let the same addresses through."
  - `installRegistry`, title "Company image registry". *What happens:* "The setup lists the images
    and version to copy into the company's registry first, and the command pins that version, so
    every machine runs what the security team approved. The checks look for the images." *Backend:*
    "Machines sign in to the registry with their own login; New Relic keeps no registry password."
    *Open question:* "How does the setup know a version's images are in the registry before an
    upgrade starts?"
  - `installRegistryScope`, an engineering note beside the registry choice, title "The company
    registry". *Must get right:* "Once it's chosen, no machine gets an image from anywhere else."
  - `installControlPlane` (added 2026-12-09), an engineering note (`kind: 'engineering'`, blue)
    pinned to the install command's box, title "Config from the control plane", with exactly two
    parts in this order. *Today:* "The agent already has a hook for the control plane. Started
    with -config_provider=new_relic, it checks New Relic for its config on a timer, every 20
    minutes by default, and for now gets nothing back (pkg/config/nr/nr.go in the agent's repo)."
    *Must get right:* "The control plane is what answers that check, so every machine takes its
    config from New Relic and none needs config files of its own."
- `InstallCommand` gains `commandNote?: Note`: when given, a block `Noted` (not `inline`) wraps
  the command's box, whatever it holds (the command, or `REGION_NEEDED` / `REGISTRY_NEEDED` in its
  place: the note is about how every machine gets its config, which holds before a region is
  picked too). Only step 1 passes it, so step 3's separate-network callout, the setup summary, the
  Overview and step 6's cluster commands show no such pin. Without it, nothing changes (no
  wrapper), as the component's comment already says of `note`; extend that comment.

- [ ] **Step 1: Write the failing tests**
  - `setup/StepInstall.test.tsx`: with notes on (`setNotesOn(true)`) and an advanced setup with a
    region (`setInstallRegion(setSetupMode(startSetup(s), 'advanced'), 'US')`), each of the seven
    titles is shown inside `NotesLayout` (`cardNames()`), and the box of the pin whose card is
    "Config from the control plane" contains the command's text (`/NR_JOIN_TOKEN=/`). Before a
    region is picked, that pin's box holds `REGION_NEEDED`.
  - `setup/InstallCommand.test.tsx`: inside `NotesLayout` with notes on, `<InstallCommand />`
    shows no pin at all, and `<InstallCommand commandNote={SETUP_NOTES.installControlPlane} />`
    shows one pin, whose box contains the `<pre>` and not the Copy button.
  - `notes/setupNotes.test.ts`: `KEYS` gains the seven `install*` keys; the test of which notes are
    engineering ones becomes "the engineering notes are the ones the design names" and lists
    `goLiveEndpoints`, `installControlPlane`, `installRegistryScope` and `reviewEntity`; the parts
    test gains `installControlPlane` → `['Today', 'Must get right']` and `installRegistryScope` →
    `['Must get right']`. (Other phases add their keys to these lists too; a merge conflict there is
    kept-both, as in `notes/setupNotes.ts`.)
- [ ] **Step 2: Run them:** `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/setup/StepInstall.test.tsx src/features/network-agent/setup/InstallCommand.test.tsx src/features/network-agent/notes/setupNotes.test.ts 2>&1 | tail -n 40` — FAIL.
- [ ] **Step 3: Add the keys and texts, and pin each note** to its element; step 1 passes
  `commandNote={SETUP_NOTES.installControlPlane}` to its `InstallCommand`. The file's opening
  comment names the engineering notes, so add the two new ones there. Step 1's existing pin tests
  ("step 1 pins its two notes", "before Copy only the Copy note shows", "notes off hides both")
  count pins by number; renumber them for the notes now above Copy (the command's box comes before
  its Copy button), finding pins by their card's title where that reads more plainly.
- [ ] **Step 4: Run them as in Step 2, then `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 |
  tail -n 40`; look at step 1 in the running app at 1280 and 1366 pixels with notes on and off**
  (the blue note's card beside the command doesn't push the command box past the page) — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 1's notes for the additions, the control plane's hook included"`
  with the `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` line.

## Requests (added 2026-12-09)

- **To phase 16:** step 1's `installMode` note lists what simple leaves out and `installFirewall`'s
  Backend lists the outbound rules; 16 adds the secret manager to both. Its placeholders join the
  command inside the box that `installControlPlane` is pinned to, which needs no change for them.
