# Network Agent 11b — Network management: Sites & topology Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the Sites & topology page: a background topology job (status strip, Run now,
6-hour schedule), the 123 canned Acme Retail sites, a site naming rule with a live preview and
summary, and site renames that stick — plus Network management's Demo controls section.

**Architecture:** A shared, deterministic Acme Retail site list in `src/sample/acmeRetail.ts`
(reused later by the Network Agent's discovery so hostnames match). Network management gains
`topology`, `naming` and `renames` state slices with pure logic in `logic/topology.ts` and
`logic/siteNaming.ts`, a 500 ms background ticker, and a `demo` section in its manifest.

**Tech Stack:** React 18, TypeScript, react-router-dom 6, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` — §6 intro + Sites &
topology, §9 (hostnames, Network management), §10 ("run the topology job", reset), §12.

## Global Constraints

- Built in the worktree `/Users/jkarnik/Code/onboarding-network-management`, branch
  `network-management`. Phases 02+ run in parallel on `network-agent-deployment`. Don't modify
  `src/components/ui/*`, `src/features/network-agent/*`, `src/features/integrations/*`, `src/app/*`
  or progress files. Only `git add` the files your task lists.
- The topology job runs in the background, separately from any onboarding; it combines Juniper
  Mist, Cisco Meraki and the Network Agent (incl. LLDP/CDP neighbors) and creates sites. No
  topology map; sites can be renamed or named by rule, not merged or split (spec §6, §12).
- Status strip: last run, next run, sources included, **Run now**; default schedule every 6 hours.
- Sites list columns: name, devices, sources (e.g. "Network Agent · Cisco Meraki"), last updated.
- Naming rule copy: "Name each site from its devices' hostnames: use parts [1] to [3] split on
  [-]", or a regex pattern; preview shows example hostname → site name → devices; summary reads
  exactly "121 sites named by the rule · 2 need a name" for the sample.
- Before the first run the page says "Sites appear after the topology job runs" and offers Run now.
- Sample: 123 sites — HQ `NY-NYC-HQ01`, data centers `TX-DAL-DC01` and `NJ-SEC-DC02`, 120 stores
  `STATE-CITY-STR###`; 2 need a name; 3 sources; Network Agent devices total 9,870 (spec §9).
- Changed saved shapes get defaults (11c adds `nmStore`'s normalizer). No randomness. Same UI and
  agent rules as before (theme tokens, inline styles; no Write/Edit over ~80 lines; ≤200 lines per
  Read; never Read `docs/reference/selector.html`; `tail -n 40` on output).

## Decisions (mine, where the spec is silent)

- Network Agent device counts per site, consistent with the §9 collector plan: HQ 640,
  `TX-DAL-DC01` 1,420 (`10.10.0.0/20`), `NJ-SEC-DC02` 860 (`10.10.16.0/21`), stores 6,950 in total
  (8 store blocks of 868, 852, 846, 840, 832, 830, 826, 824 over 15/15/15/15/14/14/14/14 stores,
  then 4 stores × 58 in `10.64.60.0/24`).
- The two sites that need a name are stores whose devices kept factory-style hostnames (`kiosk7`,
  `lab_switch_02`): fewer than three `-` parts, so no rule names them until the customer does.
- Meraki or Mist access points join some stores (4 Meraki or 3 Mist devices); HQ adds 12 Meraki
  devices. Sites list "devices" = all sources.
- The job takes 4 ticks (2 s) and shows "Running… combining Network Agent, Cisco Meraki and
  Juniper Mist". After a run: "Last run: just now · Next run: in 6 hours". Before: "Last run:
  never · Next run: in 6 hours".
- Reset (Demo controls) restores the sample tagging rules, clears sites, renames and the naming rule.

## Review Focus

- Naming rule "parts 2 to 5" on a 4-part hostname → no name (not a partial name) (Task 2).
- An invalid regex in the naming rule → inline error, preview paused, sites keep their old names (Tasks 2, 5).
- Saving a blank rename → the rename is cleared and the rule's name (or "Needs a name") comes back (Tasks 3, 7).
- Running the job twice → renames survive; site count stays 123 (Task 3).
- Reset while the job is running → page shows the before-first-run state (Tasks 3, 4).

## Files

| File | Responsibility |
|---|---|
| `src/sample/acmeRetail.ts` | Shared 123-site list with counts, sources, example hostnames |
| `src/features/network-management/logic/siteNaming.ts` | Naming rule → site name; preview + summary |
| `src/features/network-management/logic/topology.ts`, `types.ts`, `data/networkManagementStore.ts` | Slices, reducers, ticker step |
| `src/features/network-management/NetworkManagementRuntime.tsx`, `NetworkManagementDemoControls.tsx`, `networkManagement.feature.tsx` | Ticker, demo section, wiring |
| `src/features/network-management/sites/SitesPage.tsx`, `TopologyStatus.tsx`, `SitesTable.tsx` | Page, strip, list + rename |
| `src/features/network-management/sites/NamingRuleEditor.tsx` | Rule editor, preview, summary |

---
### Task 1: Shared Acme Retail site list

**Files:**
- Create: `src/sample/acmeRetail.ts`
- Test: `src/sample/acmeRetail.test.ts`

**Interfaces:**
- Produces: `SiteKind = 'hq' | 'datacenter' | 'store'`; `SiteSource = 'network-agent' | 'cisco-meraki' | 'juniper-mist'`;
  `AcmeSite { id; kind; state; city; code; hostnameExample; naDevices; merakiDevices; mistDevices; sources: SiteSource[] }`
  (`id` = `site-${code.toLowerCase()}`); `STORE_BLOCKS: Array<{ cidr; stores; devices }>` =
  `10.64.0.0/22` 15/868, `10.64.4.0/22` 15/852, `10.64.8.0/22` 15/846, `10.64.12.0/22` 15/840,
  `10.64.16.0/22` 14/832, `10.64.20.0/22` 14/830, `10.64.24.0/22` 14/826, `10.64.28.0/22` 14/824,
  `10.64.60.0/24` 4/232; `ACME_SITES: AcmeSite[]` (123, in this order):
  - HQ `NY-NYC` `HQ01`, example `NY-NYC-HQ01-RTR1`, 640 NA + 12 Meraki; then `TX-DAL` `DC01`
    (`TX-DAL-DC01-FW2`, 1,420 NA) and `NJ-SEC` `DC02` (`NJ-SEC-DC02-SW14`, 860 NA).
  - 120 stores, example `${state}-${city}-${code}-SW1`. The first eight are exactly `TX-DAL-STR405`,
    `GA-ATL-STR233`, `OH-CLE-STR118` (NA only), `CA-LAX-STR318`, `FL-MIA-STR207`,
    `IL-CHI-STR150` (+ 4 Meraki each), `WA-SEA-STR420`, `CO-DEN-STR377` (+ 3 Mist each). The next
    112 cycle through `CITIES` (`TX-DAL TX-HOU TX-AUS CA-LAX CA-SFO CA-SDG NY-BUF NY-ALB FL-MIA
    FL-ORL FL-TPA GA-ATL IL-CHI OH-CLE OH-CMH WA-SEA CO-DEN AZ-PHX NV-LAS MA-BOS PA-PHL PA-PIT
    MI-DET MN-MSP MO-STL NC-CLT TN-BNA OR-PDX UT-SLC NJ-NWK`) with numbers `STR101`, `STR102`, …
    skipping the eight numbers above; the j-th of them (0-based) adds 4 Meraki when `j % 3 === 0`,
    3 Mist when `j % 3 === 1`. The last two stores instead use examples `kiosk7` and
    `lab_switch_02` and are NA only.
  - Store NA counts fill `STORE_BLOCKS` in order; within a block the remainder goes to the first
    stores (868 over 15 → 13 × 58 + 2 × 57).

- [ ] **Step 1: Write the failing tests**: `has 123 sites: 1 HQ, 2 data centers, 120 stores`;
  `Network Agent devices add up to 9,870`; `each store block's stores add up to its devices`;
  `the eight sample stores are present with their sources`; `ids and codes are unique`;
  `exactly two example hostnames have fewer than three dash-separated parts`.
- [ ] **Step 2: Run** `npx vitest run src/sample 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** with a small deterministic builder (no randomness).
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(sample): add the shared Acme Retail site list`.

### Task 2: Site naming logic

**Files:**
- Create: `src/features/network-management/logic/siteNaming.ts`
- Test: `src/features/network-management/logic/siteNaming.test.ts`

**Interfaces:**
- Consumes: Task 1; `compileRegex` from `src/features/integrations/logic/tagging.ts`.
- Produces: `NamingRule = { mode: 'parts'; from: number; to: number; separator: string } | { mode: 'regex'; pattern: string }`;
  `DEFAULT_NAMING_RULE = { mode: 'parts', from: 1, to: 3, separator: '-' }`;
  `DEFAULT_NAMING_PATTERN = '^([A-Z]{2}-[A-Z]{3}-[A-Z]+\\d+)'` (runtime: one backslash);
  `siteNameFromHostname(rule, hostname): string | null` (parts: split on the separator, need at
  least `to` parts, join parts `from..to` with the separator; regex: a named group `site`, else
  group 1, else the whole match; null on no match or an invalid rule);
  `namingRuleProblem(rule): string | null` → `'Pick parts in order, like 1 to 3.'` |
  `'Enter a separator.'` | `"This isn't a valid regular expression."` | `null`;
  `previewNaming(rule, sites)` → `{ rows: Array<{ hostname; name: string | null; devices: number }>; named; unnamed }`
  (`devices` = all sources); `namingSummary(named, unnamed)` →
  `'121 sites named by the rule · 2 need a name'` (singular: `'1 site named by the rule · 1 needs a name'`).

- [ ] **Step 1: Write the failing tests**: default rule on `TX-DAL-STR405-SW1` → `TX-DAL-STR405`,
  on `kiosk7` → null; parts 2 to 5 on a 4-part name → null; regex default → `TX-DAL-STR405`;
  invalid regex → null + its problem; the sample summary is exactly the spec line.
- [ ] **Step 2: Run** `npx vitest run src/features/network-management/logic/siteNaming 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-management): add the site naming rule`.

### Task 3: Topology, naming and rename state

**Files:**
- Modify: `src/features/network-management/types.ts`, `data/networkManagementStore.ts` (+ test)
- Create: `src/features/network-management/logic/topology.ts`
- Test: `src/features/network-management/logic/topology.test.ts`

**Interfaces:**
- Consumes: Tasks 1, 2; `nmStore`.
- Produces (types): `TopologyState { status: 'never' | 'running' | 'done'; runTicks: number; runs: number }`;
  `NetworkManagementState` gains `topology: TopologyState`, `naming: NamingRule`,
  `renames: Record<string, string>` (initial `never`/0/0, `DEFAULT_NAMING_RULE`, `{}`).
- Produces (logic): `TOPOLOGY_RUN_TICKS = 4`; `TOPOLOGY_SOURCES_LABEL = 'Network Agent · Cisco Meraki · Juniper Mist'`;
  `runTopologyNow(s)` (→ running, runTicks 0; same object if already running);
  `advanceTopology(s)` (running: +1 tick; at 4 → `done`, runs + 1; otherwise same object);
  `setNamingRule(s, rule)`; `renameSite(s, id, name)` (trimmed; blank removes the rename);
  `sitesView(s): Array<{ id; name: string | null; nameSource: 'rule' | 'you' | null; devices: number; sources: string; lastUpdated: string }>`
  — `[]` until `runs > 0`; names from the rename, else the naming rule on `hostnameExample`;
  `sources` = labels joined with `' · '` in the `SiteSource` order above; `lastUpdated` `'Just now'`.

- [ ] **Step 1: Write the failing tests**: `a run takes four ticks`; `running twice keeps renames
  and 123 sites`; `a blank rename clears it`; `no sites before the first run`; `the default rule
  names 121 sites and leaves 2 unnamed`; `HQ lists Network Agent · Cisco Meraki`; store test:
  `reset returns to the never-run state with the sample rules`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-management 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-management): add topology job and site state`.

### Task 4: Ticker, Demo controls section and manifest wiring

**Files:**
- Create: `src/features/network-management/NetworkManagementRuntime.tsx`,
  `src/features/network-management/NetworkManagementDemoControls.tsx` (+ tests for both)
- Modify: `src/features/network-management/networkManagement.feature.tsx` (+ test)

**Interfaces:**
- Consumes: Task 3; the manifest fields `background` and `demo` (`src/app/types.ts`); `Button`.
- Produces: `NetworkManagementRuntime(): null` — `setInterval(() => nmStore.update(advanceTopology), 500)`,
  cleared on unmount. `NetworkManagementDemoControls()` — ghost Button "Run the topology job",
  `disabled={runTopologyNow(state) === state}`, styled like
  `src/features/network-agent/NetworkAgentDemoControls.tsx`. The manifest adds
  `background: NetworkManagementRuntime` and
  `demo: { label: 'Network management', Controls: NetworkManagementDemoControls, reset: resetNetworkManagement }`.

- [ ] **Step 1: Write the failing tests**: `ticks the topology job while mounted` (fake timers,
  4 × 500 ms → `done`); `the demo button starts the job and is disabled while it runs`; manifest
  test asserts `background` and `demo.label`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-management 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` → all pass.
- [ ] **Step 5: Commit** `feat(network-management): add topology ticker and demo controls`.

### Task 5: Sites & topology page, status strip and sites list

**Files:**
- Create: `src/features/network-management/sites/SitesPage.tsx`, `TopologyStatus.tsx`, `SitesTable.tsx`
- Modify: `networkManagement.feature.tsx` (route `/network-management/sites` → `SitesPage`); delete `sites/SitesPlaceholder.tsx`
- Test: `src/features/network-management/sites/SitesPage.test.tsx`

**Interfaces:**
- Consumes: Tasks 3, 4.
- Produces: `SitesPage()` — h1 "Sites & topology"; the line "A background topology job combines
  Juniper Mist, Cisco Meraki and the Network Agent, including LLDP/CDP neighbors, into one
  cross-vendor topology and creates sites from it."; `TopologyStatus` (a `var(--panel)` strip:
  "Last run: never" or "Last run: just now", "Next run: in 6 hours", "Sources:
  Network Agent · Cisco Meraki · Juniper Mist", primary "Run now"; while running, `role="status"`
  "Running… combining Network Agent, Cisco Meraki and Juniper Mist" and Run now disabled);
  before the first run, "Sites appear after the topology job runs" with its own "Run now";
  afterwards "123 sites" and `SitesTable` (columns Name · Devices · Sources · Last updated; an
  unnamed site shows "Needs a name" in amber; devices as `n.toLocaleString('en-US')`; a scroll box
  of max 520 px height so the strip stays visible).

- [ ] **Step 1: Write the failing tests**: `asks for the first run before showing sites`;
  `Run now shows the running state, then the sites` (drive with `nmStore.update(advanceTopology)`
  ×4 in `act`); `lists HQ with 652 devices and its sources`; `shows the two sites that need a
  name`; `reset while running returns to the first-run state`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-management/sites 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement**, swap the route, delete the placeholder (and its test if any).
- [ ] **Step 4: Run** `npx vitest run src/features/network-management 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-management): add the Sites & topology page`.

### Task 6: Naming rule editor with live preview

**Files:**
- Create: `src/features/network-management/sites/NamingRuleEditor.tsx` (+ test)
- Modify: `sites/SitesPage.tsx` (render the editor above the table once sites exist)

**Interfaces:**
- Consumes: Tasks 2, 3; `TextField`, `Select`.
- Produces: `NamingRuleEditor()` — h2 "Site names"; radios "Hostname parts" / "Regex pattern";
  parts mode reads as one sentence: "Name each site from its devices' hostnames: use parts"
  [number input "From part"] "to" [number input "To part"] "split on" [text input "Separator"];
  regex mode: TextField "Pattern" (prefilled `DEFAULT_NAMING_PATTERN`) with the
  `namingRuleProblem` error; a preview table (Example hostname → Site name → Devices) of the first
  5 sites plus both unnamed ones; and the `namingSummary` line. Edits live in a local draft; a
  valid draft is saved with `setNamingRule` at once, an invalid one is not saved (sites keep
  their last names).

- [ ] **Step 1: Write the failing tests**: `shows the default rule and the spec summary`;
  `changing parts updates names live` (from 1 to 2 → `TX-DAL`, summary changes);
  `an invalid regex shows an error and keeps the saved rule`; `switching to regex keeps 121 named`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-management/sites 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-management): add the site naming rule editor`.

### Task 7: Rename a site

**Files:**
- Modify: `src/features/network-management/sites/SitesTable.tsx` (+ test `SitesTable.test.tsx`)

**Interfaces:**
- Consumes: Task 3 `renameSite`.
- Produces: each row has a ghost "Rename" button (`aria-label` `Rename <name or "unnamed site">`);
  it swaps the name cell for a TextField "Site name" with "Save" and "Cancel". Saving trims; a
  blank save clears the rename. Renamed rows show a muted "Renamed" note; renames survive later
  topology runs.

- [ ] **Step 1: Write the failing tests**: `renames a site and keeps it after another run`;
  `names a site that needed one`; `a blank save brings back the rule name`; `cancel keeps the
  old name`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-management/sites 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` → pass.
- [ ] **Step 5: Commit** `feat(network-management): rename sites`.

**Phase wrap-up (controller):** tests, build, then in the worktree app: first-run state → Run
now → 123 sites → naming rule edits → rename → Demo controls "Run the topology job" and Reset;
commit; merge into `network-agent-deployment`; update the progress file there.
