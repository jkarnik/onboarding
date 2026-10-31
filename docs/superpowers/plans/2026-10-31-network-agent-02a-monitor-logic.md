# Network Agent 02a — Store hardening, setup navigation, step 2 logic Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Harden saved-state loading (a `normalize` hook), polish setup navigation, and build the
pure logic and state behind step 2 "Tell us what to monitor": IP targets, never-scan, SNMP
credentials, flow/syslog listeners and the Start discovery gate. Phase 02b builds the screen.

**Architecture:** `createPersistedStore` (src/lib) gains an optional `normalize(saved, initial)`;
the Network Agent store is rebuilt on it, and each state slice gets a normalizer in
`data/normalize.ts`. Step 2 adds one new top-level slice, `monitor`, with pure reducers in
`logic/monitor.ts`; parsing and counting live in `logic/targets.ts` and `logic/credentials.ts`.

**Tech Stack:** React 18, TypeScript, react-router-dom 6, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` — §4 discovery and
flow/syslog rules, §5 step 2, §8, §9 (ranges, listener), §12. Index: `2026-10-31-network-agent-00-index.md`.

## Global Constraints

- Targets accept CIDR (`10.64.0.0/16`), single IPs (`10.10.5.20`) and start–end ranges
  (`10.10.1.1-10.10.1.200`), one per line; "Never scan" takes the same formats (spec §5, §12).
- Nothing else is asked before discovery: targets, credentials, optional never-scan (spec §4).
- Start discovery needs at least one valid range or IP and one credential (spec §5 gating).
- Credentials copy: "Credentials are stored encrypted in your New Relic account. New and
  replacement machines get them automatically." No other storage option (spec §3, §5).
- Flow/syslog are two yes/no questions; each "yes" starts a listener on `nyc-netagent-01` at once;
  addresses `10.20.0.15 UDP 9995` (flow) and `10.20.0.15 UDP 514` (syslog); no IP ranges for flow
  or syslog; no "email my network team" action (spec §3, §5, §9).
- Saved state must stay JSON-safe and object-rooted. A slice whose shape changes gets defaults in
  its normalizer (or the key is bumped) — this rule binds every later phase.
- Existing exported store API stays: `getState`, `updateState`, `subscribe`,
  `resetNetworkAgent`, `useNetworkAgent`, `initialState`, `NETWORK_AGENT_KEY`.
- Same UI and agent rules as before: no "kTranslate", no OS names, theme tokens + inline styles,
  tests beside code with `beforeEach(() => localStorage.clear())`; no Write/Edit over ~80 lines;
  ≤200 lines per Read; never Read `docs/reference/selector.html`; `tail -n 40` on output.

## Decisions (mine, where the spec is silent)

- Discovery estimate is linear in IP count, pinned so the §9 sample (three /16s, 196,608 IPs)
  reads "≈1 h 30 min"; the estimate excludes never-scan IPs and counts overlaps once.
- A CIDR with host bits set (`10.64.12.0/16`) is accepted as its network. Ranges larger than a
  /8 are rejected ("Use a /8 or smaller range"). Blank lines are ignored.
- SNMPv3 passphrases need 8+ characters. Credentials are tried in list order, so they can be
  reordered. Auth protocols: SHA, SHA-256, SHA-512, MD5; privacy: AES, AES-256, DES.
- The extra listener for Cisco ASA, NBAR or Palo Alto flow uses UDP 9996. Turning flow off turns
  it off too.
- Sample values for the presenter (filled by a Demo control in 02b): the three §9 ranges, an
  empty never-scan list, one v2c community and one v3 user, flow and syslog on.
- Nav: the Overview link also looks active on `/network-agent/setup/*`. ProgressSteps can show
  steps up to the furthest reached as done while an earlier step is open.

## Review Focus

- Saved `{"status":"setup","machines":null}` or `{"install":null}` → loads with repaired slices;
  Demo controls and the pages render (Task 2).
- Overlapping or duplicate targets (`10.10.0.0/16` and `10.10.5.20`) → counted once (Task 6).
- A never-scan range outside every target → excludes nothing (Task 6).
- Whitespace around entries and blank lines between them → accepted (Task 6).
- A v3 credential with a 7-character passphrase → incomplete; discovery stays blocked (Tasks 7, 8).

## Files

| File | Responsibility |
|---|---|
| `src/lib/persistedStore.ts` | Optional `normalize` hook |
| `src/features/network-agent/data/normalize.ts` | Per-slice normalizers |
| `src/features/network-agent/data/networkAgentStore.ts` | Store on `createPersistedStore` |
| `src/features/network-agent/setup/SetupPage.tsx`, `overview/OverviewPage.tsx`, `logic/setup.ts` | Drop page-level repair; shared `setupPath` |
| `src/app/types.ts`, `src/app/AppNav.tsx`, `networkAgent.feature.tsx` | `alsoActiveOn` nav highlight |
| `src/components/ui/ProgressSteps.tsx` | `reachedIndex` |
| `src/features/network-agent/logic/targets.ts` | Parse, count, estimate |
| `src/features/network-agent/logic/credentials.ts` | Credential types, checks, labels |
| `src/features/network-agent/logic/monitor.ts`, `types.ts`, `data/sampleData.ts` | `monitor` slice, reducers, gate, sample |

---
### Task 1: `normalize` hook in `createPersistedStore`

**Files:**
- Modify: `src/lib/persistedStore.ts`, `src/lib/persistedStore.test.ts`

**Interfaces:**
- Produces: `createPersistedStore<T extends object>(key, initial, normalize?: (saved: Record<string, unknown>, initial: T) => T)`.
  Without `normalize`, behaviour is unchanged (shallow merge). `normalize` runs inside `parse`'s
  try, so a throw falls back to `initial()`; it never runs in `update`. The header comment states
  the contract: state is JSON-safe and object-rooted; normalizers must return valid state
  unchanged in meaning. `nmStore`'s two-argument call stays valid.

- [ ] **Step 1: Write the failing tests**: `normalize receives the saved object and the defaults`;
  `a throwing normalize falls back to the defaults`; `normalize does not run on update` (spy
  called once across a load plus an update); existing tests unchanged.
- [ ] **Step 2: Run** `npx vitest run src/lib 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** the optional parameter.
- [ ] **Step 4: Run** `npx vitest run src/lib src/features/network-management 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(lib): let persisted stores normalize saved state`.

### Task 2: Network Agent store on `createPersistedStore`, with normalizers

**Files:**
- Create: `src/features/network-agent/data/normalize.ts`
- Modify: `src/features/network-agent/data/networkAgentStore.ts`, `networkAgentStore.test.ts`,
  `src/features/network-agent/NetworkAgentDemoControls.test.tsx`

**Interfaces:**
- Consumes: Task 1.
- Produces: `normalizeNetworkAgent(saved, initial): NetworkAgentState` — field by field: `status`
  must be `'empty' | 'setup' | 'live'`; `currentStep` a setup step key; `machines` an array, dropping
  entries without a string `name`/`dockerVersion`, numeric `vcpu`/`memoryGb` and a valid `status`;
  `install` via `normalizeInstall` (finite `waitTicks` ≥ 0, each of the six preflight ids
  `'pending' | 'running' | 'pass' | 'warn'` else `'pending'`, boolean `clockRechecked`). Anything
  invalid takes the value from `initial`. A header comment: every later slice adds its own
  `normalizeX` here and is called from `normalizeNetworkAgent`. The store module keeps its
  exported API (Global Constraints) as thin wrappers over one `createPersistedStore` instance.

- [ ] **Step 1: Write the failing tests** (store test): `repairs wrong-shaped slices` —
  `{"status":"setup","machines":null}` → `machines: []`; `{"status":"bogus"}` → `'empty'`;
  `{"status":"setup","currentStep":"nope"}` → `'install'`; `{"install":null}` → default install;
  `{"install":{"preflight":{"clock":"weird"}}}` → all six `'pending'`; a machine missing `name` is
  dropped; `keeps valid saved state as it is` (a mid-preflight state round-trips `toEqual`).
  Demo controls test: `renders with a machines:null save` (no throw; button disabled).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/data src/features/network-agent/NetworkAgentDemo 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** `normalize.ts` and rewrite the store module.
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → all pass.
- [ ] **Step 5: Commit** `fix(network-agent): repair wrong-shaped saved state on load`.

### Task 3: Drop page-level step repair; share `setupPath`

**Files:**
- Modify: `src/features/network-agent/logic/setup.ts` (+ test), `setup/SetupPage.tsx`,
  `overview/OverviewPage.tsx`

**Interfaces:**
- Consumes: Task 2 (a bad saved step now loads as `'install'`).
- Produces: `setupPath(key: SetupStepKey): string` in `logic/setup.ts`
  (`/network-agent/setup/${key}`), used by both pages. `SetupPage` loses `withValidStep`;
  `OverviewPage` loses its `isSetupStepKey` fallback.

- [ ] **Step 1: Write the failing test**: `setupPath builds the step URL` in `setup.test.ts`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/setup 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement**, then delete the page-level repair code and its local helpers.
- [ ] **Step 4: Run** `npx vitest run src/features/network-agent 2>&1 | tail -n 40` → PASS; the
  existing corrupt-storage page tests still pass (now through the store).
- [ ] **Step 5: Commit** `refactor(network-agent): rely on the store for a valid saved step`.

### Task 4: Overview link stays highlighted during setup

**Files:**
- Modify: `src/app/types.ts`, `src/app/AppNav.tsx`, `src/app/AppNav.test.tsx`,
  `src/features/network-agent/networkAgent.feature.tsx` (+ its test)

**Interfaces:**
- Produces: nav links (both `NavLinkItem` and section links) accept `alsoActiveOn?: string[]`
  (path prefixes). `AppNav` reads `useLocation()` and styles a link active when NavLink says so or
  the pathname starts with one of its prefixes. The Overview link sets
  `alsoActiveOn: ['/network-agent/setup']`.

- [ ] **Step 1: Write the failing tests**: AppNav `highlights a link on its extra paths`
  (registry mocked like `AppNav.link.test.tsx`, a link with `alsoActiveOn: ['/x/setup']`,
  `MemoryRouter` at `/x/setup/2` → `toHaveStyle({ background: 'var(--panel-2)' })`, and not on
  `/y`); manifest test asserts the Overview link's `alsoActiveOn`.
- [ ] **Step 2: Run** `npx vitest run src/app src/features/network-agent/networkAgent 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(app): keep the Overview nav link active during setup`.

### Task 5: Reached steps show as done while an earlier step is open

**Files:**
- Modify: `src/components/ui/ProgressSteps.tsx` (+ test), `src/features/network-agent/setup/SetupPage.tsx` (+ test)

**Interfaces:**
- Produces: `ProgressSteps` takes optional `reachedIndex?: number` (defaults to `activeIndex`).
  A step is done when it isn't the active one and `i < reachedIndex`; with no `reachedIndex` the
  wizard's behaviour is unchanged. `SetupPage` passes `reachedIndex={stepIndex(saved.currentStep)}`.

- [ ] **Step 1: Write the failing tests**: ProgressSteps `marks steps before the furthest reached
  as done` (active 0, reached 2 → index 1 has `color: var(--green)`, index 2 doesn't);
  `keeps the old behaviour without reachedIndex`; SetupPage `shows reached steps as done when an
  earlier step is open` (current `discover`, open `/setup/install` → "What to monitor" green).
- [ ] **Step 2: Run** `npx vitest run src/components/ui/ProgressSteps src/features/network-agent/setup 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → all pass (the wizard's tests included).
- [ ] **Step 5: Commit** `feat(ui): show reached setup steps as done`.

### Task 6: Target parsing, counting and the discovery estimate

**Files:**
- Create: `src/features/network-agent/logic/targets.ts`
- Test: `src/features/network-agent/logic/targets.test.ts`

**Interfaces:**
- Produces: `TargetKind = 'cidr' | 'ip' | 'range'`;
  `TargetEntry { line: number; text: string; kind: TargetKind; start: number; end: number; count: number }`
  (`start`/`end` are unsigned 32-bit numbers, inclusive; `line` is 1-based);
  `TargetProblem { line: number; text: string; message: string }`;
  `ipToNumber(ip: string): number | null` (four dotted octets 0–255, no leading/trailing junk);
  `parseTargets(text: string): { entries: TargetEntry[]; problems: TargetProblem[] }` (split on
  newlines, trim, skip blank lines; messages exactly `'Not an IP address, CIDR range or start–end range'`,
  `'The start address is after the end address'`, `'Use a /8 or smaller range'`);
  `countTargetIps(entries: TargetEntry[], exclude: TargetEntry[] = []): number` (union of entries
  minus the union of exclusions; overlaps count once); `discoveryEstimate(ipCount: number): string`
  — `''` for 0; otherwise minutes = ipCount / (196608 / 90), at least 1; under 60 → `≈N min`
  (rounded; above 10 rounded to the nearest 5); 60+ → `≈H h` or `≈H h M min` with M rounded to the
  nearest 5; `formatCount(n)` → `n.toLocaleString('en-US')`.

- [ ] **Step 1: Write the failing tests**
  - `parses CIDRs, single IPs and start–end ranges` (`10.64.0.0/16` → 65,536; `10.10.5.20` → 1;
    `10.10.1.1-10.10.1.200` → 200; `10.64.12.0/16` → start of `10.64.0.0`).
  - `reports bad lines with their line numbers` (`banana`, `10.1.1.300`, `10.10.1.9-10.10.1.1`,
    `10.0.0.0/7`; blank lines and surrounding spaces are fine).
  - `counts overlaps once and subtracts never-scan` (`10.10.0.0/16` + `10.10.5.20` → 65,536;
    minus `10.10.250.0/24` → 65,280; an exclusion outside every target subtracts 0).
  - `estimates discovery time` (196,608 → `≈1 h 30 min`; 131,072 → `≈1 h`; 65,536 → `≈30 min`;
    1,024 → `≈1 min`; 0 → `''`).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/targets 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** with interval merging (sort by start, merge overlaps/adjacent).
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): parse discovery targets and estimate time`.

### Task 7: SNMP credential types and checks

**Files:**
- Create: `src/features/network-agent/logic/credentials.ts`
- Test: `src/features/network-agent/logic/credentials.test.ts`

**Interfaces:**
- Produces: `AuthProtocol = 'SHA' | 'SHA-256' | 'SHA-512' | 'MD5'`; `PrivProtocol = 'AES' | 'AES-256' | 'DES'`;
  `SnmpCredential = { id: string; version: 'v2c'; community: string } | { id: string; version: 'v3'; user: string; authProtocol: AuthProtocol; authPassphrase: string; privProtocol: PrivProtocol; privPassphrase: string }`;
  `AUTH_PROTOCOLS`, `PRIV_PROTOCOLS` (arrays in that order); `newCredential(id, version)` (empty
  strings, `SHA` / `AES`); `credentialProblem(c): string | null` → `'Enter the community string.'`
  | `'Enter the user name.'` | `'Auth passphrase needs at least 8 characters.'` |
  `'Privacy passphrase needs at least 8 characters.'` | `null` (trim names; passphrases as typed);
  `credentialLabel(c)` → `'SNMP v2c community'` or `'SNMPv3 user'`;
  `CREDENTIALS_NOTE = 'Credentials are stored encrypted in your New Relic account. New and replacement machines get them automatically.'`.

- [ ] **Step 1: Write the failing tests**: `new credentials start empty with SHA and AES`;
  `explains what a credential is missing` (each message, in that order of checking);
  `a complete credential has no problem`; `labels each version`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/credentials 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): add SNMP credential checks`.

### Task 8: The `monitor` slice, its reducers and the Start discovery gate

**Files:**
- Modify: `src/features/network-agent/types.ts`, `data/networkAgentStore.ts` (`initialState`),
  `data/normalize.ts` (+ store test), `data/sampleData.ts`
- Create: `src/features/network-agent/logic/monitor.ts`
- Test: `src/features/network-agent/logic/monitor.test.ts`

**Interfaces:**
- Consumes: Tasks 2, 6, 7.
- Produces (types): `MonitorState { targetsText: string; neverScanText: string; credentials: SnmpCredential[]; nextCredentialSeq: number; flow: boolean; syslog: boolean; extraFlowListener: boolean }`
  and `NetworkAgentState.monitor`. Initial: empty strings, no credentials, seq 1, all false.
  `normalizeMonitor` keeps valid fields and drops malformed credentials.
- Produces (sample data): `LISTENER_IP = '10.20.0.15'`, `FLOW_PORT = 9995`, `EXTRA_FLOW_PORT = 9996`,
  `SYSLOG_PORT = 514`, `SAMPLE_TARGETS_TEXT = '10.10.0.0/16\n10.64.0.0/16\n10.200.0.0/16'`,
  `SAMPLE_CREDENTIALS` = a v2c community `acme-ro-7Rq2` and a v3 user `nr-poller` (SHA-256
  `Acme-auth-2026`, AES-256 `Acme-priv-2026`).
- Produces (reducers, all `(s, …) => s`, same object when nothing changes):
  `setTargetsText(s, text)`, `setNeverScanText(s, text)`, `addCredential(s, version)` (id
  `cred-${seq}`, seq + 1), `replaceCredential(s, c)` (by id), `moveCredential(s, id, -1 | 1)`,
  `removeCredential(s, id)`, `setFlow(s, on)` (off also clears `extraFlowListener`),
  `setSyslog(s, on)`, `setExtraFlowListener(s, on)` (only when flow is on),
  `fillSampleMonitor(s)` (the sample values, flow and syslog on, extra off; a no-op unless
  `status === 'setup'`).
- Produces (queries): `monitorTargets(s)` → `{ entries, problems, excluded, ipCount, estimate }`
  (targets minus never-scan via Task 6); `startDiscoveryProblem(s): string | null` →
  `'Add at least one IP range or address.'` | `'Fix the lines marked in red.'` (targets or
  never-scan problems) | `'Add at least one complete SNMP credential.'` | `null`;
  `listeners(s)` → `Array<{ id: 'flow' | 'flow-extra' | 'syslog'; label: string; address: string }>`
  with labels `'Flow'`, `'Cisco ASA, NBAR and Palo Alto flow'`, `'Syslog'` and addresses
  `'10.20.0.15 UDP 9995'`, `'10.20.0.15 UDP 9996'`, `'10.20.0.15 UDP 514'`, in that order.

- [ ] **Step 1: Write the failing tests**: reducers (ids `cred-1`, `cred-2`; move up/down at the
  ends is a no-op; flow off clears the extra listener; extra can't turn on without flow); the gate
  in its four states (a 7-character v3 passphrase keeps it blocked); `monitorTargets` for the
  sample (196,608 IPs, `≈1 h 30 min`); `listeners` for flow + extra + syslog; `fillSampleMonitor`
  only during setup; store test: a saved demo without `monitor` loads the defaults, and a
  `monitor` with a malformed credential drops it.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` → pass.
- [ ] **Step 5: Commit** `feat(network-agent): add the step 2 monitor state and gate`.

**Phase wrap-up (controller):** `npm test`, `npm run build`; in the running app, the Overview
link stays highlighted during setup, reached steps show green when going back, and a saved
`{"status":"setup","machines":null}` loads; commit and update the progress file. Phase 02b
(the step 2 screen) is planned next against this code.
