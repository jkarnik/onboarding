# Network Agent design: to do

Changes for the next revision of the Network Agent designs. Items 1, 2 and 12 to 15 went into the revision 2 designs on 2026-12-09 and are off this list, so the numbers run from 3 to 11. None of these has been written into the designs yet. Items 10 and 11 are yours. Items 3 to 9 are my proposals until you agree: 3 to 7 came from comparing the designs with your Confluence vision doc and New Relic's docs on 2026-11-23, 8 from checking how the designs tag devices on 2026-11-24, and 9 from the field notes behind `docs/network-agent-onboarding/onboarding-journey.md` on 2026-11-25.

The designs are in `docs/superpowers/specs/`: the original (`2026-10-30-network-agent-deployment-design.md`), revision 2 (`2026-11-04-network-agent-revision-design.md`) and the revision 2 additions (`2026-11-10-network-agent-r2-gaps-design.md`). The summary for solutions consultants is `docs/network-agent-sc-preview.md`.

## 3. Moving existing kTranslate customers over

**Need:** a customer who runs kTranslate today can move to the Network Agent without starting over. Their ranges, credentials, devices, tags (`user_tags`) and custom profiles come across, each device keeps its entity and history, and old and new can run side by side for a while without devices being polled twice unnoticed (revision 2 now warns when more than one agent monitors a device, §7).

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
