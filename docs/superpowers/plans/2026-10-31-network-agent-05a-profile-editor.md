# Network Agent 05a — The profile editor (the selector, hosted) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn `docs/reference/selector.html` into the app's SNMP profile editor with only the
spec's changes: its data and device line move out so it opens any profile, it can start from a
saved selection, "Save selections" becomes "Save to your account" and hands the selection to the
app; plus the two synthetic datasets and the full-width page that hosts it.

**Architecture:** A committed Node script splits the selector once: its `OID_DATA` becomes
`public/profile-editor/oid-data/ruckus-icx-8200-48pf.json` and the rest becomes
`public/profile-editor/editor.html` (≈1,300 lines, the selector's own CSS, markup and script).
The editor boots from a `postMessage` that carries the device line, the OID data and an optional
saved selection, and posts the selection back on save. A React page,
`/network-agent/profiles/:profileId/edit`, hosts it in a full-width iframe with "Back to profiles".
Phase 05b adds the Profiles table and the saved Customized profiles.

**Tech Stack:** React 18, TypeScript, react-router-dom 6, Vitest + Testing Library; jsdom
(`runScripts: 'dangerously'`) for the editor's own tests; Node for the split and data scripts.
No new deps.

**Spec:** `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` — §5 step 4 "The
profile editor is `docs/reference/selector.html`, used mostly as is" (rules to keep; changes from
the file, and only these), §5 step 5 (View draft), §9 (the three unrecognized models; the LTE data
has unlocked OIDs), §11 (look and feel: the editor keeps the selector's own look).

## Global Constraints

- "Use the file itself rather than rebuilding it: same layout, controls, look and rules. Host it
  as its own page inside the app, for example in a full-width frame, with a **Back to profiles**
  link around it."
- Rules to keep, enforced by the file's own code: `suggested_role`, `locked` (only unlocked OIDs
  get "Convert OID to Tag" / "Convert OID to Metric"; the Ruckus data locks every OID, so it shows
  none — "That's correct, not a bug to fix"), `auto_selected` start checked, `confirmed` drives the
  walk dot and "Confirmed in snmpwalk only" (both hidden with no walk), `deprecated` /
  `status: obsolete` / `confidence: regex` badges, "Hide deprecated" starts on, applied extends
  (`origin: extends`) start checked and `extends_available` unchecked with read-only rows, only
  metrics get a polling override and a rename label, the label/tag/value character rules, group
  checkboxes with a partly-checked state, Save blocked when nothing is selected or an input is
  invalid, Clear All back to the applied base profiles.
- Changes from the file, and only these: the title "Kentik OID Selector" becomes "SNMP profile
  editor" and the UI names neither Kentik nor kTranslate; `OID_DATA` and the device line move out
  of the file; it can start from a saved selection in the shape its save produces; **Save
  selections** becomes **Save to your account** and hands the selection to the app instead of
  downloading a JSON file.
- Never open `docs/reference/selector.html` with the Read tool (850 KB). Its layout: lines 7–597
  CSS, 600–640 markup, 641–655 script start and schema comment, 656–30347 the `OID_DATA` array,
  30348–31005 the editor's JavaScript. Split it with the script, never by hand; then change the
  small copy a few lines per edit.
- Ruckus data facts (`OID_DATA`): 146 sections, 1,396 OIDs; 84 `confirmed: true` (the walk's "84
  OIDs answered"); 41 `auto_selected` (23 metrics, 18 tags — "41 OIDs picked"); no unlocked OID;
  6 applied base profiles (100 OIDs: 87 metrics, 13 tags) and 5 available ones (69 OIDs); the four
  IF-MIB broadcast/multicast counters are confirmed and not picked.
- Synthetic models in the same shape: Northlink LTE-200 — 62 OIDs answered, 27 picked, a few left
  unlocked; Voltrix PDU-24 — 38 answered, 19 picked (`DRAFT_MODELS` in `data/profiles.ts`).
- Same agent rules: no Write/Edit over ~80 lines; ≤200 lines per Read; `tail -n 40` on output; tests
  beside code; theme tokens + inline styles for React parts.

## Decisions (mine, where the spec is silent)

- `scripts/split-selector.mjs` (Node, no deps, re-runnable, outputs committed) writes
  `public/profile-editor/oid-data/ruckus-icx-8200-48pf.json` (lines 656–30347 parsed and written
  as JSON) and `public/profile-editor/editor.html` = lines 1–655, then `let OID_DATA = [];`, then
  lines 30348–31007. Every later change is a hand edit of `editor.html`.
- Messages (`postMessage`, same origin only, each with `source`):
  - editor → app on load: `{ source: 'snmp-profile-editor', type: 'ready' }`;
  - app → editor: `{ source: 'network-agent', type: 'open', device: { name, detail }, oidData,
    selection }` — `detail` is "sysObjectID: 1.3.6.1.4.1.1991.1.3.68.2.3" for a draft, or "walk
    from <hostname> (<ip>)" for a standard profile; `selection` is a saved selection or null;
  - editor → app on save: `{ source: 'snmp-profile-editor', type: 'save', selection }`.
- A saved selection is the file's save payload without `generated_at` (the app keeps no clock):
  `{ version: 1, device, sys_object_id, selected_oids, extends, static_tags }`, where
  `sys_object_id` is the detail's OID or "".
- Opening with a selection: `extends` comes from it (Clear All still returns to the data's applied
  set); each saved device OID found in the data (by `oid`) is selected with its saved role, rename
  label, polling override and extra tags; saved OIDs missing from the data are dropped; the
  additional tags come from `static_tags`. Opening with null: the file's own start (applied
  extends, `auto_selected` picks).
- Device line: `<name> · <detail>`; `document.title` "SNMP profile editor — <name>"; the h1 "SNMP
  profile editor".
- "Save to your account": the file's checks, then the message; the button's existing flash says
  "Saved".
- `scripts/build-synthetic-oid-data.mjs` writes `northlink-lte-200.json` and `voltrix-pdu-24.json`
  from templates in the script. Each extends the Ruckus data's `_general/system-mib.yml` and
  `_general/if-mib.yml` sections (copied, `origin: 'extends'`). LTE: 80 device OIDs in a
  `NORTHLINK-LTE-MIB` (modem signal RSRP/RSRQ/SINR/RSSI, band, cell id, operator, SIM, WAN
  counters), 62 confirmed, 27 picked, and exactly 3 unlocked `metric_tag` OIDs (band, operator,
  cell id). PDU: 50 device OIDs in a `VOLTRIX-PDU-MIB` (input voltage/current/power/energy, an
  outlet table with name/state/current/power, temperature and humidity), 38 confirmed, 19 picked,
  all locked.
- The host page `/network-agent/profiles/:profileId/edit`: a top bar with "← Back to profiles"
  (to the `back` query value when it starts with `/network-agent/`, else `/network-agent/profiles`)
  and the profile's name; the iframe fills the rest of the content area (`calc(100vh - 140px)`,
  no border). It fetches the profile's data file, posts `open` once the editor says `ready`, saves
  with `saveCustomizedProfile`, and goes back with the notice "Saved to your account". Until the
  editor has opened, the frame area says "Pulling an SNMP walk from <hostname> (<ip>)…" for a
  standard profile and "Opening the draft…" for a draft.
- Profiles that open in the editor (`editorTargetFor`): the standard "Ruckus ICX switches"
  (`ruckus-icx`, the Ruckus data, "walk from" its first found device; it opens from its saved
  Customized selection if there is one, else from the file's own start — the 41 picks and the
  applied base profiles, which is Customization mode) and the three drafts (each its own data
  file and "sysObjectID: …"). Every other profile returns null: the page shows "This profile
  can't be opened in the editor." with the back link.
- Saved Customized profiles: `NetworkAgentState.profiles = { customized: Record<profileId,
  CustomizedProfile> }` with `CustomizedProfile { selection: SavedSelection; metrics: number;
  customMetrics: number }`, normalized field by field (a selection needs `version` 1, strings for
  `device`/`sys_object_id`, arrays for the rest; counts are whole numbers ≥ 0; else the entry is
  dropped). The page works out the counts when it saves, from the data it loaded:
  `selectionCounts(oidData, selection)` — `metrics` = selected device OIDs whose role is `metric`
  plus every `metric` OID of the selected base profiles; `customMetrics` = selected device `metric`
  OIDs that aren't `auto_selected` (Ruckus with the four IF-MIB counters: 114 and 4). Saving a draft's editor
  creates a Customized copy under the draft's profile id; the draft and its PR are untouched
  (spec: changes "are saved as a Customized profile in their account and don't go into the PR").

## Review Focus

## Review Focus

- A Customized profile reopens exactly as saved — roles, rename labels, polling overrides, extra
  tags, extends and additional tags (Tasks 3, 5).
- A saved selection naming an OID the data doesn't have → that OID is dropped and the editor still
  opens (Task 3).
- LTE data: "Convert OID to Tag" / "Convert OID to Metric" on exactly its 3 unlocked OIDs once
  picked; Ruckus: none (Task 4).
- A message from another origin, or without the expected `source`, is ignored by both sides; the
  editor ignores its own `ready`/`save` echo when it has no parent frame (Tasks 2, 5).
- Save with an invalid tag value → blocked as in the file, and nothing is posted (Task 3).

Editor tests load `public/profile-editor/editor.html` into a `JSDOM` with
`runScripts: 'dangerously'` and `url: 'http://localhost/profile-editor/editor.html'`, post the
`open` message with the data JSON read from disk, and listen for the editor's messages on the same
window (with no parent frame, `window.parent === window`). Keep one shared helper for that in
`src/features/network-agent/editor/editorTestHarness.ts`.

---
### Task 1: Split the selector into the editor and its data

**Files:**
- Create: `scripts/split-selector.mjs`; its outputs `public/profile-editor/editor.html` and
  `public/profile-editor/oid-data/ruckus-icx-8200-48pf.json`
- Test: `src/features/network-agent/editor/editorFiles.test.ts`

**Interfaces:**
- Produces: `node scripts/split-selector.mjs` (reads `docs/reference/selector.html`, writes both
  files as in Decisions, exits non-zero with a message if line 656 doesn't start the array or
  line 30347 doesn't end it). Nothing else changes in this task: the editor still boots with no data.

- [ ] **Step 1: Write the failing tests**: `the Ruckus data is the selector's` (146 sections, 1,396
  OIDs, 84 confirmed, 41 auto_selected of which 23 metrics, no `locked: false`, 6 applied and 5
  available base profiles); `the editor holds no data` (contains `let OID_DATA = [];`, no line
  with `"oid": "1.3.6.1`, under 1,400 lines, still has `function saveSelections` and the
  `<style>` block); `the split is repeatable` (running the script again leaves both files
  byte-identical).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/editor 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** the script (read the file as lines; never print it), run it once.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): split the selector into an editor and its data`.

### Task 2: The editor boots from the app's message

**Files:**
- Modify: `public/profile-editor/editor.html` (a few lines per edit: the `<title>`, the h1, the
  device line, the `OID_DATA`/`WALK_RAN` declarations, the closing boot calls)
- Create: `src/features/network-agent/editor/editorTestHarness.ts`; test `editorBoot.test.ts`

**Interfaces:**
- Produces: on load the editor posts `ready`; on a same-origin `open` message with `source:
  'network-agent'` it sets `OID_DATA`, works out `WALK_RAN`, writes the device line and title,
  then runs the file's own start (`initProfiles`, `initAutoSelected`, `buildTree`, `filterOids('')`).
  A second `open` replaces everything (state reset first). `editorTestHarness.ts`:
  `openEditor({ dataFile, device, selection }) → { window, document, messages }`.

- [ ] **Step 1: Write the failing tests**: `says it is ready`; `opens the Ruckus data as the file
  did` (h1 "SNMP profile editor", title "SNMP profile editor — RUCKUS ICX 8200-48PF", device line
  "RUCKUS ICX 8200-48PF · sysObjectID: 1.3.6.1.4.1.1991.1.3.68.2.3", `#sel-count` 41, no "Kentik"
  anywhere in the document, the walk-dot legend shown); `hides walk dots without a walk` (data with
  every `confirmed` null → legend and "Confirmed in snmpwalk only" hidden); `ignores other
  messages` (wrong `source`, or a `targetOrigin`-less foreign origin → nothing changes).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/editor 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): open the profile editor from a message`.

### Task 3: Start from a saved selection, and Save to your account

**Files:**
- Modify: `public/profile-editor/editor.html` (`saveSelections`, the footer button, the start
  functions — a few lines per edit)
- Test: `src/features/network-agent/editor/editorSave.test.ts`

**Interfaces:**
- Consumes: Task 2's harness.
- Produces: the footer button "Save to your account"; after the file's checks, `saveSelections`
  posts `save` with the saved selection (Decisions) and flashes "Saved" — no download, no
  `generated_at`. An `open` with a selection starts from it as in Decisions.

- [ ] **Step 1: Write the failing tests**: `saves the starting picks` (open the Ruckus data with no
  selection, click "Save to your account" → one `save` message: 41 `selected_oids` all
  `selected: true`, the 6 applied `extends`, `static_tags` `[]`, `device` "RUCKUS ICX 8200-48PF",
  no `generated_at`); `adds the IF-MIB counters` (check `ifInBroadcastPkts`,
  `ifInMulticastPkts`, `ifOutBroadcastPkts`, `ifOutMulticastPkts` → 45 saved); `reopens as saved`
  (save after adding the four, a rename label on one and an additional tag `site=dal`, then open
  again with that selection → `#sel-count` 45, the label and the tag shown, and saving again gives
  an equal selection); `drops saved OIDs the data lacks`; `refuses an invalid tag` (an invalid
  extra tag value → no `save` message).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/editor 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): save the editor's selection to the account`.

### Task 4: The LTE router's and the PDU's OID data

**Files:**
- Create: `scripts/build-synthetic-oid-data.mjs`; its outputs
  `public/profile-editor/oid-data/northlink-lte-200.json` and `voltrix-pdu-24.json`
- Test: `src/features/network-agent/editor/syntheticData.test.ts`

**Interfaces:**
- Produces: two data files in the Ruckus file's shape (Decisions' counts and MIB groups; real
  types such as `Integer32`, `Gauge32`, `Counter64`, `DisplayString`; `units` where they fit —
  dBm, dB, V, A, W, kWh, °C, %RH), repeatable byte for byte.

- [ ] **Step 1: Write the failing tests**: `LTE data` (80 device OIDs, 62 confirmed, 27 picked,
  exactly 3 unlocked, all `metric_tag`; system and IF-MIB applied); `PDU data` (50, 38, 19, none
  unlocked); `the counts match the draft models` (`DRAFT_MODELS`' `oidsAnswered`/`oidsPicked`);
  `the editor shows the LTE convert buttons` (open the LTE data, pick the three unlocked → three
  "Convert OID to …" buttons; the Ruckus data with all 41 → none); `the script is repeatable`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/editor 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** the script and run it.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): add OID data for the LTE router and the PDU`.

### Task 5: Saved Customized profiles and the editor page

**Files:**
- Modify: `src/features/network-agent/types.ts`, `data/networkAgentStore.ts`, `data/normalize.ts`
  (+ a new `data/normalizeProfiles.ts`), `data/networkAgentStore.test.ts`,
  `networkAgent.feature.tsx` (the route)
- Create: `src/features/network-agent/logic/profileEditor.ts` (+ test),
  `src/features/network-agent/editor/ProfileEditorPage.tsx` (+ test)

**Interfaces:**
- Consumes: Tasks 1–4; `foundDevices`; `DRAFT_MODELS`, `STANDARD_PROFILES`.
- Produces: `SavedSelection`, `CustomizedProfile` (Decisions); `ProfilesState { customized:
  Record<string, CustomizedProfile> }` as `NetworkAgentState.profiles` (initial `{ customized: {} }`);
  `selectionCounts(oidData, selection): { metrics; customMetrics }`;
  `saveCustomizedProfile(s, profileId, customized: CustomizedProfile)`; `resetToStandard(s, profileId)` (removes it);
  `EditorTarget { profileId; name; dataFile; device: { name; detail }; selection: SavedSelection | null }`;
  `editorTargetFor(s, profileId): EditorTarget | null` (Decisions; `dataFile` like
  `/profile-editor/oid-data/ruckus-icx-8200-48pf.json`, the standard Ruckus profile using the same
  file); `ProfileEditorPage()` at `/network-agent/profiles/:profileId/edit`.

- [ ] **Step 1: Write the failing tests**
  - Logic: `opens the Ruckus profile from the file's start` (`selection` null; device "RUCKUS ICX
    7150-48P" with "walk from <its first found device>"); `reopens a Customized profile`; `opens
    each draft with its sysObjectID`; `has no target for other profiles`; save and reset return
    the same state when nothing changes.
  - Store: `repairs saved profiles` (a selection with `version: 2` or `selected_oids: "x"` is
    dropped; a good one kept); `a save from before this phase loads with no customized profiles`.
  - Page (mock `fetch` and the iframe's `contentWindow.postMessage`; dispatch the editor's
    messages on `window` with `source` set to the iframe's window): `shows the back link and the
    frame`; `opens the editor once it is ready` (posts `open` with the target's device, data and
    selection); `saves and goes back` (a `save` message → `profiles.customized['ruckus-icx']` set with its counts,
    navigation to `/network-agent/profiles`, the notice "Saved to your account"); `ignores
    messages from elsewhere`; `says when a profile can't be opened`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` → pass.
- [ ] **Step 5: Commit** `feat(network-agent): host the profile editor and save Customized profiles`.

**Phase wrap-up (controller):** in the app: open `/network-agent/profiles/ruckus-icx/edit`, check
the selector's look, filters, tree and selection panel, add the four IF-MIB counters, Save to your
account, reopen (as saved); open each draft (`/network-agent/profiles/<draft id>/edit`); the LTE
draft's convert buttons. Phase 05b (the Profiles table) is planned next.
