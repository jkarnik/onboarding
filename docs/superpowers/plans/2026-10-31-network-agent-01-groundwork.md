# Network Agent 01 — Groundwork + Install Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the Network Agent feature module with its nav section, a persisted mock store with a
tick-based simulation, an app-wide Demo controls panel, the Overview empty state, the resumable
6-step setup shell, and a working step 1 (Install).

**Architecture:** The feature registry gains two optional manifest fields: `background` (a
component mounted once in the shell that runs timers) and `demo` (a feature's Demo controls
buttons plus its reset). Network Agent state lives in one localStorage key behind
`networkAgentStore.ts` (`useSyncExternalStore`); all behaviour is pure `(state) => state`
functions in `logic/`, and a 500 ms ticker applies `advance()` to move simulations forward.

**Tech Stack:** React 18, TypeScript, react-router-dom 6, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` — §3, §5 (intro
and step 1), §10, §11. Index: `2026-10-31-network-agent-00-index.md`.

## Global Constraints

- UI says "New Relic Network Agent" or "Network Agent". Never show "kTranslate".
- No YAML, config file or CLI flag in the customer's path beyond the single `docker run` command.
- Docker only; don't name an operating system anywhere in the copy.
- Reuse `src/components/ui/*` and theme tokens (`var(--panel)`, `--panel-2`, `--border`, `--text`,
  `--muted`, `--green`, `--amber`, `--red`, `--blue`, `--radius`) with inline styles, like the
  existing components. No CSS files.
- localStorage key `onboarding.networkAgent.v1`. No randomness, no network calls.
- Tests sit next to the code, use Vitest + Testing Library, and start with
  `beforeEach(() => localStorage.clear())` when they touch the store.
- Agent work rules: no Write/Edit adds more than ~80 lines; read ≤200 lines per call; never open
  `docs/reference/selector.html` with Read; pipe test/build output through `tail -n 40`.

## Decisions (mine, where the spec is silent)

- Demo controls is one shared panel (`src/components/DemoControls/`), fixed bottom-right,
  collapsed by default, shown on every page. Each feature contributes a section; "Reset demo to
  empty" asks for an inline confirmation, then calls every feature's `reset`.
- Simulation is tick-based (`TICK_MS = 500`). The agent connects after 12 ticks (6 s); each
  preflight check shows "Checking…" for one tick, then its result. Closing the tab pauses the
  simulation; a reload resumes from the saved state.
- Persisted state stays small: later phases persist user choices and progress, not generated data.
  `getState()` shallow-merges saved JSON over `initialState()`, so a demo saved by an earlier phase
  still loads after new state slices are added.
- A preflight warning does not block Continue. Continue needs the agent connected and every check
  finished.
- Account (`Acme Retail – Production`, also `Acme Retail – Staging`) and region (`US`, also `EU`)
  are preselected Selects, not persisted. The screen masks the token; Copy copies the full
  fictional token.
- Nav order: Network (0) → Network Agent (10) → Integrate (20). Overview `end: true`.
- During setup, Overview redirects to the current step. Devices and Profiles show an empty state
  until phases 04 and 05. Steps 2–6 render a placeholder with Continue until their phases.

## Review Focus

- Saved state that is corrupt or from an older shape → loads defaults, no crash (Task 3 test).
- A typed URL to an unreached or unknown step → redirects to the current step (Task 6 test).
- Reset from Demo controls while on a setup page → lands on the Overview empty state (Task 6).
- No clipboard API (non-secure context) → Copy doesn't throw (Task 8 test).
- "Connect the agent now" when already connected → no second machine (Task 4 test).

## Files

| File | Responsibility |
|---|---|
| `src/components/DemoControls/DemoControls.tsx` | Collapsible app-wide panel |
| `src/app/types.ts`, `src/app/registry.ts`, `src/app/AppBackground.tsx`, `src/App.tsx` | Manifest fields, collection, mounting |
| `src/features/network-agent/types.ts` | State types |
| `src/features/network-agent/data/sampleData.ts` | Account, region, first machine, token, command |
| `src/features/network-agent/data/networkAgentStore.ts` | Persistence + subscription + hook |
| `src/features/network-agent/logic/setup.ts` | Step list, start/complete/reachability |
| `src/features/network-agent/logic/install.ts` | Connect + preflight simulation |
| `src/features/network-agent/logic/simulation.ts` | `TICK_MS`, `advance()` composition |
| `src/features/network-agent/NetworkAgentRuntime.tsx`, `NetworkAgentDemoControls.tsx` | Ticker, demo buttons |
| `src/features/network-agent/setup/SetupPage.tsx` | Shell, ProgressSteps, guards |
| `src/features/network-agent/overview/OverviewPage.tsx`, `AreaEmptyState.tsx` | Overview, empty areas |
| `src/features/network-agent/networkAgent.feature.tsx` | Manifest |
| `src/components/ui/CopyButton.tsx` | Copy to clipboard |
| `src/features/network-agent/setup/StepInstall.tsx`, `PreflightList.tsx` | Step 1 |

---
### Task 1: Demo controls panel and manifest types

**Files:**
- Modify: `src/app/types.ts` (add `DemoSection`; add optional `background` and `demo` to `FeatureManifest`)
- Create: `src/components/DemoControls/DemoControls.tsx`
- Test: `src/components/DemoControls/DemoControls.test.tsx`

**Interfaces:**
- Produces: `type DemoSection = { label: string; Controls: ComponentType; reset: () => void }`;
  `FeatureManifest.background?: ComponentType` (mounted once on every page) and
  `FeatureManifest.demo?: DemoSection`; `DemoControls({ sections }: { sections: DemoSection[] })`.

- [ ] **Step 1: Write the failing tests** (`sections` = one `{ label: 'Network Agent', Controls: () => <button>Do thing</button>, reset: vi.fn() }`)
  - `is collapsed by default and expands to show each section`: no "Do thing" at first; after
    clicking the button named `/demo controls/i` (it has `aria-expanded`), the label "Network
    Agent" and the "Do thing" button show.
  - `reset asks for confirmation, then resets every section`: click "Reset demo to empty" → `reset`
    not called and the text "This clears all demo data and returns to the start." shows; click
    "Reset" → called once and the confirmation closes. "Cancel" closes it without calling.
  - `renders nothing when no feature has demo controls`: `sections=[]` → container is empty.
- [ ] **Step 2: Run** `npx vitest run src/components/DemoControls 2>&1 | tail -n 40` → FAIL (module missing).
- [ ] **Step 3: Implement.** Fixed `right: 16, bottom: 16, zIndex: 40` (Modal uses 50). Collapsed:
  one ghost `Button` "Demo controls ▸". Expanded: a `var(--panel)` card, 280 px wide, each
  section's label in the nav's small-caps style above `<section.Controls />`, then the reset row
  (`danger` "Reset", `ghost` "Cancel").
- [ ] **Step 4: Run** the same command → PASS. Then `npx tsc -b 2>&1 | tail -n 40` → no errors.
- [ ] **Step 5: Commit** `feat: add app-wide demo controls panel`.

### Task 2: Registry collects backgrounds and demo sections; app mounts them

**Files:**
- Modify: `src/app/registry.ts`, `src/app/registry.test.ts`, `src/App.tsx`
- Create: `src/app/AppBackground.tsx`
- Test: `src/app/AppBackground.test.tsx`

**Interfaces:**
- Consumes: Task 1 types and `DemoControls`.
- Produces: `collectBackgrounds(list: FeatureManifest[]): ComponentType[]`,
  `collectDemoSections(list: FeatureManifest[]): DemoSection[]`, `allBackgrounds`,
  `allDemoSections` (from `registeredFeatures`), and `AppBackground()` rendering every background
  followed by `<DemoControls sections={allDemoSections} />`.

- [ ] **Step 1: Write the failing tests**
  - In `registry.test.ts`, `collects backgrounds and demo sections from manifests that have them`:
    with manifests `a` (has `background: Bg` and `demo: section`) and `b` (neither),
    `collectBackgrounds(list)` equals `[Bg]` and `collectDemoSections(list)` equals `[section]`.
  - In `AppBackground.test.tsx`, mock the registry without JSX in the factory:
    `vi.mock('./registry', () => ({ allBackgrounds: [() => 'bg running'], allDemoSections: [{ label: 'Fake', Controls: () => null, reset: () => {} }] }))`.
    Test `mounts every feature background and the demo controls panel`: "bg running" text and the
    `/demo controls/i` button are present.
- [ ] **Step 2: Run** `npx vitest run src/app 2>&1 | tail -n 40` → the two new tests FAIL.
- [ ] **Step 3: Implement** the two collectors with `flatMap`, the two constants, `AppBackground`,
  and render `<AppBackground />` right after `<AppRoutes />` inside `AppShell` in `App.tsx`.
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → all pass (existing App tests still green).
- [ ] **Step 5: Commit** `feat: mount feature backgrounds and demo controls in the app shell`.

### Task 3: Types, sample data and the persisted store

**Files:**
- Create: `src/features/network-agent/types.ts`, `src/features/network-agent/data/sampleData.ts`,
  `src/features/network-agent/data/networkAgentStore.ts`
- Test: `src/features/network-agent/data/networkAgentStore.test.ts`

**Interfaces:**
- Produces (types): `SetupStepKey = 'install' | 'monitor' | 'discover' | 'review' | 'unrecognized' | 'go-live'`;
  `AgentStatus = 'empty' | 'setup' | 'live'`; `Machine { name; vcpu; memoryGb; dockerVersion; status: 'connected' | 'offline' }`;
  `PreflightCheckId = 'docker' | 'permissions' | 'outbound' | 'ports' | 'resources' | 'clock'`;
  `PreflightStatus = 'pending' | 'running' | 'pass' | 'warn'`;
  `InstallState { waitTicks: number; preflight: Record<PreflightCheckId, PreflightStatus>; clockRechecked: boolean }`;
  `NetworkAgentState { status; currentStep; machines: Machine[]; install: InstallState }`.
- Produces (sample data): `ACCOUNTS = ['Acme Retail – Production', 'Acme Retail – Staging']`,
  `REGIONS = ['US', 'EU']`, `FIRST_MACHINE = { name: 'nyc-netagent-01', vcpu: 4, memoryGb: 8, dockerVersion: '26.1', status: 'connected' }`,
  `JOIN_TOKEN = 'nrjt-acme-7f3a91c2e8d4'`, `MASKED_JOIN_TOKEN = 'nrjt-••••••••'`,
  `TOKEN_EXPIRY = '24 hours'`, `installCommand(token: string): string` returning exactly (3 lines,
  two-space indent):
  ```
  docker run -d --name nr-network-agent --restart unless-stopped \
    -v /var/run/docker.sock:/var/run/docker.sock \
    -e NR_JOIN_TOKEN=<token> newrelic/network-agent:latest
  ```
- Produces (store): `NETWORK_AGENT_KEY = 'onboarding.networkAgent.v1'`, `initialState()`
  (`status 'empty'`, `currentStep 'install'`, no machines, `waitTicks 0`, all six checks
  `'pending'`, `clockRechecked false`), `getState()`, `updateState(fn: (s) => NetworkAgentState): void`,
  `subscribe(listener: () => void): () => void`, `resetNetworkAgent(): void`,
  `useNetworkAgent(): NetworkAgentState` (via `useSyncExternalStore`).

- [ ] **Step 1: Write the failing tests** (`networkAgentStore.test.ts`)
  - `starts empty`: `getState()` equals `initialState()`.
  - `updateState persists and notifies once; returning the same state is a no-op`.
  - `loads defaults for corrupt or partial saved state`: `'{not json'` → `initialState()`;
    `{"status":"setup"}` → status `'setup'` and `install.waitTicks` 0.
  - `getState returns the same object until the saved state changes`.
  - `resetNetworkAgent clears the key and notifies`.
  - `useNetworkAgent re-renders on updates` (`renderHook` + `act`).
  - `installCommand builds the three-line docker run command` (exact string above).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/data 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** `getState()` caches by the raw localStorage string and
  shallow-merges parsed JSON over `initialState()`; `updateState` writes and notifies only when
  `fn` returns a different object, updating the cache directly.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): add types, sample data and persisted store`.

### Task 4: Setup step logic

**Files:**
- Create: `src/features/network-agent/logic/setup.ts`
- Test: `src/features/network-agent/logic/setup.test.ts`

**Interfaces:**
- Consumes: Task 3 types and `initialState()`.
- Produces: `SETUP_STEPS: Array<{ key: SetupStepKey; label: string; target: string }>` in this
  order — `install` "Install" "About 2 min"; `monitor` "What to monitor" "About 3 min";
  `discover` "Discover" "Up to 2 hours, in the background"; `review` "Review and customize"
  "About 20 min"; `unrecognized` "Unrecognized devices" "Automatic, nothing to do"; `go-live`
  "Go live" "About 2 min, plus about 2 min per extra machine". Also
  `isSetupStepKey(v: string | undefined): v is SetupStepKey`, `stepIndex(key): number`,
  `startSetup(s)`, `completeStep(s, step)`, `isStepReachable(s, step): boolean`.

- [ ] **Step 1: Write the failing tests**
  - `lists the six steps in order` (labels as above).
  - `startSetup moves an empty demo to step 1 and leaves a started one alone` (same reference).
  - `completeStep advances only from the current step and stops at the last`.
  - `isStepReachable allows the current and earlier steps only`.
  - `isSetupStepKey rejects unknown values` (`'nope'`, `undefined`).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** Every function returns the same object when nothing changes.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): add setup step logic`.

### Task 5: Install simulation and the `advance()` tick

**Files:**
- Create: `src/features/network-agent/logic/install.ts`, `src/features/network-agent/logic/simulation.ts`
- Test: `src/features/network-agent/logic/install.test.ts`, `src/features/network-agent/logic/simulation.test.ts`

**Interfaces:**
- Consumes: Task 3 (`FIRST_MACHINE`, `initialState`), Task 4 (`startSetup`).
- Produces: `CONNECT_AFTER_TICKS = 12`; `PREFLIGHT_CHECKS: Array<{ id; label; passDetail }>` —
  `docker` "Docker version" / "Docker 26.1"; `permissions` "Permission to start containers" /
  "Docker socket is mounted"; `outbound` "Outbound access to New Relic" / "Reached New Relic (US)
  over HTTPS"; `ports` "Required ports free (UDP 162, 514, 9995)" / "All three are free";
  `resources` "Enough CPU and memory" / "4 vCPU / 8 GB"; `clock` "Clock set to UTC (needed for
  flow)" / "UTC". `CLOCK_WARNING = 'The clock is on America/New_York.'`;
  `CLOCK_FIX = "Flow records carry this machine's time, so a clock on another timezone shifts flow data. Change the machine's timezone to UTC, then re-check."`;
  `isAgentConnected(s): boolean`; `connectAgentNow(s)`; `advanceInstall(s)`; `recheckClock(s)`;
  `preflightDone(s): boolean`; `machineSummary(m: Machine): string`. In `simulation.ts`:
  `TICK_MS = 500` and `advance(s)` (calls `advanceInstall`; later phases chain theirs here).

- [ ] **Step 1: Write the failing tests** (`started = startSetup(initialState())`)
  - `connects the first machine after CONNECT_AFTER_TICKS ticks` (11 ticks: none; 12: `nyc-netagent-01`).
  - `does nothing before setup starts` (`advanceInstall(initialState())` is the same object).
  - `runs preflight line by line and warns about the clock`: 2 ticks after connect `docker` is
    `'pass'` and `permissions` `'pending'`; 10 more → all `'pass'` but `clock` `'warn'`,
    `preflightDone` true, and a further tick returns the same object.
  - `re-check turns the clock green` (`'running'`, then `'pass'` after one tick).
  - `connectAgentNow connects once, and only during setup` (second call and empty demo → same object).
  - `machineSummary` → `'nyc-netagent-01 · 4 vCPU / 8 GB · Docker 26.1 · Connected'`.
  - In `simulation.test.ts`: `advance is a no-op when idle and ticks the install otherwise`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement `advanceInstall`.** Only while `status === 'setup'`. With no machine:
  `waitTicks + 1`, adding `FIRST_MACHINE` when it reaches `CONNECT_AFTER_TICKS`. With a machine:
  take the first check in `PREFLIGHT_CHECKS` order that is `'pending'` or `'running'`;
  `'pending'` → `'running'`; `'running'` → `'pass'`, except `clock` → `'warn'` unless
  `clockRechecked`. `recheckClock` turns a `'warn'` clock into `'running'` and sets
  `clockRechecked`.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): simulate agent connect and preflight`.

### Task 6: Runtime ticker and the Network Agent demo controls

**Files:**
- Create: `src/features/network-agent/NetworkAgentRuntime.tsx`, `src/features/network-agent/NetworkAgentDemoControls.tsx`
- Test: `src/features/network-agent/NetworkAgentRuntime.test.tsx`, `src/features/network-agent/NetworkAgentDemoControls.test.tsx`

**Interfaces:**
- Consumes: `updateState`, `useNetworkAgent` (Task 3); `advance`, `TICK_MS` (Task 5);
  `connectAgentNow`, `isAgentConnected` (Task 5).
- Produces: `NetworkAgentRuntime(): null` — `setInterval(() => updateState(advance), TICK_MS)`
  in an effect, cleared on unmount. `NetworkAgentDemoControls()` — a column of small ghost
  Buttons; this phase adds "Connect the agent now", disabled unless `status === 'setup'` and no
  agent is connected. Later phases append their buttons here.

- [ ] **Step 1: Write the failing tests**
  - `ticks the simulation while mounted` (`vi.useFakeTimers()`; start setup; render; advance
    `TICK_MS * CONNECT_AFTER_TICKS` inside `act` → `getState().machines[0].name` is
    `'nyc-netagent-01'`; unmount stops it).
  - `connect the agent now is disabled before setup and connects during setup`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/Network 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** both components.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): add simulation runtime and demo controls`.

### Task 7: Setup shell with ProgressSteps and guards

**Files:**
- Create: `src/features/network-agent/setup/SetupPage.tsx`
- Test: `src/features/network-agent/setup/SetupPage.test.tsx`

**Interfaces:**
- Consumes: Task 3 store, Task 4 setup logic.
- Produces: `SetupPage()` for route `/network-agent/setup/:step`; `export interface StepProps { onContinue: () => void }`.
  A `STEP_VIEWS: Record<SetupStepKey, ComponentType<StepProps>>` map inside the file; every step
  starts as a local `StepPlaceholder` (h2 = the step label, "This step is built in a later
  phase.", a Continue button except on the last step). Later tasks and phases swap entries in.

- [ ] **Step 1: Write the failing tests** (render inside `MemoryRouter` + `Routes` with
  `/network-agent` → `<div>overview</div>` and `/network-agent/setup/:step` → `<SetupPage />`)
  - `redirects to the overview when setup hasn't started`.
  - `shows the current step, the progress indicator and the target time`: h1 "Deploy the
    Network Agent", text "Step 1 of 6 · About 2 min" (one text node), the
    `[data-active="true"]` item's text contains "Install" (the placeholder h2 also says
    "Install", so don't use `getByText('Install')`), and "Setup saves as you go. You can leave
    and come back to this step."
  - `redirects an unreached or unknown step to the current step` (`/setup/go-live`, `/setup/nope`).
  - `continue moves to the next step and remembers it` (from `monitor`: Continue → "Step 3 of
    6", `getState().currentStep === 'discover'`).
  - `clicking a reached step in the progress indicator opens it; unreached steps do nothing`.
  - `reset while on a setup page lands on the overview` (`act(() => resetNetworkAgent())`).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/setup 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** Guards use `<Navigate replace>`: empty demo → `/network-agent`;
  unknown or unreachable step → `/network-agent/setup/${currentStep}`. `onContinue` runs
  `updateState((x) => completeStep(x, step))`, then navigates to the next step.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): add resumable setup shell`.

### Task 8: Overview, empty areas, manifest and registration

**Files:**
- Create: `src/features/network-agent/overview/OverviewPage.tsx`, `src/features/network-agent/overview/AreaEmptyState.tsx`,
  `src/features/network-agent/networkAgent.feature.tsx`
- Modify: `src/app/registry.ts` (add the feature), `src/app/registry.test.ts` (ids become
  `['dashboard', 'network-agent', 'integrations']`)
- Test: `src/features/network-agent/overview/OverviewPage.test.tsx`, `src/features/network-agent/networkAgent.feature.test.tsx`

**Interfaces:**
- Consumes: Tasks 3, 4, 6, 7.
- Produces: `OverviewPage()` — empty: h1 "Deploy the Network Agent", the line "SNMP polling,
  NetFlow and syslog from one agent. Run one command on a machine with Docker, tell us what to
  monitor, and do everything else here.", an ordered list of `SETUP_STEPS` labels with targets,
  "Hands-on time to first data: about 30 minutes. Discovery runs in the background.", and a
  primary "Start setup" that runs `startSetup` and navigates to `/network-agent/setup/install`;
  setup: `<Navigate replace>` to the current step; live: h1 "Network Agent" (phase 08 replaces).
  `AreaEmptyState({ title, message })` — h1, message, and a button to `/network-agent` labelled
  "Deploy the Network Agent" (empty) or "Resume setup" (setup).
  `networkAgentFeature`: id `network-agent`, order 10, routes `/network-agent`,
  `/network-agent/setup/:step`, `/network-agent/devices` (title "Devices", message "Devices
  appear here after discovery."), `/network-agent/profiles` (title "Profiles", message "Profiles
  appear here after discovery matches your devices."); nav section "Network Agent" with Overview
  (`end: true`), Devices, Profiles; `background: NetworkAgentRuntime`;
  `demo: { label: 'Network Agent', Controls: NetworkAgentDemoControls, reset: resetNetworkAgent }`.

- [ ] **Step 1: Write the failing tests**
  - `shows the empty state and starts setup` (click "Start setup" → status `'setup'`, install route).
  - `resumes the current step during setup` (current `discover` → lands on its route).
  - `area empty state offers to resume setup` (status setup → "Resume setup").
  - Manifest test in the style of `integrations.feature.test.tsx`: id, route paths, nav labels,
    `background === NetworkAgentRuntime`, `demo.label === 'Network Agent'`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent src/app 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** the three files and register the feature.
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → all pass.
- [ ] **Step 5: Commit** `feat(network-agent): add overview, nav section and manifest`.

### Task 9: CopyButton and the Install screen

**Files:**
- Create: `src/components/ui/CopyButton.tsx`, `src/features/network-agent/setup/StepInstall.tsx`
- Modify: `src/features/network-agent/setup/SetupPage.tsx` (`STEP_VIEWS.install = StepInstall`)
- Test: `src/components/ui/CopyButton.test.tsx`, `src/features/network-agent/setup/StepInstall.test.tsx`

**Interfaces:**
- Consumes: Task 3 sample data and store, Task 5 `isAgentConnected`/`machineSummary`, `StepProps`.
- Produces: `CopyButton({ text, label = 'Copy' })` — ghost Button; calls
  `navigator.clipboard?.writeText(text)`, shows "Copied" for 2 s once it resolves, never throws.
  `StepInstall({ onContinue }: StepProps)` — h2 "Install the agent"; a "Before you start" panel
  listing "A machine that runs Docker", "Outbound HTTPS to New Relic", "Network reach to the
  devices you want to monitor"; Selects "Account" and "Data region" preselected to
  `ACCOUNTS[0]` and `'US'`; "Run this command on the machine" with a `<pre>` of
  `installCommand(MASKED_JOIN_TOKEN)` and `<CopyButton text={installCommand(JOIN_TOKEN)} />`;
  "Registration token expires in 24 hours. Use the same command for every machine you add." and
  "That's the only command. Everything after it happens here, with no config files."; then
  `role="status"` "Waiting for the agent to connect…" until connected, replaced by a machine
  card (green dot + `machineSummary(machines[0])`).

- [ ] **Step 1: Write the failing tests**
  - CopyButton: `copies the text and confirms` (`userEvent.setup()`, then
    `navigator.clipboard.readText()` equals the text, "Copied" shows) and
    `does nothing without a clipboard API` (define `navigator.clipboard` as `undefined`,
    `fireEvent.click`, no throw, label stays "Copy").
  - StepInstall: `shows prerequisites, the preselected account and region, and the masked
    command` (the full token text is not on screen); `waits for the agent, then shows the
    machine card` (after `act(() => updateState(connectAgentNow))` the exact summary
    `'nyc-netagent-01 · 4 vCPU / 8 GB · Docker 26.1 · Connected'`); `copy puts the full command
    on the clipboard`.
- [ ] **Step 2: Run** `npx vitest run src/components/ui/CopyButton src/features/network-agent/setup 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** both components and wire `StepInstall` into `STEP_VIEWS`.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): add install step with copyable command`.

### Task 10: Preflight checklist and Continue

**Files:**
- Create: `src/features/network-agent/setup/PreflightList.tsx`
- Modify: `src/features/network-agent/setup/StepInstall.tsx`
- Test: `src/features/network-agent/setup/PreflightList.test.tsx`, extend `StepInstall.test.tsx`

**Interfaces:**
- Consumes: Task 5 `PREFLIGHT_CHECKS`, `CLOCK_WARNING`, `CLOCK_FIX`, `recheckClock`, `preflightDone`.
- Produces: `PreflightList()` — nothing until connected; then h3 "Preflight checks" and one row
  per check in order: pending "Waiting" (muted), running "Checking…", pass "✓" (green) +
  `passDetail`, warn "!" (amber) + `CLOCK_WARNING`, a "How to fix" note with `CLOCK_FIX`, and a
  ghost "Re-check" button. StepInstall adds it under the machine card, then "All checks passed."
  or "1 warning. You can continue, but fix it before you rely on flow data.", and a primary
  "Continue" enabled only when `preflightDone(state)`.

- [ ] **Step 1: Write the failing tests** (build states by applying `advance` N times)
  - `runs the checks line by line` (mid-run: one "Checking…", later rows "Waiting").
  - `shows the clock warning with how to fix it` and `re-check turns it green` (click
    "Re-check", one `advance` tick in `act` → "UTC" detail, no warning text).
  - StepInstall: `continue unlocks once every check has run` (disabled before; enabled after;
    click calls `onContinue`).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/setup 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** `PreflightList` and the StepInstall additions.
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → all pass; `npm run build 2>&1 | tail -n 40` → OK.
- [ ] **Step 5: Commit** `feat(network-agent): add preflight checklist to the install step`.

**Phase wrap-up (controller):** `npm test`, `npm run build`, then click through Overview → Start
setup → Install (connect, preflight, warning, Re-check, Continue), leave and come back, Demo
controls connect + reset; commit and update the progress file.
