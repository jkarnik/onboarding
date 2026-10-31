# Network Agent 03b — Step 3 "Discover" screen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the step 3 screen on 03a's logic: a progress panel (bar, time left, workers, five
running counts, a live list of found devices), a flow and syslog senders panel, a new-device-types
panel whose step-5 stages tick through on their own, the separate-network callout with the install
command, the finished banner that leads to step 4, and the Demo control "Skip discovery to the end".

**Architecture:** `setup/StepDiscover.tsx` lays the step out and composes four presentational
pieces — `DiscoveryProgress`, `SendersPanel`, `NewDeviceTypesPanel`, `SeparateNetworkCallout` —
each reading `useNetworkAgent()` and 03a's view functions, so the screen works nothing out itself.
The runtime's ticks already move discovery and the drafts along app-wide, so leaving the page keeps
progress going.

**Tech Stack:** React 18, TypeScript, react-router-dom 6, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` — §5 step 3, §5
step 5 (the three stages), §5 gating ("Go live becomes available once discovery has finished"),
§10 (Demo controls: "skip discovery to the end"; about 1.5 hours of progress in about 30 seconds).
Logic plan: `2026-10-31-network-agent-03a-discovery-logic.md`.

## Global Constraints

- The progress screen shows "an overall bar and time remaining; workers in use; running counts of
  IPs scanned, responding, reachable over SNMP, identified, and unrecognized; a live list of
  devices as they're found (name, IP, vendor/model, matched profile)".
- "A side panel shows flow and syslog senders arriving and how many have been matched to
  discovered devices."
- "A second panel shows new device types. When a device has no profile match, its model appears
  with "Building a profile automatically" and the step-5 stages tick through on their own."
- When discovery finishes, a banner says the view's `summary` (sample: "Discovery finished: 9,870
  devices. 3 new device types got profiles automatically") and links to step 4. While the drafts
  are still building, the summary says "… 3 new device types are getting profiles automatically"
  (03a fix wave ruling); the screen shows whichever the view gives.
- An unreachable range is called out with the view's message (sample: "10.200.0.0/16 didn't answer
  from nyc-netagent-01. It looks like a separate network. Install an agent inside it.") and "the
  same install command is offered".
- Demo controls gain "Skip discovery to the end" (§10).
- Reuse 03a unchanged: `discoveryView`, `skipDiscovery`, `BUILDING_PROFILE` (`logic/discovery.ts`);
  `newDeviceTypes`, `draftStages` (`logic/drafts.ts`); `formatCount` (`logic/targets.ts`);
  `installCommand`, `JOIN_TOKEN`, `MASKED_JOIN_TOKEN` (`data/sampleData.ts`); `CopyButton`. Every
  number and line on screen comes from them; no component recomputes one.
- Same UI and agent rules: no "kTranslate", no OS names; theme tokens (`--panel`, `--panel-2`,
  `--border`, `--muted`, `--green`, `--amber`, `--blue`, `--radius`) + inline styles; tests beside
  code with `beforeEach(() => localStorage.clear())`; no Write/Edit over ~80 lines; ≤200 lines per
  Read; never Read `docs/reference/selector.html`; `tail -n 40` on output.

## Decisions (mine, where the spec is silent)

- Step 4 is reached through the finished banner only: its primary button "Continue to Review and
  customize" calls `onContinue`. While discovery runs, the step says "Discovery keeps running if you
  leave this page. Come back any time to see where it is." With 03a's rule that a real restart
  from step 2 sends a later saved step back to Discover, "Go live unlocks after discovery" holds
  with no gate of its own (cost if wrong: a Continue here and a go-live gate in phase 07).
- Bar: `role="progressbar"`, `aria-label="Discovery progress"`, `aria-valuenow` =
  `Math.round(fraction × 100)`, `var(--blue)` fill whose width eases (`transition: width 0.4s`);
  the caption under it reads `About 45 min left · 96 workers in use` while running, `Finished` once done.
- Counts: five tiles in this order — "IPs scanned" (`98,304 of 196,608`), "Responding", "Reachable
  over SNMP", "Identified", "Unrecognized" — values through `formatCount`.
- Live list: h3 "Found so far" with a muted `4,935 devices`; a table (`aria-label="Devices found"`)
  with columns Name, IP, Vendor / model, Profile holding the view's `recent` rows (8, newest
  first); a profile equal to `BUILDING_PROFILE` is `var(--amber)`. With no rows: "No devices found
  yet." while running, "No devices answered in these ranges." once done.
- Senders panel: h3 "Flow and syslog senders"; a row each for "Flow" and "Syslog" reading `37
  senders arriving · 8 matched to discovered devices`, or "Off — turned off in step 2" when the
  snapshot's `flow` / `syslog` is false; under them, muted: "A matched sender's flow and syslog land
  on the same device as its SNMP data."
- New device types panel: h3 "New device types"; per model from `newDeviceTypes`, its vendor and
  model in bold ("RUCKUS ICX 8200-48PF"), then "Building a profile automatically" (`var(--amber)`)
  until its third stage is done, then "Monitoring with a draft profile" (`var(--green)`), then its
  three `draftStages` rows with a mark: "✓" `var(--green)` done, "•" `var(--blue)` running, "○"
  `var(--muted)` pending (pending text muted). With none: "None yet. A device model with no profile
  shows up here and gets one automatically."
- Separate-network callout, one per `separateNetworks` entry: a panel with a 3px `var(--amber)` left
  border holding the message, then "Run the same command on a machine inside that network. It joins
  this setup.", the masked command in a `<pre>` and a `CopyButton` with the real one (as step 1).
- Layout: `maxWidth: 1040`; the banner (done) or the running note, then the callouts, then a grid
  `minmax(0, 2fr) minmax(260px, 1fr)` with gap 20 — progress on the left, senders above new device
  types on the right.
- Step 3 with discovery idle (only a hand-edited save; the store sends step 3 without a snapshot
  back to step 2): just "Discovery hasn't started yet." and a ghost button "Back to What to
  monitor" that navigates to `setupPath('monitor')`.
- Demo: "Skip discovery to the end" runs `skipDiscovery`, disabled when that would change nothing.

## Review Focus

- A scan that finds nothing (targets only `10.200.0.0/16`) → banner "Discovery finished: 0
  devices", the callout, "No devices answered in these ranges.", and Continue still works (Tasks 1, 5).
- Flow turned off in step 2 → the senders panel says flow is off; syslog still reads 120 / 118 at
  the end (Task 2).
- A reload at 30 ticks → the step reopens with half the counts and "About 45 min left" (Tasks 1, 5).
- Skip discovery before any draft model is found → the banner at once; all three models listed with
  every stage pending, and on the next tick their walks start together (Task 3).
- Step 3 saved with discovery idle (a hand-edited save) → the back-to-step-2 message; nothing
  crashes (Task 5).

## Files

| File | Responsibility |
|---|---|
| `src/features/network-agent/setup/DiscoveryProgress.tsx` | Bar, caption, five counts, live list |
| `src/features/network-agent/setup/SendersPanel.tsx` | Flow and syslog senders, matched counts |
| `src/features/network-agent/setup/NewDeviceTypesPanel.tsx` | New device types and their stages |
| `src/features/network-agent/setup/SeparateNetworkCallout.tsx` | One unreachable range + install command |
| `src/features/network-agent/setup/StepDiscover.tsx` | Step 3 layout, banner, running note, idle case |
| `src/features/network-agent/setup/SetupPage.tsx` | `STEP_VIEWS.discover = StepDiscover` |
| `src/features/network-agent/NetworkAgentDemoControls.tsx` | "Skip discovery to the end" |

Test seeding (every task): `updateState` with `startSetup`, `connectAgentNow`, `fillSampleMonitor`,
`startDiscovery`, then `advanceDiscovery` N times or `skipDiscovery`; `advance` (`logic/simulation.ts`)
to move the drafts too. Sample values at 30 ticks: 98,304 of 196,608 IPs scanned, 5,206
responding, 4,935 reachable over SNMP, 4,865 identified, 70 unrecognized; newest found
`OR-PDX-STR129-AP4` · `10.64.9.88` · `RUCKUS R650` · `Ruckus R-series access points`. At the end:
196,608 of 196,608, 10,412, 9,870, 9,752, 118; newest `lab_phone_42` · `10.64.60.250` ·
`Poly VVX 450` · `Poly VVX phones`. The first model found is the PDU (tick 16), then the LTE
router (tick 18), then the Ruckus switch (tick 43).

---
### Task 1: The progress panel

**Files:**
- Create: `src/features/network-agent/setup/DiscoveryProgress.tsx`
- Test: `src/features/network-agent/setup/DiscoveryProgress.test.tsx`

**Interfaces:**
- Consumes: `useNetworkAgent`; `discoveryView(s): DiscoveryView` (`fraction`, `timeLeft`,
  `workers`, `ipCount`, `ipsScanned`, `responding`, `snmpReachable`, `identified`,
  `unrecognized`, `recent: FoundDevice[]` of `{ hostname, ip, vendorModel, profileName }`,
  `found`) and `BUILDING_PROFILE` from `logic/discovery.ts`; `formatCount`.
- Produces: `DiscoveryProgress()` — a `var(--panel)` card holding the bar and its caption, the
  five count tiles and the live list, as in Decisions. It reads `state.discovery.status` only to
  choose between the caption's two forms and the two empty-list lines.

- [ ] **Step 1: Write the failing tests**
  - `shows the bar, time left and workers mid-way`: 30 ticks → the progressbar's `aria-valuenow`
    is `"50"`; the text `About 45 min left · 96 workers in use`.
  - `shows the five running counts`: 30 ticks → each label beside its value: "IPs scanned"
    `98,304 of 196,608`, "Responding" `5,206`, "Reachable over SNMP" `4,935`, "Identified"
    `4,865`, "Unrecognized" `70`.
  - `lists the newest devices first`: 30 ticks → 8 body rows in the "Devices found" table; the
    first row's cells `OR-PDX-STR129-AP4`, `10.64.9.88`, `RUCKUS R650`, `Ruckus R-series access
    points`; the h3 "Found so far" with `4,935 devices`.
  - `marks a profile still being built`: 22 `advanceDiscovery` ticks (drafts untouched) → the
    first row is `CA-SFO-STR105-LTE1` · `10.64.3.5` · `Northlink LTE-200` and its profile cell
    reads "Building a profile automatically" with `color: var(--amber)`.
  - `says Finished at the end`: `skipDiscovery` → caption exactly `Finished` (no "workers in
    use"); `aria-valuenow` `"100"`; counts `196,608 of 196,608`, `10,412`, `9,870`, `9,752`,
    `118`; first row `lab_phone_42` · `10.64.60.250` · `Poly VVX 450` · `Poly VVX phones`.
  - `says when nothing is found yet, or nothing answered`: just started → "No devices found
    yet."; targets set to `10.200.0.0/16` (`setTargetsText`) before `startDiscovery`, then
    `skipDiscovery` → "No devices answered in these ranges." and no table.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/setup/DiscoveryProgress 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): show discovery progress on step 3`.

### Task 2: The senders panel

**Files:**
- Create: `src/features/network-agent/setup/SendersPanel.tsx`
- Test: `src/features/network-agent/setup/SendersPanel.test.tsx`

**Interfaces:**
- Consumes: `discoveryView(s).senders` (`{ flow: SenderCount; syslog: SenderCount }`, each
  `{ total, matched }`); `state.discovery.snapshot?.flow` / `.syslog` (booleans saved when
  discovery started); `formatCount`.
- Produces: `SendersPanel()` — a `var(--panel)` card as in Decisions; a row's line is
  `<total> senders arriving · <matched> matched to discovered devices` ("1 sender" when total is 1).

- [ ] **Step 1: Write the failing tests**
  - `counts senders arriving and matched`: 1 tick → Flow `37 senders arriving · 8 matched to
    discovered devices`; Syslog `120 senders arriving · 0 matched to discovered devices`.
  - `matches all but the senders with no device by the end`: `skipDiscovery` → Flow `… 37 matched
    …`; Syslog `120 senders arriving · 118 matched to discovered devices`.
  - `says a listener is off`: `setFlow(s, false)` before `startDiscovery`, then `skipDiscovery` →
    the Flow row reads "Off — turned off in step 2"; Syslog still reads 120 / 118.
  - `keeps the counts from when discovery started`: start, then `setSyslog(s, false)` → Syslog
    still counts (the snapshot decides, not step 2's current answer).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/setup/SendersPanel 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): show flow and syslog senders on step 3`.

### Task 3: The new device types panel

**Files:**
- Create: `src/features/network-agent/setup/NewDeviceTypesPanel.tsx`
- Test: `src/features/network-agent/setup/NewDeviceTypesPanel.test.tsx`

**Interfaces:**
- Consumes: `newDeviceTypes(s): Array<Readonly<DraftModelDef>>` (`id`, `vendor`, `model`; found
  so far, in `DRAFT_MODELS` order) and `draftStages(modelId, progress): DraftStageLine[]`
  (`{ label; status: 'done' | 'running' | 'pending' }`) from `logic/drafts.ts`;
  `state.drafts[id]` (`DraftProgress`).
- Produces: `NewDeviceTypesPanel()` — a `var(--panel)` card as in Decisions; each model is a
  `<section aria-label="<vendor> <model>">` (e.g. "RUCKUS ICX 8200-48PF") so tests and screen
  readers can find it; its sub-line switches when its third line's status is `'done'`.

- [ ] **Step 1: Write the failing tests** (seed a model's stage directly with
  `updateState((s) => ({ ...s, drafts: { ...s.drafts, [id]: { stage, ticksInStage: 0, merged: false } } }))`,
  so the tests don't depend on the drafts schedule, which `drafts.test.ts` owns)
  - `lists nothing before a model is found`: 15 `advanceDiscovery` ticks → "None yet. A device
    model with no profile shows up here and gets one automatically."
  - `lists the models found, in catalog order`: 18 `advanceDiscovery` ticks → two sections,
    "Northlink LTE-200" then "Voltrix PDU-24"; `skipDiscovery` → three, "RUCKUS ICX 8200-48PF"
    first; each reads "Building a profile automatically" with three pending ("○") lines.
  - `shows each line with its mark`: skip, Ruckus at stage `'draft'` → "✓" + "Pulling an SNMP walk
    from a RUCKUS ICX 8200-48PF at 10.64.21.14… 84 OIDs answered", then "•" + "Drafting a profile
    with the SNMP profile creation skill…", then a pending line.
  - `says when a model is monitoring with its draft`: skip, LTE at stage `'monitoring'` → its
    sub-line "Monitoring with a draft profile" (`var(--green)`) and the done line "Monitoring now
    with the draft · PR #483 opened to the New Relic profile repo"; the PDU still says "Building a
    profile automatically".
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/setup/NewDeviceTypesPanel 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): show new device types and their profile stages on step 3`.

### Task 4: The separate-network callout

**Files:**
- Create: `src/features/network-agent/setup/SeparateNetworkCallout.tsx`
- Test: `src/features/network-agent/setup/SeparateNetworkCallout.test.tsx`

**Interfaces:**
- Consumes: `SeparateNetwork` (`{ text, message }`, `logic/discovery.ts`); `installCommand`,
  `JOIN_TOKEN`, `MASKED_JOIN_TOKEN` (`data/sampleData.ts`); `CopyButton`.
- Produces: `SeparateNetworkCallout({ network }: { network: SeparateNetwork })` — a
  `role="note"` panel as in Decisions: the message, the "Run the same command…" line, the masked
  command in a `<pre>` and a `CopyButton` whose text is the command with the real token.

- [ ] **Step 1: Write the failing tests**
  - `says the range looks like a separate network`: the sample entry → the note holds "10.200.0.0/16
    didn't answer from nyc-netagent-01. It looks like a separate network. Install an agent inside
    it." and "Run the same command on a machine inside that network. It joins this setup."
  - `offers the same install command`: the `<pre>` text is `installCommand(MASKED_JOIN_TOKEN)`;
    Copy writes `installCommand(JOIN_TOKEN)` (check it the way `StepInstall.test.tsx` does).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/setup/SeparateNetworkCallout 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): call out a range that looks like a separate network`.

### Task 5: The step 3 view

**Files:**
- Create: `src/features/network-agent/setup/StepDiscover.tsx`
- Modify: `src/features/network-agent/setup/SetupPage.tsx` (`STEP_VIEWS.discover = StepDiscover`;
  update `SetupPage.test.tsx` only where it expects the discover placeholder)
- Test: `src/features/network-agent/setup/StepDiscover.test.tsx`

**Interfaces:**
- Consumes: Tasks 1–4; `StepProps`; `discoveryView(s).summary` and `.separateNetworks`;
  `state.discovery.status`; `setupPath`; `useNavigate`.
- Produces: `StepDiscover({ onContinue }: StepProps)` — h2 "Discover" and the muted line "Finding
  the devices in your ranges and matching each one to a profile."; then, by status: idle → the idle
  case only (Decisions); running → the running note; done → a `role="status"` banner (`var(--panel)`,
  3px `var(--green)` left border) with "✓", the view's `summary` and the primary "Continue to Review
  and customize" (`onContinue`). Then one `SeparateNetworkCallout` per entry, then the grid.

- [ ] **Step 1: Write the failing tests** (render inside `MemoryRouter` + `Routes` at
  `/network-agent/setup/:step` with `SetupPage`, as `SetupPage.test.tsx` does)
  - `runs in the background and says so`: running → the running note; no "Continue to Review and
    customize" button; the bar, the senders panel and the new device types panel are there.
  - `shows the banner and moves on to step 4`: `skipDiscovery` → the banner reads "Discovery
    finished: 9,870 devices. 3 new device types are getting profiles automatically"; with all
    three drafts at stage `'monitoring'` (seeded as in Task 3) it reads "… got profiles
    automatically"; clicking "Continue to Review and customize" shows "Step 4 of 6" and saves
    `currentStep` `'review'`.
  - `calls out a separate network once a quarter is scanned`: 14 ticks → no note; 15 → one.
  - `shows a scan that found nothing`: targets `10.200.0.0/16`, skip → "Discovery finished: 0
    devices", one note, and Continue still moves on.
  - `sends an idle discovery back to step 2`: state with `currentStep: 'discover'` and discovery
    idle (set through `updateState`) → "Discovery hasn't started yet."; "Back to What to monitor"
    shows "Step 2 of 6"; no bar.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/setup 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): build the step 3 Discover screen`.

### Task 6: Demo control "Skip discovery to the end"

**Files:**
- Modify: `src/features/network-agent/NetworkAgentDemoControls.tsx`
- Test: `src/features/network-agent/NetworkAgentDemoControls.test.tsx`

**Interfaces:**
- Consumes: `skipDiscovery` (`logic/discovery.ts`).
- Produces: a third ghost button "Skip discovery to the end", after "Fill in Acme Retail's ranges
  and credentials", that runs `updateState(skipDiscovery)` and is disabled when
  `skipDiscovery(state) === state` (the file's header rule).

- [ ] **Step 1: Write the failing tests**
  - `skip discovery is disabled until discovery runs, and ends it`: before Start discovery →
    disabled; after `startDiscovery` → enabled; click → `getState().discovery.status` is `'done'`
    and the button is disabled again.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/NetworkAgentDemoControls 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` → pass.
- [ ] **Step 5: Commit** `feat(network-agent): add a demo control to skip discovery`.

**Phase wrap-up (controller):** in the app (`/tmp/na-run/driver.mjs`): Start discovery → step 3
ticks for about 30 s (counts, live list, senders); the 10.200.0.0/16 note from a quarter in; the
PDU, LTE router and Ruckus switch appear and tick through their stages; a reload mid-way keeps the
tick; leaving for the Overview and back keeps going; Demo "Skip discovery to the end" → the banner;
"Continue to Review and customize" → step 4. Then tests, build, progress file, commit.
