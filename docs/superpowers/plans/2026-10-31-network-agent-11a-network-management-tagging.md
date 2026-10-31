# Network Agent 11a — Network management: module + Tagging rules Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the Network management feature module with its nav section and a Tagging rules page
where cross-source regex rules and custom tags are listed, added, edited and deleted, with a live
preview against device names from Network Agent, Cisco Meraki and Juniper Mist.

**Architecture:** New module `src/features/network-management/`. State persists through a small
generic helper, `src/lib/persistedStore.ts` (same cache-by-raw-string + shallow-merge rules as
`networkAgentStore.ts`). Rule matching is pure logic in `logic/`, reusing `compileRegex` from
`src/features/integrations/logic/tagging.ts`. Forms open in the shared `Modal`.

**Tech Stack:** React 18, TypeScript, react-router-dom 6, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` — §6 (intro,
Tagging rules), §9 (Network management sample data), §11 (nav), §12. Index:
`2026-10-31-network-agent-00-index.md`. Phase 11b (Sites & topology, wizard change) follows.

## Global Constraints

- Built in the worktree `/Users/jkarnik/Code/onboarding-network-management`, branch
  `network-management`. Phases 01–10 run in parallel on `network-agent-deployment`.
- Merge safety: don't modify `src/components/ui/*`, `src/features/network-agent/*`,
  `src/features/integrations/*` (except importing `compileRegex`), `src/app/*` (except Task 8),
  or any progress file. Only `git add` the files your task lists.
- UI says "Network Agent", "Cisco Meraki", "Juniper Mist". No "kTranslate". No randomness or
  network calls. Inline styles with theme tokens, like the existing components.
- Tags inside SNMP profiles are not edited here; the page says so and links to
  `/network-agent/profiles`.
- localStorage key `onboarding.networkManagement.v1`. Tests touching it start with
  `beforeEach(() => localStorage.clear())`.
- Agent work rules: no Write/Edit adds more than ~80 lines; read ≤200 lines per call; never open
  `docs/reference/selector.html` with Read; pipe test/build output through `tail -n 40`.

## Decisions (mine, where the spec is silent)

- The page starts with the two §9 sample rules (canned data, like the rest of Network
  management). The empty state shows once every rule is deleted. Reset (added in 11b) restores
  the samples.
- Every rule has a source filter: "All sources", "Juniper Mist only", "Cisco Meraki only",
  "Network Agent only". Custom tags pick devices by selection, by "all devices in these sources"
  (the spec's "by source"), or by IP range; or they pick metrics.
- The preview runs against 16 canned devices (13 match the sample regex, 3 don't). Regex rules
  need at least one named group, because group names become tag keys.
- "+ Add rule" opens a Modal: choose "Regex rule" or "Custom tag", then the form. Edit opens the
  same form prefilled. Delete removes the rule at once (the sample rules come back with Reset).
- A generic `createPersistedStore` lives in `src/lib/`. `networkAgentStore.ts` keeps its own copy
  until both branches merge; a later cleanup can switch it over.
- Registration in `src/app/registry.ts` is the last task. Before it, the controller merges
  `network-agent-deployment` into this branch so the registry edit doesn't conflict.

## Review Focus

- An invalid regex typed into the pattern field → inline error, no crash, preview paused (Task 3, 6).
- A pattern with no named groups → can't save, with the reason shown (Task 6).
- An IP range like `10.64.0.0/33` or `banana` for a custom tag → error, can't save (Task 4, 7).
- Deleting the last rule → empty state with "+ Add rule" (Task 5).
- Saved state that is corrupt or from an older shape → loads defaults (Task 1, 2).

## Files

| File | Responsibility |
|---|---|
| `src/lib/persistedStore.ts` | Generic localStorage store + React hook |
| `src/features/network-management/types.ts` | Sources, rules, targets |
| `src/features/network-management/data/sampleData.ts` | Sources, 16 devices, metric groups, 2 sample rules |
| `src/features/network-management/data/networkManagementStore.ts` | Store instance + rule list reducers |
| `src/features/network-management/logic/regexRules.ts` | Apply a regex rule, preview |
| `src/features/network-management/logic/customTags.ts` | Custom tag targets, CIDR check, summary |
| `src/features/network-management/tagging/TaggingRulesPage.tsx`, `RuleCard.tsx` | Page, list, empty state |
| `src/features/network-management/tagging/RegexRuleForm.tsx`, `RulePreviewTable.tsx` | Regex form + live preview |
| `src/features/network-management/tagging/CustomTagForm.tsx` | Custom tag form |
| `src/features/network-management/networkManagement.feature.tsx` | Manifest, nav, sites placeholder |

---
### Task 1: Generic persisted store

**Files:**
- Create: `src/lib/persistedStore.ts`
- Test: `src/lib/persistedStore.test.ts`

**Interfaces:**
- Produces: `interface PersistedStore<T> { get(): T; update(fn: (s: T) => T): void; subscribe(listener: () => void): () => void; reset(): void }`,
  `createPersistedStore<T extends object>(key: string, initial: () => T): PersistedStore<T>`,
  `usePersistedStore<T>(store: PersistedStore<T>): T` (`useSyncExternalStore(store.subscribe, store.get)`).

- [ ] **Step 1: Write the failing tests**
  - `returns the initial state when nothing is saved`.
  - `update persists, notifies once, and skips results that are the same object`.
  - `loads the initial state for corrupt or non-object saved values` (`'{not json'`, `'null'`, `'[]'`, `'42'`).
  - `shallow-merges partial saved state over the initial state`.
  - `get returns the same object until the saved string changes`.
  - `reset clears the key and notifies`.
  - `usePersistedStore re-renders on updates` (`renderHook` + `act`).
  - `stores with different keys don't share state`.
- [ ] **Step 2: Run** `npx vitest run src/lib 2>&1 | tail -n 40` → FAIL (module missing).
- [ ] **Step 3: Implement.** Cache by the raw localStorage string; parse inside try/catch;
  accept only plain objects; `{ ...initial(), ...saved }`. `update` writes `JSON.stringify(next)`,
  refreshes the cache directly, and notifies, unless `fn` returned its input.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(lib): add generic persisted localStorage store`.

### Task 2: Types, sample data and the Network management store

**Files:**
- Create: `src/features/network-management/types.ts`, `src/features/network-management/data/sampleData.ts`,
  `src/features/network-management/data/networkManagementStore.ts`
- Test: `src/features/network-management/data/networkManagementStore.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces (types): `SourceId = 'network-agent' | 'cisco-meraki' | 'juniper-mist'`;
  `SourceFilter = 'all' | SourceId`; `SampleDevice { hostname; source: SourceId; ip }`;
  `RegexRule { id; kind: 'regex'; name; source: SourceFilter; pattern; valueMaps: Record<string, Record<string, string>> }`;
  `CustomTagTarget = { kind: 'devices'; by: 'selection'; hostnames: string[] } | { kind: 'devices'; by: 'source' } | { kind: 'devices'; by: 'range'; cidr: string } | { kind: 'metrics'; metrics: string[] }`;
  `CustomTagRule { id; kind: 'custom'; name; source: SourceFilter; key; value; target: CustomTagTarget }`;
  `NmRule = RegexRule | CustomTagRule`; `NewRule` = `NmRule` without `id`, distributed over the
  union (`T extends unknown ? Omit<T, 'id'> : never`); `NetworkManagementState { rules: NmRule[]; nextRuleSeq: number }`.
- Produces (sample data): `SOURCES` = `network-agent` "Network Agent", `cisco-meraki` "Cisco
  Meraki", `juniper-mist` "Juniper Mist"; `SOURCE_FILTER_OPTIONS` = `all` "All sources",
  `juniper-mist` "Juniper Mist only", `cisco-meraki` "Cisco Meraki only", `network-agent`
  "Network Agent only"; `SAMPLE_DEVICES` (hostname · source · ip, in this order):
  `TX-DAL-STR405-SW1` NA 10.64.12.10 · `TX-DAL-STR405-UPS1` NA 10.64.12.20 · `NY-NYC-HQ01-RTR1` NA
  10.10.24.1 · `NY-NYC-HQ01-PH12` NA 10.10.25.112 · `TX-DAL-DC01-FW2` NA 10.10.0.2 ·
  `NJ-SEC-DC02-SW14` NA 10.10.16.14 · `GA-ATL-STR233-PDU1` NA 10.64.20.30 · `OH-CLE-STR118-LTE1`
  NA 10.64.8.5 · `printer-3f-east` NA 10.10.26.40 · `lab-switch-old` NA 10.10.27.9 ·
  `CA-LAX-STR318-AP2` Meraki 10.64.16.70 · `FL-MIA-STR207-MX1` Meraki 10.64.4.1 ·
  `IL-CHI-STR150-MS1` Meraki 10.64.28.2 · `WA-SEA-STR420-AP1` Mist 10.64.24.66 ·
  `CO-DEN-STR377-AP3` Mist 10.64.0.67 · `Mist-AP-guest-12` Mist 10.64.60.90;
  `METRIC_GROUPS` = Optics [Optic receive power, Optic transmit power, Optic laser bias current],
  Interfaces [Interface in octets, Interface out octets, Interface errors], System [CPU
  utilization, Memory utilization, Temperature], Power [UPS battery charge, PDU outlet load];
  `TYPE_CODES` = SW Switch, MS Switch, RTR Router, FW Firewall, MX Firewall, AP Access point, UPS
  UPS, PDU PDU, LTE LTE backup router, PH IP phone;
  `SAMPLE_REGEX_PATTERN = '^(?<state>[A-Z]{2})-(?<city>[A-Z]{3})-(?<site>[A-Z]+\\d+)-(?<type>[A-Z]+)\\d*$'`
  (in TS source; the runtime string has single backslashes);
  `SAMPLE_RULES` = `rule-1` regex "Location and type from hostnames", source `all`,
  `SAMPLE_REGEX_PATTERN`, `valueMaps: { type: TYPE_CODES }`; `rule-2` custom "Optics team owns
  optic metrics", source `all`, key `owner`, value `optics-team`, target metrics [Optic receive
  power, Optic transmit power].
- Produces (store): `NETWORK_MANAGEMENT_KEY = 'onboarding.networkManagement.v1'`,
  `initialNmState()` (`rules: SAMPLE_RULES`, `nextRuleSeq: 3`), `nmStore`,
  `useNetworkManagement()`, `resetNetworkManagement()`, and reducers `addRule(s, rule: NewRule)`
  (id `rule-${nextRuleSeq}`, seq + 1), `updateRule(s, id, rule: NewRule)` (keeps id),
  `deleteRule(s, id)`; unknown ids return the same object.

- [ ] **Step 1: Write the failing tests**: `starts with the two sample rules`; `addRule assigns
  rule-3, then rule-4`; `updateRule keeps the id`; `deleteRule removes it`; `unknown ids are a
  no-op`; `reset restores the sample rules`; `sample devices: 16, three of them off-pattern`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-management 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** the three files.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-management): add types, sample data and store`.

### Task 3: Regex rule logic and preview

**Files:**
- Create: `src/features/network-management/logic/regexRules.ts`
- Test: `src/features/network-management/logic/regexRules.test.ts`

**Interfaces:**
- Consumes: Task 2 types and sample data; `compileRegex(pattern): RegExp | null` from
  `src/features/integrations/logic/tagging.ts` (case-insensitive; returns null when invalid).
- Produces: `namedGroups(pattern: string): string[]` (names in order, read from the pattern text
  with `/\(\?<([A-Za-z_]\w*)>/g`); `patternProblem(pattern: string): string | null` →
  `'Enter a pattern.'` | `"This isn't a valid regular expression."` |
  `'Add a named group, like (?<site>…), to create tags.'` | `null`;
  `applyRegexRule(rule: Pick<RegexRule, 'pattern' | 'valueMaps'>, hostname: string): Record<string, string> | null`
  (null when the pattern is invalid or doesn't match; each defined named group becomes a tag;
  `valueMaps[key]` turns a code into its readable value, otherwise the raw value stays);
  `devicesForSource(source: SourceFilter, devices: SampleDevice[]): SampleDevice[]`;
  `previewRegexRule(rule: Pick<RegexRule, 'pattern' | 'valueMaps' | 'source'>, devices: SampleDevice[]): { rows: Array<{ device: SampleDevice; tags: Record<string, string> | null }>; matched: number; total: number }`.

- [ ] **Step 1: Write the failing tests** (use `SAMPLE_RULES[0]` and `SAMPLE_DEVICES`)
  - `turns hostname parts into tags`: `TX-DAL-STR405-SW1` → `{ state: 'TX', city: 'DAL', site: 'STR405', type: 'Switch' }`.
  - `keeps unknown codes as they are` (valueMaps `{ type: {} }` → `type: 'SW'`).
  - `returns null for a non-matching name or an invalid pattern` (`printer-3f-east`; pattern `(`).
  - `previews matches and non-matches`: all sources → `matched` 13, `total` 16;
    `cisco-meraki` → 3 of 3; `juniper-mist` → 2 of 3.
  - `explains what is wrong with a pattern` (`''`, `'('`, `'^TX-'`, and null for the sample).
  - `lists named groups in order` (`['state', 'city', 'site', 'type']`).
- [ ] **Step 2: Run** `npx vitest run src/features/network-management/logic 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** the functions.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-management): add regex rule matching and preview`.

### Task 4: Custom tag logic

**Files:**
- Create: `src/features/network-management/logic/customTags.ts`
- Test: `src/features/network-management/logic/customTags.test.ts`

**Interfaces:**
- Consumes: Task 2; `devicesForSource` from Task 3; `SOURCES` labels.
- Produces: `parseCidr(cidr: string): { base: number; bits: number } | null` (IPv4 only; four
  octets 0–255, prefix 0–32, trimmed input); `ipInCidr(ip: string, cidr: string): boolean`;
  `customTagDevices(rule: Pick<CustomTagRule, 'source' | 'target'>, devices: SampleDevice[]): SampleDevice[]`
  (source filter first; `[]` for metric targets); `targetProblem(target: CustomTagTarget): string | null`
  → `'Pick at least one device.'` | `'Enter an IPv4 range like 10.64.0.0/16.'` |
  `'Pick at least one metric.'` | `null`; `describeCustomTag(rule: CustomTagRule): string` →
  `` `${key} = ${value} · ${what}` `` where `what` is `Metrics: <names joined by ", ">`,
  `<n> selected device(s)`, `All devices from <source label or "all sources">`, or
  `Devices in <cidr>`.

- [ ] **Step 1: Write the failing tests**
  - `parses IPv4 ranges and rejects bad ones` (`10.64.0.0/16` ok; `10.64.0.0/33`, `banana`,
    `300.1.1.1/8`, `10.64.0/16` → null).
  - `checks whether an IP is in a range` (`10.64.12.10` in `10.64.0.0/16`; `10.10.0.2` not).
  - `finds the devices a custom tag applies to`: range `10.64.0.0/16`, all sources → 10;
    same range, `juniper-mist` → 3; by source `cisco-meraki` → 3; by source `all` → 16;
    selection of 2 hostnames → 2; metrics → 0.
  - `explains what is missing from a target` (empty selection, `banana`, empty metrics, valid → null).
  - `describes the sample custom tag`: `'owner = optics-team · Metrics: Optic receive power, Optic transmit power'`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-management/logic 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** the functions.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-management): add custom tag targeting`.

### Task 5: Tagging rules page, rule cards and empty state

**Files:**
- Create: `src/features/network-management/tagging/TaggingRulesPage.tsx`, `src/features/network-management/tagging/RuleCard.tsx`
- Test: `src/features/network-management/tagging/TaggingRulesPage.test.tsx` (render in `MemoryRouter`)

**Interfaces:**
- Consumes: Tasks 2–4.
- Produces: `TaggingRulesPage()` — h1 "Tagging rules"; the line "One set of rules for devices
  from every source: Network Agent, Cisco Meraki and Juniper Mist. Rules tag existing devices and
  new ones from discovery or vendor sync."; a muted note "Tags inside an SNMP profile are edited
  in the Network Agent's profile editor." with a `Link` "Go to profiles" → `/network-agent/profiles`;
  a header "+ Add rule" button (`onAdd` is a no-op until Task 6); the rule list; and when there
  are no rules, the empty state: h2 "No tagging rules yet", "Rules turn hostname parts into tags
  and add custom tags to devices and metrics, across every source.", and "+ Add rule".
  `RuleCard({ rule, onEdit, onDelete })` — name; a "Regex rule" or "Custom tag" badge; the source
  filter label; for regex rules the pattern in `<code>`, "Tags: state, city, site, type" (from
  `namedGroups`) and "Matches 13 of 16 devices" (from `previewRegexRule`); for custom tags
  `describeCustomTag(rule)` plus, for device targets, "Applies to N devices"; ghost buttons with
  `aria-label`s `Edit <name>` and `Delete <name>`.

- [ ] **Step 1: Write the failing tests**
  - `lists the sample rules with their summaries` (both names, both badges, "Matches 13 of 16
    devices", the custom tag description).
  - `points profile tags to the Network Agent` (link `href` is `/network-agent/profiles`).
  - `deleting every rule shows the empty state` (delete both → "No tagging rules yet" and a
    "+ Add rule" button; the store has no rules).
- [ ] **Step 2: Run** `npx vitest run src/features/network-management/tagging 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** both components; Delete calls `nmStore.update((s) => deleteRule(s, id))`.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-management): add tagging rules page`.

### Task 6: Regex rule form with live preview, and the add/edit modal

**Files:**
- Create: `src/features/network-management/tagging/RulePreviewTable.tsx`,
  `src/features/network-management/tagging/RegexRuleForm.tsx`, `src/features/network-management/tagging/RuleModal.tsx`
- Modify: `src/features/network-management/tagging/TaggingRulesPage.tsx` (open `RuleModal` from
  both "+ Add rule" buttons and from Edit)
- Test: `src/features/network-management/tagging/RegexRuleForm.test.tsx`; extend `TaggingRulesPage.test.tsx`

**Interfaces:**
- Consumes: Tasks 2, 3, 5; `Modal`, `TextField`, `Select`, `Button` from `src/components/ui/`.
- Produces: `RulePreviewTable({ rule }: { rule: Pick<RegexRule, 'pattern' | 'valueMaps' | 'source'> })`
  — "Enter a pattern to preview matches." when empty; "Fix the pattern to see matches." when
  `patternProblem` is set; otherwise "Matches {matched} of {total} devices" and a table
  (Hostname · Source · Tags as `key: value` chips, or a muted "No match").
  `RegexRuleForm({ initial, onSave, onCancel }: { initial?: RegexRule; onSave: (rule: NewRule) => void; onCancel: () => void })`
  — TextField "Rule name"; Select "Apply to devices from" (`SOURCE_FILTER_OPTIONS`); TextField
  "Pattern (regex)" (placeholder `SAMPLE_REGEX_PATTERN`, error = `patternProblem` once
  non-empty) with a "Regex tagging hints ↗" link to `/regex-hints.html` (new tab); a "Readable
  values" list of `tag · CODE → value` rows with a ✕ each, and an add row (Select "Tag" from
  `namedGroups`, TextField "Code", TextField "Value", Button "Add value"); the live
  `RulePreviewTable`; Buttons "Save rule" (disabled until the name is set and
  `patternProblem` is null) and "Cancel".
  `RuleModal({ editing, onClose }: { editing?: NmRule; onClose: () => void })` — Modal (width
  `min(900px, 94vw)`), title "Add tagging rule" or "Edit rule". New: two choices, "Regex rule"
  ("Turn hostname parts into tags, like TX-DAL-STR405-SW1 → state TX, city DAL, site STR405, type
  Switch.") and "Custom tag" ("Add a tag to devices — picked, by source or by IP range — or to
  metrics."), the latter disabled until Task 7. Saving runs `addRule` or `updateRule` and closes.

- [ ] **Step 1: Write the failing tests** (enter regex text with `user.click(field)` then
  `user.paste(text)`; `user.type` treats `[` and `{` as key syntax)
  - `previews matches and non-matches as you type` (paste the sample pattern → "Matches 13 of 16
    devices", "No match" rows, `site: STR405` chip without mappings).
  - `explains why a pattern can't be saved` (`(` → invalid message, Save disabled; `^TX-` →
    named-group message).
  - `maps short codes to readable values` (add `type` · `SW` → `Switch` → a `type: Switch` chip).
  - Page: `adds a regex rule` (+ Add rule → Regex rule → name + pattern → Save rule → new card,
    store has `rule-3`) and `edits a rule in place` (Edit the sample regex rule → name prefilled →
    rename → card shows the new name, id unchanged).
- [ ] **Step 2: Run** `npx vitest run src/features/network-management/tagging 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** the three components and the page wiring.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-management): add regex rule form with live preview`.

### Task 7: Custom tag form

**Files:**
- Create: `src/features/network-management/tagging/CustomTagForm.tsx`
- Modify: `src/features/network-management/tagging/RuleModal.tsx` (enable "Custom tag"; edit custom rules with it)
- Test: `src/features/network-management/tagging/CustomTagForm.test.tsx`; extend `TaggingRulesPage.test.tsx`

**Interfaces:**
- Consumes: Tasks 2, 4, 6; `Checkbox`, `TextField`, `Select`, `Button`.
- Produces: `CustomTagForm({ initial, onSave, onCancel }: { initial?: CustomTagRule; onSave: (rule: NewRule) => void; onCancel: () => void })`
  — TextField "Rule name"; Select "Apply to devices from"; TextField "Tag key" (placeholder
  "owner") and "Tag value" (placeholder "optics-team"); radios "Devices" / "Metrics".
  Devices: Select "Choose devices" with "Pick devices" (`selection`, a Checkbox per device from
  `devicesForSource`, labelled with the hostname), "All devices in these sources" (`source`) and
  "IP range" (`range`, TextField "IP range", placeholder `10.64.0.0/16`, error from
  `targetProblem` once non-empty). Metrics: per `METRIC_GROUPS` group a group Checkbox (checked
  when all, indeterminate when some) and a Checkbox per metric. A summary line "Applies to N
  devices" or "Applies to N metrics". Buttons "Save tag" (disabled until name, key and value are
  set and `targetProblem` is null) and "Cancel".

- [ ] **Step 1: Write the failing tests**
  - `tags devices in an IP range and counts them` (Devices → IP range → paste `10.64.0.0/16` →
    "Applies to 10 devices"; switch the source to "Juniper Mist only" → "Applies to 3 devices").
  - `rejects a bad range` (`banana` → the range message, Save disabled).
  - `picks metrics by group` (check "Optics" → "Applies to 3 metrics"; uncheck one metric → the
    group checkbox is indeterminate).
  - Page: `adds a custom tag` (+ Add rule → Custom tag → name "Meraki gear owned by NetOps",
    "Cisco Meraki only", key `owner`, value `netops`, Devices → "All devices in these sources" →
    Save tag → card shows "owner = netops · All devices from Cisco Meraki" and "Applies to 3
    devices") and `edits the sample custom tag` (Edit → key "owner" prefilled, both optic metrics
    checked).
- [ ] **Step 2: Run** `npx vitest run src/features/network-management/tagging 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** the form and the modal changes.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-management): add custom tag form`.

### Task 8: Manifest, nav section and registration

**Precondition (controller):** merge `network-agent-deployment` into `network-management` first,
so the registry edit below lands on top of the Network Agent registration.

**Files:**
- Create: `src/features/network-management/networkManagement.feature.tsx`,
  `src/features/network-management/sites/SitesPlaceholder.tsx`
- Modify: `src/app/registry.ts` (add the feature), `src/app/registry.test.ts` (insert
  `'network-management'` right after `'network-agent'`, or after `'dashboard'` if the Network
  Agent isn't registered yet)
- Test: `src/features/network-management/networkManagement.feature.test.tsx`

**Interfaces:**
- Consumes: Task 5 `TaggingRulesPage`.
- Produces: `networkManagementFeature` — id `network-management`, order 15, routes
  `/network-management/tagging-rules` (`TaggingRulesPage`) and `/network-management/sites`
  (`SitesPlaceholder`: h1 "Sites & topology", "Sites appear after the topology job runs." —
  phase 11b replaces it); nav section "Network management" with links "Tagging rules" and
  "Sites & topology". No `background` or `demo` yet (11b adds them with the topology job).

- [ ] **Step 1: Write the failing test** in the style of `integrations.feature.test.tsx` (id,
  order 15, route paths, section label, link labels and targets).
- [ ] **Step 2: Run** `npx vitest run src/features/network-management src/app 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** the manifest and placeholder; register the feature.
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` → all pass.
- [ ] **Step 5: Commit** `feat(network-management): add nav section and register the module`.

**Phase wrap-up (controller):** `npm test`, `npm run build`, then in the running app open
Network management → Tagging rules: sample rules, add/edit/delete both kinds, live preview,
empty state; commit and update the progress file in the main checkout.
