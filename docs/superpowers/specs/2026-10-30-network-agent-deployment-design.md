# Network Agent Deployment — Design

**Date:** 2026-10-30
**Status:** Draft, pending review
**Repo:** `onboarding` (UI-only prototype; all data simulated)
**Sources:** Confluence "Network Agent Orchestration & Deployment" (space NNM, page 6208651986);
New Relic docs on installing and monitoring kTranslate (SNMP, flow and syslog setup, container
management and health, SNMP profiles, troubleshooting); brainstorming session of 2026-10-29/30.

## 1. Intent and why

kTranslate, soon to be the **New Relic Network Agent**, still takes weeks to months to deploy at a
large organization. The current guided install only gets as far as a `docker run` command and a
starter `snmp-base.yaml`. Everything after that is manual:

- Hand-editing YAML for subnets, SNMP credentials, tags, metric filters and enabled MIBs.
- Running a separate container for each job type (SNMP, each flow type or port, syslog), and
  removing and restarting containers for every config change.
- Splitting subnets by hand, because default discovery checks 4 IPs at a time with a 3-second
  timeout: about 13 minutes for a /22 and about 14 hours for a /16.
- Supporting a new device type by running an SNMP walk by hand, forking `kentik/snmp-profiles`,
  writing a profile, then opening a PR or volume-mounting a private profiles folder. Unmatched
  devices show up as "Kentik Default".
- Upgrading by pulling a new image and redeploying "with your original settings".

New Relic also keeps no copy of a customer's setup. Health is checked only through NRQL queries
and log searches the customer writes. If a host dies, the customer rebuilds it from whatever files
they kept.

**Anchor example:** the NFL rollout. They had 13 stadiums, needed auto-discovery that New Relic
built a custom solution for, had new device types to onboard, and needed a lot of hand-holding.
(Their wish for one container per stadium was specific to them; see §2 anti-goals.)

**What this project builds:** clickable mocks, inside this prototype, in two parts.

- **Network Agent onboarding.** A new end-to-end way to deploy agents that monitor network
  devices, with NetFlow and syslog as parts of it. The customer:
  1. Runs one `docker run` command.
  2. Lists the IP ranges, or individual IPs, to monitor.
  3. Does everything else in the New Relic UI.

  Discovery may run for up to about 2 hours in the background. Hands-on time to first data is
  about 30 minutes. The same command adds more machines. Device models with no profile get one
  automatically. New Relic keeps a copy of the whole setup in the customer's account, so a failed
  machine can be replaced in minutes and New Relic can help stand up a new instance.
- **Network management.** A new section for what's shared across Juniper Mist, Cisco Meraki and
  the Network Agent: cross-source tagging rules, and the sites created by a separate background
  topology job. Tagging rules therefore leave every onboarding, including the existing Mist/Meraki
  wizard. Tags that belong to an SNMP profile are different: they're still edited in the Network
  Agent setup, in the profile editor.

**Audience for the mocks (my guess):** internal stakeholders (engineering, design, leadership),
to agree on the experience and size the engineering work. All sample data is fictional, so the
mocks can also be shown to customers.

**What success looks like for the mocks (my guess):** a presenter can click through the whole
journey in about 10 minutes, and a viewer can point to where each of today's manual steps went.

## 2. Goals, non-goals, anti-goals

**Goals**

- Show the whole journey end to end as clickable screens with simulated data:
  install → tell us what to monitor → discover → review and customize → unrecognized devices →
  go live → run day to day → recover from a failure.
- Make each manual step from today's process visibly disappear: no YAML, no manual walks, no
  container restarts, no per-site hand-holding.
- Make the orchestrator's decisions easy to follow: how many collectors, which IP ranges each one
  polls, why a range was split, and how much more machine capacity is needed.
- Make recovery concrete. New Relic holds the setup, and replacing a machine means running one
  command.
- Show profile editing the way the SNMP profile creator skill does it, using its OID selector
  (`docs/reference/selector.html`) mostly as is.
- Add a Network management section with cross-source tagging rules and topology-created sites,
  and take the tagging step out of the Mist/Meraki wizard.
- Show the Network Agent setup as an editable integration on the Integrations page, next to Mist
  and Meraki.

**Non-goals**

- Real agents, real discovery, real PRs or any real deployment. Everything is simulated in the
  browser.
- Installs other than Docker (no OS packages, Podman or Kubernetes).
- Edge buffering / store-and-forward (the Confluence doc's "last priority").
- Kubernetes-native high availability. It drops out because the agent is Docker only.
- A topology map. Sites & topology shows the job's status and the sites it created, as lists
  (my call).
- Building the topology job itself. Its results are canned.
- Changes to the Mist/Meraki wizard beyond removing its tagging step, and changes to the
  dashboard page.

**Anti-goals** (any of these makes the work a failure, even if it technically works)

- Any YAML, config file or CLI flag in the customer's path beyond the single `docker run`
  command.
- "One machine per site" or "one collector per site" as the default behavior. Both were
  NFL-specific requests.
- Any site context in the Network Agent. Sites come only from the topology job in Network
  management.
- Cross-source tagging rules (regex rules, custom tags on devices) inside any onboarding, Network
  Agent or Mist/Meraki. They live in Network management. This doesn't cover tags inside SNMP
  profiles, which are edited in the Network Agent setup.
- Asking the customer to define sites by hand, or asking for IP ranges for flow or syslog.
  (Listing the IP ranges and individual IPs to monitor is expected; see step 2.)
- Making the customer start profile generation for an unrecognized device, or wait for its PR to
  merge before the device gets monitored.
- An entry point built around separate SNMP, NetFlow and Syslog setups. The Network Agent is
  deployed once, covers all of them, and has a single catalog tile.

## 3. Constraints

- **Docker only.** The agent installs with one `docker run` command on any machine that runs
  Docker. Docker runs in many environments, so the design doesn't name an operating system. Every
  machine uses the same command.
- **Build on the existing prototype.** It uses React 18, Vite, TypeScript and `react-router-dom`,
  with Vitest and Testing Library for tests. New areas plug in through the feature registry
  (`src/app/registry.ts` plus a `*.feature.tsx` manifest with routes and nav). Reuse the shared UI
  primitives in `src/components/ui/` (Button, Modal, StatusPill, ProgressSteps, TextField, Select,
  Checkbox) and the dark theme tokens in `src/styles/theme.css`. Mock services persist to
  `localStorage` behind a store module, the same pattern as
  `src/features/integrations/data/integrationsStore.ts`. Deployment is a static build on AWS
  Amplify (`amplify.yml`), as today.
- **No backend, secrets or network calls.** Every result is canned or computed in the browser.
- **Naming.** The UI says "New Relic Network Agent" (or "Network Agent"). kTranslate is not
  mentioned in the UI.
- **Flow and syslog are pushed by devices.** Devices are configured on the customer's side to send
  to a listener address (default UDP 9995 for flow, UDP 514 for syslog). There are no IP-range
  settings for flow or syslog.
- **Credentials always live in the customer's New Relic account, encrypted.** There is no option
  to keep them only on the customer's machines. New and replacement machines get them from there.
- **Where profiles live.**
  - *Customized* SNMP profiles (standard profiles with the customer's changes) are stored in the
    customer's New Relic account. They are private to that customer, reused for that customer's
    future deployments, and never sent to the public repo.
  - Every device with no profile match gets a profile for its model automatically, whatever the
    customer does: an SNMP walk, a draft from the SNMP profile creator skill, and a PR to the New
    Relic profile repo, to grow it. Until the PR merges, the draft lives in the customer's New Relic
    account, and the customer is told so (§5, step 5).
- **Profile editor reference.** `docs/reference/selector.html` is an OID selector generated by the
  SNMP profile creator skill for a RUCKUS ICX 8200-48PF. The mock's profile editor is this file,
  used mostly as is, including its rules for which OIDs can switch between metric and tag (§5,
  step 4). Its embedded data (`OID_DATA`) is the main fixture.
- **One catalog tile.** The catalog shows a single "Network Agent" tile in place of the SNMP
  Metrics, NetFlow Logs and Syslogs tiles.

## 4. Core concepts and rules

**Terms** (use these words in the UI, consistently)

| Term | Meaning |
|---|---|
| Machine | Any VM or server that runs Docker, provided by the customer. |
| Agent | The New Relic Network Agent container, installed once per machine with the same command. It registers with New Relic and takes instructions from it. |
| Collector | A worker container the agent starts by itself. SNMP collectors poll devices. A flow listener and a syslog listener receive data that devices push. |
| Profile | What to collect from a device model, and how often. |

Sites are not a Network Agent concept. They come from a separate topology job and live in Network
management (§6).

**Profile kinds**

- *Standard*: comes from the New Relic profile repo.
- *Customized*: a standard profile with the customer's changes, such as added or removed metrics or
  a different polling interval. Stored privately in the customer's account (§3).
- *Draft*: generated automatically for an unrecognized device model and submitted as a PR to the
  repo. It is used right away for that customer, is stored in their account until the PR merges,
  and then becomes Standard. A draft is assigned an existing device category (switch, router,
  firewall, access point, UPS, PDU…) so the device shows up in the New Relic UI immediately (my
  call).

**Orchestrator rules.** The behavior is simulated but must stay consistent across screens.

1. Collector capacity is computed, not fixed. It depends on metrics per device, polling interval,
   and device response time. In the sample data, one collector handles about 1,000 devices at
   60-second polling, about 110 metrics per device, and 18 ms average response. Doubling the
   polling interval roughly doubles capacity, and doubling metrics per device roughly halves it
   (this follows the Confluence rationale). Slow devices count as heavier load.
2. Collectors are filled to about 85% of capacity, leaving room for growth from future discovery
   (my call).
3. Devices are packed by capacity, with no site context. Devices on the same subnet stay together
   on one collector where possible, so each collector maps to clear IP ranges (my call). Several
   subnets can share a collector. A subnet is split across collectors only when it alone is bigger
   than one collector can handle.
4. Collectors are spread across the customer's machines according to each machine's CPU and
   memory. If capacity is short, the plan says how many more machines are needed and what size,
   and starts monitoring whatever fits now. When a machine joins, collectors are rebalanced across
   all machines. A collector only goes to a machine that can reach its ranges, so a machine
   installed inside a separate network takes that network's ranges (my call).
5. The first machine also runs collectors, so nothing is installed twice.
6. One machine more than the plan needs is recommended for failover. All machines share the work
   (active-active, as in the Confluence doc's standalone-VM approach). If one fails, the others
   take over its collectors automatically. Without that headroom, the customer replaces the
   machine (§5, step 8).
7. When scheduled discovery finds new devices and the customer adds them, they join the collector
   that polls their subnet. If that collector is over its limit, the orchestrator splits or moves
   ranges, or asks for another machine.

**Discovery rules**

- The input is any number of IP ranges and individual IPs, the SNMP credentials to try, and an
  optional "never scan" list. Nothing else is asked before discovery.
- Large ranges are split across workers so that even a /16 finishes in 1–2 hours.
- Each responding device is identified (vendor, model, sysObjectID) and matched to a profile, or
  marked unrecognized. An unrecognized model starts automatic profile generation as soon as it's
  found (step 5).
- The agent still collects LLDP/CDP neighbor data from devices as part of their profiles. The
  separate topology job uses it (§6). The onboarding doesn't show sites.
- Ranges that don't answer from the agent's machine are flagged as a likely separate network,
  which needs an agent installed inside it. That machine joins the same setup; there is one
  Network Agent setup per account.
- Per-range choices from the Confluence doc, such as "Ping only for this range", are made after
  discovery in step 4 by selecting devices by range (my call). This keeps the input to step 2 to
  the ranges and IPs themselves. Tags bound to a range are set in Network management.

**Flow and syslog rules**

- Asked as two yes/no questions in step 2. Each "yes" starts a listener right away on the first
  machine, before discovery finishes.
- The UI shows the address to send to (IP, protocol and port) with a Copy button, and recommends a
  DNS name or virtual IP so a replacement machine can take over without device changes.
- Cisco ASA, NBAR and Palo Alto flow need their own listener on another port. That is a checkbox.
- Senders are matched to discovered devices, so flow, syslog and SNMP data for a device land on one
  entity.

## 5. The journey, screen by screen

Setup (steps 1–6) is a resumable, step-by-step flow with a progress indicator (`ProgressSteps`).
It runs as full pages inside the app shell, not in a modal like the Mist/Meraki wizard, because its
tables and the profile editor need the room (my call). Leaving partway keeps progress, and coming
back returns to the same step. Steps 7–8 are the day-to-day area that setup lands in. Target times
are shown in the UI as guidance, not promises.

**Gating** (my call):
- **Start discovery** needs at least one valid range or IP, and one credential.
- Step 4 can be left for later ("Do this later"). Step 5 needs nothing from the customer.
- Go live becomes available once discovery has finished.

### Step 1: Install the agent (target ~2 min)

- An intro panel lists the prerequisites in plain words: a machine that runs Docker, outbound
  HTTPS to New Relic, and network reach to the devices.
- The account and data region are preselected from the sample data.
- One `docker run` command appears with the account and a masked registration token built in, and a
  Copy button. The token's expiry is shown (24 hours; my call). Suggested shape:
  ```
  docker run -d --name nr-network-agent --restart unless-stopped \
    -v /var/run/docker.sock:/var/run/docker.sock \
    -e NR_JOIN_TOKEN=nrjt-•••••••• newrelic/network-agent:latest
  ```
  It doesn't use host networking, so the same command works wherever Docker runs. The flow and
  syslog listeners publish their own ports when the agent starts them (my call).
- The screen shows "Waiting for the agent to connect…". After the simulated connect, a machine card
  appears: `nyc-netagent-01 · 4 vCPU / 8 GB · Docker 26.1 · Connected`.
- Then a preflight checklist runs line by line: Docker version, permission to start containers,
  outbound access to New Relic, required ports free (UDP 162, 514, 9995), enough CPU and memory,
  and clock set to UTC (needed for flow).
- The simulation includes one warning to show why the checks matter: the clock is on
  America/New_York, with a "How to fix" note and a "Re-check" button that turns it green.

### Step 2: Tell us what to monitor (target ~3 min)

- **IP ranges and individual IPs.** Add as many entries as needed, one per line: CIDR ranges
  (`10.64.0.0/16`), single IPs (`10.10.5.20`) or start–end ranges (`10.10.1.1-10.10.1.200`; my
  call). Each entry is validated, the total IP count is shown, and a live discovery estimate
  updates (for example "≈1 h 30 min").
- **Never scan** (optional). Ranges or IPs that must not be touched, in the same formats.
- **SNMP credentials to try**, in order: v2c community strings and/or SNMPv3 users (user name, auth
  protocol and passphrase, privacy protocol and passphrase). Inputs are masked. Discovery uses the
  first one that works for each device.
  - A line under the fields says: "Credentials are stored encrypted in your New Relic account.
    New and replacement machines get them automatically." There is no other storage option.
- **Collect flow? Collect syslog?** Two yes/no toggles. Each "yes" immediately shows that the
  listener is running on `nyc-netagent-01`, plus the address to send to with a Copy button: flow at
  `10.20.0.15 UDP 9995`, syslog at `10.20.0.15 UDP 514`.
  - A checkbox reads "Also sending Cisco ASA, NBAR or Palo Alto flow?" and adds a listener on
    another port.
  - A note recommends a DNS name or virtual IP.
  - There is **no** "email to my network team" action (removed at the user's request).
- The primary action is **Start discovery**.

### Step 3: Discover (target ≤ 2 hrs, in the background)

- The progress screen shows:
  - an overall bar and time remaining;
  - workers in use;
  - running counts of IPs scanned, responding, reachable over SNMP, identified, and unrecognized;
  - a live list of devices as they're found (name, IP, vendor/model, matched profile).
- A side panel shows flow and syslog senders arriving and how many have been matched to
  discovered devices.
- A second panel shows new device types. When a device has no profile match, its model appears
  with "Building a profile automatically" and the step-5 stages tick through on their own.
- The customer can leave and come back, and progress keeps going. When it finishes, a banner says
  "Discovery finished: 9,870 devices. 3 new device types got profiles automatically" and links
  to step 4.
- An unreachable range is called out, for example "10.200.0.0/16 didn't answer from
  nyc-netagent-01. It looks like a separate network. Install an agent inside it." The same
  install command is offered.

### Step 4: Review and customize (target ~20 min)

The step has three tabs: **Devices**, **Profiles** and **Flow**. Sites and cross-source tagging
rules aren't here; both live in Network management (§6). Tags inside SNMP profiles are edited
here, in the profile editor. The same tab screens are reused after setup in the day-to-day area
(§11). Every rule set here also applies to future discoveries.

**Devices**
- A searchable, filterable table with columns for name, IP, vendor/model, profile, monitoring
  (Ping only / SNMP), polling interval and status.
- Devices can be selected individually or by range (CIDR). Bulk actions: Ignore, Monitor with
  Ping only, Monitor with SNMP, Set polling interval (the device-level override).
- Exclusion rules can match by range (CIDR), MAC vendor (OUI, e.g. IP phones or printers) or
  hostname pattern (e.g. contains `_Printer`). Each rule previews how many devices it removes.

**Profiles** (SNMP profile management)
- A table of every profile in use: profile, used by (devices and models), metric count (with
  custom ones counted separately), polling interval, and source (Standard / Customized · your
  account / Draft · PR #482 open · your account).
- The profile's polling interval can be set in the table. Device-level overrides are in Devices.
- **Customize** (or **View draft** for a draft) opens the profile editor, full width.
- Saving a change to a standard profile creates or updates a Customized profile in the customer's
  account. The table then shows it as "Customized · your account" with its custom count. A
  Customized profile can be reset to standard (my call).
- **Customization mode** (my call): the profile's current contents show as already selected, meaning
  the applied base profiles under Extends plus the OIDs the standard profile collects. In the demo,
  the standard Ruckus ICX profile is the selector's 41 `auto_selected` picks. Anything the customer
  adds on top counts as custom. The demo example adds broadcast and multicast packet counters from
  IF-MIB, which the walk confirmed and the standard profile doesn't collect. Customize pulls a walk
  from one of the profile's devices (simulated), so the walk dots show what those devices answer.

**The profile editor is `docs/reference/selector.html`, used mostly as is**
- Use the file itself rather than rebuilding it: same layout, controls, look and rules. Host it as
  its own page inside the app, for example in a full-width frame, with a **Back to profiles** link
  around it (my call).
- Unchanged from the file: a header with the device model, sysObjectID and OID search; filters
  (collapse/expand all, "Confirmed in snmpwalk only", "Hide deprecated", a shown count, the
  walk-dot legend); the OID tree on the left in three sections (Extends, Metrics, Tags); the
  selected OIDs on the right, split into Metrics and Tags, with an **Additional tags** box; and a
  footer with Clear All and Save.
- **Rules to keep.** The skill's output sets these for each OID, and the editor enforces them:
  - `suggested_role` puts an OID under Metrics or Tags and is its role when picked.
  - `locked` decides whether it can switch. Only unlocked OIDs get "Convert OID to Tag" or
    "Convert OID to Metric". In the Ruckus data the skill locked every OID's role, so that model
    shows no convert buttons. That's correct, not a bug to fix.
  - `auto_selected` OIDs start checked.
  - `confirmed` drives the walk dot and the "Confirmed in snmpwalk only" filter. With no walk,
    both are hidden.
  - `deprecated` (with `status: obsolete`) and `confidence: regex` show badges. "Hide deprecated"
    starts on.
  - Extends are whole profiles. Applied ones (`origin: extends`) start checked. Ones the skill
    considered and dropped (`extends_available`) start unchecked. Their OID rows are read-only.
  - Only metrics get a polling interval override and a rename label (their name in New Relic).
  - Rename labels and additional tag keys use letters, digits and underscores, starting with a
    letter. Tag values allow letters, digits and `. _ - /`.
  - Group and sub-group checkboxes select every visible row and show a partly-checked state.
  - Save is blocked when nothing is selected or an input is invalid. Clear All goes back to the
    applied base profiles.
- **Changes from the file, and only these** (my calls):
  - The title "Kentik OID Selector" becomes "SNMP profile editor". The UI names neither Kentik
    nor kTranslate.
  - The data (`OID_DATA`) and the device line move out of the file, so the same editor opens any
    profile: the Ruckus data, the two synthetic models, and saved Customized profiles.
  - It can start from a saved selection, in the shape its save produces, so a Customized profile
    reopens as saved. A standard profile starts from its own contents (Customization mode).
  - **Save selections** becomes **Save to your account**. It hands the selection to the mock
    store instead of downloading a JSON file.

**Flow** (shown only if flow was turned on)
- A list of flow senders matched to devices, with keep or drop per device and per interface.
- An estimate of monthly ingest saved by dropping the rest at the edge (my call).

### Step 5: Unrecognized devices (automatic; nothing for the customer to do)

- A list of unrecognized devices grouped by model (sysObjectID), with counts and ranges. The main
  demo model is the RUCKUS ICX 8200-48PF (§9).
- Every device with no profile match is covered automatically, whatever the customer does. For
  each model, these stages start as soon as discovery finds it (step 3), and the list shows where
  each model is:
  1. "Pulling an SNMP walk from a RUCKUS ICX 8200-48PF at 10.64.21.14… 84 OIDs answered".
  2. "Drafting a profile with the SNMP profile creation skill… 41 OIDs picked".
  3. "Monitoring now with the draft · PR #482 opened to the New Relic profile repo", with a
     non-functional link. The other two models get PRs #483 and #484.
- One walk per model, from one of its devices, because devices of the same model share a profile
  (my call).
- **A notice tells the customer what happened**, because the drafts live in their account:
  "3 device models had no profile, so we built profiles from SNMP walks and opened pull requests
  to the New Relic profile repo. Until each pull request merges, its draft profile is stored in
  your New Relic account." The pull requests contain only the profiles, never the walk data or
  anything that identifies the customer (my call), and the notice says so.
- **View draft** opens the draft in the step-4 profile editor: the skill's picks are checked (the
  `auto_selected` OIDs), base profiles are applied under Extends, and the walk dots show what the
  device answered. Changes the customer makes are saved as a Customized profile in their account
  and don't go into the PR (my call).
- When a PR merges (simulated, §10), the draft becomes *Standard* and its copy in the customer's
  account is removed. Any changes the customer made stay as a Customized profile (my call).
- Nothing here blocks go-live. **Continue** moves on.

### Step 6: Go live (target ~2 min, plus ~2 min per extra machine)

- **Plan header**, e.g. "9,870 devices · 12 SNMP collectors + flow + syslog · needs ~12 vCPU on 3
  machines".
- **How this was sized** explains the plan in plain words:
  - capacity per collector at the current settings;
  - the ~85% fill;
  - that devices on the same subnet are kept together;
  - which range was split and why;
  - what a different polling interval would do.
- **Machine cards** show name, size, number of collectors, and a planned-load bar. Machines still
  needed appear as dashed "Machine 2 · needs 4 vCPU / 8 GB" cards. An "Extra machine for failover
  (recommended)" card explains that all machines share the work and take over for each other.
- **Collector table** columns: collector, ranges it polls, devices, machine, status (Running /
  Waiting for machine). A split range is labeled ("part 1 of 2: too big for one collector").
- **Primary action:** "Start monitoring what fits now (2,280 devices)". Secondary: "Copy install
  command for more machines", the same `docker run`. As simulated machines join, waiting
  collectors start on their own.
- Changing the polling interval or metrics in step 4 re-sizes the plan (my call). That makes the
  orchestrator's reasoning visible.
- When collectors start, each shows "First data received". A link goes to the existing network
  dashboard route.

### Step 7: Run it day to day (the Network Agent overview)

- **Fleet view.**
  - Machines: status, version, CPU, memory, disk and network I/O, collector count.
  - Collectors: ranges, devices, poll success rate, timeouts, average response time, last poll.
  - Listeners: flow per second, syslog messages per second.
  - Problems are labeled as either a device/network issue or an agent/machine issue.
- **New-device alerts from scheduled discovery.** The schedule is set here (hourly, every 6 hours
  or daily; default every 6 hours, my call). An alert reads "Scheduled discovery found 14 new
  devices in 3 ranges" and opens a review list.
  - **Add** (one click) places each device on the collector for its subnet. Tagging rules from
    Network management apply automatically.
  - **Ignore** skips it.
  - Unknown device types are highlighted as possibly unexpected. They get profiles automatically,
    the same way as step 5, with the same notice.
- **Capacity alerts**, e.g. "Machine 2 is at 92% planned load", with options: add a machine, or
  poll less often (showing the effect).
- **Upgrades.** "Network Agent 2.4.1 is available" → Upgrade all, or per machine, shown as a
  rolling upgrade.

### Step 8: Recover from a failure

- **Simulated failure** of a chosen machine (§10).
- **With failover headroom:** a banner reads "nyc-netagent-02 stopped responding. Its 4
  collectors moved to nyc-netagent-01 and nyc-netagent-03." A short gap is shown and data
  continues.
- **Without headroom:** the machine shows Offline with **Replace machine**. That gives the same
  command (with a new token). When the simulated machine joins, it takes over the same collectors.
  The screen says "Restored from your saved setup (version 14, saved 2 days ago). No re-discovery
  needed." Data continues on the same entities.
- **Credentials** come from the customer's New Relic account, where they're stored encrypted, so a
  replacement machine gets them automatically. Nothing needs re-entering, even if every machine is
  lost.
- **Flow and syslog address.** If devices send to the failed machine's IP, the screen says: "Your
  devices send flow to 10.20.0.15. Give the new machine this IP or point your DNS name at it."
- **Saved setup and history.** A list of versions with what changed and when (e.g. "Added 14
  devices", "Customized the Ruckus ICX profile"). Versions are view-only in the mock (my call).
- **Share with New Relic Support:** an off-by-default switch that gives Support read-only access
  to the saved setup (my call).

### Editing the setup later

The Network Agent setup shows up as an editable integration on the Integrations page (§11).
**Edit** opens a setup summary, following the Mist/Meraki pattern of opening on Review. It has one
section per part of the setup, each with an Edit link back into that step:

- **Machines:** add one (same command) or replace one.
- **What to monitor:** ranges and individual IPs, never-scan list, credentials, flow and syslog.
  Adding a range or IP offers "Discover it now". Turning flow or syslog off stops that listener.
- **Devices, profiles and flow:** the step-4 and step-5 screens.
- **Deployment plan:** the step-6 plan, which re-sizes after any change.

Changes apply to the running agents straight away, with no restarts. Each saved change adds a
version to the setup history (step 8).

## 6. Network management (shared across sources)

A new nav section for things that apply across Juniper Mist, Cisco Meraki and the Network Agent.
It has two pages. Both use canned cross-source sample data (§9), whichever integrations are
connected in the demo (my call).

### Tagging rules

- One list of rules that applies to devices from every source. Each rule has a source filter: all
  sources, or only Mist, Meraki or the Network Agent (my call).
- **Regex tagging rules** turn hostname parts into tags, e.g. `TX-DAL-STR405-SW1` → state `TX`,
  city `DAL`, site `STR405`, type `Switch`. Short codes like `SW` map to readable values. A live
  preview runs against device names from all connected sources and shows matches and
  non-matches.
- **Custom tags** can be added to devices (by selection, source or range) and to metrics (a metric
  or group of metrics, e.g. owner `optics-team` on "Optic receive power").
- Rules apply to existing devices and to future ones from discovery or vendor sync.
- Tags defined inside an SNMP profile (OIDs collected as tags, and the profile's additional tags)
  are not edited here. They belong to the profile and are edited in the Network Agent's profile
  editor (§5, step 4).
- The existing regex matching and preview logic can be reused here
  (`src/features/integrations/logic/tagging.ts`, `StepTaggingRules`, `RulePreview`).
- Empty state: "No tagging rules yet", with a one-line explanation and **+ Add rule**.

### Sites & topology

- A **topology job** runs in the background, separately from any onboarding. It combines data from
  Juniper Mist, Cisco Meraki and the Network Agent (including LLDP/CDP neighbors) into one
  cross-vendor topology and creates sites from it.
- A status strip shows the last run, next run and sources included, with **Run now**. The default
  schedule is every 6 hours (my call).
- **Sites list:** name, devices, sources (e.g. "Network Agent · Cisco Meraki"), last updated.
- **Site naming rule:** "Name each site from its devices' hostnames: use parts [1 to 3] split on
  [-]", or a regex pattern. A live preview shows example hostname → site name → devices, and a
  summary reads "121 sites named by the rule · 2 need a name".
- **Rename** any site. Renames stick across future topology runs (my call). Merging and splitting
  sites aren't in this pass.
- Before the first run, the page says "Sites appear after the topology job runs" and offers
  **Run now**.

## 7. Change to the Juniper Mist / Cisco Meraki wizard

- Remove the optional **Tagging** step. The wizard goes from Connect → Select scope → Tagging →
  Review to Connect → Select scope → Review.
- Remove the "Tagging rules" row from the Review step.
- Mist and Meraki devices get their tags from Network management instead. The success screen
  points there with "Set up tagging rules in Network management" (my call).
- Saved integrations may still have `taggingRules` from before. The mock can ignore that field, and
  no migration is needed (my call).
- Update the wizard tests that cover the tagging step.

## 8. What New Relic keeps (the setup copy)

New Relic keeps a copy of each customer's setup in their own account. It is used to restore a
failed machine, to add machines later, and to let New Relic help stand up a new instance. The
copy holds:

- IP ranges, individual IPs and the "never scan" list
- flow and syslog choices and listener addresses
- the device inventory, including ignore, Ping/SNMP and polling choices
- exclusion rules
- **customized profiles** (private to this customer, reused for their future deployments)
- **draft profiles** and the walks they were built from, until their PRs merge
- the deployment plan (which ranges each collector polls, on which machine)
- the discovery schedule
- **credentials**, always encrypted
- a version history of all of the above

Device telemetry (metrics, flow, syslog) is ordinary New Relic data and isn't part of this copy.
Tagging rules and topology sites are also saved in the account, but as part of Network management
(§6), because they apply across sources.

In the mock this all lives in the browser's `localStorage`. The UI should still talk about it as
"saved in your New Relic account".

## 9. Sample data

The sample customer is **Acme Retail**, a fictional company. Its account is "Acme Retail –
Production", in the US region. The data must be deterministic, so every demo looks the same.

- **Ranges:** `10.10.0.0/16` (HQ and two data centers) and `10.64.0.0/16` (120 stores, one /26
  each). There's also a separate, unreachable `10.200.0.0/16`, used to demo the "separate
  network" flag.
- **Devices:** 9,870 in total. The mix is switches (including RUCKUS ICX store switches), routers,
  firewalls, wireless access points, UPSs, PDUs, LTE backup routers, IP phones and printers
  (good candidates for exclusion rules).
- **Hostnames** follow `STATE-CITY-SITE-TYPE##` (e.g. `TX-DAL-STR405-SW1`). A few don't, which
  gives the "need a name" case in Sites & topology.
- **Profiles:** 31 in use. "Ruckus ICX switches" is the customization example, using the selector
  data. It's a standard profile (the selector's 41 picks plus its applied base profiles) that the
  customer extends with broadcast and multicast counters from IF-MIB.
- **Integrations page row:** "Network Agent – Acme Retail Production".
- **Unrecognized device models:** 3.
  - The main one is the RUCKUS ICX 8200-48PF: 48 devices, sysObjectID
    `1.3.6.1.4.1.1991.1.3.68.2.3`, backed by the `docs/reference/selector.html` data. PR #482.
  - The other two, an LTE backup router (PR #483) and a PDU (PR #484), use smaller synthetic
    datasets in the same shape. The LTE router's data includes a few OIDs the skill left
    unlocked, so the demo can show "Convert OID to Tag" and "Convert OID to Metric" (my call).
- **Flow:** 37 senders. **Syslog:** 120 senders. **Listener address:** `10.20.0.15`.
- **Machines:** `nyc-netagent-01` (4 vCPU / 8 GB) connects first. The plan needs 3 machines, plus
  1 more recommended for failover.
- **Collector plan** (consistent with §4): 12 SNMP collectors, plus the flow and syslog listeners.
  - `10.10.0.0/20` (data center, 1,420 devices) is too big for one collector. It's split into
    `10.10.0.0/21` and `10.10.8.0/21`, 710 each.
  - `10.10.16.0/21` (data center, 860) runs alone.
  - `10.10.24.0/22` (HQ, 640) shares a collector with a small store block, `10.64.60.0/24` (4
    stores, 232): 872 in total.
  - The other 116 stores are packed into 8 collectors of roughly 840–870 devices, each covering a
    /22 block (e.g. `10.64.0.0/22`, 868).
- **Start now:** 2,280 devices (the three `10.10.x` collectors on `nyc-netagent-01`).
- **Scheduled discovery event:** 14 new devices in 3 ranges.
- **Network management:**
  - The topology job draws on 3 sources (Network Agent, Cisco Meraki, Juniper Mist) and has
    created 123 sites: HQ `NY-NYC-HQ01`, data centers `TX-DAL-DC01` and `NJ-SEC-DC02`, and 120
    stores named `STATE-CITY-STR###`. 2 sites need a name.
  - Sample tagging rules: one regex rule (state, city, site and type from hostnames) and one
    custom tag (owner `optics-team` on optic metrics).

## 10. Simulation mechanics

- Anything that takes time in real life is simulated: agent connect, preflight, discovery, walk and
  profile drafting, PR merge, machines joining, failures, upgrades and scheduled discovery.
  - Each runs on a short timer: seconds, not hours.
  - Discovery shows about 1.5 hours of progress in roughly 30 seconds.
- A collapsible **Demo controls** panel (my call) lets a presenter move at their own pace:
  - skip discovery to the end
  - connect the agent now
  - add a machine
  - fail a machine
  - merge a draft profile's PR
  - trigger a scheduled discovery that finds new devices
  - offer an upgrade
  - run the topology job
  - reset the demo to empty
- All state is saved in `localStorage` through a mock service module, so a page refresh keeps the
  demo where it was. Reset clears it.
- No randomness. The same actions always give the same results, so demos repeat reliably.

## 11. Placement in the prototype

- **New feature module** `src/features/network-agent/`, with its manifest registered in
  `src/app/registry.ts`.
- **Navigation** (my call): two new sections in the left nav.
  - **Network Agent**, with three links:
    - **Overview.** Before setup it shows an empty state, "Deploy the Network Agent", that starts
      step 1. While setup is in progress it resumes the current step. After go-live it becomes
      the fleet view (step 7).
    - **Devices.** The step-4 Devices and Flow tabs, reused after setup.
    - **Profiles.** The step-4 Profiles tab, the profile editor and the step-5 unrecognized
      devices list, reused after setup.
  - **Network management**, with **Tagging rules** and **Sites & topology** (§6).
- **Integrations catalog.** In the "Agent Based Integrations" panel, one **Network Agent** tile
  replaces the SNMP Metrics, NetFlow Logs and Syslogs tiles. Its description reads "SNMP polling,
  NetFlow and syslog from one agent".
  - It opens the Network Agent instead of the "coming soon" placeholder, or the overview if setup
    is already done.
  - The direct vendor and CloudFlow tiles don't change.
  - Update the catalog fixtures and tests to match (`fixtures.ts`, `CatalogModal.test.tsx`).
- **Integrations page.** The Network Agent setup appears in the integrations list next to Mist and
  Meraki. There is one setup per account; a separate network adds a machine to it rather than
  creating a second setup.
  - The row shows the name, type "Network Agent", status, a summary ("9,870 devices · 3 machines ·
    flow + syslog") and when it was last updated.
  - Status wording (my call), mapped onto the existing `StatusPill`:
    - "Setting up · step 3 of 6", grey, with **Resume**.
    - "Running", green.
    - "Needs attention", red: for example, a machine is offline with no failover headroom.
  - **Edit** opens the setup summary ("Editing the setup later", §5).
  - **Delete** asks for confirmation ("This stops monitoring 9,870 devices and disconnects 3
    machines. The saved setup and its history are deleted.") and, in the mock, resets the Network
    Agent to empty.
  - Once a setup exists, the catalog tile opens it instead of starting a new one.
- **Look and feel.** Use the existing dark theme tokens and UI primitives so the new area matches
  the rest of the prototype. The one exception is the profile editor, which keeps the selector's
  own look (§5, step 4).

## 12. Decisions: the user's and mine

**Decided by the user**

- Clickable end-to-end mocks in this prototype, with simulated data and no real deployments.
- An overall better way to deploy the Network Agent, not built around the SNMP, NetFlow and
  Syslog tiles.
- Start from shared IP ranges: any number of entries, including individual IPs. No site context in
  the Network Agent.
- Step 4 has a customize flow: profile review and custom metrics (SNMP profile management) and
  exclusions.
- The profile editor is `selector.html` from the SNMP profile creator skill, used mostly as is,
  keeping its rules for which OIDs can switch between metric and tag. It lives in
  `docs/reference/`.
- Cross-source tagging rules are shared across Mist, Meraki and the Network Agent. They leave every
  onboarding, including the Mist/Meraki wizard, and move to a new Network management section.
  Tags inside SNMP profiles are still edited in the Network Agent setup.
- A separate background topology job builds cross-vendor topology (Juniper, Cisco, Network
  Agent) and creates sites. Site renaming lives there.
- One Network Agent tile in the catalog. NetFlow and syslog are parts of the agent onboarding.
- The Network Agent setup shows up as an editable onboarding on the Integrations page, with one
  setup per account.
- Flow and syslog: ask whether they're needed, start a listener, and show the IP to send to.
  Sending is a device-side configuration change. No "email my network team" action.
- Every device with no profile match gets an automatic walk, a profile from the SNMP profile
  creation skill and a PR to the New Relic repo, whatever the customer does. The customer is told,
  because the drafts live in their account until the PRs merge.
- Customized profiles are stored in the customer's New Relic account, for that customer only,
  and reused for their future deployments.
- Credentials are always stored in the customer's New Relic account, encrypted.
- Orchestrator: capacity is calculated and devices are sharded by it. One machine or collector per
  site was NFL-only.
- Scheduled discovery raises alerts for newly found devices.
- Docker only, with no operating system named, because Docker runs in many environments.
- New Relic keeps a copy of the setup so a failed instance can be rebuilt.

**My calls (open to change)**

- Specific preflight checks, including the simulated timezone warning, and a 24-hour token.
- "Never scan" list. Listeners start before discovery ends. An extra listener for ASA, NBAR and
  Palo Alto flow. A recommended DNS name or virtual IP for the listener address.
- Flow and syslog senders matched to discovered devices. LLDP/CDP data feeds the topology job.
- Drafts monitor right away while their PR is open, and get an existing device category.
- Unrecognized devices: one walk per model. PRs contain only the profile, never walk data or
  anything identifying the customer. A customer's changes to a draft stay private as a Customized
  profile. A merged draft's copy is removed from the account.
- Profile editor: hosted as its own page inside the app. The only changes to the file are the
  title, the data moved out, starting from a saved selection, and Save to your account. Customize
  pulls a walk so the walk dots show. The synthetic LTE router data has unlocked OIDs, to show
  conversion.
- About 85% collector fill. Devices on the same subnet kept together. Start monitoring what fits
  now. The first machine also runs collectors. One extra machine is recommended for failover. A
  collector runs only on a machine that can reach its ranges.
- Start–end ranges are accepted alongside CIDRs and single IPs. "Never scan" takes the same
  formats.
- The install command doesn't use host networking. Listeners publish their own ports.
- Per-range choices (Ping only) are made after discovery by selecting devices by range.
- Exclusions stay in the agent onboarding.
- Network management:
  - a source filter on tagging rules;
  - renames stick across topology runs;
  - a 6-hour topology schedule;
  - no topology map;
  - sites can be renamed or named by rule, but not merged or split.
- The wizard's success screen points to Network management. Old `taggingRules` data is ignored.
- Setup runs as full pages, not a modal. Discovery needs one range and one credential to start.
  Step 4 can wait. Go live unlocks after discovery.
- Customization mode: the standard profile's contents show as selected, and anything added counts
  as custom. The demo example is IF-MIB broadcast and multicast counters.
- Network management uses canned cross-source data.
- Integrations page:
  - status wording;
  - Edit opens a setup summary, and changes apply live and add a version;
  - Delete resets the setup.
- Version history (view-only). Support access is off by default.
- Discovery schedule defaults to every 6 hours. Plan re-sizes live. Flow ingest-saved estimate.
- Navigation and placement as in §11. Fictional retailer sample data. Demo controls panel.
- Audience and success measures for the mocks (§1) are guesses.

## 13. Left to the builder

- Exact routes, component breakdown, file layout and state shape.
- Visual details within the existing theme: layout, spacing, icons, empty and loading states.
- Timer lengths and animation, as long as a full demo fits in about 10 minutes.
- Sample names and metric lists beyond the ones given in §9, keeping the totals and the
  collector plan consistent.
- How capacity is calculated internally, as long as it follows the rules in §4 and reproduces
  the §9 plan.
- How the editor's ~850 KB of data is loaded, for example lazy-loaded when the editor opens. Don't
  trim the Ruckus data: the demo's counts (84 OIDs answered, 41 picked) come from it.
- The synthetic OID datasets for the other unrecognized models, and for profiles other than
  Ruckus ICX, in the same shape as `OID_DATA`.
- Test approach, following repo conventions (Vitest + Testing Library, tests next to
  components).
- Whether setup and day-to-day share the same tab components (encouraged).
