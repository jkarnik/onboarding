# Network Agent 03a — Discovery data and simulation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the data and simulation behind step 3 "Discover": a profile catalog, a deterministic
9,870-device Acme Retail inventory laid out on the shared site list, flow/syslog senders, a
timed discovery (~1.5 h shown in ~30 s) that snapshots step 2's inputs, and the automatic
profile pipeline for the 3 unrecognized models. Phase 03b builds the screen.

**Architecture:** Generated data (inventory, senders) is pure and memoized, never persisted; the
store keeps only progress (`discovery`, `drafts` slices). `advance()` chains
`advanceDiscovery` and `advanceDrafts` after `advanceInstall`. A view function turns progress
into everything the screen shows, so the screen holds no logic.

**Tech Stack:** React 18, TypeScript, Vitest. No new deps.

**Spec:** `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` — §4 discovery
rules, §5 steps 3 and 5, §9, §10. Shared data: `src/sample/acmeRetail.ts` (sites, subnets, counts).

## Global Constraints

- Totals: 9,870 devices; 3 unrecognized models — RUCKUS ICX 8200-48PF (48 devices, sysObjectID
  `1.3.6.1.4.1.1991.1.3.68.2.3`, PR #482), an LTE backup router (PR #483), a PDU (PR #484); 31
  profiles in use; 37 flow senders, 120 syslog senders; listener `10.20.0.15` (spec §9).
- Step 5 stage copy, exactly: "Pulling an SNMP walk from a RUCKUS ICX 8200-48PF at 10.64.21.14…
  84 OIDs answered"; "Drafting a profile with the SNMP profile creation skill… 41 OIDs picked";
  "Monitoring now with the draft · PR #482 opened to the New Relic profile repo" (spec §5 step 5).
- Discovery shows about 1.5 hours of progress in roughly 30 seconds; no randomness; the same
  actions give the same results (spec §10). A /16 is split across workers (spec §4).
- `10.200.0.0/16` doesn't answer from `nyc-netagent-01`: it is flagged as a separate network
  (spec §5 step 3, §9).
- Discovery uses only complete credentials; it works from a snapshot of step 2 taken at Start
  discovery (rulings from phase 02a).
- Persist progress, never generated data. A changed saved shape gets defaults in its normalizer.
- Same agent rules: no Write/Edit over ~80 lines; ≤200 lines per Read; never Read
  `docs/reference/selector.html`; `tail -n 40` on output. No "kTranslate" in UI copy.

## Decisions (mine, where the spec is silent)

- 31 profiles in use = 28 standard + the 3 drafts. Unrecognized: 48 RUCKUS ICX 8200-48PF
  (both switches at stores 70–93), 30 "Northlink LTE-200" LTE routers (stores 0–29), 40 "Voltrix
  PDU-24" PDUs (the first 40 PDUs in `NJ-SEC-DC02`); 118 devices in all, so 9,752 identified.
- Device mix — store (N devices): router, firewall, LTE router, 2 switches, UPS, PDU, 6 access
  points, 3 printers, N − 16 IP phones. HQ (640): 40 switches, 4 routers, 4 firewalls, 80 access
  points, 12 UPS, 20 PDUs, 30 printers, 450 IP phones. `TX-DAL-DC01` (1,420): 700 switches, 40
  routers, 30 firewalls, 50 UPS, 600 PDUs, split 710/710 over `10.10.0.0/21` and `10.10.8.0/21`.
  `NJ-SEC-DC02` (860): 420 switches, 24 routers, 16 firewalls, 30 UPS, 370 PDUs.
- Store hosts inside the /26: router .1, firewall .2, LTE .5, switches .10 and .14, UPS .20,
  access points .21–.26, printers .27–.29, PDU .30, IP phones on the remaining hosts in
  ascending order. So `10.64.21.14` is a RUCKUS ICX 8200-48PF and `TX-DAL-STR405-SW1` is
  `10.64.0.10`, matching Network management's sample devices.
- Hostnames `STATE-CITY-SITE-TYPEn` with types RTR FW LTE SW UPS AP PRN PDU PH; the two
  factory-named stores use `kiosk1…` and `lab_<type>_NN` (so `kiosk7` and `lab_switch_02` exist).
- Discovery runs 60 ticks (30 s) for the sample's 196,608 IPs, shown as 90 minutes; devices are
  found in inventory order, proportionally. Workers: one per /22 of address space, at most 96.
- Responding to ping: 10,412 (542 more than SNMP-reachable); SNMP-reachable: 9,870.
- Flow senders (37): HQ's 4 routers + 4 firewalls, 12 routers in each data centre, 5 store
  routers (stores 0–4). Syslog senders (120): 118 store firewalls (stores 0–117) + 2 in
  `10.200.0.0/16`, which never match. Senders arrive at once; each matches when its device is found.
- Draft pipeline per model: walk 4 ticks, draft 4 ticks, then "monitoring" with its PR open. The
  LTE model answers 62 OIDs and gets 27 picked; the PDU 38 and 19 (phase 05's synthetic data
  must match). Walk hosts: `10.64.21.14`, the first LTE-200's IP, the first Voltrix PDU's IP.
- An old save past step 2 without a discovery snapshot is moved back to step 2 (cross-slice rule).

## Review Focus

- Start discovery with only an unfinished credential besides a complete one → the snapshot keeps only the complete one (Task 5).
- Leaving and coming back mid-discovery (reload) → progress continues from the saved tick (Task 5).
- "Skip discovery to the end" while drafts are mid-walk → discovery done, drafts keep going (Tasks 5, 6).
- Targets without `10.200.0.0/16` → no separate-network flag; with only `10.64.0.0/16` → only its devices are found (Task 5).
- A save from phase 02 sitting on step 3 with no snapshot → loads on step 2 (Task 1).

---
### Task 1: Store housekeeping carried from phase 02a

**Files:**
- Create: `src/features/network-agent/data/normalizeHelpers.ts`, `data/normalizeInstall.ts`,
  `data/normalizeMonitor.ts` (moved code); keep `data/normalize.ts` as the composer
- Modify: `src/lib/persistedStore.ts` (+ test), `src/app/AppNav.test.tsx`, store tests

**Interfaces:**
- Produces: the same `normalizeNetworkAgent` and exported value lists (re-exported from
  `normalize.ts` so imports don't change), split one slice per file; a cross-slice rule in
  `normalizeNetworkAgent`: when `currentStep` is past `'monitor'` and the saved state has no
  discovery snapshot (Task 5 adds `discovery.snapshot`; until then, treat "no `discovery` key"
  as no snapshot), set `currentStep` to `'monitor'`. `persistedStore` logs
  `console.warn('Saved demo data could not be read, so the demo starts fresh.', error)` when a
  normalizer throws.

- [ ] **Step 1: Write the failing tests**: `an old save past step 2 without a snapshot reopens
  on step 2`; `a throwing normalizer warns once` (spy on `console.warn`); AppNav `lights a link
  on its own path` (NavLink's own match, `/x` → "Top link").
- [ ] **Step 2: Run** `npx vitest run src/lib src/app src/features/network-agent/data 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** (move code without changing behaviour; then the rule and the warn).
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → all pass.
- [ ] **Step 5: Commit** `refactor(network-agent): split saved-state normalizers by slice`.

### Task 2: Profile catalog and the three draft models

**Files:**
- Create: `src/features/network-agent/data/profiles.ts` (+ `profiles.test.ts`)

**Interfaces:**
- Produces: `DeviceCategory = 'switch' | 'router' | 'firewall' | 'access-point' | 'ups' | 'pdu' | 'lte-router' | 'ip-phone' | 'printer'`;
  `ProfileDef { id; name; vendor; model; category; metrics: number; pollingSeconds: 60 }`;
  `STANDARD_PROFILES: readonly ProfileDef[]` — 28, ids and names: `ruckus-icx` "Ruckus ICX
  switches", `cisco-catalyst-9300` "Cisco Catalyst 9300 switches", `arista-7050` "Arista 7050X
  switches", `arista-7280` "Arista 7280R switches", `juniper-qfx` "Juniper QFX switches",
  `juniper-ex-4300` "Juniper EX4300 switches", `aruba-cx-6300` "Aruba CX 6300 switches",
  `cisco-isr-1100` "Cisco ISR 1100 routers", `cisco-isr-4000` "Cisco ISR 4000 routers",
  `juniper-mx` "Juniper MX routers", `cisco-asr-1000` "Cisco ASR 1000 routers",
  `fortinet-fortigate` "Fortinet FortiGate firewalls", `palo-alto-pa` "Palo Alto PA-Series
  firewalls", `juniper-srx` "Juniper SRX firewalls", `cisco-asa` "Cisco ASA firewalls",
  `ruckus-r-series` "Ruckus R-series access points", `aruba-ap-500` "Aruba 500 series access
  points", `apc-smart-ups` "APC Smart-UPS", `eaton-9px` "Eaton 9PX UPS", `vertiv-gxt5` "Vertiv
  Liebert GXT5 UPS", `apc-rack-pdu` "APC rack PDUs", `raritan-px3` "Raritan PX3 PDUs",
  `servertech-pro2` "Server Technology PRO2 PDUs", `cradlepoint-ibr900` "Cradlepoint IBR900
  LTE routers", `poly-vvx` "Poly VVX phones", `cisco-ip-phone-8800` "Cisco IP Phone 8800
  series", `zebra-zt` "Zebra ZT label printers", `hp-laserjet` "HP LaserJet printers" (vendor,
  model and a plausible metric count each; `ruckus-icx` metrics 68, revisited in phase 05).
  `DraftModelDef { id; vendor; model; category; sysObjectId; devices; walkHost; oidsAnswered; oidsPicked; pr; draftName }`;
  `DRAFT_MODELS` — `ruckus-icx-8200-48pf` RUCKUS "ICX 8200-48PF" switch
  `1.3.6.1.4.1.1991.1.3.68.2.3` 48 `10.64.21.14` 84 41 PR 482 "RUCKUS ICX 8200-48PF (draft)";
  `northlink-lte-200` Northlink "LTE-200" lte-router `1.3.6.1.4.1.65001.1.200` 30 (walkHost set by
  Task 3's first LTE-200) 62 27 PR 483 "Northlink LTE-200 (draft)"; `voltrix-pdu-24` Voltrix
  "PDU-24" pdu `1.3.6.1.4.1.65002.2.24` 40 (first Voltrix) 38 19 PR 484 "Voltrix PDU-24 (draft)";
  `PROFILES_IN_USE = 31`.

- [ ] **Step 1: Write the failing tests**: `lists 28 standard profiles with unique ids`; `lists
  the three draft models with their PRs and counts`; `31 profiles are in use`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/data/profiles 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** Leave `walkHost` for the LTE and PDU models as constants Task 3 pins.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): add the profile catalog and draft models`.

### Task 3: Deterministic Acme Retail inventory

**Files:**
- Create: `src/features/network-agent/logic/inventory.ts` (+ `inventory.test.ts`)
- Modify: `data/profiles.ts` (pin the LTE and PDU `walkHost`s)

**Interfaces:**
- Consumes: `ACME_SITES` (`src/sample/acmeRetail.ts`: `id`, `kind`, `state`, `city`, `code`,
  `subnet`, `naDevices`), Task 2.
- Produces: `Device { id: string; hostname: string; ip: string; siteId: string; category: DeviceCategory; vendor: string; model: string; profileId: string | null; draftModelId: string | null }`
  (`id` = `dev-<n>` in inventory order; `profileId` null exactly when `draftModelId` is set);
  `buildInventory(): readonly Device[]` — memoized, 9,870 devices, sites in `ACME_SITES` order,
  each site's devices in the order below; `ipToNumber` from `logic/targets.ts` for range checks.
  - Stores: hosts per Decisions inside the site's /26; types in this order: RTR1 (`cisco-isr-1100`),
    FW1 (`fortinet-fortigate`), LTE1 (`cradlepoint-ibr900`; stores 0–29 → draft
    `northlink-lte-200`), SW1/SW2 (`ruckus-icx`; stores 70–93 → draft `ruckus-icx-8200-48pf`),
    UPS1 (`apc-smart-ups`), AP1–AP6 (`ruckus-r-series`), PRN1 (`zebra-zt`), PRN2–PRN3
    (`hp-laserjet`), PDU1 (`apc-rack-pdu`), PH1… (`poly-vvx`).
  - HQ: sequential hosts from `.1` of `10.10.24.0/22`: 4 RTR (`cisco-isr-4000`), 4 FW
    (`palo-alto-pa`), 40 SW (`cisco-catalyst-9300`), 80 AP (`aruba-ap-500`), 12 UPS
    (`eaton-9px`), 20 PDU (`raritan-px3`), 30 PRN (`hp-laserjet`), 450 PH (`cisco-ip-phone-8800`).
  - `TX-DAL-DC01`: 40 RTR (24 `juniper-mx`, 16 `cisco-asr-1000`), 30 FW (20 `palo-alto-pa`, 10
    `juniper-srx`), 700 SW (400 `arista-7050`, 150 `arista-7280`, 150 `juniper-qfx`), 50 UPS
    (`vertiv-gxt5`), 600 PDU (`servertech-pro2`); the first 710 sequential from `10.10.0.1`, the
    rest from `10.10.8.1`.
  - `NJ-SEC-DC02`: sequential from `10.10.16.1`: 24 RTR (`cisco-asr-1000`), 16 FW (`cisco-asa`),
    420 SW (220 `juniper-ex-4300`, 200 `aruba-cx-6300`), 30 UPS (`vertiv-gxt5`), 370 PDU (first 40
    → draft `voltrix-pdu-24`, the rest `raritan-px3`).
  - Hostnames `${state}-${city}-${code}-${TYPE}${n}` (n per type, no padding); the two
    factory-named stores use `kiosk${i}` (1-based over the store's devices) and
    `lab_<word>_NN` (`router`, `firewall`, `lte`, `switch`, `ups`, `ap`, `printer`, `pdu`,
    `phone`; NN two digits per type).
  - Draft walk hosts pinned: LTE `10.64.0.5`, PDU `10.10.17.235`.

- [ ] **Step 1: Write the failing tests**: `builds 9,870 devices`; `each site has its naDevices
  count and every IP is inside its subnet`; `the collector plan's ranges hold the §9 counts`
  (`10.10.0.0/21` 710, `10.10.8.0/21` 710, `10.10.16.0/21` 860, `10.10.24.0/22` 640,
  `10.64.0.0/22` 868, `10.64.60.0/24` 232); `118 devices have a draft model: 48 + 30 + 40`;
  `10.64.21.14 is a RUCKUS ICX 8200-48PF`; `every standard profile is used`; `hostnames are unique
  and include TX-DAL-STR405-SW1, NY-NYC-HQ01-RTR1, kiosk7 and lab_switch_02`; `is the same array
  on every call`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/inventory 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** with plain loops (no randomness, no Date).
- [ ] **Step 4: Run** the same command → PASS (keep it under ~2 s).
- [ ] **Step 5: Commit** `feat(network-agent): generate the Acme Retail device inventory`.

### Task 4: Flow and syslog senders

**Files:**
- Create: `src/features/network-agent/logic/senders.ts` (+ `senders.test.ts`)

**Interfaces:**
- Consumes: Task 3.
- Produces: `Sender { id; kind: 'flow' | 'syslog'; ip: string; deviceId: string | null }` and
  `buildSenders(): readonly Sender[]` (memoized): 37 flow senders — HQ's 4 routers and 4
  firewalls, the first 12 routers of each data centre, the routers of stores 0–4; 120 syslog
  senders — the firewalls of stores 0–117 plus `10.200.0.21` and `10.200.0.22` (`deviceId`
  null). `deviceId` points at the matching inventory device.

- [ ] **Step 1: Write the failing tests**: `37 flow and 120 syslog senders`; `every sender with a
  device has that device's IP`; `the two 10.200 senders have no device`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/senders 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): add flow and syslog senders`.

### Task 5: The discovery slice, its ticks and its view

**Files:**
- Modify: `src/features/network-agent/types.ts`, `data/networkAgentStore.ts` (`initialState`),
  `data/normalize.ts` (+ a new `data/normalizeDiscovery.ts`), `logic/simulation.ts`
- Create: `src/features/network-agent/logic/discovery.ts` (+ `discovery.test.ts`)

**Interfaces:**
- Consumes: Tasks 1–4; `monitorTargets`, `startDiscoveryProblem` (`logic/monitor.ts`),
  `credentialProblem`, `parseTargets`, `countTargetIps`.
- Produces: `DiscoverySnapshot { targetsText; neverScanText; credentialIds: string[] }`;
  `DiscoveryState { status: 'idle' | 'running' | 'done'; ticks: number; snapshot: DiscoverySnapshot | null }`
  as `NetworkAgentState.discovery` (initial idle/0/null, normalized field by field);
  `discoveryTicksFor(ipCount)` = `round(60 × ipCount / 196608)` clamped to 4–120;
  `startDiscovery(s)` — only when `startDiscoveryProblem(s)` is null: running, ticks 0, snapshot
  of the two texts and the ids of complete credentials; `advanceDiscovery(s)` — running: ticks+1,
  `done` at the total; `skipDiscovery(s)` — running → done at once; `advance()` now
  `advanceDiscovery(advanceInstall(s))` (Task 6 adds drafts).
  `discoveryView(s)` from the snapshot (empty view when idle): `fraction`, `timeLeft` ("About 1 h
  12 min left", "Less than a minute left", "Finished"), `workers` (`min(96, ceil(ipCount / 1024))`),
  `ipCount`, `ipsScanned`, `responding` (found + round(542 × found / 9,870)), `snmpReachable`,
  `identified`, `unrecognized` (devices found so far), `recent` (the last 8 found, newest first:
  `{ hostname, ip, vendorModel, profileName }`, draft devices show "Building a profile
  automatically"), `found` (count), `separateNetworks` (target entries with no inventory device,
  once `fraction ≥ 0.25`: `{ text, message }` with message `<text> didn't answer from
  nyc-netagent-01. It looks like a separate network. Install an agent inside it.`), `summary` at
  done: `Discovery finished: 9,870 devices. 3 new device types got profiles automatically`
  (counts from the snapshot). In scope = inventory devices inside the snapshot's targets minus
  never-scan; found = the first `floor(fraction × inScope)` of them in inventory order.

- [ ] **Step 1: Write the failing tests**: start needs a passing step 2 and snapshots only complete
  credentials; 60 ticks for the sample, then done; skip finishes at once; the sample's view at
  done (9,870 found, 9,752 identified, 118 unrecognized, 10,412 responding, 96 workers, the summary
  line, the `10.200.0.0/16` message); mid-way (30 ticks) counts are half and `timeLeft` is "About
  45 min left"; only `10.64.0.0/16` → 6,950 found and no separate network; a reload mid-way keeps
  the tick; editing step 2 after start doesn't change the view.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** Precompute the in-scope list once per snapshot (memoize by the
  snapshot's texts) so a tick costs O(1).
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → all pass.
- [ ] **Step 5: Commit** `feat(network-agent): simulate discovery over the inventory`.

### Task 6: The automatic profile pipeline for unrecognized models

**Files:**
- Modify: `types.ts`, `data/networkAgentStore.ts`, `data/normalize.ts` (+ `data/normalizeDrafts.ts`), `logic/simulation.ts`
- Create: `src/features/network-agent/logic/drafts.ts` (+ `drafts.test.ts`)

**Interfaces:**
- Consumes: Tasks 2, 5.
- Produces: `DraftStage = 'waiting' | 'walk' | 'draft' | 'monitoring'`;
  `DraftProgress { stage: DraftStage; ticksInStage: number; merged: boolean }`;
  `NetworkAgentState.drafts: Record<DraftModelId, DraftProgress>` (all waiting, normalized);
  `advanceDrafts(s)` — a waiting model starts its walk once discovery has found one of its
  devices; walk → draft after 4 ticks; draft → monitoring after 4 ticks; otherwise the same
  object; `advance()` becomes `advanceDrafts(advanceDiscovery(advanceInstall(s)))`;
  `draftStages(modelId, progress)` → three `{ label; status: 'done' | 'running' | 'pending' }`:
  walk running "Pulling an SNMP walk from a RUCKUS ICX 8200-48PF at 10.64.21.14…", done adds
  " 84 OIDs answered"; draft running "Drafting a profile with the SNMP profile creation skill…",
  done adds " 41 OIDs picked"; monitoring done "Monitoring now with the draft · PR #482 opened to
  the New Relic profile repo" (each model with its own vendor, model, host, counts and PR);
  `newDeviceTypes(s)` → the models found so far, in `DRAFT_MODELS` order.

- [ ] **Step 1: Write the failing tests**: a model waits until one of its devices is found, then
  walks, drafts and monitors on schedule; the exact three Ruckus labels; the LTE model's PR #483
  and the PDU's #484; skipping discovery starts all three walks on the next tick; a reload keeps
  each model's stage.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` → pass.
- [ ] **Step 5: Commit** `feat(network-agent): build draft profiles for unrecognized models`.

**Phase wrap-up (controller):** tests and build; phase 03b (the step 3 screen and its Demo
control) is planned next against this code.
