# Network Agent design: to do

Changes for the next revision of the Network Agent designs. Apart from item 12's change to revision 2, the designs haven't been changed yet. Items 1, 2 and 10 to 13 are yours. Items 3 to 9 are my proposals until you agree: 3 to 7 came from comparing the designs with your Confluence vision doc and New Relic's docs on 2026-11-23, 8 from checking how the designs tag devices on 2026-11-24, and 9 from the field notes behind `docs/network-agent-onboarding/onboarding-journey.md` on 2026-11-25.

The designs are in `docs/superpowers/specs/`: the original (`2026-10-30-network-agent-deployment-design.md`), revision 2 (`2026-11-04-network-agent-revision-design.md`) and the revision 2 additions (`2026-11-10-network-agent-r2-gaps-design.md`). The summary for solutions consultants, `docs/network-agent-sc-preview.md`, already describes items 1 and 2.

## 1. Clusters for flow and syslog

**Need** (you, 2026-11-23): a region or zone can keep its flow and syslog on machines of its own, as a cluster already does for SNMP polling.

**What the designs say now:**
- Clusters cover SNMP polling only. A cluster's machine "polls its clusters and does nothing else: the control plane never gives it flow, syslog or failover" (additions §4). That was my call, not yours.
- Each flow and syslog machine has its own address, which devices point at. The single flow address and single syslog address came out of revision 2 on 2026-11-30 (item 12), so a cluster's flow and syslog machines need only their roles and their addresses in the cluster's row.

**To settle when designing it:**
- The original design's anti-goal against asking customers for IP ranges for flow or syslog (original §2). My proposal: a cluster's flow and syslog machines serve the devices in the cluster's ranges, so the customer isn't asked for anything new.

## 2. Warn when more than one agent monitors a device

**Need** (you, 2026-11-23): the same device can be monitored by more than one setup. Nothing blocks it, and a warning says that more than one agent is monitoring the device. This replaces today's pain of devices polled more than once when customers split ranges across containers by hand.

**What the designs say now:** "A device is monitored by one setup at most" (revision 2 §7, Several setups). Step 2 flags a range that overlaps another setup's. Step 4 shows the other setup's devices as "Monitored by Acme Retail – Production" and won't let them be included. Revision 2 §12 item 9 asks who makes sure two setups never monitor the same device.

**What changes** (where the warning shows is my proposal):
- Step 4 lets those devices be included, with the warning, and step 2's flag says the overlapping devices would be monitored twice.
- The Overview lists the devices that more than one agent monitors, naming the other setups.
- Revision 2 §12 item 9 becomes a question for engineering: what the device's entity shows when two setups poll it.
- The warning also covers a device that a kTranslate container outside the Network Agent still polls, which item 3 makes likely while a customer moves over.

## 3. Moving existing kTranslate customers over

**Need:** a customer who runs kTranslate today can move to the Network Agent without starting over. Their ranges, credentials, devices, tags (`user_tags`) and custom profiles come across, each device keeps its entity and history, and old and new can run side by side for a while without devices being polled twice (item 2).

**Why:** the designs cover only a new deployment. The one migration they mention is the Mist and Meraki wizard's old tagging rules (original §7). A customer already running kTranslate would have to re-enter by hand everything their `snmp-base.yaml` files and profile folders hold.

## 4. An estimate of monthly data before go live

**Need:** step 6 shows an estimate of the data the setup will send to New Relic each month, beside the machines to provision. It's worked out from the device count, the polling defaults, and the flow and syslog volumes step 2 already asks for. The Flow page's ingest savings then show against that estimate.

**Why:** step 6 sizes machines only. Your vision doc drops flow at the edge "before they incur New Relic ingest costs", but nothing tells the customer those costs before go live.

## 5. Installing where access to Docker is restricted

**Need:** a customer whose security policy restricts access to Docker on its machines can still install, or the setup says plainly what the agent needs that access for.

**Why:** the install command mounts the machine's Docker socket so the agent can start and stop its worker containers (original §5 step 1, revision 2 §3). Security reviews are likely to ask about it, and the designs don't say what to tell them.

## 6. Managing a setup through New Relic's API

**Need:** a setup can be created and changed through New Relic's API as well as in the UI.

**Why:** the designs are UI only, so a customer that manages its New Relic configuration as code would make every change by hand.

## 7. Who can change a setup

**Need:** the customer can control who edits a setup, changes its credentials, adds machines and runs discovery.

**Why:** the designs don't say who can do these, and one setup's credentials reach every device in its ranges.

## 8. Flow and syslog from devices that aren't monitored

**Need:** a device that sends flow or syslog but matches no monitored device is listed, can be added as a device of its own, and gets an entity and tags like any other.

**Why:** the designs match flow and syslog senders to discovered devices (original §4, revision 2 §5) but don't say what happens to a sender that matches none: one outside the ranges, one that answers neither ping nor SNMP, or one left unmonitored in step 4. Traps already have an answer: such senders go to the New devices list, marked "Sent traps" (additions §6). Today, according to New Relic's docs, such a device needs a `flow_only` entry of its own in the YAML for its data to carry tags and the same name as its SNMP data.

## 9. Interface tags

**Need:** the customer can tag individual interfaces, for example to alert on its critical ones, without editing files.

**Why:** at the rollout the onboarding journey follows, interface tags were first on the customer's list of event-day pain points, needed for its readiness reports, and they could be set only in YAML files (Slack #internal-nfl, 2026-03-30). The designs tag devices and metrics (original §6) but not interfaces.

## 10. No version history for a setup

**Decision** (you, 2026-11-30): there's no plan to version setups.

**What changes:** the designs keep a version for each saved change, with a history list (original §5 step 8 and "Editing the setup later", and revision 2's change list). Remove them, and the history from the prototype, at the next design update. The SC summary, `docs/network-agent-sc-preview.md`, still says each saved change is a version.

## 11. What counts as a missed ping

**Decision** (you, 2026-11-30): a ping counts as missed when no reply arrives within its interval.

**What changes:** this answers the additions' open question on how a missed ping is counted at one ping a minute.

## 12. Remove the single flow and syslog address

**Decision** (you, 2026-11-30): one address for all flow and one for all syslog isn't a customer requirement, so it comes out of the designs. Each flow and syslog machine gets its own address, which devices point at, and the failover machine still takes over a failed machine's address.

**Done on 2026-11-30:** the revision 2 design. Devices point at each flow and syslog machine's own address and the customer spreads them across the machines, capacity alerts name a flow or syslog machine that's filling up (both my calls), open question 2 is marked removed, and a new question 10 asks whether one flow container can take every flow type, which the single address used to route. The other two designs mention only the trap address, which stays.

**Still to update:** the revision 2 mockup `plan-machines-v4.html`, which the design now names as out of date; the prototype (the go-live routing diagram and machine cards, the flow and syslog setup section, the discovery logic and the setup notes); two of the revision 2 additions plans; and the SC summary, which describes it as a goal.

## 13. Rules by MAC vendor or hostname only in step 4

**Decision** (you, 2026-11-30): step 2 keeps only exclusions by IP: the ranges and IPs to scan, Never scan, and IP ranges to exclude from monitoring. Exclusion rules by MAC vendor or hostname pattern are added and edited only in step 4, once discovery has found the devices.

**What changes:** revision 2's step 2, whose exclusion rules go "by IP range, MAC vendor (OUI) or hostname pattern" and are edited in step 4 as well, and its step 4, which shows "the same list as step 2's"; the original design's step 2 rules; the sample fill, which puts all of Acme's rules in step 2; and the prototype. Simple setup also excludes devices one by one after discovery (revision 2 additions), so it keeps the rules. The onboarding journey's Part 2 and its step 2 and step 4 wireframes already show the change.
