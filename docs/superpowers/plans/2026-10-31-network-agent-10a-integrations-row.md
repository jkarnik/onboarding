# Network Agent 10a — Integrations row and the single catalog tile Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In the Integrations area, one Network Agent tile replaces the SNMP Metrics, NetFlow Logs
and Syslogs tiles and opens the Network Agent; the Integrations page lists the Network Agent setup
beside Mist and Meraki with its status, summary, Resume, Edit and Delete.

**Architecture:** A small summary API in `src/features/network-agent/logic/summary.ts` turns the
Network Agent's saved state into what the row shows; the integrations feature reads it (as Network
management already imports from integrations). `StatusPill` gains an optional label. Phase 10b (after
phases 07–09) replaces Edit's target with the setup summary and adds "Needs attention".

**Tech Stack:** React 18, TypeScript, react-router-dom 6, Vitest + Testing Library. No new deps.
Built in the worktree `/Users/jkarnik/Code/onboarding-network-management` on branch
`network-agent-integrations`, merged back into `network-agent-deployment` when done.

**Spec:** `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` — §11 "Integrations
catalog" and "Integrations page", §9 ("Integrations page row: Network Agent – Acme Retail
Production").

## Global Constraints

- Catalog: "In the "Agent Based Integrations" panel, one **Network Agent** tile replaces the SNMP
  Metrics, NetFlow Logs and Syslogs tiles. Its description reads "SNMP polling, NetFlow and syslog
  from one agent". It opens the Network Agent instead of the "coming soon" placeholder, or the
  overview if setup is already done. The direct vendor and CloudFlow tiles don't change. Update the
  catalog fixtures and tests to match (`fixtures.ts`, `CatalogModal.test.tsx`)." "Once a setup
  exists, the catalog tile opens it instead of starting a new one."
- Row: "The row shows the name, type "Network Agent", status, a summary ("9,870 devices · 3
  machines · flow + syslog") and when it was last updated." Status: "Setting up · step 3 of 6",
  grey, with **Resume**; "Running", green; "Needs attention", red (phase 10b/09). "**Edit** opens the
  setup summary" (10b). "**Delete** asks for confirmation ("This stops monitoring 9,870 devices and
  disconnects 3 machines. The saved setup and its history are deleted.") and, in the mock, resets
  the Network Agent to empty." One setup per account.
- Don't modify `src/features/network-agent/*` beyond the new `logic/summary.ts` (+ test) — phases
  05–09 change that feature on the main checkout at the same time. Only `git add` the task's files.
- Same UI and agent rules: theme tokens + inline styles; tests beside code with
  `beforeEach(() => localStorage.clear())`; no "kTranslate"; no Write/Edit over ~80 lines; ≤200
  lines per Read; never Read `docs/reference/selector.html`; `tail -n 40` on output.

## Decisions (mine, where the spec is silent)

- Row name "Network Agent – Acme Retail Production" (§9); type line "Network Agent"; last updated
  "2 min ago" like the other rows. Shown first in the list whenever the Network Agent isn't empty;
  the page's empty state shows only when there is neither an integration nor a Network Agent setup.
- Status: setup → grey "Setting up · step N of 6" with a ghost "Resume" to the saved step; live →
  green "Running"; `needsAttention(s)` (false until phase 09) → red "Needs attention".
- Summary: the found devices ("9,870 devices"), the connected machines ("3 machines", "1
  machine"), then "flow + syslog" / "flow" / "syslog" from step 2's answers, joined with " · ";
  parts with nothing to say are left out (before discovery: "1 machine · flow + syslog").
- Edit goes to the Network Agent's Overview (`/network-agent`) until 10b builds the setup summary.
- Delete's dialog: live → the spec's sentence with the current numbers; setting up → "This stops
  the setup in progress and disconnects 1 machine. The saved setup and its history are deleted."
  Confirming calls `resetNetworkAgent()`.
- The tile (`type: 'network-agent'`, panel `agent`, available) closes the catalog and goes to
  `/network-agent`, whose Overview starts setup, resumes it, or (after go live) shows the fleet.

## Review Focus

- A Network Agent setup with no Mist/Meraki integration → the row shows, not the empty state (Task 4).
- Delete while setting up vs. after go live → the right sentence; afterwards the row is gone and the
  tile starts a fresh setup (Tasks 1, 4).
- Flow off and syslog off in step 2 → the summary leaves that part out (Task 1).
- Old saved integrations still render; the vendor and CloudFlow tiles are unchanged (Task 2).
- Resume opens the saved step even when the summary shows no devices yet (Task 4).

---
### Task 1: The Network Agent's integration summary

**Files:**
- Create: `src/features/network-agent/logic/summary.ts` (+ `summary.test.ts`)

**Interfaces:**
- Consumes: `NetworkAgentState`; `SETUP_STEPS`, `stepIndex` (`logic/setup.ts`); `foundDevices`
  (`logic/discovery.ts`); `formatCount` (`logic/targets.ts`).
- Produces: `AgentIntegrationStatus = 'setup' | 'running' | 'attention'`;
  `AgentIntegration { name: string; status: AgentIntegrationStatus; statusLabel: string; summary:
  string; resumeStep: SetupStepKey | null; deleteMessage: string }`;
  `agentIntegration(s): AgentIntegration | null` (null while empty); `needsAttention(s): boolean`
  (false for now; phase 09 fills it in), all as in Decisions.

- [ ] **Step 1: Write the failing tests**: `nothing while empty`; `setting up at step 2` ("Setting up
  · step 2 of 6", "1 machine · flow + syslog", resumeStep 'monitor', the setup-in-progress delete
  sentence); `after discovery` ("9,870 devices · 1 machine · flow + syslog" at step 4); `running`
  (status 'live' → "Running", the spec's delete sentence with 9,870 devices and the machine count);
  `listeners off` (flow off → "… · syslog"; both off → no listener part).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/summary 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): summarize the setup for the Integrations page`.

### Task 2: One Network Agent tile in the catalog

**Files:**
- Modify: `src/features/integrations/data/fixtures.ts` (+ `fixtures.test.ts`),
  `catalog/CatalogModal.test.tsx`, `catalog/ProtocolIcon.tsx` (+ test) if agent tiles draw an icon
  by type, `IntegrationsPage.tsx` (the tile's `onSelect`), `IntegrationsPage.test.tsx`

**Interfaces:**
- Produces: the catalog's agent panel holds exactly one entry `{ type: 'network-agent', name:
  'Network Agent', description: 'SNMP polling, NetFlow and syslog from one agent', available: true,
  panel: 'agent' }`; choosing it closes the catalog and navigates to `/network-agent`.

- [ ] **Step 1: Write the failing tests**: `the agent panel has one Network Agent tile` (the panel
  list in `CatalogModal.test.tsx` becomes `['Network Agent']`; vendor and CloudFlow unchanged); `the
  tile opens the Network Agent` (IntegrationsPage in `MemoryRouter` → "+ Add integration" (or the
  empty state's browse) → "Network Agent" → location `/network-agent`); the old SNMP "coming soon"
  test changes to the new behaviour.
- [ ] **Step 2: Run** `npx vitest run src/features/integrations 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(integrations): one Network Agent tile in the catalog`.

### Task 3: The Network Agent row

**Files:**
- Modify: `src/components/ui/StatusPill.tsx` (+ test): optional `label` overrides the text
- Create: `src/features/integrations/components/NetworkAgentRow.tsx` (+ test)

**Interfaces:**
- Consumes: Task 1 (`agentIntegration`); `useNetworkAgent`; `setupPath`; `StatusPill`, `Button`,
  `VendorIcon` (or a plain icon if it has no agent entry).
- Produces: `NetworkAgentRow({ onDelete })` — the row in `IntegrationRow`'s grid and look: name and
  "Network Agent", the pill (setup → `syncing` + label, running → `connected` + "Running",
  attention → `error` + "Needs attention"), the summary, "2 min ago", and ghost buttons "Resume"
  (setup only, to `setupPath(resumeStep)`), "Edit" (to `/network-agent`), "Delete" (`onDelete()`),
  each `aria-label`led with the row's name. Renders nothing while empty.

- [ ] **Step 1: Write the failing tests**: `shows the setup in progress` (label, summary, Resume →
  the saved step's path); `shows a running setup` (status 'live' → "Running", no Resume); `Edit
  opens the Overview`; `Delete calls onDelete`; `nothing while empty`; StatusPill `label`.
- [ ] **Step 2: Run** `npx vitest run src/features/integrations/components src/components/ui 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(integrations): list the Network Agent setup`.

### Task 4: The row on the Integrations page, and Delete

**Files:**
- Modify: `src/features/integrations/IntegrationsPage.tsx` (+ `IntegrationsPage.test.tsx`),
  `components/IntegrationList.tsx` (a leading slot), `components/DeleteDialog.tsx` only if a
  generic message prop is the cleanest way (else a small `NetworkAgentDeleteDialog`)

**Interfaces:**
- Consumes: Tasks 1, 3; `resetNetworkAgent`; `Modal`, `Button`.
- Produces: the page lists the Network Agent row first whenever it isn't empty (and then hides the
  empty state); Delete opens a dialog titled "Delete Network Agent – Acme Retail Production?" with
  the summary's `deleteMessage`, danger "Delete" and ghost "Cancel"; confirming resets the Network
  Agent and the row disappears.

- [ ] **Step 1: Write the failing tests**: `lists the Network Agent beside the integrations`; `shows
  the row when there is no other integration`; `deletes the setup after confirming` (live and
  setting-up messages); `Cancel keeps it`.
- [ ] **Step 2: Run** `npx vitest run src/features/integrations 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` → pass.
- [ ] **Step 5: Commit** `feat(integrations): delete the Network Agent setup from its row`.

**Phase wrap-up (controller):** in the worktree's app (:5174): the catalog's agent panel; the tile
→ Network Agent; a setup in progress listed with Resume; Delete → empty; then merge into
`network-agent-deployment` and update the progress file there.
