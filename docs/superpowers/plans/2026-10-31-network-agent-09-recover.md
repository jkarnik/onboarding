# Network Agent 09 — Step 8: recover from a failed machine; the saved setup and its history Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A presenter fails a chosen machine from the Demo panel. With failover headroom the other
machines take over its collectors and a banner says so; without it the machine shows Offline with
**Replace machine**, the same install command with a new token, and the replacement takes over the
same collectors, "Restored from your saved setup". The Overview shows the saved setup's version
history and an off-by-default switch that shares it read-only with New Relic Support. The
Integrations row turns red "Needs attention" while a failure is unresolved.

**Architecture:** One saved slice, `NetworkAgentState.recovery` (failed machines, a pending
replacement, the Support switch). A failed machine is unavailable through 08a's
`isMachineAvailable`, so 08a's placement moves its collectors. The history is worked out from the
state's facts (no log is kept), in journey order. Views in `overview/`; the Demo gets "Fail a
machine". Phase 10b's setup summary links here for "replace one".

**Tech Stack:** React 18, TypeScript, react-router-dom 6, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` — §5 step 8, §8 (the
setup copy), §4 rule 6, §10 (Demo: fail a machine), §11 ("Needs attention", red). Earlier plans:
07a, 08a (availability, placement moves), 08c (the Overview), 10a (`needsAttention`).

## Global Constraints

- §5 step 8: "**With failover headroom:** a banner reads "nyc-netagent-02 stopped responding. Its 4
  collectors moved to nyc-netagent-01 and nyc-netagent-03." A short gap is shown and data
  continues." "**Without headroom:** the machine shows Offline with **Replace machine**. That gives
  the same command (with a new token). When the simulated machine joins, it takes over the same
  collectors. The screen says "Restored from your saved setup (version 14, saved 2 days ago). No
  re-discovery needed." Data continues on the same entities." "**Credentials** come from the
  customer's New Relic account, where they're stored encrypted, so a replacement machine gets them
  automatically." "If devices send to the failed machine's IP, the screen says: "Your devices send
  flow to 10.20.0.15. Give the new machine this IP or point your DNS name at it."" "**Saved setup
  and history.** A list of versions with what changed and when (e.g. "Added 14 devices",
  "Customized the Ruckus ICX profile"). Versions are view-only." "**Share with New Relic Support:**
  an off-by-default switch that gives Support read-only access to the saved setup."
- §8: the copy holds ranges, IPs and never-scan; flow/syslog choices and listener addresses; the
  device inventory with ignore, Ping/SNMP and polling choices; exclusion rules; customized and draft
  profiles; the deployment plan; the discovery schedule; credentials, encrypted; a version history.
  "The UI should still talk about it as "saved in your New Relic account"."
- The banner's numbers and machine names come from the placement (the spec's sentence is an example
  of its shape). Deterministic; no clock: "when" is fixed text per version.
- Same UI and agent rules as earlier phases (theme tokens, shared components, tests beside code,
  ≤80-line edits, ≤200-line reads, never Read the selector or `public/profile-editor/*`, `tail -n 40`).

## Decisions (mine, where the spec is silent)

- **Saved:** `recovery: { failed: string[]; replacing: { name: string; token: string; ticks: number }
  | null; shareWithSupport: boolean }`. Failing a machine adds it to `failed`; a failed machine is
  unavailable (08a), shows "Offline", and its collectors move as 08a moves an upgrading machine's.
- **Headroom:** the failure is "covered" when every collector still has a machine; then the banner
  reads "<name> stopped responding. Its N collectors moved to A and B." (the machines its
  collectors went to, join order, "A, B and C"), the moved collectors restart (the short gap), and
  "Replace machine" is still offered. Otherwise the machine row says "Offline" with "Replace machine"
  and the problem "Agent or machine issue: <name> is offline; N collectors are waiting."
- **Replace:** "Replace machine" shows the install command with a new token, `nrjt-acme-` +
  `REPLACEMENT_TOKEN_SUFFIX` (`'2b6d90e4c1f7'`), and "Waiting for the new machine…"; it joins after
  `REPLACE_WAIT_TICKS = 6` ticks or at once with the Demo's "Connect the agent now", under the same
  name, leaves `failed`, and takes over the same collectors (07a's keys restart them). The screen
  then says "Restored from your saved setup (version N, saved 2 days ago). No re-discovery needed."
  with N the history's latest version, until the next failure.
- **Listeners:** when the failed machine is the first (it holds the flow and syslog listeners):
  "Your devices send flow to 10.20.0.15. Give the new machine this IP or point your DNS name at it."
  (syslog-only: "send syslog to"; both: "send flow and syslog to").
- **History** (`setupHistory(s)`), versions in journey order, each `{ version, what, when }`, only
  those the state shows happened: "Installed the agent on nyc-netagent-01"; "Chose what to monitor:
  3 ranges, 2 credentials, flow and syslog" (from step 2); "Discovered 9,870 devices"; one per
  exclusion rule ("Excluded phones by MAC vendor Polycom"); "Changed how 214 devices are monitored"
  (device settings, if any); one per Customized profile ("Customized the Ruckus ICX profile"); one
  per merged draft PR ("PR #482 merged: RUCKUS ICX 8200-48PF is a standard profile"); "Started
  monitoring 2,280 devices"; one per machine that joined after the first ("nyc-netagent-02
  joined"); "Added 14 devices" (scheduled, if any); "Upgraded to 2.4.1" (when all done); one per
  replacement ("Replaced nyc-netagent-02"). `when` is fixed text: a replacement is "today"; of the
  rest, the newest is "2 days ago" and each older one a day further back ("3 days ago", …). So
  "Restored from your saved setup (version N, saved 2 days ago)" names the newest version before
  the replacement, as the spec's example does.
- **Support switch:** "Share with New Relic Support" (off by default), "Gives New Relic Support
  read-only access to your saved setup." Saved.
- **Needs attention:** 10a's `needsAttention(s)` is true while any machine is failed and not
  covered, or a replacement is pending.
- **Demo:** "Fail a machine" with a `Select` of the connected machines (default the second, else the
  first) and a "Fail" button; disabled before go live or when every machine has failed.

## Review Focus

- Failing two machines in a row, or the machine that holds the listeners → collectors and the
  listener note follow; nothing places on a failed machine (Tasks 2, 3).
- Failing during an upgrade → the upgrading machine stays unavailable; the queue continues after
  (Task 2).
- A replacement pending while another machine joins via "Add a machine" → the new machine is not
  mistaken for the replacement (Task 3).
- The history after a Reset, or with nothing but an install → only the versions that happened; no
  empty "Changed how 0 devices" lines (Task 4).
- An old save without `recovery` → nothing failed, switch off (Task 1).

## Review Focus

---

---
### Task 1: The saved recovery state

**Files:**
- Modify: `src/features/network-agent/types.ts` (`RecoveryState`, `NetworkAgentState.recovery`),
  `data/networkAgentStore.ts` (initial `{ failed: [], replacing: null, shareWithSupport: false }`),
  `data/normalize.ts`
- Create: `data/normalizeRecovery.ts`; `logic/recovery.ts` with `REPLACE_WAIT_TICKS = 6` and
  `REPLACEMENT_TOKEN = 'nrjt-acme-2b6d90e4c1f7'` for now
- Test: `data/networkAgentStore.test.ts` (`test.each` for input tables)

- [ ] **Step 1: Write the failing tests**: `a save without recovery loads at the default`;
  `repaired field by field` (non-string or duplicate names dropped; a `replacing` without a string
  `name` → null; its `ticks` capped at `REPLACE_WAIT_TICKS - 1`; the token always
  `REPLACEMENT_TOKEN`; `shareWithSupport` boolean); `Reset empties it`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/data 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**  **Step 4: Run** it again, then `npm test 2>&1 | tail -n 40` → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): save failed machines and their replacement`.

### Task 2: A machine fails

**Files:**
- Modify: `src/features/network-agent/logic/recovery.ts` (+ test), `logic/machines.ts`
  (`isMachineAvailable` also false for a failed machine) (+ test), `logic/fleet.ts` (status
  "Offline") (+ test), `logic/fleetAlerts.ts` (the offline problem) (+ test), `logic/summary.ts`
  (`needsAttention`) (+ test)

**Interfaces:**
- Produces: `failMachine(s, name)` (after the start, a connected machine not failed; else `s`);
  `failureBanner(s): string | null` (the covered sentence, for the newest failure that's covered);
  `listenerNote(s): string | null`; `needsAttention(s)` (Decisions).

- [ ] **Step 1: Write the failing tests**: `covered` (four machines, fail `-02` → its 3 collectors on
  `-03` (4, 5) and `-04` (6); banner "nyc-netagent-02 stopped responding. Its 3 collectors moved to
  nyc-netagent-03 and nyc-netagent-04."; moved collectors 'starting' then 'running'; not
  needsAttention); `not covered` (three machines, fail `-02` → collector 4 on `-03`, 5–8 waiting;
  no banner; the row "Offline"; the problem "nyc-netagent-02 is offline; 4 collectors are
  waiting."; needsAttention); `the first machine` (fail `-01` → the listener note "Your devices send
  flow and syslog to 10.20.0.15. Give the new machine this IP or point your DNS name at it."; flow
  only → "send flow to"); `twice` (fail `-02` then `-03` with four machines → nothing on either);
  `during an upgrade` (the upgrading machine fails → still unavailable; the queue goes on).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**  **Step 4: Run** it again → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): a failed machine's collectors move to the others`.

### Task 3: Replacing a machine

**Files:**
- Modify: `src/features/network-agent/logic/recovery.ts` (+ test), `logic/simulation.ts` (+ test),
  `logic/install.ts` (`connectAgentNow` also joins a pending replacement at once) (+ test)

**Interfaces:**
- Produces: `startReplacement(s, name)` (a failed machine, none pending; else `s`);
  `advanceReplacement(s)` (ticks; at `REPLACE_WAIT_TICKS` the machine is connected again under the
  same name, leaves `failed`, `replacing` → null, and `restoredFrom` is remembered for the message —
  keep it in `recovery` as `restored: number | null`, the version restored from, cleared by the next
  failure); `restoredText(s): string | null` ("Restored from your saved setup (version N, saved 2 days
  ago). No re-discovery needed."); `replacementCommand(): string` (`installCommand(REPLACEMENT_TOKEN)`).

- [ ] **Step 1: Write the failing tests**: `replace` (three machines, `-02` failed → start → 6 ticks
  → connected again, collectors 4–8 back on it and 'starting' then 'running', the restored text
  with the latest version before the replacement; needsAttention false); `connect now` (the Demo's
  "Connect the agent now" joins it at once); `a machine added meanwhile` (`addMachine` during the
  wait adds `-0N` as usual and doesn't end the replacement); `not failed` (start on a working
  machine → `s`).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** (add `restored` to Task 1's slice and its normalizer).  **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): replace a failed machine from the saved setup`.

### Task 4: The saved setup's history, and sharing it with Support

**Files:**
- Create: `src/features/network-agent/logic/history.ts` (+ test)
- Modify: `logic/recovery.ts` (`setShareWithSupport(s, on)`) (+ test)

**Interfaces:**
- Produces: `interface SetupVersion { version: number; what: string; when: string }`;
  `setupHistory(s): SetupVersion[]` (Decisions; oldest first; memoized); `setShareWithSupport`.

- [ ] **Step 1: Write the failing tests**: `the sample journey` (install, step 2, discovery, one
  "Polycom" rule, the Ruckus ICX profile customized, PR #482 merged, the start, `-02` and `-03`
  joined, 14 added → versions 1–10 in that order with those texts; the newest "2 days ago", the
  first "11 days ago"); `only what happened` (just installed → one version); `a replacement` (its
  version is "today" and the restored text names the version before it).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/logic/history 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**  **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): the saved setup's version history`.

### Task 5: Failure and replacement on the Overview

**Files:**
- Create: `src/features/network-agent/overview/RecoveryPanel.tsx` (+ test)
- Modify: `overview/FleetOverview.tsx` (the panel at the top of the alerts), `overview/MachinesTable.tsx`
  ("Replace machine" on an offline row) (+ test)

**Interfaces:**
- Consumes: Tasks 2–3; `CopyButton`; `updateState`, `useNetworkAgent`.
- Produces: `RecoveryPanel()` — the failure banner (`role="status"`), the listener note, the
  replacement box while one is pending (the masked command `installCommand(MASKED_JOIN_TOKEN)`-style
  with the new token masked as step 1 masks its own, a copy button with the real command, "Waiting
  for the new machine…", and "Credentials come from your New Relic account, stored encrypted, so the
  new machine gets them automatically. Nothing needs re-entering."), then the restored text once done.

- [ ] **Step 1: Write the failing tests**: `covered failure` (four machines, `-02` failed → the
  banner); `offline` (three machines → the row "Offline" with "Replace machine"; pressing it → the
  box with the command and the credentials line); `restored` (after the ticks → the restored text,
  the row "Online"); `the listener note` (`-01` failed).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/overview 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**  **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): show a failed machine and its replacement`.

### Task 6: The saved setup on the Overview

**Files:**
- Create: `src/features/network-agent/overview/SavedSetup.tsx` (+ test)
- Modify: `overview/FleetOverview.tsx` (an h2 "Saved setup" section at the bottom)

**Interfaces:**
- Consumes: Task 4; `Checkbox` (or the switch style the app already has).
- Produces: `SavedSetup()` — "Your setup is saved in your New Relic account: ranges, credentials
  (encrypted), device choices, exclusion rules, profiles, the deployment plan and the discovery
  schedule.", the versions newest first ("Version 10 · Added 14 devices · 2 days ago"), view-only,
  and the Support switch with its sentence.

- [ ] **Step 1: Write the failing tests**: `lists the versions newest first`; `the switch` (off by
  default; on → saved; reload keeps it).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/overview 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**  **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): the saved setup and Support access`.

### Task 7: The Demo's "Fail a machine", and the Integrations row

**Files:**
- Modify: `src/features/network-agent/NetworkAgentDemoControls.tsx` (+ test);
  `src/features/integrations/components/NetworkAgentRow.test.tsx` (the red pill)

- [ ] **Step 1: Write the failing tests**: Demo (a `Select` "Machine to fail" of the connected
  machines, default the second; "Fail" → it's failed; disabled before go live; a failed machine
  leaves the list); the Integrations row shows red "Needs attention" while not covered and
  "Running" after the replacement (10a's row already reads `needsAttention`).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/NetworkAgentDemoControls src/features/integrations 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**  **Step 4: Run** it, then `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` → pass.
- [ ] **Step 5: Commit** `feat(network-agent): fail a machine from the Demo panel`.

**Phase wrap-up (controller):** in the app: four machines, fail `-02` → banner, short gap, data
continues; three machines, fail `-02` → Offline, Integrations row red; Replace → wait → restored;
fail `-01` → the listener note; the saved setup's versions; the Support switch.
