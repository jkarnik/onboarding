# Revision 2 additions, phase 14: Step 3 by model, and drafted profiles — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Step 3 says how discovery is split among containers, lists the devices found by model with
the models that have no profile marked, and opens a screen for each drafted profile with its pull
request, which step 5 and the Profiles page open too (revision 2's changes of 2026-12-04).

**Architecture:** Pure logic in three new files (`logic/discoverySplit.ts`, `logic/modelRows.ts`,
`logic/draftedProfile.ts`) and fixed walk facts in `data/profiles.ts`; screens `setup/ModelsFound.tsx`
(new), `setup/DiscoveryProgress.tsx`, `setup/StepDiscover.tsx`, `review/DraftedProfilePage.tsx` (new)
and `review/ProfilesTable.tsx`; one route; notes in `notes/setupNotes.ts`. No state field changes.

**Tech Stack:** React 18, TypeScript, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` ("revision 2"): the
"Updated 2026-12-09" note; §4's rows Step 3 Progress, Devices by model, Separate network, Drafted
profile screen and Step 5 Drafted profiles; §5 rule 1 and Profiles; §6 step 3 (with "The drafted
profile screen") and step 5's draft rows; §9 Profiles; §10 Merge a draft profile's PR; §11; §12 item
11. Wireframes `docs/network-agent-onboarding/wireframes/3-discover-by-model.svg`, `3-1-drafted-profile.svg`.
**Index:** `2026-11-13-network-agent-r2-gaps-00-index.md`. Paths are under `src/features/network-agent/`.

**Branch and lane:** worktree `p14` (`~/.superpowers/scratch/onboarding/network-agent-r2-gaps/worktrees/p14`),
branch `network-agent-r2-gaps-p14`, branched from `network-agent-deployment` once revision 2's 06b
Task 4 (the Flow page, the nav of Overview, Profiles and Flow, `backPathFrom` without `tab`) has
landed there. It merges `network-agent-deployment` in once revision 2's lanes (08a, 08b T2, 08c, 09)
have landed, and lands after phase 13 and before the additions' 01. The drift check runs before Task 1.
**Progress:** `2026-11-13-network-agent-r2-gaps.progress.md`; the lane's ledger is
`p14/.superpowers/sdd/2026-11-13-network-agent-r2-gaps-14-step-3-by-model/progress.md`.
**Scratch folder:** `~/.superpowers/scratch/onboarding/network-agent-r2-gaps/`.

## Values

| What | Value |
|---|---|
| Split line, running (Acme, `-01` connected) | "Discovering 3 ranges · split across 4 containers to finish faster" |
| Split line, other cases | "Discovering 1 range · split across 2 containers to finish faster" (`10.10.0.0/21`); "Discovering 1 range and 1 IP" (one container: no split part); once done "Discovered 3 ranges" |
| Ranges words | the snapshot's target lines as `rangesLine` counts them: CIDRs and start–end ranges as "range", single addresses as "IP", joined by " and " |
| Containers | `DISCOVERY_CONTAINERS_PER_MACHINE = 4` per connected machine that hasn't failed, at most one per `ADDRESSES_PER_CONTAINER = 1024` addresses scanned; the split part shows from 2 |
| Progress caption | the time left alone ("About 1 h 12 min left", "Finished"); "N workers in use" goes |
| Fifth count tile | "No profile yet" · "3 models" (`countOf(n, 'model')`), in place of "Unrecognized" |
| List heading, count | "Found so far" / "Found", then "10,214 devices"; empty: "No devices found yet." / "No devices answered in these ranges." |
| Table | `aria-label` "Devices found, by model"; columns Model 36% · Profile 46% · Devices 18%; cells wrap, Devices doesn't |
| Mark | `NO_PROFILE_MARK` = "No profile · drafting one from an SNMP walk" (amber), until the model's pull request merges |
| Profile cell | "Poly VVX phones · Standard"; customized "Ruckus ICX switches (Acme) · Local"; merged draft "Northlink LTE-200 · Standard", changed at merge "RUCKUS ICX 8200-48PF · Local" |
| Device count | `countOf(n, 'device')`: "5,030 devices" |
| Acme's rows | 32, adding up to 10,214: RUCKUS ICX 8200-48PF (48), Northlink LTE-200 (30), Voltrix PDU-24 (40), then Poly VVX 450 (5,030), RUCKUS R650 (720), … most first, a tie by name |
| Expanded row | `aria-label` "Devices of <model>"; the first 3 by IP then hostname; button "+ 45 more" shows 10 more a press; RUCKUS ICX 8200-48PF: 10.64.18.138 TX-AUS-STR165-SW1, 10.64.18.142 TX-AUS-STR165-SW2, 10.64.18.202 CA-LAX-STR166-SW1 |
| Draft row's button | "View drafted profile" (in the expanded part); back address `/network-agent/setup/discover?model=<draft id>`, which opens that row |
| Line under the list | 3 (or 2): "3 models have no profile. For each, a profile is drafted from an SNMP walk and used at once, and a pull request to the public profile library is raised automatically." 1: "1 model has no profile. A profile is drafted for it from an SNMP walk and used at once, and a pull request to the public profile library is raised automatically." 0: none |
| Finish banner | unchanged: "Discovery finished: 10,214 devices found. 3 device models got profiles drafted automatically" with "Continue to Exclude devices" |
| Drafted profile address | `/network-agent/profiles/<draft id>/draft?back=<address>` (`draftedProfilePath`); no nav link of its own, so Profiles stays lit |
| Title, Back | h1 "Drafted profile: RUCKUS ICX 8200-48PF"; "← Back to Discover" (step 3), "Back to Review and customize" (step 5), "Back to profiles" (Profiles, or no `back`); the editor opened from it: "Back to drafted profile" |
| First panel | h2 "Drafted automatically"; "From an SNMP walk of FL-TPA-STR173-SW2 (10.64.21.14)"; then "Pulling the walk…" (walk), "Drafting the profile from the walk…" (draft), or "Found in the walk: 9 MIBs · 110 metrics · 31 tags" with a table `aria-label` "Metrics from the walk" (Metric, MIB; 3 rows) and "+ 107 more" |
| Walk facts (`DRAFT_MODELS`) | RUCKUS ICX 8200-48PF: 9 MIBs, 31 tags, snAgGblCpuUtil1MinAvg, snChasActualTemperature, snAgentBrd2ModuleStatus (FOUNDRY-SN-AGENT-MIB); Northlink LTE-200: 3, 17, nlSysCpuLoad, nlSysMemoryUsed, nlSysTemperature (NORTHLINK-LTE-MIB); Voltrix PDU-24: 3, 16, vtInputVoltage, vtInputCurrent, vtInputActivePower (VOLTRIX-PDU-MIB); Linkwave AX3000: 3, 13, lwSysCpuLoad, lwSysMemoryUsed, lwSysTemperature (LINKWAVE-AX-MIB). Metrics are `metrics` (110, 35, 28, 27) |
| Walked devices | FL-TPA-STR173-SW2 (10.64.21.14), TX-DAL-STR405-LTE1 (10.64.0.5), NJ-SEC-DC02-PDU1 (10.10.17.235), LW-AX3000-7F2C (10.10.40.12): the device at `walkHost` in the inventory or `SCHEDULED_DEVICES` |
| In use line | "In use now · Local · 48 devices polled with it" (the type and devices of the profile's row in `profileRows`); none: "Not in use now · Local · no devices polled with it"; hidden until the draft is in use |
| Second panel | h2 "Pull request to the public profile library"; "Raised automatically · public profile library · #482 · In review" (or "· Merged"); before it's raised: "A pull request is raised automatically once the draft is in use." |
| Stages | `<ol aria-label="Pull request stages">`: Drafted, In use, Pull request raised, Merged, each "✓" or "○" (`aria-hidden`) and a hidden ", done" or ", not yet"; the first three tick when the draft is in use, Merged when it merges |
| Outcome | "When it merges, this profile becomes Standard. If you edit it, it stays Local and keeps working either way."; merged unchanged: "Merged: this profile is Standard now, and its local copy was removed."; changed: "Merged: you had edited this profile, so it stays Local and keeps working."; merged unchanged, then customized: "Merged: this profile turned Standard, then you customized it, so it is Local again." (ruled at the phase end) |
| Buttons | "Edit in profile builder" (the editor, back to this screen) and "View pull request", both once the draft is in use; Edit shows in every setup until phase 10 |
| Pull request dialog | title "Pull request #482"; "Public profile library · In review" (or "· Merged"); "Adds the profile drafted for RUCKUS ICX 8200-48PF from an SNMP walk."; "It holds only the profile, never the walk data or anything that identifies you."; "Close" |
| Other texts | no draft: "There's no drafted profile at this address."; after the editor saves: "Saved to your account" |
| Profiles table | "View drafted profile" on every row (not greyed) whose id is a draft model's, at any stage, merged ones included |
| Notes | new `discoverModels` ("Devices by model") and `discoverDraftedProfile` ("Drafted profile"); `discoverProgress` rewritten; `discoverSeparate`'s open question follows §12 item 4 |

## Decisions (mine)

1. **Containers: 4 per connected machine, at most one per 1,024 addresses.** Acme gets 4 on step 1's
   machine; it grows with machines as §5 rule 1 has it, a /24 claims no split, and no state is
   needed. A machine joining mid-scan adds its 4 (the time left stays: how much the split speeds
   things up is §12 item 11's question). Once done the line drops the count, which step 6's joins
   would make wrong.
2. **The by-model list replaces the newest-first list and the drafts line** (`newTypesLine`); the
   fifth tile becomes the wireframe's "No profile yet"; "containers" is the split's one word.
3. **Rows:** models with no profile first, in pull request order, so a presenter finds them; then
   the most devices first. Rows may move while the scan fills them in; expansion is keyed by model.
4. **The mark stays verbatim until the pull request merges**, as the wireframe keeps it while the
   draft is in use (no profile in the public library); then the row shows its profile and type.
5. **"A few at a time"** is 3 devices, then 10 more a press.
6. **View drafted profile** is in the expanded part (the wireframe), from the model's first device
   found, and stays after the merge, when the screen says which happened; Profiles offers it alike.
7. **The screen is a page beside the editor**, its `back` read by `backPathFrom` and named by
   `backLabelFor`; one Back at the top, as the editor has it, not the wireframe's bottom button.
8. **Walk facts are fixed data in `DRAFT_MODELS`, tested against the editor's data files** as the
   metric counts are; the screen can't read the files without a fetch.
9. **View pull request opens a dialog**: there's no real pull request, and a made-up address could
   be someone's.
10. **Edit in profile builder only once the draft is in use**, as step 5's Edit; in every setup until
    phase 10.
11. **The separate-network note's open question follows §12 item 4** (2026-12-09). Merge a draft
    profile's PR is unchanged: it merges #482 first, which the click path opens.
12. **What the old list and line needed goes** (Task 11); `profileNameOf`'s tests move onto it.

## Review Focus

1. Acme's split line is the index's; two machines say 8; a /24 no split; done "Discovered 3 ranges".
2. Acme's 32 rows add up to the devices found; the drafts come first with the mark, until merged.
3. The drafted profile screen at each stage, live with the ticks and the Demo; Back returns to the
   opener by name, and the editor opened from it returns to it.
4. No customer-facing Kentik or `kentik/snmp-profiles`; pull request numbers from `DRAFT_MODELS`.
5. Step 3, the screen and the Profiles table fit with notes on at 1280 and 1366 px.
6. Nothing reads what Task 11 removes; tests of behaviour that stays are kept.

---

### Task 1: The walk facts each draft shows (parallel with Tasks 2–4)

**Files:** Modify `data/profiles.ts` (`DraftModelDef`, `DRAFT_MODELS`) · Test `logic/profiles.test.ts` (beside "draft metric counts match their data")

**Interfaces:**
- Produces: `DraftModelDef.walkMibs: number`, `walkTags: number`, `walkMetrics: ReadonlyArray<{ name:
  string; mib: string }>` (the first three metrics in the order the data lists them), with the
  Values table's figures; each with a doc comment in the interface's style.

- [ ] **Step 1: Write the failing tests** — a helper `walkFactsOf(data: OidData)` in the test counts by
  the editor's start rule (`startSelectionOf`): device OIDs with `auto_selected` (the first row of each
  `oid` only) and every OID of a base profile that one OID applies (`origin` `extends`). A counted OID
  whose suggested role is `metric` (or none) is a metric, `metric_tag` a tag; the MIBs are the
  distinct section `mib`s holding one; the first three metrics are in data order, with their `mib`.

```ts
test.each(DRAFT_MODELS.map((m) => [m.id, m] as const))('%s: its walk facts are its data file\'s', (_, model) => {
  const f = walkFactsOf(dataOf(discovered(), model.id))
  expect([model.walkMibs, model.metrics, model.walkTags, model.walkMetrics]).toEqual([f.mibs, f.metrics, f.tags, f.first])
})
test('the walk facts are the ones the screen was designed with', () => {
  expect(DRAFT_MODELS.map((m) => [m.walkMibs, m.walkTags, m.walkMetrics[0].name])).toEqual([
    [9, 31, 'snAgGblCpuUtil1MinAvg'], [3, 17, 'nlSysCpuLoad'], [3, 16, 'vtInputVoltage'], [3, 13, 'lwSysCpuLoad']])
})
```

- [ ] **Step 2: Run them** — `npx vitest run --minWorkers=1 --maxWorkers=2 src/features/network-agent/logic/profiles.test.ts 2>&1 | tail -n 40` — FAIL (no such fields; a type error is the failure).
- [ ] **Step 3: Implement** the three fields and their values (Values table) in each of the four models.
- [ ] **Step 4: Run them, then `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): what each draft's SNMP walk found" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

### Task 2: How discovery is split (parallel with Tasks 1, 3, 4)

**Files:** Create `logic/discoverySplit.ts` · Test `logic/discoverySplit.test.ts` (create)

**Interfaces:**
- Consumes: `discoveryView(s).ipCount` (`logic/discovery.ts`), `parseTargets` and `countOf`
  (`logic/targets.ts`), `isMachineFailed` (`logic/machines.ts`; follow it if 08a moved it).
- Produces: `DISCOVERY_CONTAINERS_PER_MACHINE = 4`; `ADDRESSES_PER_CONTAINER = 1024`;
  `discoveryContainers(s): number` (0 before discovery starts, else `min(4 × connected machines that
  haven't failed, ceil(ipCount / 1024))`); `discoverySplitLine(s): string | null` (null before
  discovery starts; the Values table's texts; the ranges words count the snapshot's target lines as
  `rangesLine` in `logic/setupSummary.ts` does, written again here with a comment saying so).

- [ ] **Step 1: Write the failing tests**

```ts
const started = () => startDiscovery(sampleReady())
const scanning = (targets: string) => startDiscovery(setTargetsText(sampleReady(), targets))
test("Acme's discovery: 4 containers on step 1's machine, 4 more a machine, none for a failed one", () => {
  expect([discoveryContainers(started()), discoverySplitLine(started())]).toEqual([4, 'Discovering 3 ranges · split across 4 containers to finish faster'])
  const two = withMachines(started(), 1)
  expect([discoveryContainers(two), discoveryContainers({ ...two, recovery: { ...two.recovery, failed: [two.machines[1].name] } })]).toEqual([8, 4])
})
test('a small scan, a finished one whatever joins later, and none started', () => {
  expect(discoverySplitLine(scanning('10.10.0.0/21'))).toBe('Discovering 1 range · split across 2 containers to finish faster')
  expect(discoverySplitLine(scanning('10.10.24.0/24\n10.10.30.7'))).toBe('Discovering 1 range and 1 IP')
  expect(discoverySplitLine(withMachines(skipDiscovery(started()), 5))).toBe('Discovered 3 ranges')
  expect([discoveryContainers(sampleReady()), discoverySplitLine(sampleReady())]).toEqual([0, null])
})
```

- [ ] **Step 2: Run them** (the command above, with this file) — FAIL. **Step 3: Implement.**
- [ ] **Step 4: Run them, then `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): discovery split among containers" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

### Task 3: The devices found, by model (parallel with Tasks 1, 2, 4)

**Files:** Create `logic/modelRows.ts` · Test `logic/modelRows.test.ts` (create)

**Interfaces:**
- Consumes: `foundDevices`, `isMerged`, `standardNameOf` (`logic/discovery.ts`); `draftTurnedStandard`,
  `LOCAL_SUFFIX` (`logic/profileEditor.ts`); `STANDARD_PROFILES`, `DRAFT_MODELS`; `oncePerState`.
- Produces: `NO_PROFILE_MARK`; `interface ModelRow { name: string; draft: DraftModelId | null;
  noProfile: boolean; profile: string; devices: ReadonlyArray<Readonly<Device>> }` (`name` is
  `` `${vendor} ${model}` ``, unique; `devices` in the order found); `modelRows = oncePerState(…)`
  (rows from `foundDevices`, ordered as Decision 3 says); `noProfileModels(s): number` (rows with
  `noProfile`); `noProfileLine(s): string | null` (the Values texts).
- The Profile cell: a standard profile's name and " · Standard", or with `LOCAL_SUFFIX` and " · Local"
  once customized; a draft model: the mark until its pull request merges, then `standardNameOf` and
  " · Standard" if `draftTurnedStandard` (suffix and " · Local" if customized since), else " · Local".

- [ ] **Step 1: Write the failing tests** — these, and in words: no rows before discovery starts and
  fewer than 32 after one tick; "RUCKUS ICX 7150-48P" reads "Ruckus ICX switches (Acme) · Local" once
  `ruckus-icx` is customized; the done sample's line is the Values' text for 3, and null before.

```ts
const done = () => skipDiscovery(startDiscovery(sampleReady()))
const rowOf = (s: NetworkAgentState, draft: string) => modelRows(s).find((r) => r.draft === draft)!
test('32 models: the 3 with no profile first in pull request order, then the most devices first', () => {
  const rows = modelRows(done())
  expect(rows.slice(0, 5).map((r) => [r.name, r.profile, r.devices.length])).toEqual([
    ['RUCKUS ICX 8200-48PF', NO_PROFILE_MARK, 48], ['Northlink LTE-200', NO_PROFILE_MARK, 30],
    ['Voltrix PDU-24', NO_PROFILE_MARK, 40], ['Poly VVX 450', 'Poly VVX phones · Standard', 5030],
    ['RUCKUS R650', 'Ruckus R-series access points · Standard', 720]])
  expect([rows.length, rows.reduce((n, r) => n + r.devices.length, 0), noProfileModels(done())]).toEqual([32, 10214, 3])
  expect(rowOf(done(), 'ruckus-icx-8200-48pf').devices.slice(0, 3).map((d) => `${d.ip} ${d.hostname}`)).toEqual([
    '10.64.18.138 TX-AUS-STR165-SW1', '10.64.18.142 TX-AUS-STR165-SW2', '10.64.18.202 CA-LAX-STR166-SW1'])
  expect(NO_PROFILE_MARK).toBe('No profile · drafting one from an SNMP walk')
})
test('a merged draft shows its profile: Standard unchanged, Local when changed first', () => {
  let s = saveCustomizedProfile(discovered(), 'ruckus-icx-8200-48pf', customizedOf(112, 2))
  s = mergeDraftPr(mergeDraftPr(s, 'ruckus-icx-8200-48pf'), 'northlink-lte-200')
  expect([rowOf(s, 'ruckus-icx-8200-48pf').profile, rowOf(s, 'northlink-lte-200').profile, modelRows(s)[0].name])
    .toEqual(['RUCKUS ICX 8200-48PF · Local', 'Northlink LTE-200 · Standard', 'Voltrix PDU-24'])
  expect(noProfileLine(s)).toBe('1 model has no profile. A profile is drafted for it from an SNMP walk and used at once, and a pull request to the public profile library is raised automatically.')
})
```

- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.** **Step 4: Run them, then `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): the devices found, by model" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

### Task 4: The notes of step 3 and the drafted profile screen (parallel with Tasks 1–3)

**Files:** Modify `notes/setupNotes.ts` · Test `notes/setupNotes.test.ts` (its key list gains the two keys; 18 elements)

**Interfaces:**
- Produces: `SetupNoteKey` and `SETUP_NOTES` gain `discoverModels` and `discoverDraftedProfile`
  (behaviour notes); `discoverProgress` and `discoverSeparate` reworded. Texts (What happens, Backend,
  Open question), in revision 2 §4's form:
  - `discoverProgress` "Discovery progress": "Discovery splits the ranges among several containers, so that even a /16 finishes in one to two hours. While it runs, each connected machine runs several discovery containers, the one exception to one container per machine, and they stop when it ends." · "The control plane splits the addresses among the containers and gathers what each finds. Setup's discovery doesn't wait for more machines: it often runs on step 1's machine alone, before the plan sizes the rest." · "Does the split meet one to two hours per /16, when one container takes about 13.65 hours for a /16 today? And where do discovery's containers run after go live, when every machine already runs its one container?"
  - `discoverModels` "Devices by model": "Devices are grouped by the model they report, filled in as discovery identifies them. A model that no profile matches is marked, and gets a profile drafted from an SNMP walk of one of its devices, used at once." · "Each device's sysObjectID gives its model and the profile that matches it. For a model with none, the control plane pulls one device's SNMP walk, drafts a profile from it and raises a pull request to the public profile library."
  - `discoverSeparate`: its Open question becomes "Does a separate network need its own failover machine, and in a simple setup, which has no clusters, its own flow and syslog machines?"
  - `discoverDraftedProfile` "Drafted profile": "The draft is used at once, and its pull request to the public profile library is raised automatically. When it merges, an unchanged draft turns Standard; one the customer changed stays Local." · "The account keeps the draft until the library accepts it, then drops an unchanged draft's local copy. The pull request holds only the profile, never the walk data or anything that identifies the customer."

- [ ] **Step 1: Add the two keys to the test's list** (and its count in the comment). **Step 2: Run it** — FAIL.
- [ ] **Step 3: Implement** the four entries. **Step 4: Run it, then `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "docs(network-agent): notes on step 3 by model and drafted profiles" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

### Task 5: The drafted profile screen's logic, its address and the way back (after Task 1)

**Files:** Create `logic/draftedProfile.ts` · Modify `logic/profileEditor.ts` (`backLabelFor`, a shared `editorPath`) · Test `logic/draftedProfile.test.ts` (create), `logic/profileEditor.test.ts`

**Interfaces:**
- Consumes: Task 1's walk facts; `profileRows` (`logic/profiles.ts`); `isMerged`, `standardNameOf`;
  `draftTurnedStandard`; `buildInventory`, `SCHEDULED_DEVICES`; `countOf`.
- Produces: `draftedModelOf(profileId: string): DraftModelId | null`; `draftedProfilePath(profileId,
  backTo)` (Values); `interface DraftedProfileView { model: DraftModelId; title: string; from: string;
  working: string | null; found: string | null; metrics: ReadonlyArray<{ name: string; mib: string }>;
  moreMetrics: string | null; inUse: string | null; pullRequest: string; stages: ReadonlyArray<{ label:
  string; done: boolean }>; outcome: string; inUseNow: boolean; dialog: { title: string; lines:
  readonly string[] } }` with the Values texts (`inUseNow`: the stage is `monitoring`, which offers
  Edit and View pull request; the in-use line's type and devices are the profile's non-greyed row in
  `profileRows`, else Local, or Standard once `draftTurnedStandard`, and 0); `draftedProfileView(s,
  profileId)`, null for an id no draft model has and for a model still `waiting`.
- In `logic/profileEditor.ts` (which can't import the new file, as it imports this one):
  `export function editorPath(profileId, backTo)` (the address `ProfilesTable` builds today), and
  `backLabelFor` saying "Back to Discover" for an address under `setupPath('discover')` and "Back to
  drafted profile" for one matching `/^\/network-agent\/profiles\/[^/?#]+\/draft(?:[?#]|$)/`.

- [ ] **Step 1: Write the failing tests** (`R = 'ruckus-icx-8200-48pf'`; `discovered`, `customizedOf`
  from `testStates.ts`) — these, and in words: no view for `ruckus-icx` nor for a model still
  `waiting`; the Linkwave draft set to `monitoring` is "From an SNMP walk of LW-AX3000-7F2C
  (10.10.40.12)" and "Not in use now · Local · no devices polled with it"; the walk stage's pull
  request line and the dialog's title and three lines are the Values'.

```ts
const at = (stage: DraftStage) => ({ ...discovered(), drafts: { ...discovered().drafts, [R]: { stage, ticksInStage: 0, merged: false } } })
test('a draft in use, and one still being walked or drafted', () => {
  expect(draftedProfileView(discovered(), R)).toMatchObject({ title: 'Drafted profile: RUCKUS ICX 8200-48PF',
    from: 'From an SNMP walk of FL-TPA-STR173-SW2 (10.64.21.14)', working: null, moreMetrics: '+ 107 more',
    found: 'Found in the walk: 9 MIBs · 110 metrics · 31 tags', inUse: 'In use now · Local · 48 devices polled with it',
    pullRequest: 'Raised automatically · public profile library · #482 · In review', inUseNow: true })
  expect(draftedProfileView(discovered(), R)!.stages.map((st) => st.done)).toEqual([true, true, true, false])
  expect(draftedProfileView(at('walk'), R)).toMatchObject({ working: 'Pulling the walk…', found: null, inUse: null, inUseNow: false })
  expect(draftedProfileView(at('draft'), R)!.stages.some((st) => st.done)).toBe(false)
})
test('once merged it says which happened', () => {
  expect(draftedProfileView(mergeDraftPr(discovered(), R), R)).toMatchObject({ inUse: 'In use now · Standard · 48 devices polled with it',
    outcome: 'Merged: this profile is Standard now, and its local copy was removed.' })
  const changed = mergeDraftPr(saveCustomizedProfile(discovered(), R, customizedOf(112, 2)), R)
  expect(draftedProfileView(changed, R)!.outcome).toBe('Merged: you had edited this profile, so it stays Local and keeps working.')
})
test('its address carries the way back, which the editor names', () => {
  const path = draftedProfilePath(R, '/network-agent/setup/discover?model=ruckus-icx-8200-48pf')
  expect(path).toBe('/network-agent/profiles/ruckus-icx-8200-48pf/draft?back=%2Fnetwork-agent%2Fsetup%2Fdiscover%3Fmodel%3Druckus-icx-8200-48pf')
  expect([backLabelFor(backPathFrom(path)), backLabelFor('/network-agent/setup/discover?model=x')]).toEqual(['Back to drafted profile', 'Back to Discover'])
  expect(editorPath(R, '/network-agent/profiles')).toBe('/network-agent/profiles/ruckus-icx-8200-48pf/edit?back=%2Fnetwork-agent%2Fprofiles')
})
```

- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.** **Step 4: Run them, then `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): what a drafted profile's screen says" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

### Task 6: The progress panel says how discovery is split (parallel with Tasks 7, 9, 10)

**Files:** Modify `setup/DiscoveryProgress.tsx` · Test `setup/DiscoveryProgress.test.tsx`, `setup/StepDiscover.test.tsx` ("reopens half way through…" reads "About 45 min left")

**Interfaces:** Consumes `discoverySplitLine` (Task 2), `noProfileModels` (Task 3). Produces the split
line as the panel's first line, above the bar (text colour, 14px, weight 600); the caption under the
bar is `view.timeLeft` alone; the fifth tile is "No profile yet" with `countOf(n, 'model')`.

- [ ] **Step 1: Write the failing tests** — rename and change "shows the bar, time left and workers
  mid-way" to "says how discovery is split above the bar, and only the time left under it" (at 30
  ticks: the Acme line; the caption matches `/^About .* left$/`; nothing matches `/in use/`); in "shows
  the five running counts" the last tile is "No profile yet" · "3 models" (at 60 ticks); "says
  Discovered once it is done" ("Discovered 3 ranges"); "says one worker and one device in the
  singular" becomes "one container makes no split" (`10.10.24.0/24`: "Discovering 1 range").
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.** **Step 4: Run them, then `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 3 says how discovery is split" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

### Task 7: The list by model (parallel with Tasks 6, 9, 10)

**Files:** Create `setup/ModelsFound.tsx` · Test `setup/ModelsFound.test.tsx` (create; in a `MemoryRouter` with a route that shows the location)

**Interfaces:**
- Consumes: `modelRows`, `noProfileLine` (Task 3); `draftedProfilePath` (Task 5); `discoveryView(s).found`,
  `setupPath`, `countOf`; `Button`; the table styles of `overview/tableStyles.ts`.
- Produces: `ModelsFound({ openDraft }: { openDraft: DraftModelId | null })`: the heading row (h3
  "Found so far" while running, "Found" once done, the device count at its right), then the table
  (Values), one `<tbody>` per row. The first line: the Model cell holds a button (an `aria-hidden`
  ▸ or ▾, then the model's name; `aria-expanded`, `aria-controls` the details line), then the Profile
  (the mark in `var(--amber)`) and Devices cells. Expanded, a second line with one cell across the
  three: the "Devices of <model>" list (IP and hostname in two columns, tabular figures), then "+ N
  more" (ghost Button, 10 more a press) and, on a draft's row, "View drafted profile" (ghost Button)
  to `draftedProfilePath(draft, `${setupPath('discover')}?model=${draft}`)`. Under the table, the
  line when there is one; with no rows, the empty texts. Expansion and counts shown are the
  component's state, keyed by model name; `openDraft`'s row starts expanded. It fits the step's
  583px column at 1280 with notes on without scrolling sideways.

- [ ] **Step 1: Write the failing tests** — "one row per model, the drafts first with their mark"
  (done: 32 row buttons, the first "RUCKUS ICX 8200-48PF" not expanded, its line has the mark and "48
  devices"); "expanding lists three devices, and + 45 more shows ten more" (3 items, the first
  "10.64.18.138" and "TX-AUS-STR165-SW1"; then 13 items and "+ 35 more"); "View drafted profile opens
  its screen with the way back to this row" (the location is the Values address); "a model with a
  profile has no View drafted profile" (Poly VVX 450); "openDraft starts its row expanded"; "the line
  under the list, the heading and the empty texts" (3 models' line; "Found so far" at 30 ticks; "No
  devices found yet." at 0; "No devices answered in these ranges." for `10.200.0.0/16` done).
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.** **Step 4: Run them, then `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 3's list of devices by model" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

### Task 8: Step 3 shows the list by model in place of the newest devices

**Files:** Modify `setup/StepDiscover.tsx`, `setup/DiscoveryProgress.tsx` · Test `setup/StepDiscover.test.tsx`, `setup/DiscoveryProgress.test.tsx`

**Interfaces:**
- Consumes: `ModelsFound` (Task 7), `SETUP_NOTES.discoverModels` (Task 4), `draftedModelOf` (Task 5).
- Produces: under the progress panel's `Noted` (which now holds `DiscoveryProgress` alone),
  `<Noted note={SETUP_NOTES.discoverModels}><ModelsFound openDraft={…} /></Noted>`, `openDraft` being
  `draftedModelOf` of the address's `model` (`useSearchParams`); `newTypesLine`, `NEW_TYPES` and the
  comments about them go, and the component's comment says what the step lays out now.
  `DiscoveryProgress` loses its newest-first list (`LiveList`, `DevicesTable`, `DeviceRow`, `COLUMNS`,
  their styles and texts).

- [ ] **Step 1: Write the failing tests** — in `StepDiscover.test.tsx`, "one line says how many models
  get drafted" and "the line goes when the banner says the profiles got drafted" become "the list by
  model is under the progress panel, with its line"; "puts the banner and the callout above the
  progress panel, and the new-types line under it" ends "and the list by model under it"; "the
  progress note holds the new-types line too…" becomes "the models note is pinned on the list";
  "pins the progress and separate-network notes" and "notes off takes the step 3 notes away…" count
  the models note too; new "Back from a drafted profile opens its model" (at
  `/network-agent/setup/discover?model=ruckus-icx-8200-48pf` the RUCKUS ICX 8200-48PF button is
  expanded). In `DiscoveryProgress.test.tsx` the tests of the list (newest first, Found so far, a
  profile being built, one line per cell, column widths, nothing found) go: Task 7 has them now.
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.** **Step 4: Run them, then `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 3 lists the devices found by model" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

### Task 9: The drafted profile screen and its route (parallel with Tasks 6, 7, 10)

**Files:** Create `review/DraftedProfilePage.tsx` · Modify `networkAgent.feature.tsx` · Test `review/DraftedProfilePage.test.tsx` (create), `networkAgent.feature.test.tsx`

**Interfaces:**
- Consumes: `draftedProfileView`, `backPathFrom`, `backLabelFor`, `editorPath` (Task 5);
  `SETUP_NOTES.discoverDraftedProfile` (Task 4); `useRoutedNotice`; `NotesLayout`, `NotesSwitch`,
  `Noted`, `Modal`, `Button`, `buttonLinkStyle`, `VISUALLY_HIDDEN`.
- Produces: the route `/network-agent/profiles/:profileId/draft` after the editor's, with a comment
  like its. The page: a top bar (the Back link as the editor page draws it, "← " and `backLabelFor`;
  the h1 title; `NotesSwitch` at its end); the notice (`role="status"`) when the editor sent one; then
  in a `NotesLayout`, a column at most 720px wide: the first panel, the in-use box (blue left edge),
  the second panel wrapped in `Noted` with `discoverDraftedProfile`, and, while `inUseNow`, "Edit in
  profile builder" (to `editorPath(id, pathname + search)`) and "View pull request" (a `Modal` with
  the dialog's title and lines and a "Close" button). Without a view: the top bar's Back and the
  no-draft line. Panels as step 3's cards (`--panel`, border, radius); everything updates as the ticks
  and the Demo change the state.

- [ ] **Step 1: Write the failing tests** — "shows the draft, the walk, where it is used and the pull
  request" (discovered: the two h2s, the Values texts, the stages list's items reading "Drafted ✓,
  done" … "Merged ○, not yet" by `textContent`); "Back returns to where it was opened, named for it"
  (from step 3: "Back to Discover" to `/network-agent/setup/discover?model=ruckus-icx-8200-48pf`; no
  `back`: "Back to profiles"); "Edit in profile builder opens the editor, which leads back here";
  "View pull request shows the pull request in a dialog"; "says which happened when the Demo merges
  it" (`act(() => updateState((s) => mergeDraftPr(s, R)))`); "pins its note on the pull request
  panel, and notes off takes it away"; "says there's no drafted profile at an address with none";
  "shows Saved to your account once after the editor saves". In the feature test the manifest lists
  the route, and the address shows the page's heading.
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.** **Step 4: Run them, then `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): a screen for each drafted profile" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

### Task 10: Step 5 and Profiles open the drafted profile screen (parallel with Tasks 6, 7, 9)

**Files:** Modify `review/ProfilesTable.tsx` · Test `review/ProfilesTable.test.tsx`

**Interfaces:** Consumes `draftedModelOf`, `draftedProfilePath`, `editorPath` (Task 5). Produces on
every row that isn't greyed and whose id `draftedModelOf` knows a ghost "View drafted profile", first
of the row's buttons, `aria-describedby` its name, to `draftedProfilePath(row.id, backTo)`; the
buttons' box shows when the row has any button; the table's own `editorPath` gives way to the shared one.

- [ ] **Step 1: Write the failing tests** — "a drafted profile's row opens its screen, with the way back
  to the table's page" (step 5 and the Profiles page); "a merged draft keeps it; a library profile and
  a greyed row have none".
- [ ] **Step 2: Run them** — FAIL. **Step 3: Implement.** **Step 4: Run them, then `npm test 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat(network-agent): step 5 and Profiles open a drafted profile" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

### Task 11: What the old list and line needed goes

**Files:** Modify `logic/discovery.ts`, `logic/drafts.ts` · Test `logic/discovery.test.ts`, `logic/drafts.test.ts`

**Interfaces:** Removes `DiscoveryView.recent` and `.workers`, `FoundDevice`, `recentDevices`,
`newestFound`, `newestOfScan`, `RECENT_COUNT`, `IPS_PER_WORKER`, `MAX_WORKERS` and `profilesDrafted`
from `discovery.ts` (the comments naming them reworded: `foundDevices`, `summaryLine`, "Live editing
of step 2"), and `newTypesLine` from `drafts.ts`. `profileNameOf` and `BUILDING_PROFILE` stay: step
4's rows use them.

- [ ] **Step 1: Rework the tests** — in `discovery.test.ts` the tests that read `recent` for profile
  names (the `DRAFT_NAMES` and `STANDARD_NAMES` tables, "a draft that is monitoring renames only the
  devices of its model", "a merge renames only…", "a device whose draft is not monitoring…", "a
  merged flag saved at the draft stage…") read `profileNameOf(device, s.drafts)` for the same devices;
  "after a scan of new ranges…" keeps its 255 more found and drops the order; the sample tests drop
  `recent` and `workers`; the two newest-first tests go. In `drafts.test.ts` the six `newTypesLine`
  tests go.
- [ ] **Step 2: Remove the code; `grep -rnwE "recent|workers|newTypesLine|profilesDrafted|FoundDevice" src/features/network-agent`** finds none of them.
- [ ] **Step 3: `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40`** — PASS.
- [ ] **Step 4: Commit** — `git commit -m "refactor(network-agent): step 3's newest-first list and drafts line go" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`

## Phase end

- [ ] `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` — clean.
- [ ] In the running app (the scratch folder's `tools/browser.md` and `drive.mjs`), at 1280 and 1366
  px, notes on and off: step 3 while running and done (the split line, the 32 rows, RUCKUS ICX
  8200-48PF expanded, "+ 45 more"); View drafted profile, the screen, Back to step 3 with the row
  open; step 5's draft row and back; the Profiles page's draft row; Merge a draft profile's PR with
  the screen open, which then says which happened; the editor from the screen and back. Nothing
  scrolls sideways; screenshots in the scratch folder.
- [ ] Ledger and progress file updated; the lane merges `network-agent-deployment` in when its time
  comes (Branch and lane) and runs the suite again.

## Requests

1. **Phase 10** (`…-10-simple-advanced.md`, being amended): in a simple setup the drafted profile
   screen has no "Edit in profile builder" (`review/DraftedProfilePage.tsx` checks the mode beside
   `inUseNow`); 10 T3's list of advanced parts names it, with a test that the screen in a simple
   setup has none and in an advanced one has it. "View drafted profile" and "View pull request"
   stay in simple, and step 5's Edit on a draft row goes with 10 T2's Edit.
2. **Phase 11 T3** (the click path): step 3's part uses this plan's Values (RUCKUS ICX 8200-48PF,
   "+ 45 more", FL-TPA-STR173-SW2 (10.64.21.14), #482 In review, "Back to Discover").
3. **Phase 04** (being amended): the 542 devices that answer only ping stay out of `foundDevices`
   (its Task 2's `pingRespondersFound`), so the list by model has no row for them; a change that puts
   them in makes `modelRows` leave out devices with no model.
4. **The index:** "When this runs" item 2 has 13 and 14 branch as soon as their plans are written;
   14 branches once 06b Task 4 has landed, since its route sits beside 06b's (as Branch and lane says).

## Self-check against the spec

- §6 step 3: Progress (Tasks 2, 6), the list by model with its mark, "+ N more", View drafted profile
  and the line (3, 7, 8), the finish banner (unchanged; Values), the callout (unchanged; its note, 4).
- The drafted profile screen: drafted from, the walk's facts and metrics, where it's used, the pull
  request with its stages and line, which happened once merged, Edit and View pull request, Back to
  the opener (1, 5, 9); opened from step 5 and Profiles (10); #482–#484, no `kentik/snmp-profiles`.
- §4's rows (4); §5 rule 1's exception and not waiting for machines (2, 4); §10's Merge (unchanged,
  Decision 11); §12 item 11 (the progress note's open question); §11's calls (Decisions).
