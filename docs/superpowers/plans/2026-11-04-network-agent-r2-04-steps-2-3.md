# Network Agent r2 04 — Steps 2 and 3 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Step 2 asks for expected flow and syslog volumes instead of starting listeners, holds the
exclusion rules, and once discovery is done treats an added range as "Discover the new ranges";
the sample grows to 10,214 devices with three rules excluding 344; step 3 loses its senders and
new-device-types panels and its banner counts what was found and links to step 4.

**Architecture:** Logic in `logic/monitor.ts` (volumes), `logic/discovery.ts` (the edit rules once
discovery is done), `logic/inventory.ts` and `data/profiles.ts` (the 344 devices); views in
`setup/StepMonitor.tsx`, a new `setup/FlowSyslogSection.tsx`, `setup/StepDiscover.tsx`. The
exclusion rules card (`review/ExclusionRules.tsx`) is reused in step 2. The extra flow listener's
field stays in the state, always off, until phase 08a removes the listener code (its machinery
runs through files 07–08 rewrite).

**Tech Stack:** React 18, TypeScript, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` — §5 "Flow and
syslog", §6 "On every step" (going back to step 2 after discovery), step 2, step 3, §9 (10,214
devices, three rules, volumes), §10 (Fill), §4 (step 2 and 3 notes).

## Global Constraints

- §6 step 2: "**Exclusion rules**, moved here from the removed Devices tab: by IP range, MAC vendor
  (OUI) or hostname pattern. Before discovery each rule reads "Applies as devices are found";
  afterwards it shows how many devices it excludes. They're edited in step 4 as well (same rules,
  one list)." "Collect flow from your devices?" Yes / No. Yes shows **Expected flow records per
  second**, a whole number above 0." Same for syslog with **Expected syslog messages per second**.
  "A Yes needs its number before Start discovery, with a plain message saying so". "Removed: "Also
  sending Cisco ASA, NBAR or Palo Alto flow?", and the running-listener cards and addresses.
  Instead, one line: "You'll get the address to send to when its machine connects, in step 6.""
- §6: "Going back to step 2 after discovery: an added range or IP is discovered on its own, without
  re-scanning the rest, and the main action reads "Discover the new ranges"; devices in a removed
  range drop out; a changed exclusion rule applies to the devices already found; new credentials
  are tried only on devices that didn't answer. Flow and syslog answers re-size the plan and need
  no discovery."
- §6 step 3: removed "The flow and syslog senders panel" and "The per-stage panel of new device
  types: one line replaces it, e.g. "3 device models have no profile. Profiles are being drafted
  for them; you'll find them in step 5."" "The finish banner counts what was found, e.g. "Discovery
  finished: 10,214 devices found. 3 device models got profiles drafted automatically", and links
  to step 4." "The separate-network callout is unchanged."
- §9: "**Discovery finds 10,214 devices.** Step 2's sample fill adds three exclusion rules that
  exclude 344 of them: hostname contains `printer` (38), MAC vendor Axis Communications (242
  cameras), and IP range `10.10.30.0/24` (64, a lab). That leaves the **9,870** the rest of the
  sample is built on." "**Expected volumes** in the step 2 fill: **12,000 flow records a second**
  and **3,000 syslog messages a second**."
- §4 rows: step 2 credentials, never scan / exclusion rules, volumes; step 3 progress, separate
  network (`SETUP_NOTES.monitorCredentials`, `.monitorExclusions`, `.monitorVolumes`,
  `.discoverProgress`, `.discoverSeparate`).
- Index: the 344 devices are `dev-9885` to `dev-10228`; `dev-1`–`dev-9870` and the scheduled
  `dev-9871`–`dev-9884` keep their meaning.
- The rules in the index's "Rules for every task and subagent brief" (appended to each brief).

## Decisions (mine, where the spec is silent)

- **Volumes.** `MonitorState` gains `flowRate` and `syslogRate`, the text as typed ('' at first).
  `volumeProblem(text)` → null for a whole number above 0 written with digits (commas allowed:
  "12,000"), else "Enter a whole number above 0.". `startDiscoveryProblem` checks them last, after
  the credentials: "Enter the flow records you expect each second." / "Enter the syslog messages you
  expect each second." for a Yes without a good number. `expectedVolumes(s): { flow: number | null;
  syslog: number | null }` is what sizing reads (null when that kind is off): step 2's own before
  go live, the snapshot's once live. The snapshot keeps both as optional `flowRate` / `syslogRate`
  texts, compared like the other answers, so after go live a changed volume is a change to save.
  The fill sets "12,000" and "3,000". `extraFlowListener` is always false: the normalizer and the
  fill force it, and nothing sets it on.
- **The 344 devices** come after the 9,870 in the inventory, ids `dev-9885`… in this order:
  38 HQ printers `printer-hq-01` … `printer-hq-38` at `10.10.27.1`–`.38` (HP LaserJet, site HQ01);
  242 Axis cameras, two per store at hosts .61 and .62 of its /26 (`<STATE>-<CITY>-<CODE>-CAM1` /
  `CAM2`, or the factory-named stores' own style) and two at the HQ at `10.10.27.61`–`.62`
  (`NY-NYC-HQ01-CAM1`/`2`); 64 lab devices at `10.10.30.1`–`.64`, `NY-NYC-LAB-<TYPE><n>`: 16 Cisco
  Catalyst 9300 and 8 Ruckus ICX switches, 8 Juniper MX routers, 8 Palo Alto and 8 FortiGate
  firewalls, 16 Aruba access points (site HQ01). New standard profile `axis-q-series`, "Axis network
  cameras", vendor "Axis", model "Q3536-LVE", category `camera` (new), 48 metrics; `MAC_VENDORS`
  gains Axis → "Axis Communications". The factory-named lab store's printers become `lab_prt_01`…,
  so "printer" matches exactly the 38.
- **Sample rules.** The fill sets the exclusion rules to: hostname `printer`, MAC vendor `Axis
  Communications`, range `10.10.30.0/24`, ids `rule-1` to `rule-3` (the counter moved past them),
  replacing what was there, as the fill replaces step 2's other fields.
- **Rules in step 2.** The same `ExclusionRules` card, under Never scan, titled "Exclusion rules".
  Its count line per rule reads "Applies as devices are found" before discovery is done, and the
  count after ("38 devices"). Notes pinned: `monitorCredentials` on the credentials section,
  `monitorExclusions` on the never-scan box and rules, `monitorVolumes` on the flow and syslog
  section.
- **Editing after discovery.** `liveMonitorAction` and `applyLiveMonitor` work once the first
  discovery is done, live or not. Before go live the footer reads "Discover the new ranges" for
  `discover` and "Continue" otherwise; either applies the edit and opens step 3 (which shows the
  new ranges' scan). After go live it reads "Discover the new ranges" or "Save changes" and, as round 1 does, opens the setup summary with its What to monitor section in focus (ruling, phase 03 Task 3).
  Pressing Start discovery again before the first one is done keeps today's rule (restart on a
  changed scan). A credentials change is a `save`: nothing is re-scanned in the mock.
- **Step 3.** The new-types line counts the draft models found so far: "3 device models have no
  profile. Profiles are being drafted for them; you'll find them in step 5." (one: "1 device model
  has no profile. A profile is being drafted for it; you'll find it in step 5."; none: no line).
  Banner: "Discovery finished: 10,214 devices found. 3 device models got profiles drafted
  automatically" ("… are getting profiles drafted automatically" until their drafts are
  monitoring; no second sentence with none), with a "Continue to Exclude devices" link. Notes:
  `discoverProgress` on the progress panel, `discoverSeparate` on each separate-network callout.

## Review Focus

- Flow Yes with "12,000" typed → accepted; "12.5", "0", "-3" or blank → the plain message, Start
  discovery off (Task 1).
- After discovery, a range removed in step 2 and Continue pressed → its devices leave step 4's
  count and the plan, nothing is re-scanned (Task 5).
- After discovery, a range added and then removed again before pressing anything → the label goes
  back to "Continue" (Task 5).
- Reload in the middle of a scan of new ranges before go live → the scan resumes (Task 5).
- Every sample rule's count: printer 38, Axis 242, range 64; with the rules taken away the plan
  covers 10,214 devices and the profiles list includes Axis network cameras (Task 3).

---

### Task 1: Expected volumes in the monitor logic

**Files:**
- Modify: `src/features/network-agent/types.ts` (`MonitorState.flowRate`, `.syslogRate`;
  `DiscoverySnapshot.flowRate?`, `.syslogRate?`), `data/initialState.ts`,
  `data/normalizeMonitor.ts`, `data/normalizeDiscovery.ts`, `logic/monitor.ts`,
  `logic/discovery.ts` (`snapshotOfStep2`, `sameAnswers`, `savedMonitor` carry the volumes)
- Test: `logic/monitor.test.ts`, `logic/discoveryLive.test.ts`, the store test

**Interfaces:**
- Produces: `setFlowRate(s, text: string)`, `setSyslogRate(s, text: string)`; `volumeProblem(text:
  string): string | null`; `parseVolume(text: string): number | null`; `expectedVolumes(s): { flow:
  number | null; syslog: number | null }`; `startDiscoveryProblem` with the two volume messages.

- [ ] **Step 1: Write the failing tests:** `volumeProblem accepts whole numbers above 0` ("12000",
  "12,000", " 3000 " → null; "", "0", "-3", "12.5", "1e4", "12,00" → "Enter a whole number above
  0."); `a Yes needs its volume before discovery` (flow on with "" → "Enter the flow records you
  expect each second."; syslog likewise; both off → null); `the fill sets 12,000 and 3,000`;
  `expectedVolumes is step 2's before go live and the saved one after` (live, step 2 edited to
  "20,000" unsaved → still 12,000; after `applyLiveMonitor` → 20,000); `a changed volume is a change
  to save once live` (`liveMonitorAction` → `save`); normalizer `keeps the volumes as typed and turns
  the extra flow listener off`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic src/features/network-agent/data 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): step 2 takes expected flow and syslog volumes`.

### Task 2: The flow and syslog section

**Files:**
- Create: `src/features/network-agent/setup/FlowSyslogSection.tsx` (+ test)
- Modify: `setup/StepMonitor.tsx` (uses it in place of `ListenersSection`)
- Delete: `setup/ListenersSection.tsx` and its test

**Interfaces:**
- Consumes: Task 1; phase 02's `Noted`, `SETUP_NOTES.monitorVolumes`.

- [ ] **Step 1: Write the failing tests:** `asks the two questions with no flow-type question` ("Collect
  flow from your devices?", "Collect syslog from your devices?", Yes / No each; no "Cisco ASA");
  `Yes shows the volume field` ("Expected flow records per second" after Yes; typing saves
  `flowRate`); `a bad volume says so under the field`; `says where the address comes from` ("You'll
  get the address to send to when its machine connects, in step 6."); `no listener card or address
  shows` (no "10.20.0.15"); `pins the volumes note`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/setup 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement**, keeping the yes/no look of today's section (the quiet selected style).
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): flow and syslog volumes in step 2`.

### Task 3: The sample's 10,214 devices and its three rules

Model: opus (sample data many tests stand on; counts to keep).

**Files:**
- Modify: `src/features/network-agent/logic/inventory.ts`, `data/profiles.ts` (`camera`,
  `axis-q-series`), `logic/devices.ts` (`MAC_VENDORS`), `logic/monitor.ts` (`fillSampleMonitor`
  sets the rules), `data/sampleData.ts` (`SAMPLE_EXCLUSION_RULES`)
- Test: `logic/inventory.test.ts`, `logic/exclusions.test.ts`, `logic/monitor.test.ts`, and the
  tests whose found counts move from 9,870 to 10,214

**Interfaces:**
- Produces: `buildInventory()` returns 10,214 devices; `SAMPLE_EXCLUSION_RULES: readonly
  ExclusionRule[]`; the fill sets `review.rules` and `review.nextRuleSeq`.

- [ ] **Step 1: Write the failing tests:** `the first discovery finds 10,214 devices` (ids `dev-1` to
  `dev-9870`, then `dev-9885` to `dev-10228`, no id twice, no address twice);
  `the sample rules exclude 344` (filled and discovered: printer 38, Axis 242, range 64 by
  `rulePreviews`; 9,870 left monitored); `nothing but the 38 has printer in its hostname`; `the
  first 9,870 devices are as before` (the hostnames, addresses and profiles of a few fixed ids, and
  the profile counts per id, are unchanged — except `lab_printer_0N` → `lab_prt_0N`); `cameras sit
  at .61 and .62 of their store`; `Axis cameras' MAC vendor is Axis Communications`; `without the
  rules every device found is monitored` (rules removed → 10,214 monitored, and the profile rows
  include "Axis network cameras").
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement**, then run `npm test 2>&1 | tail -n 40` and update only tests that count
  devices found (9,870 → 10,214) or list the rules; a monitored count, plan or collector that
  changes means a sample rule doesn't exclude what it should — fix the data, not the test.
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): discovery finds 10,214 devices, three rules exclude 344`.

### Task 4: The exclusion rules and notes in step 2

**Files:**
- Modify: `src/features/network-agent/review/ExclusionRules.tsx` (its count line before discovery
  is done), `setup/StepMonitor.tsx` (the card under Never scan; the credentials and never-scan
  notes)
- Test: `review/ExclusionRules.test.tsx`, `setup/StepMonitor.test.tsx`

**Interfaces:**
- Consumes: `ExclusionRules`, `rulePreviews`; phase 02's `Noted`, `SETUP_NOTES`.

- [ ] **Step 1: Write the failing tests:** `step 2 lists the exclusion rules` (after the fill, three
  rules, each "Applies as devices are found" before discovery); `after discovery each rule says how
  many it excludes` ("38 devices", "242 devices", "64 devices"); `a rule added in step 2 is in the
  same list step 4 shows` (the rule is in `getState().review.rules`); `step 2 pins the credentials
  and never-scan notes` (asides "Note 1: SNMP credentials" … in page order with the volumes note).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/setup src/features/network-agent/review 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): exclusion rules in step 2`.

### Task 5: Going back to step 2 after discovery

Model: opus (the discovery's edit rules, before and after go live).

**Files:**
- Modify: `src/features/network-agent/logic/discovery.ts` (`liveMonitorAction`,
  `applyLiveMonitor`, `savedMonitor`, `discardLiveMonitor` and the extra scan work once the first
  discovery is done), `setup/StepMonitor.tsx` (footer labels), `setup/StepDiscover.tsx` (shows the
  new ranges' scan before go live as it does after)
- Test: `logic/discoveryLive.test.ts`, `logic/discovery.test.ts`, `setup/StepMonitor.test.tsx`,
  `setup/StepDiscover.test.tsx`

**Interfaces:**
- Consumes: phase 03's `StepFooter` usage in `StepMonitor`.
- Produces: the same functions, now true for a setup whose first discovery is done whatever its
  status. `savedMonitor` and `listenersInForce` read the snapshot once discovery is done (before go
  live too), so outside step 2 the answers in force are the saved ones.

- [ ] **Step 1: Write the failing tests:** `after discovery an added range is discovered on its own`
  (setup not live, discovery done, a range added → action `discover`; applying it keeps the first
  discovery done and scans only the new range for `EXTRA_SCAN_TICKS`); `a removed range's devices
  drop out once applied` (found falls by that range's devices, no scan); `a changed rule needs no
  apply` (excluded count follows at once); `a volume or flow answer is a save, not a discovery`;
  `step 2's footer reads Discover the new ranges, then Continue` (before go live: label after adding a
  range; pressing applies and opens step 3 showing the scan; after removing what was added the label
  is "Continue"); `after go live the labels are Discover the new ranges and Save changes, and saving
  opens the setup summary`; `before the first discovery is done, Start discovery still restarts it on a changed
  scan`; `a scan of new ranges before go live carries on after a reload` (save mid-scan, reload the
  store → the same ranges and ticks, and the tick moves it on).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** Replace "monitoring has started" by "the first discovery is done" in
  these rules, and keep every comment that names the condition accurate.
  Keep phase 03's live footer (`LiveFooter` in StepMonitor.tsx, `holdFocus`); find the main
  button for Discard's focus hand-off by a `data-` attribute StepFooter puts on its Continue, not
  by position (from phase 03 Task 3's review). Add volume items to `snapshotEdits` /
  `liveSaveLine` ("Expected flow: 12,000 → 15,000 records a second") so a volume-only save has its
  line (ruling, Task 1).
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): step 2 edits after discovery scan only what is new`.

### Task 6: Step 3's trims, banner and notes

**Files:**
- Modify: `src/features/network-agent/setup/StepDiscover.tsx`, `logic/discovery.ts`
  (`summaryLine`, drop `senders` from `DiscoveryView`), `logic/drafts.ts` or `discovery.ts` (the
  new-types line)
- Delete: `setup/SendersPanel.tsx`, `setup/NewDeviceTypesPanel.tsx` and their tests (and
  `logic/senders.ts`'s use here only if nothing else needs it — the Flow tab does, so keep it)
- Test: `setup/StepDiscover.test.tsx`, `logic/discovery.test.ts`

**Interfaces:**
- Produces: `newTypesLine(s): string | null`; `DiscoveryView` without `senders`.

- [ ] **Step 1: Write the failing tests:** `no senders panel and no per-stage panel` (no "Flow
  senders", no stage lines); `one line says how many models get drafted` (while running, after the
  three are found: the three-model line); `the banner counts what was found` ("Discovery finished:
  10,214 devices found. 3 device models are getting profiles drafted automatically", then "… got
  profiles drafted automatically" once the drafts are monitoring); `the banner links to step 4`
  ("Continue to Exclude devices"); `pins the progress and separate-network notes`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/setup src/features/network-agent/logic 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS, then `npm run build 2>&1 | tail -n 40`.
- [ ] **Step 5: Commit** `feat(network-agent): step 3 counts what it found and points to step 4`.

## Phase end

`npm test` and `npm run build` (each `| tail -n 40`). In the running app: step 2 with Demo "Fill
in" → three rules ("Applies as devices are found"), 12,000 and 3,000, no listener cards → Start
discovery → Demo skip → banner "10,214 devices found …" → Back to step 2 → rules show counts → add
`10.11.0.0/16` → "Discover the new ranges" → step 3 scans it → Continue to step 4; notes on/off.
Commit; update the progress file.
