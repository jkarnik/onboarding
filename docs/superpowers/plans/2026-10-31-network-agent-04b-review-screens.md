# Network Agent 04b — Step 4 screens: Devices and Flow tabs, and the Devices page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build step 4 "Review and customize" on 04a's logic: a tabbed step (Devices, Profiles,
Flow) with Continue and "Do this later"; the Devices tab's searchable, filterable, paged table with
selection by row or range, bulk actions and exclusion rules; the Flow tab's keep/drop per device
and per interface with the monthly ingest saved; and the same Devices and Flow tabs on the
Network Agent's Devices page once discovery is done.

**Architecture:** Presentational pieces under `src/features/network-agent/review/` read
`useNetworkAgent()` and 04a's logic, and write through its reducers with `updateState`; selection,
search, filter, page and the open tab are screen state. A `Tabs` primitive joins
`src/components/ui/`. `setup/StepReview.tsx` composes the tabs for step 4; `review/DevicesPage.tsx`
reuses them at `/network-agent/devices`. Phase 05 fills the Profiles tab.

**Tech Stack:** React 18, TypeScript, react-router-dom 6, Vitest + Testing Library + user-event 14.
No new deps.

**Spec:** `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` — §5 step 4
(intro, Devices, Flow), §5 gating, §11 (the Devices link: "The step-4 Devices and Flow tabs, reused
after setup"). Logic plan: `2026-10-31-network-agent-04a-review-logic.md`.

## Global Constraints

- "The step has three tabs: **Devices**, **Profiles** and **Flow**. Sites and cross-source tagging
  rules aren't here." "Every rule set here also applies to future discoveries." Flow is "shown
  only if flow was turned on".
- Devices: "A searchable, filterable table with columns for name, IP, vendor/model, profile,
  monitoring (Ping only / SNMP), polling interval and status. Devices can be selected individually
  or by range (CIDR). Bulk actions: Ignore, Monitor with Ping only, Monitor with SNMP, Set polling
  interval (the device-level override)." "Exclusion rules can match by range (CIDR), MAC vendor
  (OUI, e.g. IP phones or printers) or hostname pattern (e.g. contains `_Printer`). Each rule
  previews how many devices it removes."
- Flow: "A list of flow senders matched to devices, with keep or drop per device and per
  interface. An estimate of monthly ingest saved by dropping the rest at the edge."
- "Step 4 can be left for later ("Do this later")."
- Reuse 04a unchanged: `logic/devices.ts`, `logic/exclusions.ts`, `logic/deviceRows.ts`,
  `logic/flowSources.ts` (every number, label and line on screen comes from them), plus
  `listeners(s)` (`logic/monitor.ts`) for the flow listener's address.
- Same UI and agent rules: theme tokens + inline styles, a comment above each component, tests
  beside code with `beforeEach(() => localStorage.clear())`; no "kTranslate"; no Write/Edit over
  ~80 lines; ≤200 lines per Read; never Read `docs/reference/selector.html`; `tail -n 40` on output.

## Decisions (mine, where the spec is silent)

- Step 4: h2 "Review and customize", lead "Check what discovery found and choose how each device
  is monitored. Every rule you set here also applies to future discoveries." Tabs "Devices",
  "Profiles", "Flow" (Flow only while `state.monitor.flow` is on — the listener's answer, as in
  step 2). Footer: primary "Continue" (`setReviewDeferred(false)` then `onContinue`) and ghost "Do
  this later" (`setReviewDeferred(true)` then `onContinue`), with the muted note "Nothing here
  blocks go live. You can come back from Devices and Profiles." The open tab is screen state; a
  reload opens Devices.
- Profiles tab until phase 05: a muted panel "Profiles in use and the profile editor open here."
- Devices tab, top to bottom: the "Exclusion rules" card, the toolbar, the bulk bar (only with a
  selection), the table, the pager.
  - Toolbar: `TextField` "Search devices" (placeholder "Name, IP, vendor, model or profile"); `Select`
    "Show" with counts ("All devices (9,870)", "SNMP (9,870)", "Ping only (0)", "Ignored (0)",
    "Excluded (0)", "Building profile (118)"); `TextField` "Select by range" (placeholder
    "10.64.60.0/24") with a ghost "Select" button; a bad range shows "Enter one range like
    10.64.60.0/24 or one IP" under it; a good one adds its devices to the selection and says
    "Selected 232 devices in 10.64.60.0/24".
  - Bulk bar: "312 selected", ghost buttons "Ignore", "Monitor with Ping only", "Monitor with
    SNMP", a `Select` "Polling interval" (Profile default, 30 s, 60 s, 120 s, 300 s) with ghost
    "Set", and ghost "Clear selection". Actions keep the selection.
  - Table (`aria-label="Devices"`): a checkbox column (header: select or clear this page; each row
    `aria-label` "Select <hostname>"), then Name, IP, Vendor / model, Profile, Monitoring, Polling,
    Status. Excluded and ignored rows are muted; an excluded row's status has the rule in `title`
    ("Excluded by Range 10.64.60.0/24"). 13px, fixed layout, one-line cells with `title`.
  - Pager: "Showing 1–50 of 9,870" with ghost "Previous" / "Next"; a new search or filter goes
    back to page 1. With no rows: "No devices match." in place of the table.
- Exclusion rules card: h3 "Exclusion rules", note "Rules also apply to future discoveries."; each
  rule as "<label> · removes N devices" with a ghost "Remove"; the add row: `Select` "Rule type"
  (Range, MAC vendor, Hostname contains), then a `TextField` "Range" / "Hostname contains", or a
  `Select` "MAC vendor" listing `macVendorChoices` ("Polycom (5,030)"); a live line "Removes N
  devices" or the problem; primary-looking ghost "Add rule" disabled while there's a problem.
- Flow tab: the line "Flow from 37 devices arrives at 10.20.0.15 UDP 9995" (the flow listener's
  address); the saving line (`flowSavingLine`), bold, and "Kept: about 72.9 TB a month"; then one
  card per device: a `Checkbox` "Keep flow" (indeterminate when partly), hostname, IP, vendor /
  model, "6 interfaces · 2.4 TB a month", and a ghost "Show interfaces" / "Hide interfaces"; open,
  one row per interface: a `Checkbox` (`aria-label` "Keep flow from <name> on <hostname>"), the
  name, the role and the monthly volume.
- `Checkbox` gains an optional `ariaLabel` prop for checkboxes without a visible label.
- The Devices page (`/network-agent/devices`): h1 "Devices" and the Devices and Flow tabs once
  discovery is done; until then the existing empty state.

## Review Focus

- A selection spanning pages (select by range, then page through) keeps every selected device, and
  the header checkbox shows partly checked on a page with some selected (Tasks 3, 5).
- Search or filter while on page 7 → back to page 1, never an empty page past the end (Task 5).
- An exclusion rule added while devices are selected → the selection stays, the excluded rows show
  Excluded, and bulk actions still apply to them (they show once the rule goes) (Task 5).
- Flow turned off in step 2 → no Flow tab on step 4 or on the Devices page (Tasks 6, 7).
- A device with some interfaces dropped → its "Keep flow" box is partly checked; checking it keeps
  all six (Task 4).

Test seeding (every task): `startSetup`, `connectAgentNow`, `fillSampleMonitor`, `startDiscovery`,
`skipDiscovery` through `updateState`; render with `MemoryRouter` where a page needs routes.
Sample values: 9,870 rows over 198 pages; `10.64.60.0/24` → 232; MAC vendor Polycom → 5,030;
37 flow devices, 78.9 TB a month in all, Guest Wi-Fi everywhere 5.9 TB.

---
### Task 1: Tabs primitive and a labelled Checkbox

**Files:**
- Create: `src/components/ui/Tabs.tsx` (+ `Tabs.test.tsx`)
- Modify: `src/components/ui/Checkbox.tsx` (+ a new `Checkbox.test.tsx`)

**Interfaces:**
- Produces: `Tabs({ label, tabs, active, onChange })` — `tabs: { id: string; label: string }[]`;
  a `role="tablist"` with `aria-label={label}`; one `role="tab"` button per tab (`id` `tab-<id>`,
  `aria-selected`, `aria-controls` `panel-<id>`, `tabIndex` 0 only on the active tab); Left/Right
  arrows move to the previous/next tab (wrapping) and call `onChange`; the active tab has a 2px
  `var(--blue)` bottom border. The caller renders the panel (`role="tabpanel"`, `id`
  `panel-<id>`, `aria-labelledby` `tab-<id>`). `Checkbox` gains `ariaLabel?: string`, set as the
  input's `aria-label`.

- [ ] **Step 1: Write the failing tests**: `marks the active tab and switches on click`;
  `moves with the arrow keys, wrapping`; `labels a checkbox with no visible label`.
- [ ] **Step 2: Run** `npx vitest run src/components/ui 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(ui): add Tabs and a labelled Checkbox`.

### Task 2: The devices table and its pager

**Files:**
- Create: `src/features/network-agent/review/DevicesTable.tsx` (+ `DevicesTable.test.tsx`)

**Interfaces:**
- Consumes: Task 1 (`Checkbox`); `DeviceRow`, `pageOf`, `PAGE_SIZE` (`logic/deviceRows.ts`).
- Produces: `DevicesTable({ rows, page, onPage, selected, onSelect })` — `rows: DeviceRow[]` (all
  matching rows), `page: number`, `onPage(page)`, `selected: ReadonlySet<string>`,
  `onSelect(ids: string[], on: boolean)`; renders the page of `pageOf(rows, page)` as in Decisions
  (table, header checkbox for this page — checked when all on the page are selected, partly when
  some — and the pager), or "No devices match." when `rows` is empty.

- [ ] **Step 1: Write the failing tests** (rows from `deviceRows(getState(), '', 'all')`):
  `shows a page of devices` (50 body rows; the first `NY-NYC-HQ01-RTR1` · `10.10.24.1` · "Cisco
  ISR4451-X" · its profile · "SNMP" · "60 s" · "Ready"; "Showing 1–50 of 9,870"); `pages`
  ("Next" calls `onPage(2)`; "Previous" disabled on page 1, "Next" on the last); `selects a row
  and a page` (a row's box calls `onSelect(['dev-1'], true)`; the header box with none selected
  calls `onSelect(<the 50 ids>, true)`, and shows partly checked with one selected); `mutes
  excluded rows and names the rule` (`title` "Excluded by Range 10.64.60.0/24"); `says when
  nothing matches`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/review/DevicesTable 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): add the step 4 devices table`.

### Task 3: The exclusion rules card

**Files:**
- Create: `src/features/network-agent/review/ExclusionRules.tsx` (+ `ExclusionRules.test.tsx`)

**Interfaces:**
- Consumes: `exclusionRuleProblem`, `addExclusionRule`, `removeExclusionRule`, `ruleLabel`,
  `rulePreviews`, `previewNewRule`, `macVendorChoices` (`logic/exclusions.ts`); `TextField`,
  `Select`, `Button`; `formatCount`.
- Produces: `ExclusionRules()` — the card in Decisions. The add row's kind and value are screen
  state; adding clears the value and keeps the kind.

- [ ] **Step 1: Write the failing tests**: `previews a rule before adding it` (Range `10.64.60.0/24`
  → "Removes 232 devices"; `banana` → "Enter a range like 10.64.60.0/24" and "Add rule"
  disabled); `adds and removes rules` (add the range, then MAC vendor "Polycom" → "Range
  10.64.60.0/24 · removes 232 devices" and "MAC vendor Polycom · removes 4,862 devices"; "Remove"
  on the range → Polycom removes 5,030); `offers the MAC vendors found` (the select lists
  "Polycom (5,030)"); `matches hostnames` (Hostname contains `_Printer` → "Removes 3 devices").
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/review/ExclusionRules 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): add the exclusion rules card`.

### Task 4: The Flow tab

**Files:**
- Create: `src/features/network-agent/review/FlowTab.tsx` (+ `FlowTab.test.tsx`)

**Interfaces:**
- Consumes: `flowDevices`, `deviceFlowState`, `interfaceKept`, `setInterfaceKept`,
  `setDeviceKept`, `flowIngest`, `formatIngest`, `flowSavingLine` (`logic/flowSources.ts`);
  `listeners(s)`; Task 1 (`Checkbox` with `ariaLabel`).
- Produces: `FlowTab()` — as in Decisions; which devices are open is screen state.

- [ ] **Step 1: Write the failing tests**: `lists the flow senders` (37 device cards; the line "Flow
  from 37 devices arrives at 10.20.0.15 UDP 9995"; "Nothing is dropped yet"; the first card
  `NY-NYC-HQ01-RTR1` with "6 interfaces · 2.4 TB a month"); `drops one interface` ("Show
  interfaces" → six rows; unchecking "Keep flow from GigabitEthernet0/0/5 on NY-NYC-HQ01-RTR1" →
  the device box is partly checked and the saving line reads "… saves about 180 GB of ingest a
  month"); `keeps or drops a whole device` (unchecking the device box drops all six; checking it
  keeps them); `keeps the choices after a reload`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/review/FlowTab 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): add the Flow tab`.

### Task 5: The Devices tab

**Files:**
- Create: `src/features/network-agent/review/DevicesTab.tsx` (+ `DevicesTab.test.tsx`)

**Interfaces:**
- Consumes: Tasks 2–3; `deviceRows`, `deviceCounts`, `DeviceShow` (`logic/deviceRows.ts`);
  `devicesInRange`, `setMonitorMode`, `setPolling`, `POLLING_CHOICES` (`logic/devices.ts`);
  `TextField`, `Select`, `Button`; `formatCount`.
- Produces: `DevicesTab()` — the exclusion rules card, the toolbar, the bulk bar and
  `DevicesTable`, as in Decisions. Search, show, page, range text and selection are screen state;
  a new search or show value sets page 1.

- [ ] **Step 1: Write the failing tests**: `searches and filters` (search `kiosk` → "Showing 1–50
  of 58"; Show "Building profile (118)" → 118); `selects by range across pages` ("Select by range"
  `10.64.60.0/24` + "Select" → "Selected 232 devices in 10.64.60.0/24" and "232 selected"; `banana`
  → "Enter one range like 10.64.60.0/24 or one IP"); `applies bulk actions to the selection`
  (select two rows → "Monitor with Ping only" → both rows "Ping only" and Show lists "Ping only
  (2)"; polling "120 s" + "Set" → "120 s · device"; "Ignore" → "Ignored"; "Clear selection" hides
  the bulk bar); `goes back to page 1 on a new search` (Next ×6, then a search → page 1);
  `keeps the selection when a rule excludes selected rows`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/review 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): add the Devices tab`.

### Task 6: Step 4 "Review and customize"

**Files:**
- Create: `src/features/network-agent/setup/StepReview.tsx` (+ `StepReview.test.tsx`)
- Modify: `src/features/network-agent/setup/SetupPage.tsx` (`STEP_VIEWS.review = StepReview`;
  update `SetupPage.test.tsx` only where it expects the review placeholder)

**Interfaces:**
- Consumes: Tasks 1, 4, 5; `StepProps`; `setReviewDeferred` (`logic/devices.ts`).
- Produces: `StepReview({ onContinue }: StepProps)` — h2, lead, `Tabs` (label "Review and
  customize"), the open tab's panel, and the footer, as in Decisions.

- [ ] **Step 1: Write the failing tests** (inside `SetupPage` at `/network-agent/setup/review`):
  `opens on the Devices tab with three tabs`; `hides Flow when flow is off` (`setFlow(s, false)`);
  `shows the Profiles placeholder`; `Continue moves on to step 5` ("Step 5 of 6", `deferred`
  false); `Do this later moves on and remembers it` (`deferred` true); `shows the Flow tab's
  devices`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/setup 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): build step 4, Review and customize`.

### Task 7: The Devices page

**Files:**
- Create: `src/features/network-agent/review/DevicesPage.tsx` (+ `DevicesPage.test.tsx`)
- Modify: `src/features/network-agent/networkAgent.feature.tsx` (the `/network-agent/devices` route)

**Interfaces:**
- Consumes: Tasks 1, 4, 5; `AreaEmptyState`.
- Produces: `DevicesPage()` — before discovery is done, `AreaEmptyState` "Devices" / "Devices
  appear here after discovery."; after, h1 "Devices" and `Tabs` (label "Devices") with Devices and,
  while flow is on, Flow.

- [ ] **Step 1: Write the failing tests**: `shows the empty state before discovery is done`;
  `shows the devices once discovery is done` (9,870 in the Show count); `hides Flow when flow is
  off`; `a choice made here shows in step 4` (Ping only on a device, then step 4 shows it).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` → pass.
- [ ] **Step 5: Commit** `feat(network-agent): reuse the Devices and Flow tabs on the Devices page`.

**Phase wrap-up (controller):** in the app: step 3 → Continue → step 4: search, Show, select by
range, bulk Ping only / polling / Ignore, an exclusion rule with its preview, Flow keep/drop and the
saving line, "Do this later" → step 5; the Devices page after setup shows the same choices.
