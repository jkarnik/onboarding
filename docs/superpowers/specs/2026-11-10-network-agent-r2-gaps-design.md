# Network Agent mocks, revision 2 additions: clusters, credentials, traps and install — Design

**Date:** 2026-11-10 · **Status:** draft for the user's review
**Adds to:** `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` (the "revision 2
spec"). Where this document is silent, the revision 2 spec holds. Where they disagree, this one wins.
**Built on:** branch `network-agent-deployment`, once the revision 2 lanes still on branches are
merged (the branch table in `docs/superpowers/plans/2026-11-04-network-agent-r2.progress.md`).
**Mockups agreed in the conversation:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-mockups/`
(`clusters.html`, `registry.html`). They are HTML fragments; read them as reference. This document
wins over them on detail. In particular, `clusters.html` still shows the failover options, which §4
settles, and `registry.html` shows three regions where §7 has four.

"My call" marks a decision I made where the user didn't. "Not objected" marks a proposal of mine
the user saw and let stand. Everything else here was said or agreed by the user.

## 1. Intent and why

- **The gap the user found.** One setup often covers several sites or teams, and each keeps its own
  SNMP credentials. In revision 2 a setup has one credentials list, tried on every device in every
  range. One team's credentials reach other teams' devices; those devices log failed logins, which
  security tools alert on; and discovery is slower. The user wants credentials given per group of
  ranges, optionally, instead of the setup's list.
- **Remembering what works.** After discovery the orchestrator remembers which credential each
  device answered to, and normal polling uses only that one, so it never tries every credential on
  every device. Revision 2 says so only in a note on step 2. This document makes it visible and says
  what happens when that credential stops working.
- **What else New Relic's onboarding covers.** A review of New Relic's network onboarding docs (the
  SNMP, flow and syslog setup pages, the network monitoring install pages, the agent's container
  options and the best practices) found more gaps: the data region choice (US FedRAMP and JP are
  missing), SNMP traps, the exact firewall rules, proxies and company image registries, devices'
  SNMP access lists, and polling from machines near the devices. The user turned the last one into
  clusters.
- **The mocks are for a discussion with engineering.** Product calls out what must be true;
  execution is engineering's problem (the user, on traps). Notes state needs, not designs.

## 2. Goals, non-goals, anti-goals

**Goals**
- **Clusters:** a customer can group the ranges of a site or a team into a cluster, give it its own
  credentials, and set up the machines that poll it.
- **Each device's credential:** discovery records the credential each device answered to, the mock
  shows it, and polling uses only it. The mock shows what happens when it stops working.
- **SNMP traps:** received the way revision 2 receives flow and syslog, and every trap tied to its
  device's entity in New Relic.
- **Step 1:** a data region choice, the exact firewall rules, a proxy, and a company image registry.
- **Devices' SNMP access lists:** the setup says which machine addresses devices must allow, and
  flags devices that won't answer a machine that may poll them.

**Non-goals**
- SNMPv1, more SNMPv3 security levels or more protocols: v2c and v3 as revision 2 has them are
  enough for the mocks (the user).
- Podman or a Linux service: Docker only, as decided before.
- Choosing machines by measured round-trip time or any other guess about nearness (the user).
- Choosing engineering designs, such as how a trap is matched to its device (the user).
- Registry passwords kept by New Relic (my call).
- Building New Relic's entity pages in the mock: the notes state where traps must appear (my call).

**Anti-goals**
- Notes that present engineering designs as alternatives instead of stating the need (the user).
- A cluster with its own credentials whose devices are ever tried with the setup's list.
- Two clusters that overlap.
- **One revision 2 anti-goal changes.** Revision 2 says no screen may ask the customer to choose
  which machine runs what: the control plane decides, and the customer only provisions machines.
  Clusters are the one exception: the cluster parameter in a machine's install command says which
  clusters it polls (the user). Everything else about machines stays the control plane's.

## 3. Where it fits

- **In revision 2, not a later iteration** (my recommendation, not objected; the user then brought
  traps in too).
- **When:** after the rest of revision 2's phases 06b, 08a, 08b, 08c and 09 are built and merged
  (the progress file lists what's left of each), since this work changes the same screens, and
  before phase 11's polish and the end steps (the click-through, the PR description, cleanup and the
  hand-over), so the click-through covers all of it. The plan decides the phases and their order.
- **Screens it touches:** step 1; step 2; step 3 (discovery of clusters); step 4 (each device's
  credential); step 6 (the plan by cluster, the cluster commands, the trap machines, diagram and
  address, and the addresses to allow); the Overview (clusters, problems, traps and upgrades); the
  setup summary and history; the Demo controls; and the sample data.

## 4. Clusters

**What a cluster is**
- A named group of IP ranges and individual IPs, for a site or one team's part of the network.
  Clusters are optional: a setup with none works exactly as in revision 2.
- **Clusters can't overlap each other** (the user). Step 2 marks the later cluster ("Overlaps West
  stores (10.20.0.0/16). Clusters can't overlap.") and Start discovery stays off, with a plain
  message saying why, until it's fixed (my call, as for flow's and syslog's numbers).
- A cluster's ranges are monitored like the main list's and aren't repeated there. A cluster may
  take part of a range in the main list (10.20.0.0/16 out of 10.0.0.0/8); its devices then belong
  to the cluster (not objected).
- Never scan, the exclusion rules and step 2's check against other setups' ranges (revision 2 §7)
  cover clusters' ranges too (my call).
- Each cluster has a name, unique in the setup, and an id made from the name when the cluster is
  created ("West stores" → `west-stores`), shown beside it. Renaming keeps the id, so machines
  already set up keep working (my call).

**Step 2**
- A new section, **Clusters (optional)**, after "SNMP credentials to try, in order" (as in
  `clusters.html`): one card per cluster with its name, id, ranges (typed one per line, as in the
  main box) and credentials, plus **Add a cluster** and remove.
- **Credentials:** "The setup's" (the default) or "Its own", which opens an ordered list in the same
  editor as the setup's. A cluster with its own list is tried with only those, in order, never with
  the setup's (the user: instead of the global credentials).
- The setup's list says who uses it: "Tried on devices in no cluster, and in clusters that use the
  setup's credentials" (my call).

**Machines for a cluster**
- **The customer sets up machines for each cluster, explicitly** (the user). The install command
  takes one more parameter naming the clusters a machine polls, e.g. `-e NR_CLUSTERS=west-stores`
  or `-e NR_CLUSTERS=stores-north,stores-south` (the user: setup commands carry the machine to
  cluster assignment; the exact form is my call). Revision 2 runs one container per machine, so a
  container for a cluster means a machine for it.
- A cluster machine polls its clusters and does nothing else: the control plane never gives it
  flow, syslog or failover (my call). Machines without the parameter work as in revision 2: they
  take the devices in no cluster, packed by capacity, and the other roles.
- **Step 6, What to provision:** SNMP polling gets a row per cluster ("SNMP polling · West stores ·
  1,180 devices · 2 machines") and a row for the devices in no cluster, each sized by revision 2's
  figures (my call).
- **Step 6, the command:** each cluster gets its own command, with its parameter and Copy, beside
  the usual one. A small cluster's row says it can share a machine with other small clusters, by
  naming them together in one command. The customer decides which clusters share, since only they
  know which sites are near each other; the plan counts one machine for each cluster (my call).
- **Machine cards** are grouped by role and, for SNMP polling, by cluster ("SNMP polling · West
  stores · 0 of 2"). The main action is revision 2's ("Start monitoring what fits now (N devices)");
  a cluster's devices wait for its machines.
- Wherever revision 2 offers the command to add a machine later (the Overview, the setup summary),
  each cluster's command is offered too (my call).

**Sharing and splitting**
- Several small clusters can share one machine (the user): a machine named for several clusters
  polls all of them in its one container.
- A cluster is never split across machines unless it's too big for one. Then it gets as many
  machines as it needs, all with its id, and the control plane shares its devices among them (the
  user's choice, option B in `clusters.html`).
- If a machine's clusters together need more than it takes, its capacity alert says so: "Stores
  north and Stores south need more than this machine takes. Set up another machine for one of
  them." (my call).

**Failover**
- When a cluster's machine fails, the setup's failover machine stands in, as for any machine, and
  an alert is raised (the user): "West stores' machine la-netagent-01 is down. The failover machine
  is standing in. Bring la-netagent-01 back, or set up another machine for West stores", with the
  cluster's command. Bringing it back or assigning another machine is the customer's job (the user).
- If the failover machine can't reach the cluster's devices, the alert says those devices aren't
  being polled (my call; see §8).
- Upgrades stay rolling, with the failover machine standing in for cluster machines too (my call).

**Discovery, polling and the Overview**
- A cluster's ranges are discovered with the cluster's credentials, from any connected machine that
  reaches them, so the plan has their counts before the cluster's machines exist (not objected).
  Step 3's separate-network callout is unchanged; a separate network's ranges can also be a
  cluster, whose machine then needs the cluster parameter (my call).
- At go live, until a cluster has a machine, its devices aren't polled, and the Overview's Problems
  say "West stores is waiting for its machine", with its command (not objected). After go live,
  see Editing later below.
- The Machines table shows each SNMP machine's clusters. Capacity alerts for SNMP polling are per
  cluster ("West stores is at 92% of what its 2 machines take"), and their Add a machine gives the
  cluster's command (my calls). New devices found in a cluster's ranges go to its machines.
- Every device carries a `cluster` tag with its cluster's name, so dashboards and alerts can filter
  by site or team (not objected).
- **Editing later:** clusters are part of step 2, so they appear in the setup summary's "What to
  monitor" with its edit links, and their changes go into the history like step 2's other changes.
  Under revision 2's live editing (my calls, following the user's failover decision: keep
  monitoring going, raise an alert, and leave the fix to the customer):
  - **A cluster added or widened after go live** (the usual way in: a team asks for its own
    credentials once monitoring runs). Devices already monitored that it takes keep being polled
    where they are until the cluster's machine connects, then move to it. If a device's credential
    isn't in the cluster's list, it's retried with that list at once. The Overview's Problems say
    "West stores is waiting for its machine", with its command. Devices never monitored before wait
    for the cluster's machine.
  - **A removed cluster's devices** go back to the machines for devices in no cluster, whose
    capacity alerts work as in revision 2.
  - **A machine whose clusters have all been removed** stops polling, and the Overview says so:
    "la-netagent-01 was set up for West stores, which no longer exists. Run its command again
    without a cluster, or with another cluster's."

## 5. Each device's credential

- **Discovery** tries a device's credentials in order (its cluster's own list, or the setup's) and
  records the first that answers, as revision 2 already says. From then on the device is polled
  with that credential only, never the whole list (the user).
- **Step 4's device table shows it** ("Answered to"): "SNMPv3 user netops", or "SNMPv2c community 2"
  by its place in the list, since a community string is a secret and is never shown. A credential
  from a cluster's own list adds the cluster's name ("West stores · SNMPv2c community 1"). Not
  objected; the wording is my call. The table must still fit with notes on, under revision 2's
  width rules; a column or a second line is the builder's call.
- **When it stops working** (a team changes its community string, say), the Overview raises an
  alert (the user). The device is also tried with its other allowed credentials, in order, so
  polling carries on where it can (not objected; carrying on while alerting is my call, from the
  user's stance on failover):
  - One works: polling carries on with it, step 4 shows the new one, and the alert says so:
    "store-0142-rtr stopped answering to West stores · SNMPv2c community 1. It answers to
    community 2, which polling now uses." (the wording is my call).
  - None works: the device isn't polled, and the alert says so: "store-0142-rtr no longer answers
    to any of West stores' credentials", with a link to those credentials through the setup
    summary's edit links. It's also listed under Problems as a device issue (not objected; the
    wording is my call).
- **Editing credentials after discovery** (revision 2: new credentials are tried only on devices
  that didn't answer). A credential removed or edited sends the devices that answered to it back
  through their allowed list. A cluster switched to its own list, or back to the setup's, does the
  same for its devices whose credential isn't in the new list (my calls).
- **The note on step 2's credentials** says: each device keeps the credential it answered to and is
  polled with only that one, so no credential is tried across the whole network. *Today:* New
  Relic's discovery accepts the first credential that passes and writes the device with it into
  the agent's device list, which polling reads.

## 6. SNMP traps

- **Today:** the agent can receive traps, and sends them to New Relic as `KSnmpTrap` events that
  aren't tied to the devices' entities (the user; New Relic's docs). Each kTranslate container
  runs one kind of job, and trap collection is part of the SNMP polling job (New Relic's docs,
  `ktranslate-container-management.mdx`).
- **The need** (the user): every trap is tied to its device's entity in New Relic, so it shows with
  that device's other data and can be alerted on for that device. How is engineering's call (§12).
- **Traps work the way flow and syslog do** (the user), under revision 2's rules for them (its §5):
  - **Step 2:** a third question beside flow and syslog, "Receive SNMP traps from your devices?",
    Yes or No. Yes shows **Expected traps a second at peak**, which drives sizing only. There are
    no separate trap credentials (not objected).
  - **Machines of their own:** a Traps role, one container per machine. One machine takes about
    **1,700 traps a second**, syslog's figure, since New Relic's docs give none for traps alone (my
    call; §12 asks for the real one). Roles are given in the order SNMP polling, flow, syslog,
    traps, then failover (my call).
  - **One address:** one trap machine holds the trap address and forwards each device's traps to the
    trap machine the control plane picks, itself included. Devices never need to know how many
    trap machines there are.
  - **Step 6:** the plan gets a Traps row (load, one machine takes, machines; one holds the
    address), and a third diagram beside the flow and syslog ones: devices → the trap address, on
    the machine that holds it → the trap machines → New Relic. Trap machines' cards show their
    share and the address held. Traps start when the machine holding the address connects; the
    address then shows on its card and under its diagram, with Copy and the DNS-name tip: "Point
    your devices' SNMP traps here (UDP 162)".
  - **Failover and growth** as for flow and syslog: the failover machine takes over a failed trap
    machine and any address it held, and a capacity alert ("Traps is at 92% of what its 1 machine
    takes") asks for one more machine.
  - **Senders are matched to discovered devices,** as flow and syslog senders are, so a device's
    traps, flow, syslog and SNMP data land on one entity.
  - Machines set up for a cluster don't receive traps: a cluster's devices send theirs to the trap
    address, as they send their flow and syslog (my call, from §4: cluster machines only poll).
- **The Overview:** the traps diagram with each machine's live share, beside the flow and syslog
  ones, and a Traps line, "Traps · 1,204 today, each tied to its device · 3 devices sent traps but
  aren't monitored · Review" (my call).
- **Devices that send traps but aren't monitored** appear in revision 2's New devices review list,
  marked "Sent traps", where they can be added or ignored (not objected; the place is my call). A
  device another setup monitors isn't listed: its traps are tied to it all the same (my call).
- The traps answer appears in the setup summary with flow and syslog, is edited the same way, and
  goes into the history (my call). Inbound UDP 162 joins the firewall rules (§7).
- **Notes:** a behaviour note on the step 2 question. Revision 2's engineering note beside the flow
  and syslog diagrams now covers the traps diagram too, adding *Today* (the `KSnmpTrap` events;
  trap collection inside the SNMP polling job; v2c and v3 traps needing separate containers),
  *Must get right* (every trap reaches its device's entity, whichever of the device's addresses
  sent it; traps of both versions arrive at the one address; traps from devices not monitored
  aren't lost) and the open questions (§12).

## 7. Step 1: region, firewall rules, proxy and image registry

**Region**
- Step 1's **Data region** offers four options, US, US FedRAMP, EU and JP, with nothing selected
  (the user: give the option, don't preselect). Revision 2 offers only US and EU. Four, not the
  three shown in the conversation (US, US FedRAMP, EU/JP): New Relic's install pages group EU and JP
  but list separate endpoints for each, and New Relic names three data regions, US, EU and JP (JP
  in preview) (my call).
- Until a region is picked, the command's place says "Choose a data region to see the command", and
  there's nothing to copy, since the command depends on it (my call).
- Once a machine has connected, the region can't change, since machines send their data there. The
  setup summary shows it (my calls).

**Firewall rules** (proposed by me, not objected)
- Step 1's "Before you start" keeps "A machine that runs Docker" and replaces its two general network
  lines with the exact rules for the chosen region, with Copy. Before a region is picked, it asks
  for one (my calls). The rules:
  - Outbound TCP 443 from each machine to New Relic:
    - US: `metric-api.newrelic.com`, `insights-collector.newrelic.com`, `log-api.newrelic.com`
    - EU: `metric-api.eu.newrelic.com`, `insights-collector.eu01.nr-data.net`,
      `log-api.eu.newrelic.com`
    - JP: `metric-api.jp.nr-data.net`, `insights-collector.jp.nr-data.net`, `log-api.jp.nr-data.net`
    - US FedRAMP: `gov-metric-api.newrelic.com`, `gov-log-api.newrelic.com`
    - and the control plane's address the agent registers with (its sample name is the builder's).
  - Outbound TCP 443 to the image registry: Docker Hub and Quay.io, or the company's registry.
  - Outbound UDP 161 from each machine to the devices.
  - Inbound from the devices, only for what step 2 turns on: UDP 162 for traps, 9995 for flow and
    514 for syslog (New Relic's defaults, and the mock's ports today).
- With a proxy, the 443 rules go to the proxy, which must let the same addresses through (my call).

**Proxy** (proposed by me, not objected)
- **Send data through a proxy (optional):** an address field, such as `http://proxy.acme.com:3128`.
  The command gains it (`-e HTTPS_PROXY=…`, the agent's documented setting), and the machine's
  checks reach New Relic through it (my calls).

**Company image registry** (the user, on the ideas in `registry.html`: "good enough")
- **Where machines get the agent's images:** New Relic's registry (the default, my call) or the
  company's, with its address, such as `artifactory.acme.com/netops-mirror`.
- With the company's registry, the setup lists the images and version to copy into it first,
  "Network Agent 2.4.1 · kTranslate 2.4.1", with Copy the list. The same two images serve every
  role, so turning on traps, flow or syslog later needs nothing new (my call).
- The command uses the registry's address and that exact version, not `latest`, so every machine
  runs what the customer's security team approved.
- Step 1's checks on the machine add "Images found in your registry".
- **Upgrades:** the Overview's upgrade offer names the new version's images, with Copy the list.
  Start the upgrade stays off until all of them are in the registry, and says how many are found.
- **An alert** when a machine can't get an image: "nyc-netagent-02 can't get kTranslate 2.5.0 from
  your registry. Check that the image is there and that this machine can sign in to the registry."
- Machines sign in to the registry with their own login; New Relic keeps no registry password
  (not objected).
- The registry's address shows in the setup summary and can be changed there; machines use the new
  address from their next image pull (my call).

## 8. Devices' SNMP access lists

Proposed by me, not objected.
- **Why:** a device answers SNMP only from the addresses its access list allows (New Relic's SNMP
  prerequisites: devices must accept polling from the agent's host). With several machines, the
  failover machine standing in and clusters, more than one machine may poll a device. A device that
  doesn't allow the one standing in goes silent.
- **Step 6** lists the addresses devices must allow, with Copy: for each cluster, its machines and
  the failover machine; for devices in no cluster, the machines without a cluster parameter and the
  failover machine. The list grows as machines connect (my calls).
- **The need:** before it matters, the setup shows which devices won't answer a machine that may
  poll them. The Overview's Problems show it as a device or network issue: "12 devices in Stores
  don't accept SNMP from the failover machine (10.10.0.50). Add it to their access lists, or they
  go unpolled while it stands in." A device that stops answering when another machine takes it over
  is shown the same way (my calls). How the setup finds out is engineering's (§12).

## 9. Notes beside the UI

- New elements get notes as revision 2 §4 sets out: *What happens*, *Backend*, and an *Open
  question* where needed; behaviour notes in yellow, engineering notes in blue.
- **Behaviour notes** (my call on the set): step 1's region, firewall rules, proxy and image
  registry; step 2's clusters, a cluster's credentials and the traps question; step 4's Answered
  to; step 6's cluster rows and commands, the Traps row and the addresses to allow; the
  Overview's Traps line and an upgrade waiting for images.
- **Engineering notes** (my call on the set):
  - Revision 2's note beside the flow and syslog diagrams, extended to the traps diagram (§6).
  - Clusters' machines. *Today:* kTranslate customers run a container per site by hand and give
    it that site's ranges. *Must get right:* a cluster's devices are polled only by its machines,
    by the failover machine while it stands in, or, after a change, by the machines that polled
    them until the cluster's machine connects (§4, Editing later). A cluster is split only when it's
    too big for one machine.
  - Each device's credential. *Must get right:* no credential is ever tried outside the devices
    it's meant for.
  - The company registry. *Must get right:* once it's chosen, no machine gets an image from
    anywhere else.
- Every note states needs and behaviour. None presents alternative engineering designs (the user).

## 10. Sample data and Demo controls

- The examples in §4 to §8 (West stores, `10.20.0.0/16`, `store-0142-rtr` and so on) come from the
  mockups and only illustrate. The sample uses the clusters below.
- **Acme Retail's sample** (revision 2 §9) gains four clusters on devices it already has (my calls):
  - **Data center:** Acme's two data centers, `10.10.0.0/20` and `10.10.16.0/21` (2,280 devices),
    taken out of `10.10.0.0/16`, with its own SNMPv3 user `dc-poller`. It's too big for one
    machine, so it shows a cluster on several.
  - **Stores:** the store blocks in `10.64.0.0/16`, except the two small clusters below, with its
    own SNMPv2c community.
  - **Two small store clusters** of two stores each (in `10.64.60.0/24`, say), sharing one machine,
    so the click-through shows sharing: the step 6 row that says so, a command naming both, and
    the alert when they outgrow it.
  - The head office stays in no cluster, with the setup's two credentials, and `10.200.0.0/16`
    stays the separate network that step 3 flags, in no cluster.
- **Traps** (my calls): the step 2 fill expects **1,200 traps a second at peak**, so the plan has
  one trap machine, holding `10.20.0.23 UDP 162`, and a second drawn dashed ("joins when volume
  passes ~1,700 traps a second").
- The builder picks the exact ranges, so that no clusters overlap and every cluster has real
  devices, and the deterministic counts and machine names (such as `la-netagent-01`). The devices
  still add up to revision 2's totals (9,870 monitored). The machine count rises: clusters no
  longer share machines with the rest, which shows what clusters cost, and traps add a machine.
- **Fill in Acme Retail's ranges and credentials** also fills the four clusters (my call).
- **New Demo controls** (my calls; the exact set and wording are the builder's):
  - Connect a cluster's machine, choosing the cluster.
  - Fail a cluster's machine: the failover machine stands in and the alert shows.
  - Change a credential on the devices: one device answers to another of its credentials, and its
    alert says polling now uses that one; another answers to none, and its alert says it's no
    longer polled.
  - Send traps: the Traps line counts them, and one from a device not monitored appears in New
    devices.
  - Raise trap volume, like revision 2's Raise flow volume: the traps capacity alert appears, and
    the next machine to join becomes a second trap machine.
  - Make some devices refuse the failover machine: the access-list problem shows.
  - Release a version that isn't in the company's registry yet: the upgrade waits, then one image
    arrives, then the other.
  - Make a machine fail to get an image: the alert shows.

## 11. Decisions: the user's and mine

**Decided by the user in this round**
1. Credentials can be given for a group of ranges, optionally, and are then used instead of the
   setup's list.
2. Ranges with their own credentials can't overlap.
3. After discovery, each device's working credential is remembered, and normal polling uses only it.
4. Customers can define clusters of IP ranges, which are grouped into containers.
5. No judging by round-trip time. Customers set up machines for each cluster explicitly, and
   parameters in the install command assign machines to clusters.
6. Several small clusters can share a machine. A cluster is split only when it's too big for one
   (option B in `clusters.html`).
7. When a cluster's machine fails, failover happens and an alert is raised. Bringing it back, or
   assigning another machine, is the customer's job.
8. Traps are in scope, and every trap must be tied to its device's entity in New Relic. Product
   states the need; execution is engineering's.
9. The data region is chosen by the customer, never preselected.
10. A company image registry, as in `registry.html`.
11. SNMP versions stay as revision 2 has them.
12. The mocks state needs, not engineering designs.

**Decided by the user on 2026-11-12, after reading the draft**
13. A device whose credential stops working raises an alert (replacing my quiet switch).
14. Traps follow the same approach as syslog and flow (replacing my calls of no volume question, no
    trap machines and an address apart from the machine cards).
15. Engineering is asked whether the Network Agent can run in a common mode, rather than
    separately for SNMP, traps, syslog and flow (§12).

**Proposed by me, not objected**
- Building this in revision 2, not a later iteration.
- Clusters as the one place per-range credentials live, and a cluster taking part of a range in
  the main list.
- The firewall rules, the proxy, and the devices' SNMP access lists.
- Step 4 showing each device's credential; the other allowed credentials tried when it stops
  working; a device that answers none shown as a problem.
- Discovering a cluster's ranges from any machine that reaches them; a cluster waiting for its
  machine shown as a problem.
- The `cluster` tag; no separate trap credentials; traps from devices not monitored listed;
  machines using their own registry login.

**My calls** (also marked in place)
- Four regions, not three. No command until a region is picked; the region locked once a machine
  has connected.
- Cluster ids made from the name and kept on renaming; the form of `NR_CLUSTERS`; cluster machines
  only polling their clusters; the plan counting a machine per cluster, with the customer deciding
  which small clusters share.
- After go live, a new cluster's devices keep being polled where they are until its machine
  connects; a machine whose clusters are all removed stops, with an alert to run its command again.
- While a credential's alert is up, polling carrying on with another allowed credential that works.
- For traps: syslog's ~1,700 a second as one trap machine's figure; traps given after syslog in
  the role order; cluster machines not receiving traps; the Overview's Traps line; unknown senders
  in New devices; the sample's 1,200 traps a second.
- New Relic's registry as the default; the same two images for every role; the registry's address
  changeable in the setup summary.
- The set of notes, the sample clusters and the Demo controls.

## 12. Open questions for engineering

1. **One common mode** (the user's question): can the Network Agent run in a common mode, rather
   than separately for SNMP, traps, syslog and flow? *Today:* each kTranslate container runs one
   kind of job: SNMP polling with trap collection, flow (one flow type per container), or syslog
   (New Relic's docs). Revision 2 gives each machine one role, and this design gives traps a role
   of their own, as the user asked. If a common mode is possible, the plan's machine counts and
   revision 2's role rules (its §5) would change.
2. **Traps:** how each trap gets tied to its device's entity, including a trap a device sends from
   an address other than the one polled. The need is fixed (§6); the design is engineering's.
3. **Trap capacity:** how many traps a second one trap machine takes, and how a trap storm is
   absorbed without losing traps. The mock uses syslog's ~1,700 a second.
4. **Access lists:** how the setup learns which devices won't answer a machine before that machine
   has to poll them (§8).
5. **Region:** a New Relic organization's region is fixed when it's created. Should the control plane
   refuse a setup whose region doesn't match its account's?
6. **Registry:** how the setup knows that a version's images are in the company's registry before an
   upgrade starts (§7).

## 13. Left to the builder

- Layout and wording, within revision 2's rules: tables fit with notes on at 1280 and 1366 pixels
  wide, and notes follow revision 2 §4.
- Where Answered to sits in step 4's table; where the addresses to allow sit in step 6; how the
  Overview's Traps line looks.
- The cluster id's exact format.
- The sample's deterministic numbers and machine names, and the Demo controls' exact set and
  wording.
- How the plan cuts this into phases, and their order once the merges in §3 are done.
