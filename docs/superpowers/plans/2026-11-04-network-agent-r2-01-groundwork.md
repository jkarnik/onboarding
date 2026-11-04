# Network Agent r2 01 — Groundwork: several setups and the fleet slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One saved account holds several Network Agent setups behind the store's existing API,
each setup has an id and a name, and the state has the fleet slice that one container per machine
needs. No screen changes.

**Architecture:** `NetworkAgentState` stays the shape of one setup and gains `id`, `name` and
`fleet`. A new `NetworkAgentAccount` holds the setups, the picked one and the local profiles they
share. The store saves the account; `getState`/`updateState`/`useNetworkAgent` keep their names and
work on the picked setup, seen with the account's local profiles in `profiles.customized`. Account
reducers are pure functions in `logic/setups.ts`. Two new normalizer files repair the fleet and the
account; a round-1 save loads as the first setup.

**Tech Stack:** React 18, TypeScript, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` — §3 (several setups,
machines and containers), §5 Terms and orchestration rules 1–4, §7 "Several setups", §9 (Lab
sample), §13 (saved state from round 1). Index: `2026-11-04-network-agent-r2-00-index.md`
(cross-phase decisions: one store, what belongs where, names and ids, fleet).

## Global Constraints

- §3: "an account can now have **several Network Agent setups**, to split devices by use case".
- §7: "**What belongs to a setup:** its name, its machines and join token, what to monitor,
  discovery and its schedule, excluded devices, polling defaults and profile overrides, the plan,
  the flow and syslog addresses, the history and Support access." "**What the account shares:**
  the profiles themselves, so a Local profile made in one setup can be used in the others (each
  setup sets its own overrides)". "**Demo controls** act on the picked setup. Reset clears every
  setup."
- §6 step 1: "**Setup name** … prefilled "Acme Retail – Production" for the first setup." §9: "A
  second setup … "Acme Retail – Lab"". Names use an en dash with a space either side.
- §5 Terms: "Role | The one kind of work a machine does: **SNMP polling**, **Flow**, **Syslog** or
  **Failover**." Rule 4: roles are given "in a fixed order: SNMP polling until it has enough
  machines, then flow, then syslog, then failover." §3: "**Every machine is 1 vCPU / 1 GB**".
- §3: "Everything is simulated and deterministic: no randomness, state in `localStorage`, Reset
  clears it." §13: saved state from round 1 is "repaired or reset by the normalizers, which never
  throw, as now."
- The rules in the index's "Rules for every task and subagent brief" (appended to each brief).

## Decisions (mine, where the spec is silent)

- **Setup identity.** `id` is `setup-N` (N a whole number from 1); `name` is the text the customer
  gave. `initialState()` keeps giving one fresh setup: `setup-1`, "Acme Retail – Production", so
  every test built on it still works. `defaultSetupName(seq)`: 1 → "Acme Retail – Production",
  2 → "Acme Retail – Lab", N → "Acme Retail – Setup N".
- **Fleet slice.** `fleet: { roles: Record<MachineRole, string[]>; joining: number; flowRaised:
  boolean }`. `roles` lists machine names in slot order, a name in at most one list; `joining` is
  how many machines "Add every machine the plan needs" has still to join; `flowRaised` is whether
  the Demo's "Raise flow volume" is on. Initially all empty, 0, false. `MACHINE_ROLES` lists the
  roles in the order they are given: `snmp`, `flow`, `syslog`, `failover`. No logic uses the slice
  yet (07a does).
- **Account.** `NetworkAgentAccount { setups: NetworkAgentState[]; pickedId: string; nextSetupSeq:
  number; localProfiles: Record<string, CustomizedProfile> }`. `setups` is never empty, in the
  order added. Saved setups keep `profiles.customized` empty; `localProfiles` is the one copy.
  `initialAccount()`: one `initialState()` setup, picked, `nextSetupSeq` 2, no local profiles.
- **Legacy saves.** A saved object without a `setups` array is a round-1 save: it is normalized as
  one setup (`normalizeNetworkAgent`) and becomes `setup-1`, its customized profiles move to
  `localProfiles`. A save whose `setups` holds no record loads as `initialAccount()`.
- **Repairs across setups.** Ids: a setup whose id is not `setup-N` or repeats an earlier one's
  gets a fresh `setup-N` past every valid id. Names: a blank name, or one that repeats an earlier
  setup's (case-insensitive, trimmed), becomes `defaultSetupName(N)` for its id's N, and if that is
  taken too, that name with ` (setup-N)` after it. `pickedId` that names no setup → the first
  setup's id. `nextSetupSeq` → past every id (`nextSeqOr`).
- **Starting, picking, deleting.** `startNewSetup(a)`: a setup whose status is `empty` is picked and
  started (`startSetup`); otherwise a new one is added at step 1 (`status: 'setup'`, `currentStep:
  'install'`), named `defaultSetupName(seq)`, and picked. `deleteSetup(a, id)`: removing the last
  setup gives `initialAccount()` (as round 1's Delete reset everything); otherwise the picked id
  moves to the first remaining setup when the deleted one was picked. Unknown ids change nothing.
- **Names.** `renameSetup(s, name)` saves the text as typed. `setupNameProblem(a, id, name)`:
  "Give the setup a name." for blank; "Another setup is already called <trimmed name>." when another
  setup has that name (case-insensitive, trimmed); else null.
- **Store.** The key stays `onboarding.networkAgent.v1`. `getState()` is the picked setup's view and
  returns the same object until the account changes (memoized by account object and setup id).
  `updateState(fn)` runs `fn` on that view, then `recordVersions`, and writes it back; returning the
  view unchanged writes nothing. `updateEverySetup(fn)` does the same for each setup in order, in
  one write, and is what `NetworkAgentRuntime` ticks with. `getAccount`, `updateAccount(fn)` and
  `useNetworkAgentAccount()` work on the whole account (no history recording). `resetNetworkAgent`
  clears the key.

## Review Focus

- A round-1 save with a customized Ruckus ICX profile, live with 3 machines → loads as `setup-1`,
  live, with the customization still in `getState().profiles.customized` (Tasks 3, 5).
- A discovery running in a setup that isn't picked → still advances with the ticker (Task 5).
- `getState()` called twice with nothing changed → the same object, so `useSyncExternalStore`
  never loops; after a pick → the other setup (Task 5).
- Deleting the picked setup → the first remaining one is picked; deleting the last → one empty
  setup again (Task 4).
- A hand-edited save with repeated ids or names, or a `pickedId` naming no setup → repaired, never
  throws (Task 3).

---

### Task 1: Setup identity

**Files:**
- Modify: `src/features/network-agent/types.ts` (`NetworkAgentState` gains `id`, `name`)
- Create: `src/features/network-agent/data/initialState.ts` (move `initialState()` here from
  `data/networkAgentStore.ts`, which re-exports it so the 35 importers keep working; it gives
  `id: 'setup-1'`, `name: defaultSetupName(1)`)
- Modify: `src/features/network-agent/data/normalize.ts` (repair `id` and `name`)
- Create: `src/features/network-agent/logic/setupNames.ts` (+ `setupNames.test.ts`; a leaf module
  with no imports, so `data/initialState.ts` and Task 4's `logic/setups.ts` can both use it)
- Test: `src/features/network-agent/data/networkAgentStore.test.ts`

**Interfaces:**
- Produces: `NetworkAgentState.id: string`, `.name: string`; `setupId(seq: number): string`
  (`setup-${seq}`); `setupIdNumber(id: unknown): number | null`; `defaultSetupName(seq: number):
  string`; `initialState()` exported from both `data/initialState.ts` and `data/networkAgentStore.ts`.

- [ ] **Step 1: Write the failing tests.** `setupNames.test.ts`: `defaultSetupName gives Production,
  Lab, then numbered names` (1 → "Acme Retail – Production", 2 → "Acme Retail – Lab", 3 → "Acme
  Retail – Setup 3"); `setupIdNumber reads setup-N` ("setup-1" → 1, "setup-12" → 12; "setup-0",
  "setup-01", "setup-", "lab", 7 → null). Store test: `initialState is setup-1, named Acme Retail –
  Production`; `keeps a saved setup's id and name`; `repairs a bad id or a blank name` (id "x" →
  "setup-1"; name "  " or 7 → "Acme Retail – Production").
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/setupNames.test.ts src/features/network-agent/data 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** The per-setup normalizer keeps an `id` only when `setupIdNumber`
  reads it and a `name` only when it is a string with something besides spaces; it does not look
  at other setups (Task 3 does).
- [ ] **Step 4: Run** the same command, then `npm test 2>&1 | tail -n 40` → PASS (any test that
  compares a whole saved state now includes `id` and `name`; update it to expect them).
- [ ] **Step 5: Commit** `feat(network-agent): give each setup an id and a name`.

### Task 2: The fleet slice

**Files:**
- Modify: `src/features/network-agent/types.ts` (`MachineRole`, `FleetState`,
  `NetworkAgentState.fleet`), `data/initialState.ts` (empty fleet), `data/normalize.ts` (slice +
  cross-slice rule)
- Create: `src/features/network-agent/logic/roles.ts` (+ `roles.test.ts`),
  `src/features/network-agent/data/normalizeFleet.ts`
- Test: `src/features/network-agent/data/networkAgentStore.test.ts`

**Interfaces:**
- Produces: `type MachineRole = 'snmp' | 'flow' | 'syslog' | 'failover'`; `interface FleetState {
  roles: Record<MachineRole, string[]>; joining: number; flowRaised: boolean }`; `MACHINE_ROLES:
  readonly MachineRole[]` (built from a record keyed by the type, in the order of §5 rule 4) and
  `isMachineRole(v: unknown): v is MachineRole` in `logic/roles.ts`; `normalizeFleet(saved:
  unknown, initial: FleetState): FleetState`.

- [ ] **Step 1: Write the failing tests.** `roles.test.ts`: `MACHINE_ROLES lists the roles in the
  order they are given` (`['snmp', 'flow', 'syslog', 'failover']`). Store tests: `a save from
  before the fleet loads with an empty fleet`; `keeps a valid fleet as it is` (three saved machines;
  snmp `['nyc-netagent-01']`, flow `['nyc-netagent-02']`, failover `['nyc-netagent-03']`, joining 4,
  flowRaised true); `repairs a hand-edited fleet` (a role that is not a list → `[]`; an empty or
  non-string name dropped; a name repeated, in its list or a later one, kept only in its first
  place; joining -1, 2.5 or "3" → 0; flowRaised "yes" → false); `drops role names that are not
  saved machines`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/roles.test.ts src/features/network-agent/data 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** Lists are repaired with the slice's helpers (`namesOr`,
  `tickCountOr`, `booleanOr` in `normalizeHelpers.ts`); the rule "every role name is a saved
  machine" runs in `normalizeNetworkAgent` after the slices, like the rules already there.
- [ ] **Step 4: Run** the same command, then `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): add the fleet slice for machine roles`.

### Task 3: The account and its normalizer

**Files:**
- Modify: `src/features/network-agent/types.ts` (`NetworkAgentAccount`),
  `src/features/network-agent/data/initialState.ts` (`initialAccount()`),
  `src/features/network-agent/data/normalizeProfiles.ts` (export `normalizeCustomizedProfiles`)
- Create: `src/features/network-agent/data/normalizeAccount.ts` (+ `normalizeAccount.test.ts`)

**Interfaces:**
- Consumes: Task 1's `setupId`, `setupIdNumber`, `defaultSetupName`; `normalizeNetworkAgent`.
- Produces: `interface NetworkAgentAccount { setups: NetworkAgentState[]; pickedId: string;
  nextSetupSeq: number; localProfiles: Record<string, CustomizedProfile> }`; `initialAccount():
  NetworkAgentAccount`; `normalizeAccount(saved: Record<string, unknown>, initial:
  NetworkAgentAccount): NetworkAgentAccount`.

- [ ] **Step 1: Write the failing tests** in `normalizeAccount.test.ts`: `a round-1 save loads as
  the first setup, its customized profiles shared` (a live single-setup save without id or name and
  with a Ruckus ICX customization → one setup, `setup-1`, "Acme Retail – Production", live, its
  `profiles.customized` `{}`, `localProfiles` holding the customization, picked, seq 2); `keeps a
  valid account as it is` (setups `setup-1` and `setup-3` "Lab bench", picked `setup-3`, seq 4, one
  local profile → equal to the input); `repairs ids, names and the picked setup` (saved setups
  `{id: 'setup-2', name: 'A'}`, `{id: 'setup-2', name: 'a '}`, `{id: 'bad', name: ''}` and pickedId
  "nope" → ids `setup-2`, `setup-3`, `setup-4`, names "A", "Acme Retail – Setup 3", "Acme Retail –
  Setup 4", picked `setup-2`, seq 5); `a repeated name whose default is taken gets the id after it`
  (`setup-1` "Acme Retail – Lab" and `setup-2` "acme retail – lab" → the second becomes "Acme
  Retail – Lab (setup-2)"); `a save with no usable setups loads as one empty setup` (`setups: []` and
  `setups: [1, 'x']` → equal to `initialAccount()`); `junk in every field still loads` (`{ setups:
  [{}], pickedId: 4, nextSetupSeq: 'x', localProfiles: 5 }` → one valid setup, picked, seq 2, no
  local profiles); `the counter stays past every id` (`setup-7` with seq 3 → 8; seq 10 → 10).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/data/normalizeAccount.test.ts 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** Each saved setup that is a record goes through `normalizeNetworkAgent`
  with `initialState()`, but whether its id is valid and new is decided from the saved `id` itself
  (the per-setup normalizer turns a bad id into `setup-1`, which must not count as a real id).
  Fresh ids go past every valid saved id, in setup order. Names are checked in setup order against
  the names kept so far. Every stored setup's `profiles.customized` is emptied; `localProfiles` is
  `normalizeCustomizedProfiles` of the saved `localProfiles`, or of the round-1 setup's
  `profiles.customized` for a legacy save. Never throws.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): an account of setups, repaired when it loads`.

### Task 4: Account reducers

**Files:**
- Create: `src/features/network-agent/logic/setups.ts` (+ `setups.test.ts`)

**Interfaces:**
- Consumes: Task 3's types and `initialAccount()`; `startSetup` (`logic/setup.ts`).
- Produces: `pickedSetup(a): NetworkAgentState` (the stored setup, the first if `pickedId` names
  none); `setupView(a, setup): NetworkAgentState` (the setup with `profiles.customized` =
  `a.localProfiles`); `withSetup(a, next: NetworkAgentState): NetworkAgentAccount` (replaces the
  setup with `next.id`, storing it with `profiles.customized` `{}`, and sets `localProfiles` to
  `next.profiles.customized`; other setups keep their objects); `startNewSetup(a)`; `pickSetup(a,
  id)`; `deleteSetup(a, id)`; `renameSetup(s, name): NetworkAgentState`; `setupNameProblem(a, id,
  name): string | null`. All pure; an account in → an account out (the same object when nothing
  changes).

- [ ] **Step 1: Write the failing tests** in `setups.test.ts`: `pickedSetup is the setup the account
  picked`; `setupView shows the account's local profiles` (view's `profiles.customized` is
  `a.localProfiles`, `profiles.polling` is the setup's); `withSetup writes a view back and shares
  its local profiles` (a renamed view with a new customization → that setup renamed and stored with
  `customized` `{}`, `localProfiles` the new one, the other setup the same object);
  `startNewSetup starts the empty setup first` (from `initialAccount()` → still one setup, status
  setup, step install, seq 2); `startNewSetup adds a setup once the first has started` (→ `setup-2`
  "Acme Retail – Lab", status setup, step install, picked, seq 3; a third → "Acme Retail – Setup
  3"); `pickSetup picks a known setup and ignores an unknown one` (same object back); `deleting the
  picked setup picks the first remaining one`; `deleting the last setup starts afresh` (equal to
  `initialAccount()`); `deleting an unknown setup changes nothing`; `renameSetup saves the text as
  typed` ("  Lab bench " kept); `setupNameProblem` cases (blank → "Give the setup a name."; another
  setup named "Acme Retail – Lab" and name "acme retail – lab " → "Another setup is already called
  acme retail – lab."; the setup's own name, or a new one → null).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/setups.test.ts 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** the functions in Interfaces.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): start, pick, rename and delete setups`.

### Task 5: The store over the account

Model: opus (the store every screen reads; tests across several files to update).

**Files:**
- Modify: `src/features/network-agent/data/networkAgentStore.ts`,
  `src/features/network-agent/NetworkAgentRuntime.tsx`
- Test: `src/features/network-agent/data/networkAgentStore.test.ts`,
  `src/features/network-agent/NetworkAgentRuntime.test.tsx`, and the tests that read the raw save
  (`grep -rln "getItem(NETWORK_AGENT_KEY" src`: `setup/StepDiscover`, `logic/discovery`,
  `logic/drafts`, `logic/discoveryLive`, `review/FlowTab`, `overview/SavedSetup`), each changed only
  to read the setup inside the account (`.setups[0]`), keeping what it checks

**Interfaces:**
- Consumes: Tasks 3–4 (`initialAccount`, `normalizeAccount`, `pickedSetup`, `setupView`,
  `withSetup`); `recordVersions` (`logic/history.ts`).
- Produces (same names as today, plus new ones): `getState(): NetworkAgentState`; `updateState(fn:
  (s: NetworkAgentState) => NetworkAgentState): void`; `useNetworkAgent(): NetworkAgentState`;
  `subscribe`; `resetNetworkAgent(): void`; `NETWORK_AGENT_KEY`; `initialState`; new `getAccount():
  NetworkAgentAccount`; `updateAccount(fn: (a: NetworkAgentAccount) => NetworkAgentAccount): void`;
  `useNetworkAgentAccount(): NetworkAgentAccount`; `updateEverySetup(fn: (s: NetworkAgentState) =>
  NetworkAgentState): void`.

- [ ] **Step 1: Write the failing tests.** Store: `getState is the picked setup and stays the same
  object until something changes` (two calls → `toBe`; after `updateAccount` picks the other setup →
  that setup); `updateState changes only the picked setup` (the other setup keeps its object);
  `updateState that gives back the view writes nothing` (no notification, raw save unchanged); `a
  profile customized in one setup shows in the other` (customize in `setup-1`, pick `setup-2` →
  `getState().profiles.customized` has it; every saved setup's `profiles.customized` is `{}`);
  `updateEverySetup changes every setup in one write` (two setups with discovery running → both one
  tick further after one call, one notification); `saves the account under the same key`;
  `Reset clears every setup` (→ `getAccount()` equal to `initialAccount()`, key gone);
  `useNetworkAgent follows the pick` (a component rendering `useNetworkAgent().name` shows the other
  name after `act(() => updateAccount(...pickSetup...))`). Runtime: `ticks every setup, not only the
  picked one` (two started setups, `setup-1` picked; after `CONNECT_AFTER_TICKS` ticks `setup-2`
  has a machine too).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/data src/features/network-agent/NetworkAgentRuntime.test.tsx 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** `createPersistedStore<NetworkAgentAccount>(NETWORK_AGENT_KEY,
  initialAccount, normalizeAccount)`. The view of a setup is memoized in a `WeakMap` keyed by the
  account object, then by setup id, so it is one object per account. `updateState` and
  `updateEverySetup` give `recordVersions(view, fn(view))` to `withSetup` for each setup whose view
  changed, and return the account itself when none did. The ticker calls `updateEverySetup(advance)`.
- [ ] **Step 4: Run** the same command, then `npm test 2>&1 | tail -n 40` → PASS. Fix only tests that
  read the raw save or compare a whole saved object; a behaviour failure elsewhere is a bug here.
- [ ] **Step 5: Run** `npm run build 2>&1 | tail -n 40` → clean.
- [ ] **Step 6: Commit** `feat(network-agent): save an account of setups behind the same store`.

## Phase end

`npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40`; in the running app the round-1
journey still starts (Start setup → step 1 → Demo "Connect the agent now" → the machine card) and a
reload keeps it; commit; update the progress file.
