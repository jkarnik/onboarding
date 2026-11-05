# Network Agent r2 06a — Polling defaults, overrides and Standard/Local profiles (logic) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Polling comes from Ping and SNMP defaults and per-profile overrides instead of per-device
choices; the per-device choices, the Devices tab and "Do this later" go; profiles read as Standard
or Local (customized standard profiles, drafts, greyed base rows), ready for 06b's screens.

**Architecture:** A new per-setup slice `polling` (defaults and overrides) replaces
`review.settings`, `review.deferred` and `profiles.polling`. `effectiveMonitoring`
(`logic/deviceRows.ts`) and the loads (`logic/load.ts`) read it, so the plan re-sizes. The Profiles
table's rows (`logic/profiles.ts`) are rebuilt for Standard/Local. Round 1's step 5 keeps working
on these rows until 06b replaces its screen; its Devices tab is deleted here, first.

**Tech Stack:** React 18, TypeScript, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` — §5 "Profiles:
Standard and Local", §6 step 5, §3 (Ping adds nothing at the defaults; ping-only load), §10 (Merge
a draft profile's PR), §11 (overturned: per-device choices, the Devices tab, the three kinds).

## Global Constraints

- §6 step 5: "**Ping**, on or off, every [interval]. Default on, every 60 seconds. Choices: 10, 30,
  60, 120 or 300 seconds." "**SNMP**, on or off, every [interval]. Default on, every 60 seconds …
  Choices: 30, 60, 120 or 300 seconds." "At least one of the two stays on." "**Ping** and **SNMP:**
  "Default" until overridden. An override sets that profile's own interval, or turns Ping or SNMP
  off for it. SNMP off makes its devices ping only. At least one stays on."
- §6 step 5 rows: "**Profile**, with a second line where it applies: "extends Juniper MX routers ·
  +4 metrics", "drafted for you from an SNMP walk · proposed to New Relic's library", or, on a greyed
  standard row, "customized as Juniper MX routers (Acme)"." "**Type:** Standard or Local".
  "**Devices**, and **Metrics** (with added ones counted apart, as now)." "**Actions:** **Customize**
  on a Standard profile, **Edit** on a Local one, and **Reset to standard** on a local profile made
  by customizing."
- §5: customizing "makes a local profile that extends the standard one with the metrics the
  customer adds. Its devices move to it. The standard row stays in the list, greyed, with 0 devices
  and "customized as …"." A draft "is used at once and proposed to the public library. When the
  library accepts it, an **unchanged** draft turns Standard and its local copy is removed. A draft
  the customer **changed** stays Local and stays in use; nothing more happens to it." "Polling
  overrides … are settings on a profile's row, not changes to the profile, so they don't make a
  profile Local."
- §3: "The default settings include Ping on beside SNMP, so Ping adds nothing to an SNMP device's
  load and its interval doesn't change sizing. Only a ping-only device counts differently: a small,
  flat fraction of an SNMP one (the mock's existing ping load). So at the defaults Acme needs 12 SNMP
  machines".
- §6 step 5: "Continue is always available; "Do this later" and the Overview's "monitored with the
  defaults" reminder go".
- The rules in the index's "Rules for every task and subagent brief" (appended to each brief).

## Decisions (mine, where the spec is silent)

- **State.** `PollingState { defaults: { ping: PollSetting; snmp: PollSetting }; overrides:
  Record<string, ProfileOverride> }`, `PollSetting = { on: boolean; seconds: number }`,
  `ProfileOverride = { ping?: 'off' | PingSeconds; snmp?: 'off' | SnmpSeconds }` (an empty override
  is dropped). Initial: both on, 60 s; no overrides. `PING_CHOICES = [10, 30, 60, 120, 300]`,
  `SNMP_CHOICES = [30, 60, 120, 300]`. A round-1 save's `profiles.polling[id]` loads as
  `overrides[id].snmp`; `review.settings` and `review.deferred` are dropped on load.
- **At least one on.** `setDefault(s, kind, setting)` refuses to turn the last one off;
  `setOverride(s, profileId, kind, value: 'default' | 'off' | number)` refuses an override that would
  leave that profile with both off. If a later default change leaves a profile with both off, the
  profile is monitored with Ping at the default Ping interval (`profilePolling` says so), so a
  device is never left unmonitored by settings.
- **Effective polling.** `profilePolling(s, profileId): { ping: number | null; snmp: number | null }`
  (seconds, or null for off). A device is excluded (phase 05) or monitored with SNMP when `snmp` is
  set (load = metrics factor × 60 / seconds; Ping beside it adds nothing), else ping only
  (`PING_LOAD`). `effectiveMonitoring` keeps its shape, without the per-device part.
- **Rows.** `ProfileRow { id; name; type: 'standard' | 'local'; detail: string | null; devices;
  metrics; customMetrics; ping: string; snmp: string; greyed: boolean; action: 'customize' | 'edit'
  | null; resettable: boolean }`. Ping and SNMP cells read "Default", "Every 30 s" / "Every 2 min"
  (60 s and up in minutes: "Every 1 min", "Every 5 min"), or "Off · Ping only" for SNMP off. A
  customized standard profile gives a Local row "<name> (Acme)" with detail "extends <name> · +N
  metrics", its devices, Edit and Reset to standard, followed by the greyed Standard row "<name>"
  with 0 devices, detail "customized as <name> (Acme)", no action. A draft is a Local row named
  `standardNameOf(id)`, detail "being drafted from an SNMP walk" until its model is monitoring, then
  "drafted for you from an SNMP walk · proposed to New Relic's library" (changed: "drafted for you
  from an SNMP walk · changed by you"), action Edit once it is monitoring. A merged unchanged draft
  is a Standard row like any other; a merged changed draft stays Local. Rows list the profiles with
  monitored devices, plus every Local profile and greyed base row; order: Local rows first in table
  order, then Standard by devices, most first.
- **Merge.** `mergeDraftPr` (Demo) marks the PR merged as now; a merged unchanged draft's devices
  are on the Standard profile and its local copy is gone (nothing to remove from the save, since an
  unchanged draft has no `customized` entry).

## Review Focus

- A round-1 save with a profile polled every 120 s and per-device choices → loads with an SNMP
  override of 120 s on that profile and no device choices (Task 2).
- SNMP default to 120 s → the plan needs 6 SNMP machines; back to 60 s → 12 (Task 3).
- Ruckus ICX customized, then Reset to standard → the Local row and the greyed row go, its devices
  are back on the Standard row (Task 4).
- Ping default turned off while one profile has SNMP off → that profile still pings (Tasks 2–3).
- The Northlink draft merged unchanged → a Standard row; the Voltrix draft changed, then merged →
  still Local (Task 4).

---

### Task 1: The Devices tab and per-device choices go

Model: opus (a removal across about twelve files; keep everything else working).

**Files:**
- Delete: `review/DevicesTab.tsx`, `review/DevicesTable.tsx` and their tests
- Modify: `review/DevicesPage.tsx` and `setup/StepReview.tsx` (no Devices tab; StepReview loses "Do
  this later"), `logic/devices.ts` (drop `settingOf`, `setMonitorMode`, `setPolling`,
  `setReviewDeferred`, `DEFAULT_SETTING`, `isDefaultSetting`; keep `devicesInRange`, `MAC_VENDORS`,
  `macVendorOf`), `logic/deviceRows.ts` (keep `effectiveMonitoring` and what `deviceRows`'s
  remaining users need; drop the per-device parts), `types.ts` (`MonitorMode`, `DeviceSetting`,
  `ReviewState.settings`, `.deferred`), `data/initialState.ts`, `data/normalizeReview.ts`,
  `logic/history.ts` (no device-settings versions), `logic/fleetAlerts.ts` and
  `overview/FleetOverview.tsx` (no deferred reminder), `logic/testStates.ts`
- Test: every test that used the removed code (delete the ones about removed behaviour; rewrite
  the ones that only used it as a setup step)

**Interfaces:**
- Produces: `effectiveMonitoring(s, device)` unchanged in shape; devices are monitored by their
  profile's polling (round 1's `profiles.polling` until Task 2).

- [ ] **Step 1: Write the failing tests:** `step 5 has no Devices tab and no Do this later`; `the
  Devices page shows only Flow`; `a save with device choices loads without them`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** the removal; `npx tsc --noEmit` must be clean.
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `refactor(network-agent): no per-device monitoring choices`.

### Task 2: Polling defaults and overrides

**Files:**
- Create: `src/features/network-agent/logic/polling.ts` (+ test),
  `src/features/network-agent/data/normalizePolling.ts`
- Modify: `types.ts` (`PollingState`; `ProfilesState` loses `polling`), `data/initialState.ts`,
  `data/normalize.ts`, `data/normalizeProfiles.ts`, `logic/profiles.ts` (drop `profilePolling`'s
  round-1 meaning and `setProfilePolling`)
- Test: `logic/polling.test.ts`, `data/normalizePolling.test.ts`

**Interfaces:**
- Produces: `PING_CHOICES`, `SNMP_CHOICES`; `setDefault(s, kind: 'ping' | 'snmp', setting:
  PollSetting)`; `setOverride(s, profileId, kind, value: 'default' | 'off' | number)`;
  `profilePolling(s, profileId): { ping: number | null; snmp: number | null }`;
  `pollingProblem(s, profileId, kind, value): string | null` ("Keep Ping or SNMP on.").

- [ ] **Step 1: Write the failing tests:** `both default to on, every 60 seconds`; `the last one on
  can't be turned off`; `an override sets one profile's interval or turns one off` (Ruckus SNMP 30 →
  `{ ping: 60, snmp: 30 }`; Poly SNMP off → `{ ping: 60, snmp: null }`); `setting an override back to
  Default removes it`; `a profile left with both off by the defaults still pings`; normalizer `a
  round-1 interval loads as an SNMP override`, `repairs intervals not in the choices`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/polling.test.ts src/features/network-agent/data 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): polling defaults with per-profile overrides`.

### Task 3: Loads from the defaults and overrides

**Files:**
- Modify: `logic/deviceRows.ts` (`effectiveMonitoring`), `logic/load.ts`
- Test: `logic/load.test.ts`, `logic/plan.test.ts`

**Interfaces:**
- Consumes: Task 2's `profilePolling`.

- [ ] **Step 1: Write the failing tests:** `at the defaults the plan needs 12 SNMP machines`; `SNMP
  every 120 s halves the load` (6); `a profile with SNMP off is ping only and loads PING_LOAD` (Poly
  phones); `Ping's interval doesn't change the load of an SNMP device`; `excluded devices load
  nothing`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): size the plan from the polling defaults and overrides`.

### Task 4: Standard and Local profile rows

**Files:**
- Modify: `logic/profiles.ts` (`ProfileRow`, `profileRows`, `resetProfile`), `logic/profileEditor.ts`
  (the Local name "(Acme)"), `logic/drafts.ts` if the merge needs it
- Test: `logic/profiles.test.ts`, `logic/drafts.test.ts`, and step 5's current tests that read rows

**Interfaces:**
- Produces: the Decisions' `ProfileRow`; `profileRows(s): ReadonlyArray<Readonly<ProfileRow>>`;
  `LOCAL_SUFFIX = ' (Acme)'`.

- [ ] **Step 1: Write the failing tests:** `a standard profile is a Standard row with Customize`;
  `customizing makes a Local row and a greyed base row` (Ruckus ICX saved with `customizedOf(114, 4)`
  from `logic/testStates.ts`: "Ruckus ICX switches (Acme)",
  "extends Ruckus ICX switches · +4 metrics", Edit, resettable; the greyed "Ruckus ICX switches", 0
  devices, "customized as Ruckus ICX switches (Acme)"); `drafts are Local rows` (being drafted, then
  "drafted for you from an SNMP walk · proposed to New Relic's library"); `a merged unchanged draft
  turns Standard; a changed one stays Local`; `overrides don't make a profile Local` (Ping/SNMP cells
  "Every 30 s" / "Off · Ping only", type still Standard); `excluded devices don't count` (the Axis
  cameras' profile is not listed with the sample rules on).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement**, then adapt round 1's step 5 Profiles tab to the new row fields only as
  far as it needs to compile and show them (06b replaces it).
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): profiles are Standard or Local`.

## Phase end

`npm test` and `npm run build` (each `| tail -n 40`); in the running app step 5 still works (its
screen is rebuilt in 06b) and step 6's plan follows a change of polling. Commit; update the
progress file.
