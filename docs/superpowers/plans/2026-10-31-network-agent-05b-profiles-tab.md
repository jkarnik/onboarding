# Network Agent 05b — Profiles tab, profile polling and Customized profiles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Step 4's Profiles tab and the Network Agent's Profiles page: a table of the 31 profiles in
use (used by, metric count with custom ones counted separately, a polling interval set in the
table, source), Customize / View draft into the 05a editor, Reset to standard, and the Devices
table's polling following the profile's interval.

**Architecture:** 05a's `profiles` slice gains `polling` (only overrides are saved). Pure logic in
`logic/profiles.ts` turns the found devices, the catalog, the drafts and the saved Customized
profiles into rows; `logic/deviceRows.ts` reads a device's profile polling from it. The table is
`review/ProfilesTab.tsx`, used by step 4 (replacing its placeholder) and by
`review/ProfilesPage.tsx` at `/network-agent/profiles`.

**Tech Stack:** React 18, TypeScript, react-router-dom 6, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` — §4 (profile kinds;
"about 110 metrics per device"), §5 step 4 "Profiles", §5 step 5 (View draft; a customer's changes
to a draft are saved as a Customized profile), §9 ("Ruckus ICX switches" is the selector's 41 picks
plus its applied base profiles), §11 (the Profiles link). Earlier plans: 04a, 04b, 05a.

## Global Constraints

- Spec: "A table of every profile in use: profile, used by (devices and models), metric count (with
  custom ones counted separately), polling interval, and source (Standard / Customized · your
  account / Draft · PR #482 open · your account)." "The profile's polling interval can be set in
  the table. Device-level overrides are in Devices." "Customize (or View draft for a draft) opens
  the profile editor, full width." "Saving a change to a standard profile creates or updates a
  Customized profile in the customer's account. The table then shows it as "Customized · your
  account" with its custom count. A Customized profile can be reset to standard."
- 31 profiles in use (28 standard + 3 drafts). The standard "Ruckus ICX switches" profile collects
  110 metrics (the selector's 23 picked metrics + 87 from its applied base profiles); the customer's
  four IF-MIB counters make it 114 with 4 custom (05a's `selectionCounts`).
- Reuse unchanged: 05a's `editorTargetFor`, `saveCustomizedProfile`, `resetToStandard`,
  `CustomizedProfile`; 04a's `POLLING_CHOICES`, `effectiveMonitoring`; 04b's `ReviewTabs` (with
  `?tab=`), `Select`, `Button`, `Modal`.
- Same rules as before: saved state JSON-safe, normalizers repair field by field, value lists
  exhaustive; theme tokens + inline styles; no "kTranslate" or "Kentik" in the UI; no Write/Edit over
  ~80 lines; ≤200 lines per Read; never Read `docs/reference/selector.html` or the files under
  `public/profile-editor/`; `tail -n 40` on output.

## Decisions (mine, where the spec is silent)

- Saved: `profiles.polling: Record<profileId, PollingSeconds>` holds only intervals that aren't 60
  s (a draft's profile id is its draft model id). A device's polling is its own override, else its
  profile's interval, else 60.
- Rows: every profile with at least one found device, plus any Customized profile (even with no
  device found now). Order: the drafts in `DRAFT_MODELS` order, then standard profiles by devices
  descending, then by name.
- Columns: Profile (name), Used by ("1,240 devices" with the model on a muted second line),
  Metrics ("110", or "114 · 4 custom" for a Customized profile), Polling (a `Select` per row
  labelled "Polling interval for <profile>", label hidden, options 30 s, 60 s, 120 s, 300 s),
  Source, and actions.
- Source: "Standard"; "Customized · your account"; "Draft · PR #482 open · your account" (each
  draft its own PR). A Customized draft reads "Customized · your account" with "Draft · PR #482
  open" muted under it. A profile is Customized when it has a saved Customized selection or an
  interval other than 60 s (§4: "a standard profile with the customer's changes, such as added or
  removed metrics or a different polling interval"); with only the interval changed its metrics
  read as the base's, 0 custom.
- Actions: "Customize" where `editorTargetFor` can open a standard or Customized profile; "View
  draft" for a draft; "Reset to standard" for a Customized standard profile and "Reset to draft"
  for a Customized draft (both remove the saved selection and the interval override), each confirmed in a `Modal` ("Reset <profile>?" / "Your changes are
  removed from your account." / danger "Reset", ghost "Cancel"). Other rows have no action.
- Customize and View draft go to `/network-agent/profiles/<id>/edit?back=<this page's path with
  ?tab=profiles>`; the editor page's "Saved to your account" notice (router state) shows above the
  table as a green `role="status"` line until the next navigation.
- Draft metric counts live in `DRAFT_MODELS` (`metrics`), checked by a test against each draft's
  data file and its starting selection (05a's `selectionCounts`); "Ruckus ICX switches" becomes 110
  in `STANDARD_PROFILES`.
- The Profiles page (`/network-agent/profiles`): the existing empty state until discovery is done,
  then h1 "Profiles", "Back to setup" while setup is in progress (as the Devices page), and the
  table. Phase 06 adds the unrecognized devices list under it.

## Review Focus

- A profile's new interval shows in the Devices table for its devices without an override, while a
  device override still wins (Task 1).
- Reset to standard → "Standard", "110", and Customize reopens from the 41 picks (Tasks 2–3).
- A Customized profile whose devices aren't found by a narrower scan is still listed (Task 2).
- Saved `polling` with an unknown profile id or 45 s → those entries dropped (Task 1).
- Back from the editor → step 4 reopens on Profiles with "Saved to your account" (Task 4).

---
### Task 1: Profile polling, and the Devices table follows it

**Files:**
- Modify: `types.ts` (`ProfilesState.polling`), `data/networkAgentStore.ts`, `data/normalizeProfiles.ts`,
  `data/networkAgentStore.test.ts`, `logic/deviceRows.ts` (+ test)
- Create: `src/features/network-agent/logic/profiles.ts` (+ `profiles.test.ts`)

**Interfaces:**
- Consumes: 05a's `profiles` slice; `POLLING_CHOICES`, `PollingSeconds` (`logic/devices.ts`);
  `STANDARD_PROFILES`, `DRAFT_MODELS`.
- Produces: `ProfilesState { customized; polling: Partial<Record<string, PollingSeconds>> }`
  (initial `{}`); in `logic/profiles.ts`: `profileIdOf(device): string` (its `profileId`, else its
  `draftModelId`), `profilePolling(s, profileId): PollingSeconds` (60 when unset),
  `setProfilePolling(s, profileId, seconds: PollingSeconds | null)` (60 or null removes; the same
  state when nothing changes; unknown profile ids ignored). `effectiveMonitoring` and the Polling
  column use `profilePolling` for a device with no override, so the texts read "120 s" (profile)
  vs "120 s · device".

- [ ] **Step 1: Write the failing tests**: `sets a profile's interval` (Ruckus ICX switches to 120 →
  its devices read "120 s", others "60 s"; back to 60 → `polling` is `{}`); `a device override
  still wins` (a Ruckus device at 30 s · device stays); `a draft's interval` (the LTE model's id);
  store: `repairs saved polling` (`{"ruckus-icx":120,"nope":60,"cisco-asa":45}` → only
  `ruckus-icx` kept), `a save without polling loads with {}`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic src/features/network-agent/data 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): set a profile's polling interval`.

### Task 2: The profiles table's rows

**Files:**
- Modify: `src/features/network-agent/logic/profiles.ts` (+ test), `data/profiles.ts`
  (+ `profiles.test.ts`: `metrics` on each draft model; Ruckus ICX switches 110)

**Interfaces:**
- Consumes: Task 1; `foundDevices`; 05a's `CustomizedProfile`, `editorTargetFor`; `formatCount`.
- Produces: `ProfileSource = 'standard' | 'customized' | 'draft'`; `ProfileRow { id; name; devices:
  number; model: string; metrics: number; customMetrics: number; polling: PollingSeconds; source:
  ProfileSource; draftPr: number | null; sourceText: string; draftNote: string | null; action:
  'customize' | 'view-draft' | null; reset: 'standard' | 'draft' | null }`;
  `profileRows(s): ReadonlyArray<ProfileRow>` (Decisions' rows and order; memoized per state). A
  Customized row's `metrics`/`customMetrics` come from its saved record (the base's with 0 custom
  when only the interval changed); a draft's from `DRAFT_MODELS[i].metrics` with 0 custom.
  `resetProfile(s, profileId)` removes the profile's saved selection and its interval override (the
  same state when there is neither).

- [ ] **Step 1: Write the failing tests**: `lists the 31 profiles in use` (done sample → 31 rows,
  the three drafts first, then standard by devices descending); `the Ruckus ICX switches row`
  (110 metrics, "Standard", action customize, no reset; at 120 s it reads "Customized · your
  account", 110 · 0 custom, reset 'standard'; `resetProfile` → "Standard" at 60 s); `a draft row` ("Draft · PR #482 open ·
  your account", view-draft); `a Customized profile` (save 114/4 → "114 · 4 custom" as numbers,
  "Customized · your account", reset 'standard'; reset → Standard 110 again); `a Customized draft`
  (draftNote "Draft · PR #482 open", reset 'draft'); `keeps a Customized profile with no device
  found` (targets only `10.10.0.0/16`); `draft metric counts match their data` (each draft's
  `metrics` equals `selectionCounts(data, startSelectionOf(data)).metrics`, reading the JSON
  through the untyped node helper of `editor/editorFiles.test.ts`; `startSelectionOf(oidData)` —
  added to `logic/profileEditor.ts` — is the file's own start: its `auto_selected` device OIDs and
  its applied base profiles).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/profiles src/features/network-agent/data 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): build the profiles table's rows`.

### Task 3: The Profiles tab

**Files:**
- Modify: `src/components/ui/Select.tsx` (+ a test): an optional `hideLabel` (the label stays in
  the accessibility tree, visually hidden, as `TextArea` does)
- Create: `src/features/network-agent/review/ProfilesTab.tsx` (+ `ProfilesTab.test.tsx`)

**Interfaces:**
- Consumes: Task 2 (`profileRows`, `resetProfile`), Task 1 (`setProfilePolling`);
  `POLLING_CHOICES`; `Select`, `Button`, `Modal`; `formatCount`; `useNavigate`, `useLocation`.
- Produces: `ProfilesTab()` — the table (`aria-label="Profiles"`) and the reset dialog as in
  Decisions; the notice from `location.state?.notice`.

- [ ] **Step 1: Write the failing tests** (render in `MemoryRouter`): `lists the profiles` (31
  rows; the Ruckus ICX switches row: "Ruckus ICX switches", its devices, "ICX 7150-48P", "110",
  "Standard", "Customize"); `sets a profile's interval from the table` (its select → 120 s →
  `profiles.polling['ruckus-icx']` 120); `Customize opens the editor` (location
  `/network-agent/profiles/ruckus-icx/edit?back=…`); `View draft on a draft row`; `resets a
  Customized profile after confirming` (seed a Customized record → "Reset to standard" → dialog →
  "Reset" → "Standard"; "Cancel" keeps it); `shows the saved notice` (router state `{ notice:
  'Saved to your account' }`).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/review/ProfilesTab src/components/ui 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): add the Profiles tab`.

### Task 4: Profiles in step 4 and on the Profiles page

**Files:**
- Modify: `src/features/network-agent/setup/StepReview.tsx` (+ test) — the Profiles tab shows
  `ProfilesTab`; `networkAgent.feature.tsx` (the `/network-agent/profiles` route)
- Create: `src/features/network-agent/review/ProfilesPage.tsx` (+ `ProfilesPage.test.tsx`)

**Interfaces:**
- Consumes: Task 3; 04b's `ReviewTabs` (`?tab=`); 05a's `ProfileEditorPage` (its `back` link).
- Produces: step 4's Profiles tab; `ProfilesPage()` as in Decisions.

- [ ] **Step 1: Write the failing tests**: `step 4's Profiles tab lists the profiles`; `back from
  the editor reopens Profiles` (start at the editor route with `back=/network-agent/setup/review?tab=profiles`,
  post a `save` message as 05a's page test does → step 4 with Profiles open and the notice);
  `the Profiles page` (empty state before discovery; after, h1 "Profiles" and the table; "Back to
  setup" while setup is in progress).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` → pass.
- [ ] **Step 5: Commit** `feat(network-agent): profiles in step 4 and on the Profiles page`.

**Phase wrap-up (controller):** in the app: step 4 → Profiles: 31 rows; set Ruckus ICX switches to
120 s and see its devices' polling in Devices; Customize → the editor → add the four IF-MIB counters
→ Save to your account → back on Profiles with "114 · 4 custom" and "Customized · your account";
Reset to standard; View draft on the LTE draft (convert buttons); the Profiles page after setup.
