# Network Agent mocks, revision 2 additions: clusters, credentials, traps, ping, install, and simple and advanced setups — Design

**Date:** 2026-11-10, updated 2026-11-16 · **Status:** draft for the user's review
**Adds to:** `docs/superpowers/specs/2026-11-04-network-agent-revision-design.md` (the "revision 2
spec"). Where this document is silent, the revision 2 spec holds. Where they disagree, this one wins.
**Built on:** branch `network-agent-deployment`, once the revision 2 lanes still on branches are
merged (the branch table in `docs/superpowers/plans/2026-11-04-network-agent-r2.progress.md`).
**Mockups agreed in the conversation:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-mockups/`
(`clusters.html`, `registry.html`, `simple-advanced.html`, `ping.html`, `ping-offline.html`). They are HTML fragments;
read them as reference. This document wins over them on detail. In particular, `clusters.html`
still shows the failover options, which §4 settles, and `registry.html` shows three regions where
§7 has four. Their "guess" tags mark what was my guess when the user saw them, and
`simple-advanced.html` shows exclusion rules as advanced only, where §10 keeps them in both.
**Updated 2026-12-09:** a cluster can keep its flow and syslog on machines of its own, has its own
Never scan list and IP exclusions, and is added on a screen of its own (§4). Such a cluster gets
its own trap address (§6). §2 and §10 to §14 follow. This is item 1 of `docs/todo.md`, with the
user's answer on traps of 2026-12-09; the other changes of that day are in the revision 2 spec's
header. One of them, SNMPv3 credentials read from the customer's secret manager, adds a firewall
rule to §7 and an advanced-only part to §10. `clusters.html` predates them.
**Updated 2026-12-15:** traps are always received: step 2 no longer asks, every setup has a trap
address, and a cluster that keeps its own flow and syslog keeps its own (§6). Step 1 names one image,
the Network Agent's, and Docker Hub as New Relic's registry; Quay.io and the kTranslate image are gone
(§7). A cluster has no IP exclusions of its own, since step 2 has none (§4; the revision 2 spec's
note of this date).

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
- **Simple and advanced** (2026-11-12). These additions make setup heavier. A simple setup leaves
  the nuances out, such as grouping ranges to machines and credentials for specific machines; an
  advanced one has them all (the user).
- **Ping and device status** (2026-11-13). The agent's ping-only container type isn't in revision
  2's plan, and a ping-only device makes an entity of its own. The user wants devices monitored
  with ping only, never as separate entities, and ping, not the metrics stream, deciding whether a
  device is online or offline: "a huge thing to bring it to parity with our API based integration".
- **The mocks are for a discussion with engineering.** Product calls out what must be true;
  execution is engineering's problem (the user, on traps). Notes state needs, not designs.

## 2. Goals, non-goals, anti-goals

**Goals**
- **Clusters:** a customer can group the ranges of a site, region or team into a cluster, give it
  its own credentials, Never scan list and IP exclusions, set up the machines that poll it, and
  keep its flow, syslog and traps on machines of its own.
- **Each device's credential:** discovery records the credential each device answered to, the mock
  shows it, and polling uses only it. The mock shows what happens when it stops working.
- **SNMP traps:** received by the SNMP polling machines, as today, at one address for the setup
  and one for each cluster that keeps its flow or syslog on its own machines (§6), and every trap
  tied to its device's entity in New Relic.
- **Step 1:** a data region choice, the exact firewall rules, a proxy, and a company image registry.
- **Devices' SNMP access lists:** the setup says which machine addresses devices must allow, and
  flags devices that won't answer a machine that may poll them.
- **Ping:** devices can be monitored with ping only, the plan includes the ping-only container
  type, and ping decides whether a device is online or offline: offline after the customer's number
  of missed pings in a row, 3 by default, with ping going out once a minute.
- **Simple and advanced setups:** a simple setup that leaves the nuances out, and an advanced one
  with all of them.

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
- A ping-only device with an entity of its own (the user).
- A device shown offline while it still answers ping (the user), or because one of the agent's own
  machines failed (not objected).
- A simple setup that shows any of advanced's parts, even folded away (the user).
- **One revision 2 anti-goal changes.** Revision 2 says no screen may ask the customer to choose
  which machine runs what: the control plane decides, and the customer only provisions machines.
  Clusters are the one exception: the cluster parameter in a machine's install command says which
  clusters it works for (the user). Which of a cluster's machines does which of its roles, and
  everything else about machines, stays the control plane's.

## 3. Where it fits

- **In revision 2, not a later iteration** (my recommendation, not objected; the user then brought
  traps in too).
- **When:** after the rest of revision 2's phases 06b, 08a, 08b, 08c and 09 are built and merged
  (the progress file lists what's left of each), since this work changes the same screens, and
  before phase 11's polish and the end steps (the click-through, the PR description, cleanup and the
  hand-over), so the click-through covers all of it. The plan decides the phases and their order.
- **Screens it touches:** step 1 (the simple or advanced choice first); step 2; step 3 (discovery
  of clusters); step 4 (each device's credential, and Ping only); step 5 (Ping always on); step 6
  (the plan by cluster, the Ping only row, the cluster commands, the trap address and the addresses
  to allow); the Overview (clusters, online and offline devices, problems, traps and upgrades); the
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
- **Its own Never scan list and IP exclusions** (the user, 2026-12-04), so each site or team keeps
  its own ignore list. They cover only the cluster's ranges and add to the setup's, which still
  cover every range, clusters' included (my call: a range the setup never scans stays unscanned
  whichever cluster takes it). Step 4's rules by MAC vendor or hostname apply to every device,
  clusters' included, and step 2's check against other setups' ranges (revision 2 §7) covers
  clusters' ranges too (my calls).
- Each cluster has a name, unique in the setup, and an id made from the name when the cluster is
  created ("West stores" → `west-stores`), shown beside it. Renaming keeps the id, so machines
  already set up keep working (my call).

**Step 2**
- A new section, **Clusters**, after the flow, syslog and traps questions (as in the wireframe
  `2-what-to-monitor` in `docs/network-agent-onboarding/wireframes/`): one line per cluster, with
  its name, its ranges and what it has of its own ("Data center · 10.10.0.0/20 + 1 more · own
  credentials, flow and syslog"), edit and remove, then **Add cluster**.
- **Add cluster and edit open the cluster's screen** (the user, 2026-12-04; wireframe
  `2-1-add-cluster`), "What to monitor › Add cluster", with Cancel and **Save cluster**:
  - **Cluster name**, with its id beside it, and its **IP ranges and single IPs**, typed one per
    line, as in the main box.
  - Its own **Never scan** and **Exclude IP ranges** (above).
  - **SNMP credentials:** "The setup's" (the default) or "Its own", which opens an ordered list in
    the same editor as the setup's, "never tried outside this cluster". A cluster with its own list
    is tried with only those, in order, never with the setup's (the user: instead of the global
    credentials).
  - **Flow and syslog on this cluster's own machines** (the user, 2026-11-23): for each, Yes or
    No, and a Yes takes the cluster's expected volume, as step 2's questions do. Each shows only
    when the setup collects that kind of data. The setup's volume stays the total for all its
    devices: a cluster's volume is part of it, and the setup's machines are sized for what's left.
    Clusters' volumes can't add up to more than the setup's; step 2 says so, and Start discovery
    stays off until it's fixed, as for overlapping clusters (my calls: nobody retypes the setup's
    figure, so no flow or syslog is counted twice).
- The setup's list says who uses it: "Tried on devices in no cluster, and in clusters that use the
  setup's credentials" (my call).

**Machines for a cluster**
- **The customer sets up machines for each cluster, explicitly** (the user). The install command
  takes one more parameter naming the clusters a machine polls, e.g. `-e NR_CLUSTERS=west-stores`
  or `-e NR_CLUSTERS=stores-north,stores-south` (the user: setup commands carry the machine to
  cluster assignment; the exact form is my call). Revision 2 runs one container per machine, so a
  container for a cluster means a machine for it.
- **A cluster's machines do only its work** (my call; until 2026-12-09 they did only its SNMP
  polling): its SNMP polling, its traps (§6) and, when it keeps them on its own machines, its flow
  and syslog (the user, 2026-11-23). The control plane gives them their roles as they connect, in
  the order SNMP polling, flow, syslog, each sized by the cluster's own load, and never failover.
  Machines without the parameter work as in revision 2: they take the devices in no cluster,
  packed by capacity, the flow and syslog no cluster keeps, and failover.
- **No IP ranges are asked for flow or syslog**, keeping the original spec's anti-goal (my call):
  a cluster's flow and syslog machines take the flow and syslog of the devices in its ranges. Each
  has its own address, as every flow and syslog machine does (revision 2 §5 rule 3), and the
  customer points the cluster's devices at them.
- **Step 6, What to provision:** SNMP polling gets a row per cluster ("SNMP polling · West stores ·
  1,180 devices · 2 machines") and a row for the devices in no cluster, each sized by revision 2's
  figures. Flow and syslog get a row per cluster that keeps them ("Flow · Data center · 4,000
  records a second · 3 machines") and a row for the rest (my calls).
- **Step 6, the command:** each cluster gets its own command, with its parameter and Copy, beside
  the usual one, for all its machines whatever their role. A small cluster's row says it can share
  a machine with other small clusters, by naming them together in one command. The customer
  decides which clusters share, since only they know which sites are near each other; the plan
  counts one machine for each cluster (my call). Sharing is for SNMP polling only: a machine named
  for several clusters only polls them, so a cluster's flow and syslog run on machines named for it
  alone (my call).
- **Machine cards** are grouped by role and by cluster ("SNMP polling · West stores · 0 of 2",
  "Flow · Data center · 0 of 3"). A cluster's flow and syslog machines show their addresses as they
  connect, as revision 2's do, with "Point Data center's devices here" (my call). The main action
  is revision 2's ("Start monitoring what fits now (N devices)"); a cluster's devices wait for its
  machines.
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
- When a cluster's flow or syslog machine fails, or the machine holding its trap address, the
  failover machine takes over its address, as revision 2 §5 rule 5 has it. If it can't, for
  instance because it's in another network, the alert says that machine's data isn't being
  received until the machine is back or replaced (my call; §14, item 11).
- Upgrades stay rolling, with the failover machine standing in for cluster machines too (my call).

**Discovery, polling and the Overview**
- A cluster's ranges are discovered with the cluster's credentials, from any connected machine that
  reaches them, so the plan has their counts before the cluster's machines exist (not objected).
  Discovery splits them among several containers, as it does every range (revision 2 §5 rule 1),
  and skips the cluster's Never scan ranges and the setup's.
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
  - **A cluster's flow or syslog moved onto its own machines after go live:** its devices keep
    sending to the setup's machines until the customer points them at the cluster's machines'
    addresses, as those connect. Moved back, or the cluster removed, the customer points the
    devices at the setup's machines, and the Overview names the cluster's machines that no longer
    have work. A cluster's trap address goes the same way (my calls).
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
  - None works: SNMP polling of the device stops, though ping still says whether it's online (§9),
    and the alert says so: "store-0142-rtr no longer answers to any of West stores' credentials",
    with a link to those credentials through the setup summary's edit links. It's also listed under
    Problems as a device issue (not objected; the wording is my call).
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
  that device's other data and can be alerted on for that device. How is engineering's call (§14).
- **No machines or containers of their own** (the user): the SNMP polling machines receive traps,
  as today's agent does. The plan adds no machines and has no Traps row.
- **One trap address for the setup,** so devices never need to know which machine polls them (my
  reading of the user's "same approach as syslog and flow", without its own machines, from before
  flow and syslog got an address per machine on 2026-11-30). One SNMP polling machine in no cluster
  holds it (my call, keeping §4's rule that a cluster's machines do only its work). If every SNMP
  polling machine belongs to a cluster, one of those holds it (my call). Which machine handles each
  device's traps is engineering's (§14).
- **A cluster that keeps its flow or syslog on its own machines gets its own trap address** (the
  user, 2026-12-09; "or" rather than "and" is my call), held by one of its SNMP polling machines.
  A region's traps then stay in the region, and a separate network's devices needn't reach the
  setup's address. The cluster's devices are pointed at it, and the setup's address takes the
  rest, including the devices of a cluster that has only its own credentials (my call).
- **Traps need SNMP polling** (my call, from the user's decision that traps have no containers of
  their own). With no device polled over SNMP (SNMP off for every device, by default or through
  profiles), traps can't be received: step 6 shows no trap address, and step 2's traps question is
  off and says why, "Traps need at least one device polled with SNMP." It comes back on, with its
  answer kept, once a device is polled with SNMP.
- **Step 2:** a third question beside flow and syslog, "Receive SNMP traps from your devices?",
  Yes or No. There's no volume question, since New Relic's docs size trap collection with SNMP
  polling, by devices (my call; trap storms are in §14). There are no separate trap credentials
  (not objected).
- **Step 6:** traps start when the machine holding the trap address connects. The address then
  shows on that machine's card ("Also holds the trap address") and beside the flow and syslog
  addresses, with Copy and the DNS-name tip: "Point your devices' SNMP traps here (UDP 162)". A
  cluster's trap address shows the same way, on its machine's card and with the cluster's other
  addresses: "Point Data center's SNMP traps here (UDP 162)" (my call).
- **Failover:** revision 2's rule already covers it. The failover machine takes over a failed
  machine's container, its config and any address it held, the trap address included.
- **Senders are matched to discovered devices,** as flow and syslog senders are, so a device's
  traps, flow, syslog and SNMP data land on one entity.
- **The Overview:** a Traps line, "Traps · 1,204 today, each tied to its device · 3 devices sent
  traps but aren't monitored · Review" (my call).
- **Devices that send traps but aren't monitored** appear in revision 2's New devices review list,
  marked "Sent traps", where they can be added or ignored (not objected; the place is my call). A
  device another setup monitors isn't listed: its traps are tied to it all the same (my call).
- The traps answer appears in the setup summary with flow and syslog, is edited the same way, and
  goes into the history (my call). Inbound UDP 162 joins the firewall rules (§7).
- **Notes:** a behaviour note on the step 2 question, and an engineering note on the trap address
  with *Today* (the `KSnmpTrap` events; trap collection inside the SNMP polling job; v2c and v3
  traps needing separate containers), *Must get right* (every trap reaches its device's entity,
  whichever of the device's addresses sent it and whichever machine polls the device, through
  failover and changes to the plan; traps of both versions arrive at the same address; traps from
  devices not monitored aren't lost) and the open questions (§14).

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
  - Outbound TCP 443 from each machine to the customer's secret manager, only when an SNMPv3
    credential is kept in one (revision 2 §6 step 2, added 2026-12-09). The exact address for AWS,
    Azure or GCP is the builder's to take from that cloud's docs.
  - Outbound UDP 161 and ICMP echo (ping) from each machine to the devices.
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
  is shown the same way (my calls). How the setup finds out is engineering's (§14).

## 9. Ping only, and online or offline from ping

- **Today** (the user; New Relic's docs, `advanced-config.mdx`):
  - The agent has a ping-only container type, which revision 2's plan leaves out. A ping-only
    device (`ping_only: true`, with `provider: kentik-ping`) gets no SNMP polling. It's pinged once
    a second by default (`ping_interval_sec`) and reports round-trip time and packet loss
    (`kentik.ping.*`).
  - A ping-only device creates an entity of its own, apart from the device's.
  - A device is judged online or offline from its metrics stream (the user). The API-based
    integrations get it directly: the Meraki integration takes each device's status from Meraki's
    API.
  - SNMP polling's interval is set only in the agent's config file, never in the onboarding:
    `poll_time_sec` in `snmp-base.yaml`, every 5 minutes in the starter file of New Relic's setup
    docs, every minute when it's left out, and changeable per device (`advanced-config.mdx`).
  - New Relic's best practices note that networks give SNMP and ping a low priority, so their
    answers can be slow (`network-monitoring-best-practices.mdx`).
- **What the user wants:**
  - The plan includes the ping-only container type.
  - Devices can be monitored with ping only, including moving a device to ping only after discovery.
  - A ping-only device never has an entity of its own ("I don't want that at all"). It's the
    device's one entity, however the device is monitored.
  - Ping, not the metrics stream, decides whether a device is online or offline. That brings SNMP
    devices to parity with the API-based integrations, and an engineering note says so.
  - Engineering is asked whether the ping-only container type's work can be merged into the SNMP
    poller (§14).
  - On 2026-11-16: ping isn't very reliable, so customers set how many missed pings make a device
    offline, 3 by default. Ping goes out once a minute. Step 5's SNMP polling interval, which
    revision 2 added, stays: "I think it's good including the SNMP polling time setting. Keep it."
- **Step 4** (not objected; the wording is my call):
  - Besides **Exclude N selected**, a selection can be moved with **Ping only N selected**, and a
    ping-only row has **SNMP again**. Revision 2's non-goal that devices are only excluded or
    included gains this one choice (the user). There's still no per-device polling screen.
  - The count line adds the devices that answer ping only: "Discovery found 10,756 devices · 10,214
    answer SNMP · 542 answer ping only". The mock's discovery already counts them.
  - Devices that answer ping but not SNMP are listed as "Answers ping, not SNMP", with **Monitor
    with ping only**. They aren't monitored until the customer chooses, since many could be servers
    or printers.
  - A device that answers SNMP but not ping is marked "Doesn't answer ping".
  - The status column gains "SNMP and ping", "Ping only · moved by you", "Ping only · its profile
    has SNMP off" and "Not monitored", beside revision 2's excluded states.
  - **SNMP again** shows only on devices moved by the customer. A device that's ping only because
    its profile has SNMP off changes in step 5 (my call).
  - A device moved to ping only after go live keeps being pinged where it is until a Ping only
    machine can take it, as §4 does for a new cluster (my call).
- **Step 5:**
  - Ping can no longer be turned off, since it decides online or offline (not objected). Revision
    2's "at least one of Ping and SNMP stays on" becomes "Ping is always on". SNMP off, by default
    or for a profile, still makes devices ping only.
  - Ping goes out once a minute (the user), which is revision 2's default. Its interval can still
    be changed, from 10 seconds to 5 minutes, as revision 2 has it (not objected).
  - Below Ping: "A device is offline after [3 missed pings] in a row" (the user: the customer sets
    it, 3 by default). The list runs from 1 to 10 (not objected). Under it, worked out from the
    Ping default's interval: "About 3 min with Ping every 1 min. One answered ping brings it back
    online." (not objected).
  - The count is one number for the whole setup, in simple and advanced alike, with no count per
    profile or per cluster (not objected). A profile whose Ping interval is overridden goes offline
    after that interval times the count (my call).
  - SNMP polling's interval stays a step 5 setting, every minute by default, as revision 2 has it
    (the user). Today it's only in the agent's config file.
  - The setup summary's "Devices, profiles and flow" section shows them in one line: "Polling: Ping
    every 1 min · offline after 3 missed pings in a row · SNMP every 1 min" (my call).
- **Step 6:** the plan gets a **Ping only** row: its devices; one machine takes about **8,750**
  (my call: the ~875 SNMP devices one machine takes, over the mock's ping load of a tenth of an
  SNMP device); and its machines. Ping-only devices no longer count in the SNMP machines. Ping
  beside SNMP still does, adding nothing, as revision 2 has it. Roles are given in the order SNMP
  polling, ping only, flow, syslog, then failover (my call).
- **Clusters:** a cluster's ping-only devices are pinged only by its own machines, as §4's rule
  needs, and the plan counts them there at a tenth of an SNMP device (my call). This is the one
  place the mock assumes the merge that §14 asks about, and the note says so.
- **Online or offline** (the user):
  - Every monitored device is online while it answers ping, and offline after the setup's number
    of missed pings in a row, so about 3 minutes by default (the user). Only misses in a row count,
    and the first answered ping brings a device back online (not objected).
  - The Overview's devices line: "10,412 devices · 10,380 online · 32 offline · online or offline
    comes from ping, offline after 3 missed pings in a row" (not objected).
  - A changed count applies from the next ping, and after go live it's a version in the history
    (not objected). Pings a failed machine never sent aren't misses (my call), since its devices
    show as unknown.
  - Problems, as device issues: "32 devices are offline: they missed 3 pings in a row", and "3
    devices are online but stopped answering SNMP, so their metrics stopped" (not objected). Their
    **See them** lists the devices inline, under the problem; there's no new Devices page, which
    revision 2 removed (my call).
  - A device that doesn't answer ping: "dc-fw-02 doesn't answer ping, so its status comes from its
    SNMP data until you allow ping from your machines" (not objected). The same goes for a device
    that stops answering ping while SNMP still answers: it's flagged, not shown offline (my call,
    since an answer over SNMP shows it's up).
  - A device whose credentials all stop working (§5) stays online from ping, and its alert says
    only SNMP stopped (not objected).
  - A failed machine doesn't make its devices offline. The failover banner adds: "Their online or
    offline status was unknown until nyc-netagent-23 took over" (my wording).
- **The engineering note** beside the Overview's devices line (blue), in substance:
  - *Today:* online or offline is judged from the metrics stream, so a changed credential, an SNMP
    timeout or an agent outage looks like the device went down. A ping-only device is a container
    type of its own and creates an entity of its own (the user), and it's pinged once a second.
  - *New:* a device is online while it answers ping, and offline after the customer's number of
    missed pings in a row, 3 unless they change it. Ping goes out once a minute by default (the
    user). SNMP data stopping while ping answers is a polling problem, not an outage. A ping-only
    device is the device's one entity, as when SNMP polls it.
  - *Why:* parity with the API-based integrations, such as Meraki's, which take each device's
    status from the vendor's API (the user). The count is the customer's because ping isn't fully
    reliable: devices and firewalls drop or rate-limit pings, so one lost ping mustn't mark a
    device offline (the user).
  - *Must get right:* no ping-only device ever creates an entity of its own (the user); moving a
    device to ping only, or back, keeps its entity and its history; an outage of the agent's own
    machines never marks devices offline; a device that blocks ping is flagged, never shown
    offline (not objected); only misses in a row count, the first answered ping brings a device
    back online, and a changed count applies from the next ping (not objected).
  - *Open questions:* merging the ping-only work into the SNMP poller, counting missed pings, and
    a ping-only device's entity (§14).

## 10. Simple and advanced setups

- **Why** (the user): a simple setup leaves the nuances out. Grouping IP ranges to machines,
  credentials for specific machines and that kind of nuance aren't available in it.
- **The choice** is the first thing in step 1, "How do you want to set this up?" (not objected;
  the wording is my call):
  - **Simple**, recommended and preselected: "One list of SNMP credentials for all your devices.
    New Relic decides which machine does what, and every machine runs the same command."
  - **Advanced**: "For sites or teams with their own credentials and machines, your company's image
    registry, and profiles and polling tuned your way."
  - Under them: "You can switch a simple setup to advanced at any time, and nothing you've set up
    is lost."
  - Unlike the region, the choice is preselected, since a wrong one costs nothing (my call).
- **Each setup is one or the other,** so one account can have both (not objected).
- **Only advanced has:**
  - Clusters, with their machines, credentials, install commands, Never scan lists, IP exclusions,
    flow, syslog and trap addresses (§4, §6, and the cluster parts of §5, §8 and §9) (the user).
  - The company image registry (§7) (not objected). A simple setup gets the images from New
    Relic's registry.
  - SNMPv3 credentials read from the customer's secret manager (revision 2 §6 step 2, added
    2026-12-09; advanced only is my call, as for the registry). A simple setup keeps every
    credential in New Relic.
  - Customizing a profile, and polling overrides per profile (revision 2's step 5) (not objected).
    Simple keeps which profile each device got, and the polling defaults, the offline count
    included (§9). A Local profile made in
    another, advanced setup shows read-only in a simple one, and doesn't stop switching back (my
    call).
- **Exclusion rules stay in both** (my call, replacing my earlier guess that they were advanced
  only, which the user saw). Excluding printers, cameras or a lab range is basic for any customer,
  and it isn't about which machine or credential does what, the kind of nuance the user named.
  Revision 2's sample and its several setups depend on the rules (Acme's 344 excluded devices, and
  the Lab setup's range). Since 2026-11-30, step 2 keeps the IP exclusions and step 4 the rules by
  MAC vendor or hostname (revision 2 §6), in both.
- **Both have** everything else: the region, the firewall rules, the proxy (my call: without it, a
  company that requires one can't install at all), ranges and IPs, Never scan, exclusion rules,
  excluding or including devices one by one, one credentials list with each
  device's credential remembered (§5), flow, syslog and traps, discovery, Ping only (§9), the plan
  with one command for every machine, failover, the addresses to allow (§8), and the Overview.
- **Not available means not shown** (the user: "will not be available"). Simple shows none of
  advanced's parts, not even folded away (my reading).
- **Who it's for** (not objected): a customer who doesn't need control per site or team, whatever
  its size. Acme Retail's 9,870 devices could be a simple setup if one credentials list reaches
  them all.
- **A separate network still works in simple** (not objected): the machine installed inside it
  takes its polling, as revision 2 has it. Nobody assigns it.
- **Switching** (not objected; the wording is my call): the setup summary has **Switch to
  advanced**, at any time, losing nothing. An advanced setup can go back to simple only while it
  uses nothing simple lacks. Otherwise the switch says what to remove first: "Remove the 4
  clusters and the company registry first."
- The choice shows in the setup summary and goes into the history, like other settings (my call).
- **Notes:** a behaviour note on the choice says what simple leaves out, and that switching later
  is possible (my call).

## 11. Notes beside the UI

- New elements get notes as revision 2 §4 sets out: *What happens*, *Backend*, and an *Open
  question* where needed; behaviour notes in yellow, engineering notes in blue.
- **Behaviour notes** (my call on the set): step 1's simple or advanced choice, region, firewall
  rules, proxy and image registry; step 2's clusters, a cluster's credentials, its own Never scan
  and IP exclusions, its flow and syslog, and the traps question; step 4's Answered to, Ping only
  and the devices that answer only ping; step 5's Ping always on and the offline count; step 6's
  cluster rows and commands, the Ping only row, the trap addresses and the
  addresses to allow; the Overview's devices line, its Traps line and an upgrade waiting for images.
- **Engineering notes** (my call on the set):
  - Online or offline from ping (§9), the one the user called most important.
  - The trap address (§6).
  - Clusters' machines. *Today:* kTranslate customers run a container per site by hand and give
    it that site's ranges. *Must get right:* a cluster's devices are polled only by its machines,
    by the failover machine while it stands in, or, after a change, by the machines that polled
    them until the cluster's machine connects (§4, Editing later). A cluster is split only when it's
    too big for one machine. The flow, syslog and traps a cluster keeps are received only by its
    machines, or by the failover machine standing in.
  - Each device's credential. *Must get right:* no credential is ever tried outside the devices
    it's meant for.
  - The company registry. *Must get right:* once it's chosen, no machine gets an image from
    anywhere else.
- Every note states needs and behaviour. None presents alternative engineering designs (the user).

## 12. Sample data and Demo controls

- The examples in §4 to §8 (West stores, `10.20.0.0/16`, `store-0142-rtr` and so on) come from the
  mockups and only illustrate. The sample uses the clusters below.
- **Acme Retail's sample** (revision 2 §9) gains four clusters on devices it already has (my calls):
  - **Data center:** Acme's two data centers, `10.10.0.0/20` and `10.10.16.0/21` (2,280 devices),
    taken out of `10.10.0.0/16`, with its own SNMPv3 user `dc-poller`. It's too big for one
    machine, so it shows a cluster on several. It also keeps its flow and syslog on its own
    machines, with 4,000 of Acme's 12,000 flow records and 800 of its 3,000 syslog messages a
    second, so the setup's machines take the other 8,000 and 2,200. Flow still needs 8 machines
    (5 + 3) and syslog now 3 (2 + 1). That gives it a trap address of its own, and it has a Never
    scan range and an IP exclusion inside its ranges, which the builder picks (my calls).
  - **Stores:** the store blocks in `10.64.0.0/16`, except the two small clusters below, with its
    own SNMPv2c community.
  - **Two small store clusters** of two stores each (in `10.64.60.0/24`, say), sharing one machine,
    so the click-through shows sharing: the step 6 row that says so, a command naming both, and
    the alert when they outgrow it.
  - The head office stays in no cluster, with the setup's two credentials, and `10.200.0.0/16`
    stays the separate network that step 3 flags, in no cluster.
- **Traps** (my calls): the step 2 fill turns traps on, and the trap address, `10.20.0.23 UDP 162`,
  is held by one of the SNMP polling machines in no cluster. The Data center's own trap address is
  held by one of its SNMP polling machines; the builder picks it.
- **Simple and advanced** (my calls): with Simple, the step 2 fill is revision 2's sample as it
  stands, with its IP exclusion, and step 4's control adds the two rules (revision 2 §10), so it
  still reaches 9,870 devices; with Advanced, it also fills the four clusters. The step 1 choice is the switch, so no Demo control is needed for it. Revision 2's
  click-through (its end steps) runs Acme as advanced, since that covers every part, and also
  walks the simple path once.
- **Ping** (my calls; the builder picks the counts): the 542 devices that answer only ping are in
  step 4's list, not monitored until chosen. Once the customer monitors them with ping only and
  moves some SNMP devices to ping only (the PDUs, say), the plan shows a Ping only row and the
  totals rise, as in `ping.html` (600 ping-only devices, 10,412 in all). A pair of firewalls that
  don't answer ping shows the flag.
- The builder picks the exact ranges, so that no clusters overlap and every cluster has real
  devices, and the deterministic counts and machine names (such as `la-netagent-01`). The devices
  still add up to revision 2's totals (9,870 monitored). The machine count may rise, since clusters
  no longer share machines with the rest; that shows what clusters cost.
- **Fill in Acme Retail's ranges and credentials** also fills the four clusters in an advanced setup
  (my call).
- **New Demo controls** (my calls; the exact set and wording are the builder's):
  - Connect a cluster's machine, choosing the cluster.
  - Fail a cluster's machine: the failover machine stands in and the alert shows.
  - Change a credential on the devices: one device answers to another of its credentials, and its
    alert says polling now uses that one; another answers to none, and its alert says it's no
    longer polled.
  - Send traps: the Traps line counts them, and one from a device not monitored appears in New
    devices.
  - Make some devices refuse the failover machine: the access-list problem shows.
  - Release a version that isn't in the company's registry yet: the upgrade waits, then one image
    arrives, then the other.
  - Make a machine fail to get an image: the alert shows.
  - Take some devices offline: they miss the setup's number of pings in a row, and the Overview
    counts them offline, its line and problem naming the count. Changing the count in the
    Profiles page's polling defaults changes both.
  - Stop SNMP on a device that still answers ping: it stays online, and Problems say its metrics
    stopped.
  - Revision 2's control that fails a machine also shows that its devices never go offline: their
    status is unknown until the failover machine takes over.

## 13. Decisions: the user's and mine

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
14. Traps follow the same approach as syslog and flow, but with no containers dedicated to traps:
    the SNMP polling containers receive them, as today (the user, correcting their first answer,
    which had given traps machines of their own).
15. Engineering is asked whether the Network Agent can run in a common mode, rather than
    separately for SNMP, traps, syslog and flow (§14).
16. A simple setup and an advanced one. In simple, the nuances of grouping IP ranges to machines,
    credentials for specific machines and that kind of nuance aren't available (§10).

**Decided by the user on 2026-11-13**
17. The plan includes the agent's ping-only container type (§9).
18. Devices can be monitored with ping only, including moving them to ping only after discovery.
19. Ping, not the metrics stream, decides whether a device is online or offline, for parity with
    the API-based integrations. An engineering note says so; the user called it the most important.
20. Engineering is asked whether the ping-only container type's work can be merged into the SNMP
    poller (§14).
21. A ping-only device never creates an entity of its own.

**Decided by the user on 2026-11-16**
22. Ping isn't very reliable, so customers set how many missed pings make a device offline, 3 by
    default (§9).
23. Ping goes out once a minute.
24. Step 5 keeps the SNMP polling interval setting, which today is only in the agent's config file.

**Decided by the user on 2026-11-23, 2026-12-04 and 2026-12-09** (item 1 of `docs/todo.md`)
25. A region or zone can keep its flow and syslog on machines of its own, as a cluster already does
    for SNMP polling (2026-11-23).
26. A cluster has its own Never scan list and IP exclusions, and is added on a screen of its own, as
    in the onboarding journey's step 2.1 (2026-12-04).
27. A cluster that keeps its flow and syslog on its own machines gets its own trap address
    (2026-12-09).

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
- Simple and advanced: the choice first in step 1, with Simple preselected; each setup one or the
  other; the company registry, customizing profiles and polling overrides only in advanced; who
  simple is for; a separate network still working in simple; switching to advanced at any time,
  and back only while nothing advanced is in use.
- Ping: step 4's Ping only and SNMP again; devices that answer only ping listed, not monitored
  until chosen; a device that doesn't answer ping flagged, its status from its SNMP data; Ping
  always on; a device whose credentials all fail staying online from ping; an outage of the
  agent's own machines never making devices offline.
- The offline count: only misses in a row counting; the first answered ping bringing a device
  back; a list from 1 to 10; one number for the whole setup, in simple and advanced alike; the
  hint giving the time it adds up to; the Overview's line and problem naming it; a change applying
  from the next ping and being a version in the history; Ping's interval still changeable.

**My calls** (also marked in place)
- Four regions, not three. No command until a region is picked; the region locked once a machine
  has connected.
- Cluster ids made from the name and kept on renaming; the form of `NR_CLUSTERS`; cluster machines
  doing only their clusters' work; the plan counting a machine per cluster, with the customer
  deciding which small clusters share.
- After go live, a new cluster's devices keep being polled where they are until its machine
  connects; a machine whose clusters are all removed stops, with an alert to run its command again.
- While a credential's alert is up, polling carrying on with another allowed credential that works.
- For traps: one trap address for the setup, held by an SNMP polling machine in no cluster and
  shown on its card; no volume question; the Overview's Traps line; unknown senders in New devices.
- New Relic's registry as the default; the same two images for every role; the registry's address
  changeable in the setup summary.
- Simple and advanced: exclusion rules in both, replacing my earlier guess; the proxy in both; the
  choice preselected, unlike the region; "not available" read as not shown; the choice in the
  summary and the history; the step 1 choice as the sample's switch; the click-through running
  Acme as advanced, plus one pass through simple; Local profiles read-only in simple.
- Traps: if every SNMP polling machine belongs to a cluster, one of them holds the trap address;
  with no device polled over SNMP, traps are off and step 2 says why.
- Ping: ~8,750 devices per Ping only machine; the role order; a cluster's ping-only devices on its
  own machines, assuming the merge §14 asks about; a device that stops answering ping while SNMP
  answers flagged, not offline; the Overview's devices line and the failover banner's wording;
  SNMP again only on devices the customer moved; a device moved to ping only after go live pinged
  where it is until a Ping only machine can take it; offline devices listed under their problem.
- The offline count: a profile with its own Ping interval going offline after that interval times
  the count; pings a failed machine never sent not counting as misses; the setup summary's polling
  line.
- The set of notes, the sample clusters, the sample's ping counts and the Demo controls.
- Clusters, from 2026-12-09: a cluster's lists adding to the setup's; its flow and syslog
  questions showing only when the setup collects them, with its volumes part of the setup's total;
  its machines taking its roles in order and never failover; sharing for SNMP polling only;
  a trap address for a cluster that keeps flow or syslog, not only both; the alert when an address
  can't move to the failover machine; moving flow or syslog onto or off a cluster's machines after
  go live; the Data center sample.

## 14. Open questions for engineering

1. **One common mode** (the user's question): can the Network Agent run in a common mode, rather
   than separately for SNMP, traps, syslog and flow? *Today:* each kTranslate container runs one
   kind of job: SNMP polling with trap collection, flow (one flow type per container), or syslog
   (New Relic's docs). Revision 2 gives each machine one role, and traps stay part of SNMP
   polling, as today. If a common mode is possible, the plan's machine counts and revision 2's role
   rules (its §5) would change.
2. **Traps:** how each trap gets tied to its device's entity, including a trap a device sends from
   an address other than the one polled. The need is fixed (§6); the design is engineering's.
3. **Trap storms:** how the SNMP polling machines absorb a trap storm without losing traps or
   falling behind on polling, and whether the plan should size for traps at all. The mock sizes
   SNMP polling machines by devices only, as New Relic's docs do.
4. **Access lists:** how the setup learns which devices won't answer a machine before that machine
   has to poll them (§8).
5. **Region:** a New Relic organization's region is fixed when it's created. Should the control plane
   refuse a setup whose region doesn't match its account's?
6. **Registry:** how the setup knows that a version's images are in the company's registry before an
   upgrade starts (§7).
7. **Ping in the SNMP poller** (the user's question): can the ping-only container type's work be
   merged into the SNMP poller, so one container polls each device with SNMP or pings it, as its
   setting says? *Today:* ping-only devices are a container type of their own (the user), and the
   agent's config marks them `ping_only: true` with `provider: kentik-ping` (New Relic's docs). If
   they can be merged, the plan's Ping only row folds into SNMP polling, and a cluster's ping-only
   devices need no machine of their own. Revision 2's §12, item 8, asked the same for ping beside
   SNMP.
8. **A ping-only device's entity:** how a device that has only ever answered ping gets the
   device's one entity, of the right kind, and keeps it, with its history, when it answers SNMP
   later or moves between ping only and SNMP (§9). The need is fixed: never an entity of its own.
9. **Counting missed pings:** what counts as one missed ping (one packet, or a few sent together
   each minute), and how round-trip time and packet loss are measured at one ping a minute, when
   today's ping-only container sends one a second. The rule itself is fixed (§9): the customer's
   number of missed pings in a row, 3 by default.
10. **Telling blocked ping from down:** how the setup knows that a device which stops answering ping
    still answers SNMP, so it's flagged rather than shown offline, and how a failed machine's
    devices show as unknown rather than offline (§9).
11. **A cluster's addresses when a machine fails** (added 2026-12-09): the failover machine takes
    over a failed machine's flow, syslog or trap address (revision 2 §12, item 1). How, when the
    cluster is in another region or network than the failover machine? The mock shows the alert,
    and that machine's data not received until it's back or replaced (§4, Failover).

## 15. Left to the builder

- Layout and wording, within revision 2's rules: tables fit with notes on at 1280 and 1366 pixels
  wide, and notes follow revision 2 §4.
- Where Answered to sits in step 4's table; where the addresses to allow sit in step 6; how the
  Overview's Traps line looks.
- Step 4's status wording, and how a selection of the devices that answer only ping is made (a
  filter and Select all, say); how the Overview's devices line and its problems look.
- Where the simple or advanced choice sits in step 1's layout.
- The cluster id's exact format.
- The sample's deterministic numbers and machine names, and the Demo controls' exact set and
  wording.
- How the plan cuts this into phases, and their order once the merges in §3 are done.
