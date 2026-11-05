# Network Agent r2 02 — The notes layer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A shared notes module — a saved On/Off switch, a numbered pin on an element, and its note
beside it (yellow for behaviour, blue for engineering), under it on a narrow screen — and the text
of every note the revision lists, ready for the screen phases to pin.

**Architecture:** New files only. `src/components/notes/` holds the switch's store, `NotesSwitch`,
`NoteCard`, `NotesLayout` (one per page: a content column and a notes rail) and `Noted` (wraps an
element, shows its pin, registers it with the layout). The text lives in data files per feature:
`src/features/network-agent/notes/setupNotes.ts`, `.../notes/liveNotes.ts` and
`src/features/network-management/notes.ts`. Built in the worktree
`/Users/jkarnik/Code/onboarding-r2-notes` (branch `network-agent-r2-notes`) beside phase 01.

**Tech Stack:** React 18, TypeScript, Vitest + Testing Library. No new deps.

**Spec:** `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` — §4 (what a note is,
two kinds, how they show, the table of notes to write), and the sections each note draws on (§3,
§5, §6, §7, §8, §12). Mockup: `notes-style.html` and `plan-machines-v4.html` (look only; the theme
here is dark).

## Global Constraints

- §4: "A short note pinned to one element of a screen, in up to three parts: **What happens** …
  **Backend** … **Open question** (only where needed)". "*Behaviour notes* (yellow …) explain one
  element. *Engineering notes* (blue …) cover the larger backend pieces and may add a **Today** part
  … and a **Must get right** part."
- §4 how they show: "A small numbered pin on the element, and the note beside it, level with it
  where the layout allows; under it on a narrow screen." "A **Notes: On / Off** switch in the page
  header hides every note at once. Notes are on by default. The switch is saved, and Reset demo
  doesn't change it." "Hidden notes leave no gaps. Notes never change how a screen behaves."
- §4: "Notes may name kTranslate when they describe today's setup … The customer-facing text of the
  screens still names neither Kentik nor kTranslate." "Each note is a few sentences at most, in
  plain words. The note text for each area lives in one place, so further notes from the user are
  quick to add."
- The existing dark theme tokens (`src/styles/theme.css`) and inline styles; no class names.
- The rules in the index's "Rules for every task and subagent brief" (appended to each brief).

## Decisions (mine, where the spec is silent)

- **Data.** `NoteKind = 'behaviour' | 'engineering'`; `NotePart { label: string; text: string }`;
  `Note { id: string; title: string; kind: NoteKind; parts: readonly NotePart[] }`. Labels are
  written as the parts are named: "What happens", "Backend", "Open question", "Open questions",
  "Today", "New", "Must get right", "Needs validation", "Engineering's choice". A screen passes the
  note object itself to `Noted`; there is no global registry.
- **Numbers.** A page's pins are numbered 1, 2, … in document order of the `Noted` elements that
  are on the page now, so a note whose element isn't shown takes no number. The number shows on the
  pin and on the note card ("1 · Copy").
- **Look.** Behaviour: background `rgba(217, 119, 6, 0.12)`, left border `4px solid var(--amber)`,
  pin `var(--amber)` with dark text. Engineering: `rgba(59, 130, 246, 0.12)`, `4px solid
  var(--blue)`, pin `var(--blue)` with dark text (`var(--bg)`, 5.25:1; white was 3.68:1). Card: padding 10px 12px, font-size 13px,
  line-height 1.45, radius 4px; title bold; each part on its own line, its label bold followed by
  ": " (an "Open question(s)" part's label in `var(--amber)` on behaviour notes). Pin: 20 px circle,
  12 px bold number.
- **Layout.** `NotesLayout` renders `children` in a content column (flex 3, `min-width: 0`) and, when
  notes are on and the layout is at least 900 px wide, a rail (flex 2, `min-width: 240px`, gap 20
  px) where each registered note is placed at its element's top, pushed down to 12 px below the note
  above when they would overlap. Narrower than 900 px, and outside any `NotesLayout`, each `Noted`
  shows its note right under its element instead. Positions are measured in a layout effect and
  again on resize (`ResizeObserver` where it exists; jsdom has none, so tests read text, not
  positions). Notes off: no rail, no pins, no cards, and the content column is full width.
- **Pins.** `Noted` puts its children in a `position: relative` box with the pin at the top right
  (`top: -8px; right: -8px`); `inline` puts the pin just after the children instead (for a button or
  a line of text). The pin is `aria-label="Note N"`; the card is an `<aside aria-label="Note N:
  <title>">`.
- **Switch.** `NotesSwitch` is a small pill button reading "Notes: On" / "Notes: Off",
  `aria-pressed` on when on, placed by each page in its header row (right-aligned). Its store is
  `createPersistedStore<{ on: boolean }>('onboarding.notes.v1', …)`; a save whose `on` is not a
  boolean loads as on. No feature's Reset touches it.

## Review Focus

- Notes switched off, then the demo Reset (Network Agent and Network management) → notes stay off
  after the reset and after a reload (Task 1).
- Notes off → the page has no pins, no rail and no empty space where notes were (Task 3).
- A noted element that isn't rendered (a conditional panel) → its number is not used: the next
  note on the page takes it (Task 3).
- A note rendered outside any `NotesLayout` → still shows, under its element, not lost (Task 3).
- Two noted elements close together on a wide page → their cards do not overlap (Task 3: the
  placing function is pure and tested with fixed tops and heights).

---

### Task 1: The switch and its saved state

**Files:**
- Create: `src/components/notes/notesStore.ts` (+ `notesStore.test.ts`),
  `src/components/notes/NotesSwitch.tsx` (+ `NotesSwitch.test.tsx`)

**Interfaces:**
- Consumes: `createPersistedStore`, `usePersistedStore` (`src/lib/persistedStore.ts`).
- Produces: `NOTES_KEY = 'onboarding.notes.v1'`; `getNotesOn(): boolean`; `setNotesOn(on: boolean):
  void`; `useNotesOn(): boolean`; `NotesSwitch()`.

- [ ] **Step 1: Write the failing tests.** Store: `notes are on by default`; `the switch is saved`
  (`setNotesOn(false)` → `localStorage` under `NOTES_KEY` says off, and `getNotesOn()` false);
  `a damaged save loads as on` (`{ on: 'no' }` and `"x"`); `the demo's resets leave the switch
  alone` (`setNotesOn(false)`, then `reset()` of every entry of `allDemoSections` from
  `src/app/registry.ts` → still off). Switch: `reads Notes: On and turns notes
  off` (click → "Notes: Off", `aria-pressed="false"`, `getNotesOn()` false; click again → on).
- [ ] **Step 2: Run** `npx vitest run src/components/notes 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** The switch reads `useNotesOn()` and calls `setNotesOn(!on)`.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(notes): a saved Notes On/Off switch`.

### Task 2: The note card

**Files:**
- Create: `src/components/notes/types.ts`, `src/components/notes/NoteCard.tsx` (+ `NoteCard.test.tsx`)

**Interfaces:**
- Produces: the Decisions' `NoteKind`, `NotePart`, `Note` types; `NoteCard({ note, number }: { note:
  Note; number: number })` and `NotePinBadge({ number, kind })` (the 20 px circle, used by Task 3).

- [ ] **Step 1: Write the failing tests:** `shows the number, title and every part in order` (an
  `aside` named "Note 2: Copy"; "2 · Copy"; "What happens:" then its text, then "Backend:" then its
  text); `behaviour and engineering notes look different` (the card's left border uses
  `var(--amber)` for behaviour and `var(--blue)` for engineering); `the badge shows its number`.
- [ ] **Step 2: Run** `npx vitest run src/components/notes 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** with the Decisions' look.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(notes): the note card`.

### Task 3: The layout and the pinned element

**Files:**
- Create: `src/components/notes/placeNotes.ts` (+ test), `src/components/notes/NotesLayout.tsx`,
  `src/components/notes/Noted.tsx` (+ `NotesLayout.test.tsx`)

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces: `placeNotes(items: ReadonlyArray<{ top: number; height: number }>, gap = 12): number[]`
  (the top of each card, in order: each at its element's top or `gap` below the card above,
  whichever is lower); `NotesLayout({ children })`; `Noted({ note, inline?, children }: { note:
  Note; inline?: boolean; children: ReactNode })`.

- [ ] **Step 1: Write the failing tests.** `placeNotes`: `keeps each note at its element's top when
  there is room` (`[{0,50},{200,40}]` → `[0, 200]`); `pushes a note below the one above`
  (`[{0,100},{40,30}]` → `[0, 112]`). Layout (rendering a page with two `Noted` blocks):
  `numbers the pins in page order and shows each note` (pins "Note 1", "Note 2"; asides "Note 1:
  …", "Note 2: …"); `a hidden element gives its number to the next` (render only the second → it is
  "Note 1"); `notes off shows the content alone` (after `setNotesOn(false)`: no element named
  "Note 1", no aside, the children still there); `outside a layout the note shows under its
  element` (a `Noted` alone → its aside follows the children in the DOM); `the switch hides and shows
  the notes in place` (a `NotesSwitch` on the page; clicking it removes then restores the asides).
- [ ] **Step 2: Run** `npx vitest run src/components/notes 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement.** The layout keeps a context with `register(el, note)` / unregister;
  `Noted` registers its box in a layout effect. Numbers come from sorting the registered boxes by
  `compareDocumentPosition`. The rail's cards are absolutely positioned with `placeNotes` of the
  boxes' tops relative to the content column and the cards' own heights; a narrow layout (or none)
  makes `Noted` render its `NoteCard` after its children.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(notes): pin a note to an element, beside it or under it`.

### Task 4: The setup steps' note text

Model: haiku (transcription of the copy below).

**Files:**
- Create: `src/features/network-agent/notes/setupNotes.ts` (+ `setupNotes.test.ts`)

**Interfaces:**
- Consumes: Task 2's `Note` type.
- Produces: `SETUP_NOTES` — `Readonly<Record<SetupNoteKey, Note>>` with the keys below; each note's
  `id` is its key; behaviour unless marked engineering. Parts are written exactly as given, in order,
  labelled as shown (WH = "What happens", BE = "Backend", OQ = "Open question").

Copy (key · title · parts):
- `installCopy` · "Copy" · WH: The panel that waits for the agent appears once Copy is pressed, or
  as soon as a machine connects. · BE: The command carries this setup's join token. It starts the
  agent, which checks the machine and registers with New Relic over an outbound-only channel, so
  nothing has to reach the machine from outside. · OQ: How long does a join token stay valid, and
  can one token join several machines? The mock shows 24 hours and any number of machines.
- `installConnect` · "Waiting to connect" · WH: Turns to Connected when the agent's first heartbeat
  arrives, then lists the machine's checks one by one. · BE: The first heartbeat reports the checks:
  Docker version, permission to start containers, reach to New Relic, free ports, CPU and memory,
  and the clock. The backend then marks the install connected.
- `monitorCredentials` · "SNMP credentials" · WH: List as many as you need. Discovery tries them in
  order on each device, and each device keeps the first one that works. · BE: Discovery takes
  community strings and SNMPv3 users as lists, accepts the first that passes and records which one
  answered for each device, so polling uses that one. Credentials are stored encrypted in the
  account.
- `monitorExclusions` · "Never scan and exclusion rules" · WH: Never scan means no packets at all
  go to those addresses. An exclusion rule lets discovery find a device, then leaves it
  unmonitored; step 4 shows what each rule caught. · BE: The never-scan list is applied before any
  probe is sent. Exclusion rules are saved with the setup and applied to every device discovery
  finds, now and in later discoveries.
- `monitorVolumes` · "Expected flow and syslog volumes" · WH: The two numbers size the plan in step
  6. There's no question about flow types. · BE: The volumes are used only for sizing. The flow
  address takes every flow type, including Cisco ASA, NBAR and Palo Alto flow, and sends each to a
  processor that handles it.
- `discoverProgress` · "Discovery progress" · WH: Large ranges finish in one to two hours, a /16
  included. Device models that no profile matches get a profile drafted while discovery runs. · BE:
  The control plane splits large ranges across workers so they're scanned in parallel. For a model
  with no profile, it pulls an SNMP walk from one of its devices and drafts a profile from it.
- `discoverSeparate` · "Separate network" · WH: A machine installed inside the separate network
  joins this same setup and polls that network. · BE: The machine runs the same command with the
  same join token. The control plane sees which ranges it can reach and gives it that network's SNMP
  polling. · OQ: Does a separate network need its own flow and syslog addresses and its own
  failover machine?
- `excludeDevices` · "Exclude devices" · WH: Catches what step 2's rules missed. Excluded devices
  drop out of the profiles and the plan at once, and can be included again. After go live, the
  setup summary's Edit opens this same step. · BE: Rules and single exclusions are saved with the
  setup, and later discoveries apply them to the devices they find. An excluded device isn't polled
  and isn't counted when sizing. A device another setup monitors can't be included here. · OQ: Who
  makes sure two setups never monitor the same device, and what happens to a device's entity and
  history if it moves from one setup to another?
- `reviewDefaults` · "Defaults and overrides" · WH: A profile shows Default until it's given its own
  interval, or has Ping or SNMP turned off for it. SNMP off makes its devices ping only. · BE: Each
  device's polling comes from its profile's override, else from the defaults. A change reaches the
  machines with no restart, and the plan in step 6 re-sizes: polling twice as often doubles the
  SNMP load.
- `reviewEntity` · engineering · "Ping and SNMP: one entity" · Today: A ping-only monitor is a
  separate kTranslate container that creates its own ping entities, so a device monitored both ways
  shows up as two entities. · New: A device monitored with Ping and SNMP maps to a single entity
  that carries both kinds of data. · Engineering's choice: Whether ping runs in the same container
  as SNMP polling or in its own. The mock's sizing counts it inside the SNMP machines. · OQ: If ping
  gets its own container, does it share the SNMP machine, an exception to one container per
  machine, or need machines of its own, and how is it sized?
- `reviewCustomize` · "Customize and Local profiles" · WH: Customize makes a Local profile that
  extends the standard one with the metrics you add, and its devices move to it. The standard row
  stays, greyed, with 0 devices; Reset to standard moves them back. · BE: A local profile stores
  only what it adds and names its base, so updates to the standard profile still reach it. It lives
  in the account, so every setup can use it.
- `reviewDrafts` · "Drafted profiles" · WH: A device model no profile matches gets a profile drafted
  for it. It's listed as Local and used at once. · BE: An SNMP walk of one of its devices feeds the
  profile creator. The draft is proposed to New Relic's public library; once it's accepted, an
  unchanged draft turns Standard and its local copy is removed. A draft you changed stays Local.
- `goLiveSizing` · "What to provision" · WH: The plan says how many machines each role needs before
  anything starts. Changing polling, profiles, exclusions or the expected volumes re-sizes it. · BE:
  Sized from New Relic's figures per CPU core: about 1,000 SNMP devices, 2,000 flow records a
  second or 2,000 syslog messages a second, filled to about 85%. Every machine is 1 vCPU / 1 GB and
  runs one container doing about one core's work. · OQ: How far does one container scale? If one
  can monitor 10,000+ devices, fewer and bigger machines would do, at the cost of an equally big
  failover machine.
- `goLiveCommand` · "One command for every machine" · WH: Every machine runs the same command, and
  its card turns Connected as it joins. · BE: Each machine registers with the setup's join token.
  The control plane decides each machine's role, container and config, giving roles in order: SNMP
  polling until it has enough machines, then flow, then syslog, then failover.
- `goLiveEndpoints` · engineering · "One address per kind of data" · Today: kTranslate customers
  shard flow and syslog themselves. They run several containers, point different devices at
  different machines, and re-point devices when volume grows or a machine fails. · New: Every device
  points at one address per kind of data. The control plane decides which machine handles each
  device's data; the address forwards it there and reroutes when a machine fails, fills up or
  joins. · Must get right: Each device stays on one machine (flow templates are per device, and a
  device's syslog stays in order). The device's own source address is kept when forwarding.
  Balancing goes by each device's measured volume, not device count. Syslog over TCP keeps a
  device's connection on one machine. · Needs validation: This is a direction, not a proven design.
  How far containers scale, and what UDP, flow templates, source addresses and syslog over TCP
  allow, decide whether one address works at large scale. It may not be feasible there; the
  fallback is more than one address, for example one per region. · Open questions: How does an
  address survive the failure of its machine: a virtual IP moved to the failover machine, or a DNS
  name re-pointed? Does the forwarder need a machine of its own, or can it run beside a processor,
  as shown? What happens to a device's flow while it's rerouted, before the new machine has its
  NetFlow v9 or IPFIX template?
- `goLiveStart` · "Start monitoring" · WH: Monitoring starts for what fits on the machines already
  connected. The rest waits and starts as machines connect; the failover machine isn't needed to
  start. · BE: Each machine's container starts with its share as soon as the machine has its role.
  Flow and syslog start when the machine holding their address connects; the address then shows
  here with Copy.

- [ ] **Step 1: Write the failing tests:** `has a note for each setup element §4 lists` (the 16
  keys above); `each note's id is its key and every part has text`; `behaviour notes start with
  What happens, then Backend`; `the two engineering notes are reviewEntity and goLiveEndpoints`;
  `no note names Kentik`.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/notes 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** the file in several edits of at most ~80 lines, the copy verbatim.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(network-agent): the setup steps' notes`.

### Task 5: The running and Network management notes' text

Model: haiku (transcription of the copy below).

**Files:**
- Create: `src/features/network-agent/notes/liveNotes.ts` (+ `liveNotes.test.ts`),
  `src/features/network-management/notes.ts` (+ `notes.test.ts`)

**Interfaces:**
- Consumes: Task 2's `Note` type.
- Produces: `LIVE_NOTES` (keys below, first seven) and `NM_NOTES` (last two), as Task 4's file is
  shaped, with the same abbreviations.

Copy (key · title · parts):
- `overviewMachines` · "Machines" · WH: Each machine shows its role, its one container's share and
  load, and the host's CPU, memory, disk and network. · BE: The agent on each machine sends
  heartbeats and host telemetry. A missed heartbeat starts failover.
- `overviewFailover` · engineering · "Failover and replacement" · Today: When a kTranslate machine
  fails, its devices go unmonitored until someone moves its containers and re-points the devices by
  hand. · New: The failover machine takes over the failed machine's container, its config and any
  address it held, so no device is re-pointed. The replacement joins as the new failover machine.
  Without a failover machine, the work waits for the replacement. · BE: The control plane notices
  the missed heartbeats, re-assigns the work and restores the config from the saved setup, with no
  re-discovery. · Open questions: How does an address move with its machine's work: a virtual IP or
  a DNS name? How long a gap in a device's flow is acceptable while it moves, before its next
  template arrives?
- `overviewUpgrade` · "Upgrades" · WH: Machines upgrade one at a time. The failover machine stands
  in for each machine while it upgrades, so nothing pauses. · BE: The control plane moves a
  machine's container and config to the failover machine, upgrades the machine, then moves the work
  back. Without a failover machine, each machine's work pauses for its own upgrade.
- `overviewCapacity` · "Capacity alerts" · WH: Raised for one role before it runs out, for example
  "Flow is at 92% of what its 2 machines take". Add a machine, or for SNMP polling, poll less
  often. · BE: The control plane compares each role's load with what its machines take. A new
  machine joins with the same command and gets that role; for flow and syslog, the address then
  forwards some devices to it.
- `overviewDiscovery` · "Discovery" · WH: Discovery runs every 24 hours on its own, or now when you
  run it. The last one is always shown, with what it found and when the next one runs. · BE: The
  next run is 24 hours after the last, scheduled or not, and one runs at a time. Exclusion rules and
  tagging rules apply to new devices automatically, and new devices go to the SNMP machine for their
  subnet.
- `headerPicker` · "Setups" · WH: An account can have several setups, to split devices by use case.
  Overview, Profiles and Flow show the picked one. · BE: Each device and each machine belongs to one
  setup, a machine to the setup whose join token it ran. Profiles belong to the account, and each
  setup sets its own polling defaults and overrides.
- `summaryEdit` · "Edit" · WH: Each Edit opens the step the section came from. Changes apply live,
  and each saved change adds a version to the history. · BE: Changes reach the machines with no
  restarts. The control plane re-sizes the plan after any change and raises a capacity alert if a
  role runs short.
- `taggingOptics` · "Optics team owns optic metrics" · WH: Puts the tag owner = optics-team on two
  readings, optic receive power and optic transmit power, from every device in every source. The
  devices themselves aren't tagged. · BE: The rule runs on the data as it arrives, whatever its
  source. A dashboard or alert filtered on owner = optics-team then gets every optic reading across
  the network, while CPU, interface and other data from the same switches stays with the network
  team.
- `siteNames` · "Site names" · WH: A site takes the name its SD-WAN tags give. When the tags only
  hold the parts, such as city=ATL and store=233, a name is suggested from them and marked
  Suggested. When nothing can be worked out, the site shows its entity ID. A rename always wins. ·
  BE: The topology job reads the tags on each site's SD-WAN edge device. A tag that is a name is
  used as is; otherwise an LLM proposes a name from the tags. Suggestions are made again only when
  a site's tags change, and renames are always kept.

- [ ] **Step 1: Write the failing tests**, as Task 4's: the seven `LIVE_NOTES` keys and the two
  `NM_NOTES` keys; ids equal keys; every part has text; behaviour notes start with What happens,
  then Backend; `overviewFailover` is the only engineering note; no note names Kentik.
- [ ] **Step 2: Run** `npx vitest run src/features/network-agent/notes src/features/network-management/notes.test.ts 2>&1 | tail -n 40` → FAIL.
- [ ] **Step 3: Implement** both files, the copy verbatim, in edits of at most ~80 lines.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(notes): the running and Network management notes`.

## Phase end

In the worktree: `npm test 2>&1 | tail -n 40`, `npm run build 2>&1 | tail -n 40`. No screen uses the
notes yet (phase 03 pins step 1's), so the check in the running app is a render of a test page only
in the tests above. Merge `network-agent-r2-notes` into `network-agent-deployment` (after 01, or
before it: the files don't overlap), run the suite there, update the progress file.
