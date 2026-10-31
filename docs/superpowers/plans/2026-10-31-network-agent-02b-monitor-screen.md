# Network Agent 02b — Step 2 "Tell us what to monitor" screen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the step 2 screen on 02a's logic: IP targets and never-scan boxes with per-line
validation, total IPs and a live discovery estimate; an ordered SNMP credentials editor; the
flow and syslog questions with running listeners and copyable addresses; the Start discovery gate;
and a Demo control that fills in Acme Retail's sample values.

**Architecture:** `setup/StepMonitor.tsx` composes three section components
(`TargetsSection`, `CredentialsSection`, `ListenersSection`), each reading `useNetworkAgent()`
and writing through 02a's reducers with `updateState`. A shared `TextArea` primitive joins
`src/components/ui/`.

**Tech Stack:** React 18, TypeScript, react-router-dom 6, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` — §5 step 2, §3
(flow/syslog pushed by devices; credentials), §9 (listener `10.20.0.15`), §10 (Demo controls).
Logic plan: `2026-10-31-network-agent-02a-monitor-logic.md`.

## Global Constraints

- Inputs: "IP ranges and individual IPs", one per line, CIDR (`10.64.0.0/16`), single IP
  (`10.10.5.20`) or start–end (`10.10.1.1-10.10.1.200`); each entry validated, the total IP count
  shown, and a live discovery estimate (e.g. "≈1 h 30 min"). "Never scan" (optional), same formats.
- SNMP credentials to try, in order: v2c community strings and/or SNMPv3 users (user name, auth
  protocol and passphrase, privacy protocol and passphrase). Inputs are masked. Under the fields,
  exactly: "Credentials are stored encrypted in your New Relic account. New and replacement
  machines get them automatically." No other storage option.
- "Collect flow?" and "Collect syslog?" are yes/no; each yes shows at once that the listener is
  running on `nyc-netagent-01` and the address to send to with a Copy button (`10.20.0.15 UDP 9995`,
  `10.20.0.15 UDP 514`). A checkbox "Also sending Cisco ASA, NBAR or Palo Alto flow?" adds a
  listener on another port. A note recommends a DNS name or virtual IP. No "email my network
  team" action. No IP-range settings for flow or syslog.
- The primary action is **Start discovery**, gated by `startDiscoveryProblem` (02a).
- Reuse 02a: `monitorTargets`, `startDiscoveryProblem`, `listeners`, the reducers in
  `logic/monitor.ts`, `CREDENTIALS_NOTE`, `AUTH_PROTOCOLS`, `PRIV_PROTOCOLS`, `credentialProblem`,
  `formatCount`. Don't change their behaviour.
- Same UI and agent rules: no "kTranslate", no OS names; theme tokens + inline styles; tests beside
  code with `beforeEach(() => localStorage.clear())`; no Write/Edit over ~80 lines; ≤200 lines per
  Read; never Read `docs/reference/selector.html`; `tail -n 40` on output.

## Decisions (mine, where the spec is silent)

- A problem's line number is the physical line in its box (blank lines count), shown as
  "Line 4: banana — Not an IP address, CIDR range or start–end range".
- Credential labels read "SNMPv2c community" and "SNMPv3 user" (one spelling on the screen);
  `credentialLabel` changes to match.
- The listener card names the first connected machine (`state.machines[0].name`).
- DNS tip copy: "Tip: point devices at a DNS name or virtual IP for this address, like
  netagent-ingest.acme.internal. A replacement machine can then take over without changing any
  device."
- The Demo control "Fill in Acme Retail's ranges and credentials" calls `fillSampleMonitor`; it
  is disabled when that reducer would change nothing.

## Review Focus

- A box that has only blank lines → no problems, no entries, Start discovery says "Add at least one…" (Task 2).
- A never-scan box with a bad line while targets are fine → that line is red and discovery is blocked (Task 2).
- Removing the only complete credential → Start discovery is blocked again (Task 3).
- Turning flow off while the extra-listener box is ticked → the extra listener card disappears (Task 4).
- No machine connected (a hand-edited save) → the listener card still renders without a name (Task 4).

## Files

| File | Responsibility |
|---|---|
| `src/components/ui/TextArea.tsx` | Labelled multi-line input |
| `src/features/network-agent/setup/StepMonitor.tsx` | Step 2 layout, Start discovery |
| `src/features/network-agent/setup/TargetsSection.tsx` | Targets + never-scan, problems, totals |
| `src/features/network-agent/setup/CredentialsSection.tsx` | Ordered credentials editor |
| `src/features/network-agent/setup/ListenersSection.tsx` | Flow/syslog questions, listener cards |
| `src/features/network-agent/NetworkAgentDemoControls.tsx` | "Fill in Acme Retail's…" button |

---
### Task 1: TextArea primitive

**Files:**
- Create: `src/components/ui/TextArea.tsx`
- Test: `src/components/ui/TextArea.test.tsx`

**Interfaces:**
- Produces: `TextArea({ label, value, onChange, placeholder, rows = 5, hint, error, monospace = false })`
  — the same label/hint/error layout and input styling as `TextField.tsx` (read it), as a
  `<textarea>` with `spellCheck={false}`; `monospace` uses
  `ui-monospace, SFMono-Regular, Menlo, monospace`; `onChange(value: string)`.

- [ ] **Step 1: Write the failing tests**: `labels the box and reports typed text`
  (`getByLabelText`, `user.type`, `onChange` called with the new text); `shows the hint, or the
  error instead of it`.
- [ ] **Step 2: Run** `npx vitest run src/components/ui/TextArea 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(ui): add a TextArea primitive`.

### Task 2: Step 2 view and the targets section

**Files:**
- Create: `src/features/network-agent/setup/StepMonitor.tsx`, `setup/TargetsSection.tsx`
- Modify: `setup/SetupPage.tsx` (`STEP_VIEWS.monitor = StepMonitor`)
- Test: `src/features/network-agent/setup/TargetsSection.test.tsx`, `setup/StepMonitor.test.tsx`

**Interfaces:**
- Consumes: Task 1; `useNetworkAgent`, `updateState`; `monitorTargets`, `setTargetsText`,
  `setNeverScanText`, `startDiscoveryProblem`; `formatCount`; `StepProps`.
- Produces: `StepMonitor({ onContinue }: StepProps)` — h2 "Tell us what to monitor", the line
  "Nothing else is needed before discovery: the ranges to scan and the credentials to try.", then
  `TargetsSection`, a placeholder `<section>` for credentials and one for flow and syslog (Tasks
  3–4 replace them), and the footer: primary "Start discovery", disabled while
  `startDiscoveryProblem(state)` is not null, with that text beside it (muted); clicking runs
  `onContinue`.
  `TargetsSection()` — a `var(--panel)` card, h3 "IP ranges and individual IPs"; monospace
  `TextArea` labelled "IP ranges and individual IPs" (rows 6, placeholder
  `10.64.0.0/16` + newline + `10.10.5.20` + newline + `10.10.1.1-10.10.1.200`, hint "One per line:
  a CIDR range, a single IP, or a start–end range."); a list of valid entries (`10.10.0.0/16 —
  65,536 IPs`, `10.10.5.20 — 1 IP`) and, in `var(--red)`, each problem as `Line N: <text> —
  <message>`; then h3 "Never scan (optional)" with a monospace `TextArea` labelled "Never scan"
  (rows 3, hint "Same formats. These addresses are never touched.") and its problems in red;
  then the total line `196,608 IPs to scan · Discovery ≈1 h 30 min` (with nothing to scan: "No
  addresses yet"), plus "Never scan skips N IPs" when the exclusions remove any.

- [ ] **Step 1: Write the failing tests** (seed state with `startSetup` + `connectAgentNow` via
  `updateState`; type with `user.click` + `user.paste`)
  - `lists each valid entry with its size` and `marks bad lines with their line number`
    (`10.10.0.0/16`, blank line, `banana` → "Line 3: banana — Not an IP address, CIDR range or
    start–end range").
  - `shows the total and the estimate for the sample ranges` (paste the three sample ranges →
    "196,608 IPs to scan · Discovery ≈1 h 30 min").
  - `subtracts never-scan and flags its bad lines` (`10.10.250.0/24` → "Never scan skips 256 IPs";
    `nope` in never-scan → red line and Start discovery blocked with "Fix the lines marked in red.").
  - StepMonitor: `Start discovery is blocked until there is something to scan` (empty →
    "Add at least one IP range or address."; only blank lines → same).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/setup 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** both components and wire `STEP_VIEWS.monitor`.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): add the step 2 targets section`.

### Task 3: Ordered SNMP credentials editor

**Files:**
- Create: `src/features/network-agent/setup/CredentialsSection.tsx` (+ test)
- Modify: `setup/StepMonitor.tsx` (replace the credentials placeholder),
  `logic/credentials.ts` + test (`credentialLabel` → `'SNMPv2c community'`, `'SNMPv3 user'`)

**Interfaces:**
- Consumes: `addCredential`, `replaceCredential`, `moveCredential`, `removeCredential`;
  `credentialProblem`, `credentialLabel`, `CREDENTIALS_NOTE`, `AUTH_PROTOCOLS`, `PRIV_PROTOCOLS`;
  `TextField`, `Select`, `Button`.
- Produces: `CredentialsSection()` — a `var(--panel)` card, h3 "SNMP credentials to try, in
  order", the line "Discovery uses the first one that works for each device."; one bordered row
  per credential: "1. SNMPv2c community" (TextField "Community string", `type="password"`) or
  "2. SNMPv3 user" (TextField "User name"; Select "Auth protocol"; TextField "Auth passphrase",
  password; Select "Privacy protocol"; TextField "Privacy passphrase", password), with ghost
  buttons `aria-label` "Move up <label n>", "Move down <label n>", "Remove <label n>" (↑ ↓ ✕), and
  its `credentialProblem` in muted text while incomplete; with none yet, "No credentials yet.";
  ghost buttons "+ Add v2c community" and "+ Add SNMPv3 user"; then `CREDENTIALS_NOTE`.

- [ ] **Step 1: Write the failing tests**: `adds a community and a v3 user in order`; `masks
  every secret` (inputs have `type="password"`); `reorders and removes`; `shows what an
  unfinished credential needs` (7-character passphrase → "Auth passphrase needs at least 8
  characters."); `shows the storage note`; StepMonitor: `one complete credential unblocks
  Start discovery`, `removing it blocks again`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/setup src/features/network-agent/logic/credentials 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** Each field edit calls `replaceCredential` with a new credential object.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): add the step 2 credentials editor`.

### Task 4: Flow and syslog questions with listener cards

**Files:**
- Create: `src/features/network-agent/setup/ListenersSection.tsx` (+ test)
- Modify: `setup/StepMonitor.tsx` (replace the flow/syslog placeholder)

**Interfaces:**
- Consumes: `setFlow`, `setSyslog`, `setExtraFlowListener`, `listeners`; `CopyButton`;
  `Checkbox`.
- Produces: `ListenersSection()` — a `var(--panel)` card, h3 "Flow and syslog", the line "Devices
  send flow and syslog to the agent. Nothing to set up here beyond yes or no."; two questions,
  "Collect flow?" and "Collect syslog?", each a pair of buttons "Yes"/"No" with `aria-pressed`
  (`role="group"` labelled by the question); under flow when yes, a Checkbox "Also sending Cisco
  ASA, NBAR or Palo Alto flow?"; then one card per `listeners(state)` entry: a green dot and
  "<label> listener running on <machine name>" (no name → "running on the first machine"), "Send to
  <address>" in monospace and `<CopyButton text={address} />`; then the DNS tip from Decisions
  (muted) when any listener runs.

- [ ] **Step 1: Write the failing tests**: `yes on flow shows its running listener and address`
  ("Flow listener running on nyc-netagent-01", "10.20.0.15 UDP 9995", Copy copies it);
  `syslog adds its own card` ("10.20.0.15 UDP 514"); `the extra flow checkbox adds UDP 9996 and
  goes away with flow`; `the DNS tip appears with a listener`; `renders without a machine`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/setup 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): add flow and syslog listeners to step 2`.

### Task 5: Demo control to fill in the sample values

**Files:**
- Modify: `src/features/network-agent/NetworkAgentDemoControls.tsx` (+ test)

**Interfaces:**
- Consumes: `fillSampleMonitor`.
- Produces: a second ghost button "Fill in Acme Retail's ranges and credentials", disabled when
  `fillSampleMonitor(state) === state`, running `updateState(fillSampleMonitor)`.

- [ ] **Step 1: Write the failing test**: `fills step 2 with the sample during setup` (button
  disabled on an empty demo; during setup a click fills the three ranges, two credentials, flow
  and syslog on).
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/NetworkAgentDemo 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test 2>&1 | tail -n 40` and `npm run build 2>&1 | tail -n 40` → pass.
- [ ] **Step 5: Commit** `feat(network-agent): add a demo control that fills step 2`.

**Phase wrap-up (controller):** in the running app: install → Continue → step 2; type ranges and
see validation, total and estimate; add credentials; toggle flow/syslog and copy an address; the
Demo control fills everything; Start discovery opens step 3; commit; update the progress file.
