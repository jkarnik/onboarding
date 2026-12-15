# Network Agent mocks, revision 2: the backend direction — Design

**Date:** 2026-11-04 · **Status:** approved by the user on 2026-11-04
**Revises:** `docs/superpowers/specs/2026-10-30-network-agent-deployment-design.md` (the "original
spec"). Where this document is silent, the original spec still holds. Where they disagree, this one
wins.
**Built on:** branch `network-agent-deployment`, which implements the original spec in full.
**Mockups agreed in the conversation:** `docs/superpowers/specs/2026-11-04-network-agent-revision-mockups/`
(`notes-style.html`, `plan-machines-v4.html`, `review-customize.html`, `exclude-step.html`,
`sites-and-live.html`). They are HTML fragments that show the agreed layouts; read them as
reference. This document wins over them on detail. In particular, their machine sizes and counts
predate the 1 vCPU / 1 GB decision, and their polling defaults predate §6 step 5.
**Updated 2026-11-30:** one address for all flow and one for all syslog are removed, because the
user decided they aren't a customer requirement. Each flow and syslog machine now has its own
address (§5 rule 3). `plan-machines-v4.html` still shows the single address and is out of date on
that point.
**Updated 2026-12-09:** four of the user's changes from `docs/todo.md` (items 2, 13, 14 and 15). A
device can be monitored by more than one setup, with a warning (§7, Several setups). Step 2 keeps
only exclusions by IP, and rules by MAC vendor or hostname are made in step 4 (§6). Discovery
splits the ranges among several containers (§5 rule 1, §6 step 3). Step 3 lists the devices by
model, and a screen shows each drafted profile and its pull request (§6 step 3). §4 and §9 to §12
follow. Item 1, clusters with their own flow, syslog and exclusions, is in the revision 2
additions; its flow and syslog machines build on the change of 2026-11-30 (above), which the
prototype doesn't have yet. The mockups predate these changes. Two more of the user's changes
that day, not from `docs/todo.md`: in an advanced setup an SNMPv3 credential can be read from the
customer's own AWS Secrets Manager, Azure Key Vault or GCP Secret Manager (§3, §6 step 2), and
step 1 has an engineering note saying the agent already has a hook for the control plane (§4).
§10 and §11 follow, and the additions' §7 and §10 gain a line each.
**Updated 2026-12-15:** the user's review of the built mocks. Step 2 drops IP exclusions: Never scan
is its only list of addresses, its line counts only that list, and step 4's rules and one-by-one
choices exclude the rest (§6 steps 2 and 4). Every credential row says where it's kept: an SNMPv3
row in an advanced setup chooses New Relic or a secret manager, and every other row, v2c community
strings included, reads "Kept in New Relic" (§6 step 2). Discovery lists the devices whose identity
it can't resolve, each with its snmpwalk output and a message to send that output to the Account
Executive with the device's vendor, model and MIBs for help creating a profile; step 4 lists them as
Excluded (§6 step 3). Step 4's table has separate Vendor and Model columns, and a device's status is
Monitored or Excluded, with the reason on hover (§6 step 4). Every profile can be customized, on the
same list of metrics (§6 step 5).

"My call" marks a decision I made where the user didn't. Everything else here was said or agreed
by the user.

## 1. Intent and why

The Network Agent mocks now do two jobs at once:

1. **Show the product workflow** for deploying the New Relic Network Agent (today's kTranslate),
   from install to running it day to day.
2. **Give engineering a direction for the backend** that workflow needs. That backend is the
   control plane in the user's Confluence doc "Network Agent Orchestration & Deployment" (NNM, page
   6208651986): one bootstrap command, automatic sharding and scaling, machines that back each
   other up, and one view of the fleet.

The mock is used in ideation sessions with engineering. Today's kTranslate setup has the problems
the Confluence doc lists: manual commands, hand-edited YAML, containers sharded by hand, devices
re-pointed by hand when volume grows or a machine fails, and no fleet view. The mock shows the
product without those problems, and **notes beside the UI** say what the backend has to do to make
each screen true (§4). The notes are how the mock carries the backend direction.

The clearest example is sharding. Today customers shard polling, flow and syslog on their own: they
run several containers, split ranges between them and point different devices at different
machines. In this revision the control plane packs SNMP devices onto machines by capacity, and the
plan says how many flow and syslog machines to provision. Each flow and syslog machine has its own
address, which devices point at. A failed machine's address moves to the failover machine, so no
device is re-pointed after a failure, but a machine added for growth needs some devices pointed at
it (§5, §6 step 6).

**This part is a direction to validate, not a proven design.** It needs engineering validation of
how far containers scale and of what the flow and syslog protocols allow on one machine: UDP drops
data silently under load, and NetFlow v9 and IPFIX decode only with each device's templates, which
a machine taking over has to learn again. Because of those limits, massive scale may not be
feasible in this form at all. The mock shows the intended experience, and its notes say plainly
that it is unproven (§6 step 6, §12).

This revision also applies the user's review of the first round of mocks: simpler screens (no
Devices tab, no Unrecognized devices step), Back and Continue on every step, a step after discovery
for dropping devices, global polling defaults with per-profile overrides, Standard and Local
profiles, sizing from New Relic's published figures, and site names from SD-WAN tags.

## 2. Goals, non-goals, anti-goals

**Goals**
- Every screen whose behaviour depends on the backend has a note saying what the user sees happen,
  what the backend must do for it, and, where the vision sets the goal but not the how, an open
  question for engineering.
- A customer never splits ranges across machines and never re-points a device after a machine
  fails: the control plane packs SNMP devices onto machines, and the failover machine takes over a
  failed machine's address.
- The deployment plan tells the customer exactly which machines to provision, sized from New
  Relic's documented figures, before go live. Containers then start and stop on their own.
- Setup is easy to move around in: Back and Continue on every step, nothing entered is lost.
- Profiles read as Standard or Local, and customizing a standard profile is easy to understand.

**Non-goals**
- Real deployments, real LLM calls, or real SD-WAN data. Everything stays simulated.
- Settling the engineering questions. The notes raise them; the sessions answer them.
- A per-device configuration screen. Polling is set by defaults and profiles; devices are only
  excluded or included.
- An in-app note editor. The user may add notes after seeing the final screens; they send them and
  they're added to the screens (§4) (my call).

**Anti-goals** (would make this a failure even if it works)
- Notes that only restate the UI. Each note must add behaviour or backend direction.
- Any screen that asks the customer to choose which machine runs what. The control plane decides;
  the customer only provisions machines, and points flow and syslog devices at the machines'
  addresses (§5 rule 3).
- Sizing numbers that contradict New Relic's documented figures (§3).
- Presenting the sizing, or how far one container scales, as proven at any scale. The notes must
  say it needs validation and may not be feasible at massive scale.
- Losing what was entered when going back a step.

## 3. Constraints

**Carried over from the original spec (unchanged)**
- Docker only. Say "a machine that runs Docker", never "Linux machine". The UI names neither
  Kentik nor kTranslate.
- **Changed 2026-12-09:** credentials are stored encrypted in the customer's New Relic account,
  or, for an SNMPv3 credential in an advanced setup, read from the customer's own secret manager,
  with New Relic keeping only where the secret is (§6 step 2). There's no third option.
- **Changed:** an account can now have **several Network Agent setups**, to split devices by use
  case, as it can have several Meraki or Mist integrations (§7, Several setups). The original
  spec's "one setup per account" no longer holds.
- Everything is simulated and deterministic: no randomness, state in `localStorage`, Reset clears
  it. A full demo still fits in about 10 minutes.
- The existing dark theme tokens and UI primitives. The profile editor (`docs/reference/selector.html`)
  stays as the original spec describes it.

**Sizing figures** (New Relic docs, `network-performance-monitoring/advanced/ktranslate-container-management.mdx`
in `/Users/jkarnik/Code/Documentation/docs-website/src/content/docs/`)
- SNMP polling: 1 CPU core for every ~1,000 devices.
- Flow: 1 CPU core for every ~2,000 flow records per second.
- Syslog: 1 CPU core for every ~2,000 messages per second.
- Memory isn't the limit (the docs say so); disk needs are small. The plan sizes by CPU.
- As before, capacity is filled to about 85%, leaving room for growth. The SNMP figure is at the
  default settings: polling twice as often halves it, and doubling the metrics per device halves
  it (the original spec's rule 1, from the Confluence doc). The default settings include Ping on
  beside SNMP, so Ping adds nothing to an SNMP device's load and its interval doesn't change sizing.
  Only a ping-only device counts differently: a small, flat fraction of an SNMP one (the mock's
  existing ping load). So at the defaults Acme needs 12 SNMP machines (my call).

**Machines and containers**
- **One worker container per machine**, beside the agent itself. The agent is the container the
  install command starts; it starts and stops the worker container through the Docker socket. So
  each machine does one kind of work, and every kind of work needs machines of its own: flow and
  syslog get their own machines, as SNMP polling does.
- **Every machine is 1 vCPU / 1 GB**, the small host New Relic's docs cite (an AWS t2.micro; the
  docs add that agents usually run on very small hosts). The user chose it. With every machine the
  same size, the failover machine can stand in for any of them.
- **One container does about one core's work, and no more** (the user's assumption: a container
  isn't assumed to scale past that; see §12). So a machine takes one core's worth at 85% fill:
  about **875 SNMP devices** (the mock's existing collector capacity, ~1,030 at the defaults, which
  matches the docs' ~1,000 per core), **1,700 flow records a second**, or **1,700 syslog messages
  a second**.

**Process**
- Don't merge to `main`: merging updates the live mocks. Push and open the PR only when the user
  says go (they review first).

## 4. Notes beside the UI

**What a note is.** A short note pinned to one element of a screen, in up to three parts:
- **What happens:** the behaviour the user sees.
- **Backend:** what has to exist for that behaviour.
- **Open question** (only where needed): where the vision sets the goal but not the how (§12).

**Two kinds.** *Behaviour notes* (yellow, as in `notes-style.html`) explain one element.
*Engineering notes* (blue, as in `plan-machines-v4.html`) cover the larger backend pieces and may
add a **Today** part (how kTranslate customers do it now) and a **Must get right** part. They're
used where the backend design matters most: the flow and syslog endpoints, sizing and placement,
and failover.

**How they show** (my calls)
- A small numbered pin on the element, and the note beside it, level with it where the layout
  allows; under it on a narrow screen.
- A **Notes: On / Off** switch in the page header hides every note at once. Notes are on by
  default. The switch is saved, and Reset demo doesn't change it.
- Hidden notes leave no gaps. Notes never change how a screen behaves.
- Notes may name kTranslate when they describe today's setup, since engineering reads them. The
  customer-facing text of the screens still names neither Kentik nor kTranslate.
- Each note is a few sentences at most, in plain words. The note text for each area lives in one
  place, so further notes from the user are quick to add.

**Notes to write** (at least these; the content comes from this document, the original spec, the
Confluence doc and the New Relic docs):

| Screen | Element | The note covers |
|---|---|---|
| Step 1 | Copy | The connection panel appears only after Copy. The command's join token; the agent checks the machine and registers over an outbound-only channel. |
| Step 1 | Waiting to connect, preflight | The first heartbeat reports the checks; the backend marks the install connected. |
| Step 1 | The install command | Engineering note, added 2026-12-09. Today: the agent already has a hook for the control plane, a `-config_provider=new_relic` switch that checks New Relic for config on a timer and, for now, gets none back (`pkg/config/nr/nr.go` in the agent's repo). Must get right: the control plane is what answers it, so every machine takes its config from New Relic with no files on the machine. |
| Step 2 | SNMP credentials | Each device keeps the first credential that works; discovery tries them in order and records which one answered. |
| Step 2 | Kept in your secret manager | Advanced only. New Relic keeps only where the secret is; each machine reads it with the cloud access settings its install command carries, as today's agent does (§6 step 2). |
| Step 2 | Never scan, Exclude IP ranges | Never scan means no packets at all; an excluded range's devices are discovered, then left unmonitored. Rules by MAC vendor or hostname are made in step 4. |
| Step 2 | Expected flow and syslog volumes | Used only for sizing (§5); no flow-type question, since every flow machine takes every flow type (§12, item 10). |
| Step 3 | Progress | Discovery splits the ranges among several containers so a /16 finishes in 1–2 hours; while it runs, they're an exception to one container per machine (§5 rule 1, §12 item 11). |
| Step 3 | Devices by model | Devices are grouped by the model they report; a model with no profile is marked and gets a profile drafted from one device's SNMP walk. |
| Step 3 | Separate network | A machine installed inside it joins the same setup and polls that network. |
| Step 3 | Drafted profile screen | The draft is used at once and its pull request to the public library is raised automatically; an unchanged draft turns Standard when it merges, a changed one stays Local. |
| Step 4 | Exclusion rules, Exclude devices | Rules by MAC vendor or hostname are made only here, once devices are found, and later discoveries apply them; excluding devices one at a time catches what the rules miss. |
| Step 4, Overview | Monitored by more than one agent | Nothing blocks it; the warning names the other setup, or an agent outside the setups, and the device's data is sent once by each (§12, item 9). |
| Step 5 | Defaults and overrides | Polling comes from the profile's override, else the defaults; changes apply with no restart; the plan re-sizes. |
| Step 5 | Ping and SNMP defaults | Engineering note: one entity per device, whatever monitors it (§6 step 5 gives its text). |
| Step 5 | Customize, Local | A local profile stores only what it adds and names its base. |
| Step 5 | Drafted profiles | Drafted from one device's SNMP walk; proposed to the public library; an unchanged draft turns Standard once accepted, a changed one stays Local. |
| Step 6 | Sizing table | The figures in §3, one container per machine, 85% fill; the open question on how far one container scales (§12). |
| Step 6 | The command | One command for every machine; the control plane decides each machine's role, containers and configs. |
| Step 6 | Flow and syslog diagrams | Engineering note: §6 step 6 gives its text. |
| Step 6 | Start monitoring | What doesn't fit yet waits, and starts as machines connect. |
| Overview | Machines table | Heartbeats and host telemetry; a missed heartbeat starts failover. |
| Overview | Failover, replacement | Engineering note: the failover machine takes over the work, config and any address; the replacement becomes the new failover machine. |
| Overview | Upgrade | The failover machine stands in for each machine in turn. |
| Overview | Capacity alert | Raised per role, before a role runs out; a new machine joins with the same command. |
| Overview | Discovery status, Run discovery now | Every 24 hours, or when the customer runs it; exclusions and tagging rules apply to new devices automatically. |
| Network Agent header | Setup picker | Several setups per account; each machine belongs to one setup, and a device more than one setup monitors shows a warning (§7). |
| Setup summary | Edit links | Changes apply live with no restarts, and each saved change adds a version. |
| Tagging rules | The second sample rule | §8 gives its text. |
| Sites & topology | Site names | How a name is worked out (§8), including the LLM suggestion and the entity ID fallback. |

## 5. Concepts that change

**Terms** (replace the original spec's table; use these words in the UI)

| Term | Meaning |
|---|---|
| Machine | A VM or server that runs Docker, provided by the customer. |
| Agent | The container the install command starts, the same on every machine. It registers with New Relic and runs whatever the control plane assigns. |
| Control plane | New Relic's side of the Network Agent. It decides which machine does what, with which containers and configs. |
| Role | The one kind of work a machine does: **SNMP polling**, **Flow**, **Syslog** or **Failover**. |
| Container | The one worker container on a machine: an SNMP collector, a flow processor or a syslog processor. A failover machine runs none until it's needed. |
| Address | Where devices send flow, or syslog. Each flow and syslog machine has its own. |
| Profile | What to collect from a device model. **Standard** or **Local**. |

**Profiles: Standard and Local** (replace the original spec's three kinds)
- **Standard** comes from New Relic's public profile library.
- **Local** lives in the customer's account and is used only by them. There are two ways to get one:
  - **Customizing a standard profile** makes a local profile that extends the standard one with
    the metrics the customer adds. Its devices move to it. The standard row stays in the list,
    greyed, with 0 devices and "customized as …" (my call). A local profile made this way can be
    reset to standard, which moves its devices back (my call, carried over).
  - **A draft** is made automatically for a device model no profile matches, from an SNMP walk of
    one of its devices, as the original spec describes. It's used at once and proposed to the
    public library. When the library accepts it, an **unchanged** draft turns Standard and its
    local copy is removed. A draft the customer **changed** stays Local and stays in use; nothing
    more happens to it.
- Polling overrides (§6 step 5) are settings on a profile's row, not changes to the profile, so they
  don't make a profile Local (my call).

**Orchestration rules** (replace the original spec's rules 3–7; rules 1 and 2, computed capacity
and ~85% fill, still hold, now per machine)
1. **One container per machine, one role per machine.** Each role's machine count comes from its
   load and the per-machine figures in §3: SNMP devices ÷ ~875, flow records a second ÷ ~1,700,
   syslog messages a second ÷ ~1,700, each rounded up. A role that's off needs no machines. Acme:
   12 + 8 + 2, plus 1 failover machine: 23 machines. The original spec's 12-collector plan carries
   over as 12 SNMP machines, one collector each.
   **Discovery is an exception** (the user's decision of 2026-12-04: discovery splits the ranges
   among several containers to finish faster). While it runs, a connected machine runs several
   discovery containers, which stop when it ends. Setup's discovery doesn't wait for more machines
   to connect (my call): it runs before the plan sizes the machines, often with only step 1's
   machine connected, and the plan needs its counts. Whether this meets 1–2 hours per /16, and
   where discovery's containers run after go live, are open (§12, item 11).
2. **SNMP devices are packed by capacity.** Devices on the same subnet stay on one machine where
   possible; a subnet is split only when it alone is too big for one machine.
3. **An address per flow and syslog machine.** Each flow and syslog machine receives on its own
   address, as today's kTranslate containers do, and nothing is forwarded between machines. The
   customer points each device at one of its role's machines, spreading devices so that none gets
   more than one machine takes (my call).
4. **The control plane assigns roles as machines connect,** in a fixed order (my call): SNMP
   polling until it has enough machines, then flow, then syslog, then failover. The customer never
   picks a machine's role. When the plan changes, roles are re-assigned the same way.
5. **Failover.** One machine more than the plan needs is recommended, as before. It stays idle
   until needed. When a machine fails, the failover machine takes over its container, its config
   and any address it held, so no device is re-pointed. Without a failover machine, the failed
   machine's work waits until a replacement joins (my call: the mock doesn't spread it over the
   other machines, which have no room by design).
6. **Growth.** When a role nears its capacity (new devices from scheduled discovery, more flow or
   syslog, faster polling), a capacity alert asks for one more machine. It joins with the same
   command and gets that role. A new flow or syslog machine has its own address, and the customer
   points some devices at it.
7. **Separate networks.** A machine installed inside a separate network takes that network's SNMP
   polling, as before. In an advanced setup the network can be a cluster, with flow and syslog
   machines and a trap address of its own (the additions, §4 and §6). Whether it needs its own
   failover machine, and in a simple setup, which has no clusters, its own flow and syslog
   machines, is open (§12, item 4).

**Flow and syslog** (replace the original spec's rules)
- Step 2 asks two yes/no questions. Each Yes is followed by an expected volume: flow records a
  second, or syslog messages a second. The volumes drive sizing only.
- No extra question for Cisco ASA, NBAR or Palo Alto flow: every flow machine takes every flow
  type. Whether one container can is an open question (§12, item 10).
- Flow and syslog start at go live, as each flow and syslog machine connects. Its address appears
  then, with a Copy button, and a tip recommending a DNS name or virtual IP.
- Senders are still matched to discovered devices, so a device's flow, syslog and SNMP data land on
  one entity.

## 6. The setup journey

Six steps: **1 Install · 2 What to monitor · 3 Discover · 4 Exclude devices · 5 Review and
customize · 6 Go live**. The original step 5 (Unrecognized devices) is gone; step 4 is new.

**On every step**
- **Back** and **Continue** at the bottom of the step. Back on step 1 opens the Overview's empty
  state with **Resume setup**, instead of the Overview sending the customer straight back to the
  step (my call).
  Continue carries the step's main action where it has one ("Start discovery" in step 2, "Start
  monitoring…" in step 6) and is unavailable, with the reason beside it, until the step's
  requirements are met (the original spec's gating). The step indicator stays clickable for steps
  already reached.
- Everything entered is kept when going back and forward, and after a reload.
- Screens outside setup keep the Back links they have (the profile editor, the setup summary, New
  devices).
- Going back to step 2 after discovery: an added range or IP is discovered on its own, without
  re-scanning the rest, and the main action reads "Discover the new ranges"; devices in a removed
  range drop out; a changed IP exclusion applies to the devices already found; new credentials
  are tried only on devices that didn't answer (my calls). Flow and syslog answers re-size the plan
  and need no discovery.

### Step 1: Install

- As in the original spec, with one change: the **"Waiting for the agent to connect…"** panel, and
  the machine card and preflight checks that follow it, appear only once **Copy** has been pressed
  or a machine has connected (as Demo controls can do), whichever comes first. Having pressed Copy
  is remembered.
- **Setup name**, at the top of the step, prefilled "Acme Retail – Production" for the first setup.
  It names the setup on the Integrations page and in the setup picker, and can be changed in the
  setup summary (my call; §7, Several setups).

### Step 2: What to monitor

- **IP ranges and individual IPs**, and **Never scan**: as before.
- **Exclude IP ranges:** ranges whose devices are discovered but not monitored, such as a lab.
  After discovery each shows how many devices it excludes. Step 2 keeps only exclusions by IP: the
  ranges and IPs to scan, Never scan and these (the user, 2026-11-30). Rules by MAC vendor (OUI) or
  hostname pattern are made only in step 4, once discovery has found the devices, and one line
  here says so: "Rules by MAC vendor or hostname come in step 4, once devices are found."
- **SNMP credentials to try, in order**: unchanged. Several can be listed; each device keeps the
  first one that works for it (New Relic's discovery takes community strings and SNMPv3 users as
  lists and accepts the first that passes). The note says so.
- **Where an SNMPv3 credential is kept** (the user, 2026-12-09; advanced only, my call, like the
  company image registry in the additions' §10, since both are about the company's own systems):
  - Each SNMPv3 credential has **Kept in New Relic**, preselected and as before, or **In your
    secret manager**: AWS Secrets Manager, Azure Key Vault or GCP Secret Manager, and the secret's
    name. Azure also asks for the key vault's name and GCP for the project ID. The secret holds
    the whole credential: user name, protocols and passphrases. Today's agent reads an SNMPv3
    credential the same way, from one secret (`aws.sm.<name>`, `azure.kv.<name>` or
    `gcp.sm.<name>` in its SNMP file).
  - New Relic stores only where the secret is. The list shows it in place of the masked
    passphrases, such as "AWS Secrets Manager · snmp/acme-retail-v3".
  - Community strings are always kept in New Relic: the agent reads only SNMPv3 credentials from a
    secret manager.
  - The machines read the secret themselves, with the cloud access today's agent takes: settings
    passed into the container (New Relic's docs, advanced configuration, "Cloud provider
    secrets"). Once a credential is kept in a secret manager, every machine's install command
    (steps 1 and 6) gains them, as placeholders the customer fills in on the machine, so New Relic
    never sees them:
    - AWS: `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and `AWS_REGION`.
    - Azure: `KT_AZURE_KEY_VAULT_NAME` (filled in from the vault name entered), `AZURE_CLIENT_ID`,
      `AZURE_CLIENT_SECRET`, `AZURE_TENANT_ID` and `AZURE_SUBSCRIPTION_ID`.
    - GCP: `GOOGLE_CLOUD_PROJECT` (filled in from the project ID entered) and
      `GOOGLE_APPLICATION_CREDENTIALS`, the path of a service account key file mounted into the
      container.
  - One line under the choice says so: "Every machine's install command now includes this
    cloud's access settings, to fill in on the machine." Machines installed before the change
    run their command again, and step 1 and the Overview list the ones that still need to (my
    call). A setup uses one secret manager, since each machine carries one cloud's settings (my
    call). Step 1's firewall rules add the secret manager (additions §7).
  - The machines read the secret when they load their config, as today's agent does when it
    loads its SNMP file.
  - When a machine can't read the secret (no permission, the secret deleted, the secret manager
    unreachable), its devices carry on with their other allowed credentials in order, and the
    Overview raises an alert naming the credential, the secret manager and the machines that can't
    read it, as for a credential that stops working (additions §5).
  - Discovery and the profile builder's SNMP walk read it the same way, since they run on the
    machines.
- **Flow and syslog:**
  - "Collect flow from your devices?" Yes / No. Yes shows **Expected flow records per second**, a
    whole number above 0.
  - "Collect syslog from your devices?" Yes / No. Yes shows **Expected syslog messages per
    second**, the same kind of number.
  - A Yes needs its number before Start discovery, with a plain message saying so (my call).
  - Removed: "Also sending Cisco ASA, NBAR or Palo Alto flow?", and the running-listener cards and
    addresses. Instead, one line: "You'll get the addresses to send to as the machines connect, in
    step 6."
- The main action is **Start discovery**.

### Step 3: Discover

- As before, with two panels removed:
  - The flow and syslog senders panel: nothing arrives before go live.
  - The per-stage panel of new device types: the list by model replaces it.
- **Progress** says how discovery is split: "Discovering 3 ranges · split across 4 containers to
  finish faster" (§5 rule 1). The number of containers is the builder's.
- **The devices found, by model** (the user, 2026-12-04; wireframe `3-discover-by-model` in
  `docs/network-agent-onboarding/wireframes/`): one row per device model, filled in as devices are
  identified. A collapsed row shows the model, its profile with the profile's type, and its device
  count. Expanded, it lists the model's devices by IP and hostname, a few at a time ("+ 317 more").
  A model with no profile is marked "No profile · drafting one from an SNMP walk", and has **View
  drafted profile**. Under the list: "3 models have no profile. For each, a profile is drafted from
  an SNMP walk and used at once, and a pull request to the public profile library is raised
  automatically."
- The finish banner counts what was found, e.g. "Discovery finished: 10,214 devices found. 3 device
  models got profiles drafted automatically", and links to step 4.
- The separate-network callout is unchanged.

**The drafted profile screen** (the user, 2026-12-04; wireframe `3-1-drafted-profile`) opens from
View drafted profile, and from a draft's row in step 5 and on the Profiles page. Back returns to
where it was opened (my calls).
- What it was drafted from (e.g. "From an SNMP walk of icx-12-02 (10.12.0.5)"), what the walk
  found ("4 MIBs · 38 metrics · 6 tags", with the metrics and their MIBs), and where it's used ("In
  use now · Local · 12 devices polled with it").
- **The pull request:** "Raised automatically · public profile library · #482 · In review", with
  its stages, Drafted, In use, Pull request raised and Merged, each ticked once it happens. Then:
  "When it merges, this profile becomes Standard. If you edit it, it stays Local and keeps working
  either way." Once merged, it says which happened (§5, Profiles).
- **Edit in profile builder**, in advanced setups only, as customizing is, and **View pull
  request** (my calls).
- The wireframes' examples are the onboarding journey's. The mock uses its own drafts, with pull
  requests #482 to #484 (§9), and never shows the wireframe's `kentik/snmp-profiles`, since the UI
  doesn't name Kentik (§3) (my calls).

### Step 4: Exclude devices (new)

The place to drop devices after discovery (`exclude-step.html`; the wireframe `4-exclude-devices`
shows the change of 2026-11-30).
- A count line: "Discovery found 10,214 devices · 9,870 to monitor · 344 excluded".
- **Exclusion rules** by MAC vendor (OUI) or hostname pattern, each with how many devices it
  excludes, plus **Add rule**, edit and remove. They're made only here (the user, 2026-11-30), in
  simple and advanced setups alike. Under them, one line for step 2's IP exclusions, which are
  edited there: "Also excluded: 64 devices in 10.10.30.0/24, set in step 2."
- **The devices found:** a table with search (hostname, IP, vendor) and a Show filter (All,
  Monitored, Excluded). Columns: hostname, IP, vendor and model, status ("Monitored", "Excluded by
  rule: hostname contains printer", "Excluded by you"). Devices can be selected one by one or by
  range, then **Exclude N selected**. An excluded row has **Include**; including a device a rule
  excludes makes it an exception to that rule (my call).
- Excluded devices drop out of the profiles and the plan at once. They stay excluded in later
  discoveries, and can be included again.
- Nothing is required here: Continue is always available.
- This is the only device list in setup where devices are chosen; step 3's list by model only
  shows them. There's no per-device monitoring or polling choice anywhere; that's done by
  defaults and profiles (step 5).

### Step 5: Review and customize

No tabs any more: the Devices tab is gone, and the Flow tab moves to after go live (§7), since
keeping or dropping flow per device needs flow to be arriving (my call). The step has two parts
(`review-customize.html`):

**1. Defaults:** "How every device is monitored, unless its profile says otherwise":
- **Ping**, on or off, every [interval]. Default on, every 60 seconds (my call). Choices: 10, 30,
  60, 120 or 300 seconds.
- **SNMP**, on or off, every [interval]. Default on, every 60 seconds, which keeps the original
  spec's sizing base. Choices: 30, 60, 120 or 300 seconds.
- At least one of the two stays on (my call). To stop monitoring devices, exclude them (step 4).

**2. Profiles:** every profile in use, in a table with these columns:
- **Profile**, with a second line where it applies: "extends Juniper MX routers · +4 metrics",
  "drafted for you from an SNMP walk · proposed to New Relic's library", or, on a greyed standard
  row, "customized as Juniper MX routers (Acme)".
- **Type:** Standard or Local (§5).
- **Devices**, and **Metrics** (with added ones counted apart, as now).
- **Ping** and **SNMP:** "Default" until overridden. An override sets that profile's own interval,
  or turns Ping or SNMP off for it. SNMP off makes its devices ping only. At least one stays on.
- **Actions:** **Customize** on a Standard profile, **Edit** on a Local one, and **Reset to
  standard** on a local profile made by customizing.

**The engineering note beside the defaults** (blue), in substance:
- *Today:* a ping-only monitor is a separate kTranslate container that creates its own ping
  entities, so a device monitored both ways shows up as two entities.
- *New:* a device monitored with Ping and SNMP maps to a single entity that carries both kinds of
  data.
- *Engineering's choice:* whether ping runs in the same container as SNMP polling or in its own
  (§12, item 8). The mock's sizing counts it inside the SNMP machines.

Customize and Edit open the profile editor as before. Saving a customized standard profile makes
the Local profile. There's no Unrecognized devices section: drafts are rows like any other.
Changing a default or an override re-sizes the plan. Continue is always available; "Do this later"
and the Overview's "monitored with the defaults" reminder go (my call).

### Step 6: Go live

The plan says what to provision, and machines connect on the same screen (`plan-machines-v4.html`).
- **What to provision**, a table by role: Role · Load · One machine takes · Machines. For Acme:
  SNMP polling, 9,870 devices, ~875, 12; Flow, 12,000 records a second, ~1,700, 8; Syslog, 3,000
  messages a second, ~1,700, 2; Failover, stands in for any machine, nothing until needed, 1. Above it: "Provision 23 machines · 1 vCPU / 1 GB each".
- **How this was sized**, in plain words under the table: the per-core figures, the ~85% fill, one
  container per machine doing about one core's work, subnets kept together (and any subnet split),
  and what polling half as often would save in SNMP machines (12 → 6).
- **Two diagrams**, one for flow and one for syslog: devices → each of that role's machines, at its
  own address, one container each, with its share → New Relic. Eight flow
  machines can be drawn as a group ("8 machines · ~1,500 records a second each"). A machine that
  would join only if volume grew is drawn dashed (syslog's third machine, "joins when volume
  passes ~3,400 messages a second").
- **The command**, in full with Copy: "Run this on each machine. It's the same command for all of
  them." It's step 1's command, with the token as the original spec has it.
- **Machine cards**, under "Machines · 1 of 23 connected", grouped by role with a count per group
  ("SNMP polling · 1 of 12"), compact enough for 23 (my call). A connected machine shows its name,
  "Connected", its role, its container's share ("710 devices", "1,500 records a second") and the
  address it holds, if any. A machine still needed is dashed and named by role ("Syslog machine ·
  Waiting · needs 1 vCPU / 1 GB"). Cards turn Connected in place as machines run the command; roles
  are given in the order of §5 rule 4.
- **Main action:** "Start monitoring what fits now (710 devices)" while machines are missing,
  "Start monitoring (9,870 devices)" once every machine the plan needs is in. The failover machine
  isn't needed to start. What doesn't fit waits, and starts as machines connect.
- Each flow and syslog machine starts receiving when it connects. Its address then shows on its
  card and in its diagram, with Copy and the DNS-name tip, for devices to be pointed at.

**The engineering note beside the diagrams** (blue). Its content, in substance:
- *Today:* kTranslate customers shard flow and syslog themselves. They run several containers,
  point different devices at different machines, and re-point devices when volume grows or a
  machine fails.
- *New:* the plan says how many flow and syslog machines to provision, and each shows its own
  address as it connects. When a machine fails, the failover machine takes over its address, so no
  device is re-pointed. A machine added for growth gets its own address, and some devices are
  pointed at it.
- *Must get right:* the address moves to the failover machine within the short gap the Overview
  shows (§12, item 1); each machine's measured load shows on the Overview, so the customer can see
  which machine is filling up.
- *Needs validation:* this is a direction, not a proven design. How far containers scale and what
  the protocols allow on one machine (§12, items 6 and 7) decide how many flow and syslog machines
  a large customer needs, and massive scale may not be feasible.
- *Open questions:* §12, items 1, 5, 6, 7 and 10.

## 7. Running it day to day, and editing later

**Navigation.** The Network Agent section has **Overview**, **Profiles**, and **Flow** once flow is
live. The Devices page and its link go (the user's ask). The Flow page holds what the old Flow tab
did: keep or drop flow per device and per interface, and the monthly ingest that saves (my call: it
keeps the Confluence doc's flow dropping). Old links to the Devices page open the Flow page when
they asked for its Flow tab, and the Overview otherwise (my call). Profiles is step 5's screen.

**Overview** (`sites-and-live.html`, lower half)
- **Machines:** one table, as the Collectors table folds into it (one container per machine; my
  call). Each row: machine, role, status, version, its container's share (devices and ranges for
  SNMP, records or messages a second for flow and syslog), load, the address it holds if any, and
  the host figures (CPU, memory, disk and network I/O) as before. SNMP rows keep the poll
  statistics (success rate, timeouts, response time). The failover machine's row reads "none;
  stands in for any machine".
- **Flow and syslog:** the two diagrams from step 6, with each machine's live share. They replace
  the Listeners section.
- **Problems** are still labelled as a device or network issue, or an agent or machine issue.
- **Devices more than one agent monitors** (my call on the place): "4 devices are also monitored
  by another agent · their data is sent once by each · See them" lists each device with the other
  setups, or "an agent outside your setups" (Several setups, below).
- **Discovery after go live:**
  - **Every 24 hours on its own**, which replaces the schedule choice (hourly, every 6 hours or
    daily). The next one runs 24 hours after the last discovery, whether that one was scheduled or
    run by the customer (my call).
  - **Run discovery now:** the customer can start one at any time. It re-discovers all the setup's
    ranges, and its progress shows on the Overview. One discovery runs at a time (my call).
  - **When the last discovery happened is always shown,** with what it found and when the next one
    runs: "Last discovery: today at 02:14 (scheduled) · 14 new devices · Next: tomorrow at 02:14 ·
    Run discovery now". The setup summary shows the same line.
  - New devices raise the alert and review list, as before. Its Ignore excludes the device, which
    then shows in step 4's list as "Excluded by you" (my call). Added devices go to the SNMP
    machine for their subnet.
- **Capacity alerts, per role,** e.g. "Flow is at 92% of what its 2 machines take": **Add a
  machine** (the command; the machine that joins gets that role) or, for SNMP polling, poll less
  often, showing the effect. For flow and syslog, where the customer decides which devices send to
  which machine, an alert also names any machine nearing what one machine takes (my call).
- **Upgrades:** a rolling upgrade, one machine at a time, with the failover machine standing in for
  each machine while it upgrades. Without a failover machine, each machine's work pauses for its
  own upgrade (my call).

**Recovering from a failure** (replaces the original spec's step 8 banners)
- **With a failover machine:** "nyc-netagent-02 stopped responding. nyc-netagent-23 took over its
  SNMP polling (710 devices), restored from your saved setup (version 14, saved 2 days ago). No
  re-discovery needed." If the failed machine held an address, the banner adds it ("…and its flow
  address 10.20.0.31"). A short gap shows, then data continues. **Replace machine** gives the
  command; the replacement joins as the new failover machine.
- **Without one:** the failed machine's work waits. **Replace machine**; the replacement takes the
  waiting work, with the same "Restored from your saved setup…" line.
- A failed machine that comes back becomes the failover machine (my call).
- Credentials, the saved setup and its history, and Support access are unchanged.

**Editing the setup later.** The setup summary's sections become:
- **Name**: the setup's name, editable.
- **Machines**, by role: add one (same command) or replace one.
- **What to monitor**: ranges and IPs, never scan, IP exclusions, credentials, flow and syslog
  with their expected volumes, and the last-discovery line.
- **Excluded devices**: the exclusion rules and the count; Edit opens step 4.
- **Profiles and polling**: the defaults and the overrides; Edit opens step 5.
- **Flow**: the keep and drop choices; Edit opens the Flow page.
- **Deployment plan**: step 6's plan, which re-sizes after any change.

Changes still apply live with no restarts, and each saved change adds a version; exclusions,
defaults, overrides and volumes are new kinds of change. The Integrations row's summary reads
"9,870 devices · 23 machines · flow + syslog". Sizing uses the expected volumes as entered: dropping
flow cuts ingest, not machines (my call).

### Several setups

An account can have several Network Agent setups, so devices can be split by use case, as with
several Meraki or Mist integrations (the user's decision). How it works (my calls):
- **What belongs to a setup:** its name, its machines and join token, what to monitor, discovery
  and its schedule, excluded devices, polling defaults and profile overrides, the plan, the flow
  and syslog addresses, the history and Support access.
- **What the account shares:** the profiles themselves, so a Local profile made in one setup can be
  used in the others (each setup sets its own overrides); and Network management, where the
  tagging rules' "Network Agent" source covers every setup and sites combine them all.
- **Credentials:** each setup has its own list; all are stored encrypted in the account, except
  SNMPv3 credentials an advanced setup keeps in the customer's secret manager (§6 step 2).
- **A device can be monitored by more than one setup** (the user, 2026-11-23). Nothing blocks it,
  and a warning says that more than one agent monitors the device. Today, customers who split
  ranges across containers by hand get devices polled twice without being told. The warning shows
  (my calls):
  - In step 2, on a range that overlaps another setup's: "[range] overlaps Acme Retail –
    Production. Devices both setups monitor will show 'Monitored by more than one agent'." Start
    discovery stays available.
  - In step 4, on each such device: "Also monitored by Acme Retail – Lab". The device is monitored
    like any other, and can be excluded or included as usual.
  - On the Overview, in its list of devices more than one agent monitors (above).
  - Also for a device that a container outside the Network Agent still polls, such as one left
    from today's setup while a customer moves over: "Also monitored by an agent outside your
    setups". How the setup finds out is open (§12, item 9).
- **A machine belongs to one setup:** the one whose join token it ran.
- **Navigation:** with two or more setups, the Network Agent area's header has a setup picker and
  **Add a setup**. Overview, Profiles and Flow show the picked setup.
- **Integrations page and catalog:** one row per setup, each with its own status, Edit and Delete.
  The catalog's Network Agent tile always starts a new setup, as the Meraki and Mist tiles do. This
  replaces the original spec's "the tile opens the existing setup".
- **Demo controls** act on the picked setup. Reset clears every setup.

## 8. Network management

### Tagging rules

Unchanged, except that the second sample rule, "Optics team owns optic metrics", gets a note
explaining it, in substance: it puts the tag `owner = optics-team` on two readings, optic receive
power and optic transmit power, from every device in every source. It doesn't tag the devices
themselves. A dashboard or alert filtered on `owner = optics-team` then gets every optic reading
across the network, while CPU, interface and other data from the same switches stays with the
network team.

### Sites & topology

Site names now come from **SD-WAN tags** instead of hostnames (`sites-and-live.html`, upper half).
A site's name is the first of these that applies:
1. **The customer's rename.** It always wins and sticks across topology runs, as now.
2. **An SD-WAN tag that is a name**, such as `site_name`, used as is.
3. **A name suggested from the tags' parts**, such as `city=ATL` and `store=233` → "Atlanta Store
   233". It's made by an LLM and marked **Suggested**. It's used as is, with no approval step, and
   can be renamed like any other (my call).
4. **The site entity ID**, e.g. `site-str118`, when nothing can be worked out. It takes the place of
   today's "Needs a name".

- A **Named from** column says which applied: "SD-WAN tag site_name", "SD-WAN tags city=ATL
  store=233" with the Suggested badge, "Renamed by you", or "No name in its SD-WAN tags · showing
  the site entity ID". Sites showing their entity ID are listed first, as unnamed sites are now.
- The hostname naming rule goes: its editor, its preview, and the "121 sites named by the rule · 2
  need a name" summary (the user agreed). A summary like "123 sites · 118 named from SD-WAN tags ·
  3 suggested · 2 showing their entity ID" replaces it (my call).
- The note's backend part, in substance: the topology job reads the tags on each site's SD-WAN edge
  device. A tag that is a name is used as is; otherwise an LLM proposes a name from the tags.
  Suggestions are made again only when a site's tags change, and renames are always kept (my call).

## 9. Sample data

Changes to the original spec's §9; the rest of it holds.
- **Discovery finds 10,214 devices.** Three exclusions take out 344 of them: step 2's sample fill
  excludes IP range `10.10.30.0/24` (64, a lab), and in step 4 two rules exclude hostname contains
  `printer` (38) and MAC vendor Axis Communications (242 cameras) (§6, §10). That leaves the
  **9,870** the rest of the sample is built on. Adjust the existing sample devices where needed so
  these counts hold.
- **Expected volumes** in the step 2 fill: **12,000 flow records a second** and **3,000 syslog
  messages a second**. Flow senders (37) and syslog senders (120) are unchanged.
- **Machines:** 23, all 1 vCPU / 1 GB, named `nyc-netagent-01` to `-23` in the order they join.
  `-01` connects in step 1 (its card and preflight now say 1 vCPU / 1 GB). Roles in join order
  (§5 rule 4):
  - `-01` to `-12`: SNMP polling, one of the original spec's 12 collector blocks each, in its order
    (`-01` takes `10.10.0.0/21`, 710 devices; none is over ~875).
  - `-13` to `-20`: flow, about 1,500 records a second each, on **`10.20.0.31`** to
    **`10.20.0.38`**, UDP 9995.
  - `-21` and `-22`: syslog, about 1,500 messages a second each, on **`10.20.0.41`** and
    **`10.20.0.42`**, UDP 514.
  - `-23`: failover.
  - The old listener address `10.20.0.15` goes.
- **Start now** with only `-01` connected: its SNMP share, 710 devices (it was 2,280).
- **Profiles:** the customization example stays the Ruckus ICX one (IF-MIB broadcast and multicast
  counters), and now shows as the Local "Ruckus ICX switches (Acme)" that extends the Standard
  "Ruckus ICX switches". The three device models with no profile (PRs #482, #483 and #484, as
  before) show as Local drafts.
- **Sites:** of the 123 sites, 118 have a `site_name` SD-WAN tag, 3 have only parts (city and store
  number) and get a Suggested name, and 2 have no usable tags and show their entity ID (the two
  that needed a name before). The suggestions are canned, fixed text.
- **Discovery after go live:** the sample's last scheduled discovery ran "today at 02:14", the
  next is "tomorrow at 02:14". The scheduled discovery event (14 new devices in 3 ranges) is
  unchanged; Run discovery now finds those same 14 if they haven't been decided yet, and nothing
  new otherwise (my call).
- **A second setup to show several setups** (my call): "Acme Retail – Lab", monitoring
  `10.10.30.0/24`, the 64 lab devices Production excludes. It has no flow or syslog, polls SNMP
  every 300 seconds, and needs 1 SNMP machine plus the recommended failover machine
  (`lab-netagent-01` and `-02`). It also monitors 4 core switches that Production monitors too
  (the builder picks their small range), so both setups show the warning of §7. Its Integrations
  row reads "68 devices · 2 machines". It starts only when the presenter adds it.
- **A device polled from outside** (my call): 2 of Production's devices are also polled by an
  agent outside the setups, as if left from today's setup, so step 4 and the Overview show that
  warning from the start.

## 10. Simulation and Demo controls

Changes to the original spec's §10; the rest of it holds.
- **Connect the agent now** also shows step 1's connection panel, as Copy does.
- **Fill in Acme Retail's ranges and credentials** also fills step 2's IP exclusion and the two
  expected volumes. In a second setup it fills the Lab sample instead (§9). In an advanced setup
  it also marks Acme's SNMPv3 credential as kept in AWS Secrets Manager, as
  `snmp/acme-retail-v3` (my call, added 2026-12-09).
- **New: A machine can't read a secret** (my call, added 2026-12-09), offered once an advanced
  setup is live with a credential in a secret manager: one machine loses access, its devices
  carry on with their other credentials, and the Overview raises the alert of §6 step 2.
- **New: Add Acme Retail's exclusion rules** (my call), offered in step 4: it adds the printer and
  camera rules there, since rules by MAC vendor or hostname are made only in step 4 (§6).
- **Trigger a scheduled discovery** stays, and now also moves the last-discovery line on. The
  customer's own **Run discovery now** is on the Overview, not in Demo controls.
- **Add a machine:** the next machine joins and gets the next role in the order of §5 rule 4.
- **New: Add every machine the plan needs** (my call): with 23 machines, one at a time is too slow
  for a demo. They join in order, quickly enough to watch the cards turn Connected.
- **Fail a machine:** the failover machine takes over, or the work waits (§7).
- **Merge a draft profile's PR:** an unchanged draft turns Standard; a changed one stays Local.
- **Offer an upgrade:** the rolling upgrade has the failover machine standing in, machine by
  machine.
- **New: Raise flow volume** (my call), to show growth. Measured flow grows from 12,000 to 15,000
  records a second, above what eight flow machines take (~13,600). The flow capacity alert
  appears; when the next machine joins it becomes a ninth flow machine, and the flow diagram shows
  its address with some devices pointed at it.
- **Run the topology job** names sites as §8 describes.
- **Reset demo to empty:** as before. It leaves the Notes switch as it is.

## 11. Decisions: the user's and mine

**Decided by the user in this round**
- The mock shows the product workflow and gives the backend direction; notes beside the UI carry
  the direction, in three parts, on by default and hideable.
- Install: the connection part shows only after Copy.
- SNMP credentials: several can be listed; each device keeps one.
- Back and Continue on every step, keeping everything entered.
- No Cisco ASA, NBAR or Palo Alto question. Expected flow records and syslog messages, as numbers.
- Sizing from New Relic's documented figures. Containers start on their own, but the machines must
  be provisioned first, so the plan says what to provision.
- One container per machine, so flow and syslog need machines of their own, several if needed.
- Every machine is the small host New Relic's docs cite, 1 vCPU / 1 GB, and a container is assumed
  not to scale past about one core.
- No single address for all flow or for all syslog, because it isn't a customer requirement
  (2026-11-30): each flow and syslog machine has its own address. An engineering note explains
  this, with diagrams for flow and for syslog.
- This approach needs a lot of engineering validation, of how far containers scale and of the flow
  and syslog protocols' limits, and massive scale may not be feasible. The design and the notes
  say so.
- The control plane decides which machine runs which containers with which configs.
- The plan shows the command to copy onto the machines, and machines connect on the same screen.
- Global Ping and SNMP polling defaults, each with its own interval, and overrides per profile.
- No Unrecognized devices step or section; drafted profiles are handled in the profile list.
- No Devices tab or Devices page.
- Profiles are Standard or Local. Customizing a standard profile makes a Local one that extends it
  with the added metrics. An unchanged draft turns Standard when accepted; a changed one stays
  Local, with no further workflow.
- A step after discovery for dropping devices, besides step 2's rules.
- Site names from SD-WAN tags, using an LLM if needed, else the site entity ID; the hostname naming
  rule goes.
- The Overview as played back: machines with roles, the failover machine taking over, the
  replacement becoming the new failover machine, upgrades with it standing in, capacity alerts per
  role.
- The customer can start a discovery. Automatic discovery runs every 24 hours, and the screen says
  when the last one happened.
- A device monitored with Ping and SNMP maps to one entity, unlike today's separate ping
  container and entities; an engineering note says so. One container or two is engineering's
  choice.
- Several Network Agent setups per account are allowed, to split devices by use case, as with
  several Meraki or Mist integrations.

**Decided by the user later** (from `docs/todo.md`, written in on 2026-12-09)
- 2026-11-23: the same device can be monitored by more than one setup. Nothing blocks it, and a
  warning says that more than one agent monitors it (§7).
- 2026-11-30: step 2 keeps only exclusions by IP; rules by MAC vendor or hostname pattern are made
  only in step 4, once discovery has found the devices (§6).
- 2026-12-04: discovery splits the ranges among several containers, to finish faster (§5, §6).
- 2026-12-04: step 3 groups the devices found by model and marks a model with no profile, and a
  screen shows the profile drafted for it and the pull request raised to the public library (§6).
- 2026-12-09: an SNMPv3 credential can be read from the customer's AWS Secrets Manager, Azure Key
  Vault or GCP Secret Manager instead of being kept in New Relic (§3, §6 step 2).
- 2026-12-09: step 1 has a note saying the agent already has a hook for the control plane (§4).

**My calls (open to change)**
- How notes look and behave (§4), including naming kTranslate in notes about today's setup.
- The order roles are given in. Without a failover machine, work waits rather than spreading. A
  failed machine that returns becomes the failover machine. Machine cards grouped by role, and the
  "Add every machine the plan needs" control.
- Flow and syslog start at go live, and their addresses appear then. Step 3 loses its senders and
  per-stage panels.
- The customer spreading flow and syslog devices across their role's machines, and capacity alerts
  naming a flow or syslog machine that nears what one machine takes (§5 rule 3, §7).
- Step 4's name and its include-as-exception; scheduled discovery's Ignore is an exclusion.
- Step 5 without tabs; the Flow tab becomes a live Flow page; old Devices links redirect.
- The defaults (Ping and SNMP every 60 seconds), the interval choices, at least one of the two on,
  overrides not making a profile Local, the greyed standard row, Reset to standard, and dropping
  "Do this later" and the defaults reminder.
- What going back to step 2 after discovery does (§6), and a Yes needing its volume. Back on step 1
  opening the Overview's empty state.
- Ping at the defaults adding nothing to sizing (§3).
- The Collectors table folding into Machines.
- Suggested site names used without approval and re-made only when tags change; the Sites summary.
- The sample numbers (§9) and the Raise flow volume control (§10). Sizing uses the volumes as
  entered.
- Discovery: the next one 24 hours after the last, one at a time, the last-discovery line on the
  Overview and the setup summary.
- Several setups (§7): what belongs to a setup and what the account shares, a machine belonging to
  one setup, the setup picker, the tile always starting a new setup, the setup name in step 1, and
  the Lab sample.
- From 2026-12-09: where the more-than-one-agent warning shows and its wording, the 4 shared
  switches and 2 devices polled from outside in the sample, discovery not waiting for more
  machines, the drafted profile screen opening from step 5 and Profiles too with Edit only in
  advanced, and the Add Acme Retail's exclusion rules control.
- From 2026-12-09, on secret managers: advanced only, Kept in New Relic preselected, community
  strings always in New Relic (the agent can't read them from a secret manager), the access
  settings shown as placeholders in the install command, machines installed earlier running their
  command again, one secret manager per setup, the alert when a machine can't read the secret, the
  sample secret `snmp/acme-retail-v3` and the A machine can't read a secret control.

**Overturned from the original spec**
- Listeners starting in step 2, before discovery ends; the extra ASA, NBAR and Palo Alto listener;
  the single listener address `10.20.0.15`.
- Several collectors per machine, the first machine also running collectors, and every machine
  taking over a failed machine's collectors (active-active sharing).
- Per-device and per-range monitoring choices in step 4 (Ping only, polling interval).
- Step 4's Devices tab, step 5 (Unrecognized devices), and the Unrecognized list in Profiles.
- The Standard, Customized and Draft profile kinds.
- The hostname-based site naming rule.
- One Network Agent setup per account, and the catalog tile opening the existing setup.
- The discovery schedule choice (hourly, every 6 hours or daily, default every 6 hours).
- The plan header "9,870 devices · 12 SNMP collectors + flow + syslog · needs ~12 vCPU on 3
  machines" and the collector table; the plan is now by role.
- Later (the user's decisions above): a device monitored by one setup at most; exclusion rules by
  MAC vendor or hostname in step 2, as one list with step 4's.

## 12. Open questions for engineering

These appear in the notes' **Open question** parts. The mock doesn't answer them; it shows one
plausible behaviour and says so. Items 6 and 7 matter most: together they decide how many machines
a large customer needs, and whether massive scale is feasible.
1. **How does an address survive the failure of the machine holding it?** A virtual IP the control
   plane moves to the failover machine, or a DNS name it re-points? (Step 6, the Overview.)
2. Removed on 2026-11-30 with the single address.
3. **How long does a join token stay valid, and can one token join several machines?** The mock
   shows 24 hours and any number of machines. (Step 1.)
4. **Does a separate network need its own failover machine, and in a simple setup its own flow
   and syslog machines?** In an advanced setup it can be a cluster with flow and syslog machines
   and a trap address of its own (the additions, §4 and §6, since 2026-12-09); a simple setup has
   no clusters. (Step 3's separate-network callout.)
5. **What happens to a device's flow when it moves to another machine,** after a failover or when
   the customer points it at a new machine? That machine can't decode NetFlow v9 or IPFIX until
   the device's next template arrives. How long a gap is acceptable? (Failover, the Raise flow
   volume demo.)
6. **How far does one container scale?** The plan assumes one container does about one core's
   work, so Acme needs 23 small machines. The user's Confluence doc notes that the orchestration
   work "can be eliminated if we can scale a single kTranslate container to monitor 10,000+
   devices". If a container does scale, fewer and bigger machines would do, at the cost of an
   equally big failover machine. (Step 6's sizing.)
7. **What do the flow and syslog protocols allow on one machine?** Each of these limits caps what a
   flow or syslog machine takes:
   - UDP has no delivery guarantee and no backpressure. A machine that falls behind drops data
     silently, and its packet-rate limit caps what it can take, especially on small cloud machines.
   - NetFlow v9 and IPFIX decode only with each device's templates, so a device that sends more
     than one machine takes can't be split across machines (NetFlow v5 and sFlow have no
     templates).
   - Syslog over UDP loses messages under load.
   (Step 6's engineering note, the Overview's diagrams.)
8. **Ping and SNMP: one container or two?** Either way, a device must be one entity. If ping gets
   its own container, does it share the SNMP machine (an exception to one container per machine)
   or need machines of its own, and how does the plan size it? (Step 5's engineering note.)
9. **What does a device's entity show when two setups poll it,** and how does a setup learn that
   an agent outside the Network Agent polls a device too? Two setups may now monitor the same
   device, with a warning (§7), and the device must stay one entity. Still open: what happens to
   its entity and history if it moves from one setup to another. (Several setups, step 4, the
   Overview.)
10. **Can one flow container take every flow type?** Today Cisco ASA, NBAR and Palo Alto flow each
    need a kTranslate container of their own. If one container can't take them all, a flow machine
    needs a container per type, or step 2 asks which types the customer sends. Added on 2026-11-30,
    when the single flow address, which sent each type to a processor that handles it, was removed.
    (Step 2, §5's flow and syslog rules.)
11. **Does splitting discovery among containers meet 1–2 hours per /16, and where do discovery's
    containers run after go live,** when every machine already runs its one container? Today one
    container takes about 13.65 hours for a /16 (the onboarding journey's P1, from New Relic's
    docs). Setup's discovery runs several on the connected machines (§5 rule 1). Added on
    2026-12-09. (Step 3, Run discovery now.)

## 13. Left to the builder

- Everything in the original spec's §13 still applies.
- The exact wording of each note, within §4's list and the content given in this document; where
  pins and notes sit on each screen.
- How the diagrams are drawn, within the existing theme.
- How the placement logic is reshaped for one container per machine. The collector-sharing logic
  built for the original spec (shared collectors, steady sharing, collectors moving off failed
  machines) can be removed or simplified, as long as the rules in §5 hold.
- How saved demo state from the first round is handled: repaired or reset by the normalizers,
  which never throw, as now.
- Removing or reworking the tests of removed features, following the repo's conventions.
- How the work is split into phases.
