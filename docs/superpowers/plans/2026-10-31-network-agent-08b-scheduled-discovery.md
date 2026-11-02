# Network Agent 08b — Scheduled discovery: 14 new devices, Add / Ignore, and an unexpected device type Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After go live, a scheduled discovery (set hourly, every 6 hours or daily) finds "14 new
devices in 3 ranges", triggered from the Demo panel. Each can be added (it joins the collector for
its subnet, and the plan re-sizes) or ignored. Two are a device type nobody has seen in this network
before: they're flagged as possibly unexpected and get a profile automatically, the same way as
step 5 (PR #485).

**Architecture:** A fourth draft model, `linkwave-ax3000`, joins `DRAFT_MODELS` with its own small
synthetic OID data file, found only by the scheduled discovery. The 14 devices are fixed data
(`data/scheduled.ts`). A saved slice `NetworkAgentState.scheduled` holds the schedule, whether the
event has happened and each device's decision. Added devices join `foundDevices`, so the Devices
table, Profiles and the collector plan all follow; the draft pipeline sees every device the event
found. Phase 08c builds the screens.

**Tech Stack:** React 18, TypeScript, Vitest, Node (the data script). No new deps.

**Spec:** `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` — §5 step 7
("New-device alerts from scheduled discovery"), §4 rule 7, §5 step 5 (automatic profiles, the
notice), §9 ("Scheduled discovery event: 14 new devices in 3 ranges"), §10 (Demo: trigger a
scheduled discovery). Earlier plans: 03a (discovery), 05a (synthetic data script), 06 (drafts,
`subnetOf` fallback), 07a (the plan).

## Global Constraints

- §5 step 7: "The schedule is set here (hourly, every 6 hours or daily; default every 6 hours, my
  call). An alert reads "Scheduled discovery found 14 new devices in 3 ranges" and opens a review
  list." "**Add** (one click) places each device on the collector for its subnet. Tagging rules
  from Network management apply automatically." "**Ignore** skips it." "Unknown device types are
  highlighted as possibly unexpected. They get profiles automatically, the same way as step 5, with
  the same notice."
- §4 rule 7: "When scheduled discovery finds new devices and the customer adds them, they join the
  collector that polls their subnet. If that collector is over its limit, the orchestrator splits
  or moves ranges, or asks for another machine." §10: "trigger a scheduled discovery that finds new
  devices". §9: "Profiles: 31 in use" (before the event).
- Deterministic data; persist choices only; normalizers repair field by field.
- Same agent rules: no Write/Edit over ~80 lines; ≤200 lines per Read; never Read
  `docs/reference/selector.html` or `public/profile-editor/*` (use the script, grep or node);
  `tail -n 40` on output.

## Decisions (mine, where the spec is silent)

- **The new device type:** `linkwave-ax3000` — vendor "Linkwave", model "AX3000", a consumer-grade
  Wi-Fi router (category `access-point`), sysObjectID `1.3.6.1.4.1.65003.1.3000` (made-up
  enterprise 65003, beside Northlink 65001 and Voltrix 65002), walk host `10.10.40.12`, PR #485,
  draft name "Linkwave AX3000 (draft)", 2 devices. `DraftModelDef` gains `foundBy: 'discovery' |
  'scheduled'` (the three existing models `discovery`), and `PROFILES_IN_USE` counts the standard
  profiles and the `discovery` models: still 31. Its OID data is a small made-up
  `LINKWAVE-AX-MIB` built by `scripts/build-synthetic-oid-data.mjs` like the other two (system,
  radios, SSIDs, clients, WAN; about 40 OIDs, about 15 picks); its counts come from that data.
- **The 14 devices** (`dev-9871` … `dev-9884`, after the inventory's 9,870), in 3 ranges: 9 in
  data center 2's `10.10.16.0/21` at `10.10.19.93`–`.101` (the DC's switch model, hostnames
  continuing its switch numbering); 3 in the HQ's `10.10.24.0/22` (Aruba 500 series access points,
  the next free HQ addresses, hostnames continuing its AP numbering); 2 Linkwave AX3000 in the new
  `10.10.40.0/24` (`10.10.40.12`, `.13`; hostnames `LW-AX3000-7F2C`, `LW-AX3000-9A41`, which break
  the naming pattern; no site).
- **Saved:** `scheduled: { schedule: 'hourly' | 'every-6-hours' | 'daily'; found: boolean;
  decisions: Partial<Record<string, 'added' | 'ignored'>> }`, default every 6 hours, not found.
- **Found vs. monitored.** Until a device is decided it is only in the review list. "Add" puts it in
  `foundDevices` (after discovery's, in data order), monitored with the defaults; "Ignore" leaves it
  out. The draft pipeline (`modelsFound`) counts every device the event found, so the Linkwave draft
  starts walking when the alert appears; its step-5 card shows once a Linkwave device is added.
- **Plan effect** (07a, nothing new): all 14 added → 9,884 devices, still 12 collectors; Collector 3
  = `10.10.16.0/21` (869) + `10.10.40.0/24` (2) = 871, Collector 4 = 875; Collector 3's ranges
  change, so it starts again; the others keep running.
- **The alert:** "Scheduled discovery found 14 new devices in 3 ranges" while any of them is
  undecided; the count and ranges are of the undecided ones ("… found 2 new devices in 1 range").
- **Trigger:** the Demo's "Trigger a scheduled discovery" works once monitoring has started and
  only once (same `s` after).

## Review Focus

- Some added, some ignored, then the rest added later → the alert's count and ranges follow; the
  Devices table, Profiles counts and the plan include exactly the added ones (Tasks 3, 4).
- A discovery restarted after the event → the event's devices aren't lost or doubled; undecided
  ones stay in the list (Task 3).
- The Linkwave devices ignored → their draft still finishes; no step-5 card and no Profiles row,
  since none is found (Tasks 3, 4).
- A narrower original scan that doesn't cover `10.10.0.0/16` → the event finds only the devices
  inside the saved targets (it re-scans what step 2 lists), possibly none (Task 3).
- An old save (three draft models, no `scheduled`) → the fourth model loads waiting and the slice at
  its default (Tasks 1, 2).

---
### Task 1: The Linkwave AX3000 draft model and its data

**Files:**
- Modify: `scripts/build-synthetic-oid-data.mjs` (a `LINKWAVE` dataset beside LTE and PDU, written
  to `public/profile-editor/oid-data/linkwave-ax3000.json`) and its test (it builds into a folder of
  its own and compares with the committed files); `src/features/network-agent/data/profiles.ts`
  (`DraftModelId`, `DraftModelDef.foundBy`, the entry, `PROFILES_IN_USE`) (+ `profiles.test.ts`);
  `data/networkAgentStore.ts` (the initial `drafts` gains the key)
- Create: `public/profile-editor/oid-data/linkwave-ax3000.json` (generated, never hand-edited)

**Interfaces:**
- Produces: `DraftModelId` gains `'linkwave-ax3000'`; its entry as in Decisions, with `oidsAnswered`,
  `oidsPicked` and `metrics` counted from the generated data the way the LTE's are; `foundBy` on all
  four; `PROFILES_IN_USE` still 31.

- [ ] **Step 1: Write the failing tests**: the data script's test covers the new file (same shape as
  the others: sections with `mib`, `group`, `oids`; each OID with `name`, an `oid` under
  `1.3.6.1.4.1.65003`, `suggested_role`, and `auto_selected` on the picks); in `profiles.test.ts`,
  the entry's counts equal those worked out from its file, `PROFILES_IN_USE` is 31, and every
  `discovery` model has inventory devices while the `scheduled` one has none.
- [ ] **Step 2: Run** the data script's test and `npx vitest run src/features/network-agent/data 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement**; run `node scripts/build-synthetic-oid-data.mjs` to write the file.
- [ ] **Step 4: Run** the same commands, then `npm test 2>&1 | tail -n 40` (tests that walk
  `DRAFT_MODELS` or pin three models may need the `foundBy` filter) and `npm run build 2>&1 | tail -n 40`.
- [ ] **Step 5: Commit** `feat(network-agent): a fourth draft model for scheduled discovery`.

### Task 2: The saved scheduled-discovery state

**Files:**
- Modify: `src/features/network-agent/types.ts` (`DiscoverySchedule`, `ScheduledState`,
  `NetworkAgentState.scheduled`), `data/networkAgentStore.ts`, `data/normalize.ts`
- Create: `data/normalizeScheduled.ts`; `data/scheduled.ts` with `SCHEDULED_DEVICE_IDS` (`dev-9871`
  … `dev-9884`; Task 3 adds the devices); `logic/scheduled.ts` with `SCHEDULE_CHOICES: Array<{
  value: DiscoverySchedule; label: string }>` ("Every hour", "Every 6 hours", "Every day") and
  `setSchedule(s, schedule)` (same `s` when unchanged)
- Test: `data/networkAgentStore.test.ts`, `logic/scheduled.test.ts`

- [ ] **Step 1: Write the failing tests**: `a save without scheduled loads at the default` (every 6
  hours, not found, no decisions); `repaired field by field` (an unknown schedule → the default; a
  decision for an id not among the 14, or other than added / ignored, dropped); `no decisions before
  the event` (`found: false` → `decisions: {}`); `setSchedule`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/data src/features/network-agent/logic/scheduled 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command, then `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): save the discovery schedule and the new devices' decisions`.


### Task 3: The 14 devices, the trigger, and what counts as found

**Files:**
- Modify: `src/features/network-agent/data/scheduled.ts` (`SCHEDULED_DEVICES`), `logic/scheduled.ts`
  (+ test), `logic/discovery.ts` (`foundDevices`) (+ test), `logic/drafts.ts` (`modelsFound`) (+ test)

**Interfaces:**
- Consumes: Task 1 (`linkwave-ax3000`), Task 2; `Device` (`logic/inventory.ts`); `buildInventory`
  (to continue a site's hostname numbering); the saved targets (`parseTargets`, `s.discovery.snapshot`).
- Produces: `SCHEDULED_DEVICES: ReadonlyArray<Readonly<Device>>` (Decisions; ids, addresses and
  models exact, hostnames by the stated rule, `siteId` of the DC and HQ sites, `''` for the two
  Linkwave); `eventDevices(s)` (the 14 inside the snapshot's targets once `scheduled.found`, else
  `[]`); `triggerScheduledDiscovery(s)` (Decisions); `foundDevices(s)` = discovery's found, then
  the event devices decided `added`, in data order; `modelsFound(s)` also counts every event device.

- [ ] **Step 1: Write the failing tests**: `the 14` (ids `dev-9871`…`dev-9884`; 9 + 3 + 2 by range;
  no id, address or hostname shared with the inventory; the hostnames of the 12 follow
  `STATE-CITY-SITE-TYPE##`, the Linkwave two don't); `trigger` (before the start → same `s`; after →
  found; again → same `s`); `found devices` (event found, nothing decided → `foundDevices` still
  9,870; two added → 9,872 with those two last; ignored → not there); `the Linkwave draft starts at
  the event` (after the trigger, `advance` ticks move `linkwave-ax3000` to walk, draft, monitoring
  though no Linkwave device is added); `targets` (a snapshot of `10.64.0.0/16` only → no event
  device); `a restarted discovery` (decisions kept; nothing doubled).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command, then `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): a scheduled discovery finds 14 new devices`.

### Task 4: The alert, the review list, Add and Ignore

**Files:**
- Modify: `src/features/network-agent/logic/scheduled.ts` (+ test), `logic/simulation.test.ts` or
  `logic/plan.test.ts` for the plan effect

**Interfaces:**
- Consumes: Tasks 2–3; 07a `unitCidrOf`, `collectorPlan`; 06 `unrecognizedCards`, `noticeText`,
  `draftStages`; `formatCount`, `countOf` if present.
- Produces: `interface PendingDevice { device: Readonly<Device>; range: string; unexpected: boolean }`
  (`range` = `unitCidrOf(ip)`; `unexpected` = its model is a `scheduled` draft model);
  `pendingDevices(s): PendingDevice[]` (undecided event devices, data order); `scheduledAlert(s):
  string | null` (Decisions; "1 new device", "1 range"); `addScheduled(s, ids)`,
  `ignoreScheduled(s, ids)` (only undecided event ids; same `s` when none applies);
  `UNEXPECTED_TEXT = 'New device type: possibly unexpected'`.

- [ ] **Step 1: Write the failing tests**: `the alert` (after the trigger: "Scheduled discovery found
  14 new devices in 3 ranges"; ignore the 2 Linkwave → "… 12 new devices in 2 ranges"; all decided →
  null); `pending rows` (14; ranges `10.10.16.0/21`, `10.10.24.0/22`, `10.10.40.0/24`; only the
  two Linkwave unexpected); `add and ignore` (decided ids leave the list; deciding again changes
  nothing); `adding re-sizes the plan` (all 14 added → 9,884 devices, 12 collectors, Collector 3
  `10.10.16.0/21` + `10.10.40.0/24` 871, Collector 4 875; started before → Collector 3 'starting'
  again, the others stay 'running'); `the Linkwave card` (added → a step-5 card "Linkwave AX3000",
  PR #485, and a Profiles row).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command, then `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` → pass.
- [ ] **Step 5: Commit** `feat(network-agent): review the new devices: add or ignore`.

**Phase wrap-up (controller):** no screen yet (08c); record the numbers in the progress file.
