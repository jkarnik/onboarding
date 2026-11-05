# Network Agent r2 10 — Network management: SD-WAN site names and notes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sites & topology names each site from its SD-WAN tags (a name tag, else a suggested name
from the tags' parts, else the site entity ID; a rename always wins), says where each name came
from, drops the hostname naming rule, and both Network management pages carry their notes.

**Architecture:** Network management only (`src/features/network-management/`). A data file holds
each sample site's SD-WAN tags and the canned suggestions; `logic/siteNaming.ts` is rewritten to
name a site from its tags; `logic/topology.ts`'s `sitesView` and a new summary line use it; the
naming rule's editor, state and normalizer go. Notes come from phase 02 (`NM_NOTES`,
`src/components/notes/`). Built in the worktree `/Users/jkarnik/Code/onboarding-r2-nm` (branch
`network-agent-r2-nm`) beside phases 03 onward; it touches no Network Agent file.

**Tech Stack:** React 18, TypeScript, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` — §8 (Tagging rules,
Sites & topology), §9 (Sites), §10 ("Run the topology job names sites as §8 describes"), §4 (the
two Network management notes). Mockup: `sites-and-live.html`, upper half.

## Global Constraints

- §8: "A site's name is the first of these that applies: 1. **The customer's rename.** It always
  wins and sticks across topology runs, as now. 2. **An SD-WAN tag that is a name**, such as
  `site_name`, used as is. 3. **A name suggested from the tags' parts**, such as `city=ATL` and
  `store=233` → "Atlanta Store 233". It's made by an LLM and marked **Suggested**. It's used as is,
  with no approval step, and can be renamed like any other. 4. **The site entity ID**, e.g.
  `site-str118`, when nothing can be worked out. It takes the place of today's "Needs a name"."
- §8: "A **Named from** column says which applied: "SD-WAN tag site_name", "SD-WAN tags city=ATL
  store=233" with the Suggested badge, "Renamed by you", or "No name in its SD-WAN tags · showing
  the site entity ID". Sites showing their entity ID are listed first". "The hostname naming rule
  goes: its editor, its preview, and the "121 sites named by the rule · 2 need a name" summary". "A
  summary like "123 sites · 118 named from SD-WAN tags · 3 suggested · 2 showing their entity ID"
  replaces it".
- §9: "of the 123 sites, 118 have a `site_name` SD-WAN tag, 3 have only parts (city and store
  number) and get a Suggested name, and 2 have no usable tags and show their entity ID (the two
  that needed a name before). The suggestions are canned, fixed text."
- §8 Tagging rules: "Unchanged, except that the second sample rule, "Optics team owns optic
  metrics", gets a note" (`NM_NOTES.taggingOptics`); Sites' note is `NM_NOTES.siteNames`.
- The rules in the index's "Rules for every task and subagent brief" (appended to each brief).

## Decisions (mine, where the spec is silent)

- **Tags.** `CITY_NAMES` maps every city code in `src/sample/acmeRetail.ts` to its city: DAL
  Dallas, HOU Houston, AUS Austin, LAX Los Angeles, SFO San Francisco, SDG San Diego, BUF Buffalo,
  ALB Albany, MIA Miami, ORL Orlando, TPA Tampa, ATL Atlanta, CHI Chicago, CLE Cleveland, CMH
  Columbus, SEA Seattle, DEN Denver, PHX Phoenix, LAS Las Vegas, BOS Boston, PHL Philadelphia, PIT
  Pittsburgh, DET Detroit, MSP Minneapolis, STL St. Louis, CLT Charlotte, BNA Nashville, PDX
  Portland, SLC Salt Lake City, NWK Newark, NYC New York, SEC Secaucus. A store's tags are
  `site_name` "<City> Store <number>" (e.g. "Dallas Store 405"), `city` its code and `store` its
  number; the HQ's `site_name` is "New York HQ", the data centers' "Dallas Data Center" and
  "Secaucus Data Center". The three sample stores GA-ATL-STR233, IL-CHI-STR150 and WA-SEA-STR420
  have only `city` and `store`. The two factory-named stores (the last two in `ACME_SITES`, whose
  example hostnames are `kiosk7` and `lab_switch_02`) have no tags.
- **Suggestions.** Canned, by site id: "Atlanta Store 233", "Chicago Store 150", "Seattle Store
  420" (the LLM's fixed output in the mock).
- **Rows.** `SiteRow` becomes `{ id, name: string, nameSource: 'you' | 'tag' | 'suggested' |
  'entity-id', namedFrom: string, devices, sources, lastUpdated }`. An entity-ID row's name is the
  site id. Rows with `entity-id` come first, the rest in sample order. Renames work as now (trimmed;
  blank clears).
- **Summary.** `sitesSummary(rows)`: "123 sites · 118 named from SD-WAN tags · 3 suggested · 2
  showing their entity ID", each count of what applies now, so a renamed site leaves its group and
  "· 1 renamed by you" is added (only when some site is renamed). Singular forms: "1 suggested",
  "1 showing its entity ID". A group of 0 is left out.
- **Table.** Columns Site · Named from · Devices · Sources · Last updated · (Rename). "Suggested" is a
  small pill after the Named from text (border `1px solid var(--amber)`, color `var(--amber)`,
  11 px, radius 999px, padding 0 6px). The entity ID shows in a monospace font.
- **Removed.** `NamingRuleEditor` and its test, the `naming` field of the state (a saved one is
  ignored), `DEFAULT_NAMING_RULE`, `setNamingRule` and the hostname functions of `siteNaming.ts`
  (`siteDevices` stays).
- **Notes.** Both pages put `NotesSwitch` at the right of their title row and their content in
  `NotesLayout`. Sites pins `siteNames` on the summary line above the table (a block `Noted`; ruling: nothing is pinned inside a table cell);
  Tagging rules pins `taggingOptics` on the card of the rule with id `rule-2` while it exists.

## Review Focus

- A suggested site renamed, then the rename cleared → back to its suggestion with the Suggested
  badge; the summary's counts follow (Task 2).
- A save from round 1 holding a `naming` rule and renames → loads, renames kept, rule ignored
  (Task 3).
- The two entity-ID sites listed first, then the rest in sample order, also after a topology run
  and after a reload (Task 2).
- An entity-ID site renamed → it leaves the top of the list and the focus stays on its Rename
  button (Task 3: the existing focus test, adapted).
- Notes off on Sites → no pin in the column heading and no gap beside the table (Task 4).

---

### Task 1: The sample sites' SD-WAN tags

**Files:**
- Create: `src/features/network-management/data/sdwanTags.ts` (+ `sdwanTags.test.ts`)

**Interfaces:**
- Consumes: `ACME_SITES`, `AcmeSite` (`src/sample/acmeRetail.ts`).
- Produces: `CITY_NAMES: Readonly<Record<string, string>>`; `siteTags(site: Readonly<AcmeSite>):
  Readonly<Record<string, string>>`; `SUGGESTED_NAMES: Readonly<Record<string, string>>` (by site
  id).

- [ ] **Step 1: Write the failing tests:** `118 sites have a site_name tag, 3 only parts, 2 none`;
  `a store's site_name is its city and number` (`site-str405` → "Dallas Store 405", `city` "DAL",
  `store` "405"); `the HQ and data centers have names` ("New York HQ", "Dallas Data Center",
  "Secaucus Data Center"); `Atlanta 233 has only its parts` (`{ city: 'ATL', store: '233' }`); `the
  two factory-named stores have no tags`; `every city code of the sample has a name`; `the canned
  suggestions name the three parts-only stores`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-management/data 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** Tags are worked out from each site's fields by fixed rules, not typed
  out per site; the exceptions are listed by site code.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-management): SD-WAN tags for the sample sites`.

### Task 2: Naming sites from their tags

**Files:**
- Modify: `src/features/network-management/logic/siteNaming.ts` (rewritten: tags in, name out),
  `logic/topology.ts` (`SiteRow`, `sitesView`, new `sitesSummary`)
- Test: `logic/siteNaming.test.ts`, `logic/topology.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces: `siteNameOf(renames: Readonly<Record<string, string>>, site: Readonly<AcmeSite>): {
  name: string; nameSource: 'you' | 'tag' | 'suggested' | 'entity-id'; namedFrom: string }`;
  `siteDevices(site)` (kept); `SiteRow` as in Decisions; `sitesSummary(rows: readonly SiteRow[]):
  string`.

- [ ] **Step 1: Write the failing tests:** `a site_name tag is used as is` (namedFrom "SD-WAN tag
  site_name"); `parts get the canned suggestion` (`site-str233` → "Atlanta Store 233", source
  `suggested`, namedFrom "SD-WAN tags city=ATL store=233"); `no tags shows the entity ID` (name =
  the site id, namedFrom "No name in its SD-WAN tags · showing the site entity ID"); `a rename wins
  over all three` (namedFrom "Renamed by you"); `entity-ID sites are listed first, the rest in
  sample order`; `the summary counts what applies now` (fresh: "123 sites · 118 named from SD-WAN
  tags · 3 suggested · 2 showing their entity ID"; one suggested site renamed: "123 sites · 118
  named from SD-WAN tags · 2 suggested · 2 showing their entity ID · 1 renamed by you"; singular
  forms with one of each); replace the hostname-rule tests of both files.
- [ ] **Step 2: Run** `npx vitest run src/features/network-management/logic 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** `sitesView` keeps its signature and stays empty before the first run.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-management): name sites from their SD-WAN tags`.

### Task 3: The Sites page without the naming rule

**Files:**
- Modify: `src/features/network-management/sites/SitesPage.tsx`, `sites/SitesTable.tsx`,
  `types.ts` (drop `naming`), `data/networkManagementStore.ts`, `data/normalize.ts`,
  `logic/topology.ts` (drop `setNamingRule`)
- Delete: `sites/NamingRuleEditor.tsx` and its test
- Test: `sites/SitesPage.test.tsx`, `sites/SitesTable.test.tsx`, `data/normalize.test.ts`,
  `data/networkManagementStore.test.ts`

**Interfaces:**
- Consumes: Task 2's `SiteRow`, `sitesView`, `sitesSummary`.

- [ ] **Step 1: Write the failing tests:** `lists the sites with where each name came from` (after a
  run: a "Named from" column; row 1 the first entity-ID site; the Atlanta row "Atlanta Store 233"
  with "SD-WAN tags city=ATL store=233" and a "Suggested" badge); `the summary replaces the rule's`
  (the line from `sitesSummary`, no "named by the rule", no naming editor); `renaming a suggested
  site shows Renamed by you, and clearing it brings the suggestion back`; `an entity-ID site that
  gets a name leaves the top of the list and keeps the focus` (adapts `a site that gets a name drops
  out of the top of the list and keeps the focus`); normalizer `a save with a naming rule still
  loads, without it` (renames kept).
- [ ] **Step 2: Run** `npx vitest run src/features/network-management 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** with the Decisions' columns and badge.
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-management): sites say where their names come from`.

### Task 4: Notes on Tagging rules and Sites

**Files:**
- Modify: `src/features/network-management/sites/SitesPage.tsx`, `sites/SitesTable.tsx`,
  `tagging/TaggingRulesPage.tsx`
- Test: `sites/SitesPage.test.tsx`, `tagging/TaggingRulesPage.test.tsx`

**Interfaces:**
- Consumes: phase 02's `NotesSwitch`, `NotesLayout`, `Noted`, `setNotesOn`; `NM_NOTES`.

- [ ] **Step 1: Write the failing tests:** `Sites pins the naming note on the summary line`
  (after a run: "Note 1" on the summary and an aside "Note 1: Site names"; nothing in the table); `Tagging rules pins the
  optics note on the second sample rule` (an aside "Note 1: Optics team owns optic metrics"; after
  deleting that rule, no note); `both pages have the Notes switch, and off hides the notes`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-management 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → PASS, then `npm run build 2>&1 | tail -n 40`.
- [ ] **Step 5: Commit** `feat(network-management): notes on Tagging rules and Sites`.

## Phase end

In the worktree: `npm test`, `npm run build` (each `| tail -n 40`); in its running app (port 5174):
Network management → Sites & topology → Run now → the two entity-ID sites first, Atlanta 233
Suggested, rename and clear one; Tagging rules shows the optics note; notes on and off. Merge
`network-agent-deployment` in, run the suite, merge back; update the progress file.
