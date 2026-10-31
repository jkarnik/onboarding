# Network Agent 04a — Step 4 logic: device choices, exclusion rules and flow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The saved state and pure logic behind step 4's Devices and Flow tabs: per-device
monitoring choices (Ignore, Ping only, SNMP, polling override), selection by range, exclusion
rules with previews, the device table's rows, search and filters, the flow senders' interfaces
with keep/drop and the monthly ingest saved, and "Do this later".

**Architecture:** One new saved slice, `NetworkAgentState.review`, normalized in
`data/normalizeReview.ts`, holds only the customer's choices; everything shown is worked out from
it and 03a's found devices (`foundDevices`). Logic lives in `logic/devices.ts`,
`logic/exclusions.ts`, `logic/deviceRows.ts` and `logic/flowSources.ts`; reducers are pure and
return the same object when nothing changes. Phase 04b builds the screens on it.

**Tech Stack:** React 18, TypeScript, Vitest. No new deps.

**Spec:** `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` — §5 step 4
(Devices, Flow), §5 gating ("Do this later"), §8 (the setup copy keeps ignore, Ping/SNMP and polling
choices and exclusion rules), §9, §12 (exclusions stay in the agent onboarding; flow ingest-saved
estimate). Earlier logic: `2026-10-31-network-agent-03a-discovery-logic.md`.

## Global Constraints

- Devices table columns (spec): "name, IP, vendor/model, profile, monitoring (Ping only / SNMP),
  polling interval and status". "Devices can be selected individually or by range (CIDR). Bulk
  actions: Ignore, Monitor with Ping only, Monitor with SNMP, Set polling interval (the
  device-level override)."
- "Exclusion rules can match by range (CIDR), MAC vendor (OUI, e.g. IP phones or printers) or
  hostname pattern (e.g. contains `_Printer`). Each rule previews how many devices it removes."
  "Every rule set here also applies to future discoveries."
- Flow: "A list of flow senders matched to devices, with keep or drop per device and per
  interface. An estimate of monthly ingest saved by dropping the rest at the edge."
- "Step 4 can be left for later ("Do this later")."
- The table works over the devices discovery has found (`foundDevices(s)`, 9,870 in the sample)
  and stays fast at that size: one pass per view, memoized per state object.
- Persist choices only, never generated data. Saved state stays JSON-safe; a new slice gets
  defaults in its normalizer; normalizers repair field by field and never throw for a fixable
  field; value lists are exhaustive over their unions (`Record<Union, true>`, as in
  `data/normalizeHelpers.ts`). No randomness.
- Same agent rules: no Write/Edit over ~80 lines; ≤200 lines per Read; never Read
  `docs/reference/selector.html`; `tail -n 40` on output; no "kTranslate" in UI copy.

## Decisions (mine, where the spec is silent)

- Saved shape: `review: { settings: Record<deviceId, DeviceSetting>; rules: ExclusionRule[];
  nextRuleSeq: number; droppedInterfaces: string[]; deferred: boolean }`. A device's setting is
  `{ mode: 'snmp' | 'ping' | 'ignored'; pollingSeconds: 30 | 60 | 120 | 300 | null }` (null = the
  profile's, 60 s today); a setting equal to the default (`snmp`, null) is never stored, so the save
  stays small.
- Polling choices: 30, 60, 120 and 300 seconds; "Profile default" clears the override.
- Status, first that applies: **Excluded** (a rule matches; the row names the rule), **Ignored**,
  **Building profile** (a draft model whose draft isn't monitoring yet), **Ready**. Monitoring shows
  "SNMP" or "Ping only", and "—" for excluded or ignored devices; polling shows "60 s", or "120 s ·
  device" for an override, and "—" for excluded or ignored devices.
- Exclusion rules: kinds `range` (a CIDR, e.g. `10.64.60.0/24`), `mac-vendor` (one of the OUI
  vendors seen on found devices) and `hostname` (contains, case-insensitive). A rule removes the
  found devices it matches that no earlier rule removes, and that number is its preview, so the
  previews add up to the excluded total. Labels: "Range 10.64.60.0/24", "MAC vendor Polycom",
  "Hostname contains _printer". Problems: "Enter a range like 10.64.60.0/24", "Choose a vendor",
  "Enter part of a hostname", "This rule is already in the list".
- MAC vendor (OUI owner) per device, from its vendor: Poly → "Polycom", HP → "Hewlett Packard",
  Zebra → "Zebra Technologies", Cisco → "Cisco Systems", Juniper → "Juniper Networks", Arista →
  "Arista Networks", Aruba → "Aruba Networks", RUCKUS → "Ruckus Wireless", Fortinet → "Fortinet",
  Palo Alto Networks → "Palo Alto Networks", APC → "American Power Conversion", Eaton → "Eaton",
  Vertiv → "Vertiv", Raritan → "Raritan", Server Technology → "Server Technology", Cradlepoint →
  "Cradlepoint", Northlink → "Northlink Systems", Voltrix → "Voltrix Power".
- Selection by range takes one CIDR or single IP and selects the found devices inside it;
  selection itself is screen state, never saved.
- Search matches name, IP, vendor/model and profile (case-insensitive, contains). Filter "Show":
  All devices, SNMP, Ping only, Ignored, Excluded, Building profile — each with its count. Pages of
  50 rows, in discovery order.
- Flow interfaces: each flow sender's device has six interfaces, in this order and with these
  monthly flow volumes at HQ and data centers (stores carry a fifth of each): WAN uplink 1 (900
  GB), WAN uplink 2 (600 GB), Core LAN (400 GB), Server VLAN (250 GB), Voice VLAN (60 GB), Guest
  Wi-Fi (180 GB). Names follow the vendor: Cisco `GigabitEthernet0/0/<n>`, Juniper `ge-0/0/<n>`,
  Palo Alto Networks `ethernet1/<n>`, others `port<n>` (n from 0 for Cisco and Juniper, from 1
  otherwise). Interface ids are `<deviceId>:<index>` (index 1–6). All are kept until dropped.
- Ingest figures: GB below 1,000 as "820 GB", else TB with one decimal ("1.4 TB"); the saving line
  reads "Dropping these at the edge saves about 1.4 TB of ingest a month"; with nothing dropped,
  "Nothing is dropped yet".
- "Do this later" saves `deferred: true` and moves on like Continue; Continue clears it.

## Review Focus

- Setting a device back to SNMP with no polling override removes its entry, so 9,870 devices'
  choices don't bloat the save (Task 1).
- Selecting by range: `10.64.60.0/24` → 232 devices; `banana` → a problem, not an empty
  selection; a range with no found device → none (Task 1).
- A rule overlapping an earlier one previews only what it adds; removing the earlier rule makes
  the later one's count grow (Task 2).
- A device both ignored and matched by a rule shows Excluded; removing the rule shows Ignored again
  (Task 3).
- A hand-edited save (mode "off", polling 45, a rule of kind "mac" or with a blank value, a dropped
  interface that isn't a string) and a save from before step 4 (no `review`) both load repaired, field
  by field (Tasks 1, 2, 4).

Test seeding (every task): `startSetup`, `connectAgentNow`, `fillSampleMonitor`, `startDiscovery`,
`skipDiscovery` (found order is inventory order for the sample: `dev-1` is `NY-NYC-HQ01-RTR1`,
`10.10.24.1`). Sample facts: `10.64.60.0/24` holds 232 devices, 168 of them Poly phones; 5,030 Poly
devices; 270 HP; 58 hostnames contain `kiosk`; `_printer` (any case) matches 3 lab printers;
`10.10.24.164` is `dev-164` (`NY-NYC-HQ01-PRN4`). Flow senders: 37, all on found devices — 4 HQ
routers and 4 HQ firewalls, 12 + 12 data-center routers, 5 store routers.

---
### Task 1: The review slice, device choices and selection by range

**Files:**
- Modify: `src/features/network-agent/types.ts`, `data/networkAgentStore.ts` (`initialState`),
  `data/normalize.ts` (+ a new `data/normalizeReview.ts`), `data/networkAgentStore.test.ts`
- Create: `src/features/network-agent/logic/devices.ts` (+ `devices.test.ts`)

**Interfaces:**
- Consumes: `foundDevices(s)` (`logic/discovery.ts`); `parseTargets` (`logic/targets.ts`) for the
  range text; the normalizer pattern in `data/normalizeDiscovery.ts` / `normalizeHelpers.ts`.
- Produces: `MonitorMode = 'snmp' | 'ping' | 'ignored'`; `PollingSeconds = 30 | 60 | 120 | 300`;
  `DeviceSetting { mode: MonitorMode; pollingSeconds: PollingSeconds | null }`;
  `ReviewState { settings: Record<string, DeviceSetting>; deferred: boolean }` as
  `NetworkAgentState.review` (Tasks 2 and 4 add fields), initial `{ settings: {}, deferred: false }`.
  In `logic/devices.ts`: `DEFAULT_SETTING`, `POLLING_CHOICES`, `settingOf(s, id)`,
  `setMonitorMode(s, ids: string[], mode)`, `setPolling(s, ids: string[], seconds: PollingSeconds | null)`,
  `setReviewDeferred(s, deferred: boolean)`, `devicesInRange(s, text): string[] | null` (one CIDR
  or IP; null when the text isn't exactly one valid entry), `MAC_VENDORS` and
  `macVendorOf(device): string` (Decisions). `normalizeReview(saved, initial)`: settings keyed by
  `dev-<n>`, each field repaired on its own, entries equal to the default dropped; `deferred` a
  boolean.

- [ ] **Step 1: Write the failing tests**
  - `stores only settings that differ from the default`: Ping only on `dev-1`, `dev-2` → two
    entries; SNMP on `dev-1` → one; `setPolling(['dev-2'], null)` keeps `dev-2` at `{ mode:
    'ping', pollingSeconds: null }`; SNMP on `dev-2` → `settings` is `{}`.
  - `returns the same state when nothing changes`: a mode the ids already have, or no ids → `toBe`.
  - `selects found devices by range`: `10.64.60.0/24` → 232 ids; `10.10.24.164` → `['dev-164']`;
    `banana` and `10.64.0.0/16\n10.10.0.0/16` → null; `10.200.0.0/16` → `[]`; before discovery → `[]`.
  - `names each device's MAC vendor`: a Poly phone → "Polycom"; every device in `buildInventory()`
    has a non-empty MAC vendor.
  - `Do this later is saved and cleared`: true → `deferred`; false → not; unchanged → `toBe`.
  - Store: `a save from before step 4 loads with an empty review`; `repairs a hand-edited review`
    (`{"dev-1":{"mode":"off","pollingSeconds":45},"dev-2":"x","dev-3":{"mode":"ping","pollingSeconds":120},"x":{"mode":"ping"}}`,
    `"deferred":"yes"` → only `dev-3` stays, `deferred` false); `keeps a valid review as it is`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/devices src/features/network-agent/data 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): save per-device monitoring choices`.

### Task 2: Exclusion rules and their previews

**Files:**
- Modify: `types.ts`, `data/networkAgentStore.ts`, `data/normalizeReview.ts`, `data/networkAgentStore.test.ts`
- Create: `src/features/network-agent/logic/exclusions.ts` (+ `exclusions.test.ts`)

**Interfaces:**
- Consumes: Task 1 (`macVendorOf`, the slice); `foundDevices`; `parseTargets`, `ipToNumber`.
- Produces: `ExclusionRuleKind = 'range' | 'mac-vendor' | 'hostname'`; `ExclusionRule { id: string;
  kind: ExclusionRuleKind; value: string }`; `ReviewState` gains `rules: ExclusionRule[]` and
  `nextRuleSeq: number` (initial `[]`, 1). In `logic/exclusions.ts`:
  `exclusionRuleProblem(s, kind, value): string | null` (Decisions' four texts; values are trimmed),
  `addExclusionRule(s, kind, value)` (id `rule-<seq>`; the same state when there's a problem),
  `removeExclusionRule(s, id)`, `ruleLabel(rule)`, `ruleMatches(rule, device)`,
  `excludingRule(s, device): ExclusionRule | null` (the first rule that matches),
  `rulePreviews(s): Array<{ rule: ExclusionRule; removes: number }>`,
  `previewNewRule(s, kind, value): number | null` (null when there's a problem),
  `macVendorChoices(s): Array<{ vendor: string; devices: number }>` (found devices' MAC vendors,
  alphabetical). Matching is precomputed once per state, not per call.
  Normalizer: a rule needs a known kind, a string id and a value with no problem of its shape (a
  valid CIDR or IP for range, non-blank otherwise); duplicate ids and duplicate kind + value pairs
  are dropped; `nextRuleSeq` a positive integer raised past every `rule-<n>`.

- [ ] **Step 1: Write the failing tests**
  - `previews a new rule`: MAC vendor "Polycom" → 5,030; hostname `_Printer` → 3; range
    `10.64.60.0/24` → 232; range `banana` → null, problem "Enter a range like 10.64.60.0/24";
    hostname `  ` → "Enter part of a hostname"; MAC vendor `` → "Choose a vendor".
  - `counts what each rule adds`: range `10.64.60.0/24`, then MAC vendor "Polycom" → removes 232
    and 4,862; remove the range → Polycom removes 5,030.
  - `refuses a rule already in the list`: the same kind and value again (any case, any spaces for
    hostname) → "This rule is already in the list" and the same state.
  - `lists MAC vendors with counts`: alphabetical; "Hewlett Packard" 270, "Polycom" 5,030.
  - `rules apply to devices found later`: a hostname rule `kiosk` added at 30 ticks removes 0;
    after `skipDiscovery` it removes 58.
  - Store: `repairs saved rules` (`kind: 'mac'`, a blank value, range `10.64.0.0/33`, a repeated
    id, `nextRuleSeq: 1` beside `rule-7` → 8).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/exclusions src/features/network-agent/data 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): add exclusion rules with previews`.

### Task 3: The device table's rows, search, filters and pages

**Files:**
- Create: `src/features/network-agent/logic/deviceRows.ts` (+ `deviceRows.test.ts`)
- Modify: `src/features/network-agent/logic/discovery.ts` (export its `profileNameOf` unchanged)

**Interfaces:**
- Consumes: Tasks 1–2 (`settingOf`, `excludingRule`, `ruleLabel`); `foundDevices`;
  `profileNameOf(device, drafts)`; `formatCount`.
- Produces: `DeviceStatus = 'Excluded' | 'Ignored' | 'Building profile' | 'Ready'`;
  `DeviceRow { id; hostname; ip; vendorModel; profileName; monitoring: 'SNMP' | 'Ping only' | '—';
  polling: string; status: DeviceStatus; excludedBy: string | null }` (Decisions' texts);
  `DeviceShow = 'all' | 'snmp' | 'ping' | 'ignored' | 'excluded' | 'building'`;
  `deviceRows(s, search: string, show: DeviceShow): DeviceRow[]` (discovery order; memoized on
  the state object and both arguments); `deviceCounts(s): Record<DeviceShow, number>`;
  `PAGE_SIZE = 50`; `pageOf<T>(rows: T[], page: number): { rows: T[]; page: number; pages: number;
  from: number; to: number }` (page clamped to 1…pages; `from`/`to` 1-based, 0/0 when empty).
  `snmp` and `ping` count devices by their monitoring column; `building` is a subset of `snmp` and
  `ping`; `all` = snmp + ping + ignored + excluded.

- [ ] **Step 1: Write the failing tests**
  - `builds a row per found device`: done → 9,870 rows; the first is `NY-NYC-HQ01-RTR1` ·
    `10.10.24.1` · "Cisco ISR4451-X" with "SNMP", "60 s", "Ready".
  - `shows each choice`: Ping only + 120 s → "Ping only", "120 s · device"; ignored → "—", "—",
    "Ignored"; a range rule → "Excluded" with `excludedBy` "Range 10.64.60.0/24"; ignored and
    excluded → "Excluded", and after removing the rule "Ignored".
  - `marks devices whose profile is still being built`: after the skip (drafts waiting) → 118
    rows "Building profile"; with the Ruckus draft monitoring → 70, and its devices are "Ready"
    with profile "RUCKUS ICX 8200-48PF (draft)".
  - `searches and filters`: search `KIOSK` → 58 rows; `10.64.60.2` → 62; show `ping` after Ping
    only on 3 devices → 3; `deviceCounts` add up as above.
  - `pages the rows`: page 1 → 1–50 of 198 pages; page 999 → page 198, 9,851–9,870; no rows →
    page 1, 0–0.
  - `memoizes per state`: the same state and arguments → the same array (`toBe`); a new state →
    a new array.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/deviceRows 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run src/features/network-agent/logic 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): build the device table's rows`.

### Task 4: Flow senders' interfaces, keep or drop, and the ingest saved

**Files:**
- Modify: `types.ts`, `data/networkAgentStore.ts`, `data/normalizeReview.ts`, `data/networkAgentStore.test.ts`
- Create: `src/features/network-agent/logic/flowSources.ts` (+ `flowSources.test.ts`)

**Interfaces:**
- Consumes: `buildSenders()` (`logic/senders.ts`: flow senders with `deviceId`); `foundDevices`;
  `ACME_SITES` (`src/sample/acmeRetail.ts`) for a device's site kind.
- Produces: `ReviewState` gains `droppedInterfaces: string[]` (initial `[]`). In
  `logic/flowSources.ts`: `FlowInterface { id: string; name: string; role: string; monthlyGb: number }`;
  `FlowDevice { deviceId; hostname; ip; vendorModel; interfaces: FlowInterface[] }`;
  `flowDevices(s): FlowDevice[]` (flow senders whose device has been found, in sender order;
  the interfaces as in Decisions, built once per device); `interfaceKept(s, id): boolean`;
  `deviceFlowState(s, device): 'kept' | 'dropped' | 'partly'`;
  `setInterfaceKept(s, id, keep: boolean)`, `setDeviceKept(s, deviceId, keep: boolean)`;
  `flowIngest(s): { totalGb; droppedGb; keptGb }` over the listed devices; `formatIngest(gb)`;
  `flowSavingLine(s)`. Normalizer: `droppedInterfaces` keeps unique strings shaped
  `dev-<n>:<1–6>`, sorted.

- [ ] **Step 1: Write the failing tests**
  - `lists the flow senders matched to devices`: done → 37 devices; the first,
    `NY-NYC-HQ01-RTR1`, has `GigabitEthernet0/0/0`…`/5` with roles "WAN uplink 1", "WAN uplink 2",
    "Core LAN", "Server VLAN", "Voice VLAN", "Guest Wi-Fi" and 900, 600, 400, 250, 60, 180 GB; a
    store router (`TX-DAL-STR405-RTR1`) carries 180, 120, 80, 50, 12, 36; a data-center Juniper
    router uses `ge-0/0/0`; an HQ Palo Alto firewall `ethernet1/1`; at 0 ticks → none.
  - `adds up the monthly flow`: `totalGb` 78,870 (32 × 2,390 + 5 × 478); `formatIngest(78870)`
    "78.9 TB", `formatIngest(820)` "820 GB".
  - `drops and keeps`: Guest Wi-Fi dropped on every device → `droppedGb` 5,940 and "Dropping these
    at the edge saves about 5.9 TB of ingest a month"; one interface dropped → that device
    `'partly'`; `setDeviceKept(false)` → `'dropped'` with all six in the list; `true` → `'kept'`;
    nothing dropped → "Nothing is dropped yet".
  - `returns the same state when nothing changes`: keeping a kept interface → `toBe`.
  - Store: `repairs dropped interfaces` (`[5, "dev-1:2", "dev-1:2", "dev-1:9", "x"]` → `["dev-1:2"]`).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/flowSources src/features/network-agent/data 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` → pass.
- [ ] **Step 5: Commit** `feat(network-agent): keep or drop flow per device and interface`.

**Phase wrap-up (controller):** tests and build; phase 04b (the step 4 screens and the Devices
page) is planned next against this code.
