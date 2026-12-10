# New Relic Network Agent: what changes for customers

Deploying kTranslate at a large organization takes weeks to months today. The Network Agent, its successor, replaces hand-edited YAML and hand-run containers with one `docker run` command and a six-step setup in New Relic.

The design exists as a clickable prototype with simulated data. It isn't a committed roadmap.

Two terms: a *machine* is a VM or server that runs Docker, which the customer provides, and the *control plane* is New Relic's side of the agent, which decides what each machine runs.

## Today's pain points

| | Today | With the Network Agent |
|---|---|---|
| Configuration | Customers hand-edit `snmp-base.yaml` for ranges, credentials, tags and metric filters, and restart containers after each change. | Everything is entered in New Relic and saved in the customer's account. Changes apply with no restarts, and each saved change is a version in the setup's history. |
| Tags | Tags are `user_tags` entries in each container's YAML, typed per device or once for all its devices. Devices that discovery adds need their tags added by hand. Flow and syslog containers need an entry for each device, so its data carries its tags and the same name as its SNMP data. | Tagging rules in Network management (below) turn hostname parts into tags, such as `TX-DAL-STR405-SW1` becoming state `TX`, city `DAL`, site `STR405` and type `Switch`. Custom tags go on picked devices, an IP range or a whole source. Rules apply to devices that discovery finds later, and flow and syslog from a discovered device land on its entity with no entry of their own. |
| Discovery | A job started with command-line flags writes the devices it finds into the YAML file. It checks 4 IPs at a time with a 3-second timeout, so a /16 takes about 13.65 hours and customers split large ranges by hand. | Discovery runs on the ranges entered in step 2 and splits them among several containers, aiming for 1 to 2 hours for a /16. It runs again every 24 hours, and new devices raise an alert and are added with one click. |
| Containers | A container runs one job type: SNMP polling with traps, one flow type, or syslog. Customers run several and point devices at them. | Every machine runs the same command and the control plane gives it one role. Each flow and syslog machine has its own address for devices to send to. A failed machine's address moves to the failover machine, so devices aren't re-pointed after a failure. |
| Devices monitored twice | Customers split ranges across containers by hand, and where ranges overlap, the same device is polled more than once. | The control plane gives each device to one machine. If another setup also monitors a device, a warning says that more than one agent is monitoring it. |
| Regions and zones | Customers with many regions or zones run dedicated containers for each and give each its ranges by hand. | By default the control plane packs devices onto machines by capacity and keeps a subnet's devices together where it can. A customer who wants dedicated machines for a region or zone groups its ranges into a cluster (step 2, advanced setups) and installs machines to poll it (step 6). A cluster can have its own machines for flow and syslog too, and then its own trap address. |
| Credentials | Discovery tries each credential in the list on each device, in order, until one works. Where one list covers several teams, other teams' devices log failed logins, which security tools alert on. | A cluster can have its own credentials, which are never tried on devices outside it. |
| Unknown device models | The device shows as "Kentik Default" until the customer adds a profile to the public profile library through a GitHub fork and pull request, or mounts a private profiles folder. | A profile is drafted from an SNMP walk of one device and used at once. It is proposed to the public profile library. |
| Adding metrics | The customer takes an SNMP walk of a device, finds the metrics in its MIBs, and edits the profile's YAML by hand. | In advanced setups, a profile builder in New Relic walks one of the profile's devices and lets the customer pick metrics to add. The result is a custom profile that extends the standard one. |
| Where custom profiles live | Customers copy their profiles to every machine and mount them into each container. A profile kept inside a container is lost when the container is removed, which every upgrade requires. | They're kept in the customer's New Relic account. Every machine gets them, replacing a container loses nothing, and every setup in the account can use them. |
| Device status | Online or offline is judged from the metrics stream, so a changed credential or an SNMP timeout looks like an outage. Ping-only monitoring runs in a container of its own and creates a separate entity. | Ping decides whether a device is online or offline, and each device is one entity however it's monitored. |
| Traps | Traps arrive as `KSnmpTrap` events that aren't tied to the device's entity. | Every trap is tied to its device's entity, where it shows with that device's other data and can be alerted on per device. |
| Health and recovery | Customers search logs and health metrics with their own queries. A failed machine is rebuilt from whatever files the customer kept, since New Relic keeps no copy of the setup. | The Overview lists every machine with its role, status, CPU and memory. A failed machine's work is restored from the setup saved in New Relic. |
| Upgrades | Pull the new image, remove every container, and redeploy "using the original settings". | A rolling upgrade from the Overview, one machine at a time, with the failover machine (an extra machine kept idle) standing in. |

## Setting it up: six steps

Step 1 opens with a choice between a simple setup and an advanced one. Simple is preselected: one list of SNMP credentials for all devices, and the control plane decides which machine does what. Advanced adds the parts marked "Advanced" below. A simple setup can switch to advanced at any time without losing anything.

1. **Install.** The customer names the setup and picks a data region (US, US FedRAMP, EU or JP; none is preselected). The page then shows the install command and an optional proxy address. Advanced: machines pull images from the company's own registry, and the page lists the version to copy into it first. Once the command runs on a machine, the agent registers with New Relic over an outbound-only connection, and the page shows the machine's checks.
2. **What to monitor.** IP ranges and single IPs, ranges never to scan, and IP ranges to exclude from monitoring, such as a lab. SNMP credentials are listed in the order to try, and each device keeps the first one that works. They're stored encrypted in the customer's New Relic account. Yes or no for flow, syslog and SNMP traps; flow and syslog also take an expected volume, used only for sizing. Advanced: clusters, each a named group of ranges for a site, region or team, with its own ranges never to scan and IP exclusions. Clusters can't overlap.
3. **Discover.** Progress, and the devices found, grouped by model. A model with no profile is marked, and a screen shows the profile drafted for it and the pull request raised automatically to the public profile library. A separate network the first machine can't reach is flagged. A machine installed inside it joins the same setup and polls it.
4. **Exclude devices.** Exclusion rules by MAC vendor or hostname pattern, such as printers or cameras, and a table of what discovery found, for dropping what the rules miss. It shows which credential each device answered to, by its place in the list and never the secret. Devices that answer ping but not SNMP are listed and left unmonitored until the customer chooses "Monitor with ping only", and any device can be moved to ping only.
5. **Review and customize.** Polling defaults: ping and SNMP every minute, and a device shows offline after 3 missed pings in a row, a count the customer can change. Profiles are Standard, from the public profile library, or Local, the customer's custom profiles. Advanced: open a profile in the profile builder, or override polling for one profile.
6. **Go live.** The plan lists the machines to provision by role, each 1 vCPU and 1 GB, sized from New Relic's published figures. Machines connect on the same screen, and "Start monitoring what fits now" begins with whatever is connected. Flow, syslog and trap addresses appear as their machines connect, and the page lists the machine addresses that devices must allow in their SNMP access lists. Advanced: each cluster gets its own row and its own command, which names the clusters that machine polls.

The plan for Acme Retail, the fictional sample customer, without clusters:

| Role | Load | Machines |
|---|---|---|
| SNMP polling | 9,870 devices | 12 |
| Flow | 12,000 records a second | 8 |
| Syslog | 3,000 messages a second | 2 |
| Failover | None until it's needed | 1 |
| Total | | 23 |

Clusters can raise the count, because a cluster's machines don't share work with the rest.

## Running it day to day

- **Overview.** Besides the machines, it shows SNMP poll success rates and timeouts, and how flow and syslog are shared across machines. Problems are labeled as a device or network issue, or an agent or machine issue.
- **Offline devices.** With the defaults, a device shows offline about 3 minutes after it stops answering ping. When SNMP data stops but ping still answers, the Overview reports a polling problem and the device stays online. This matches how API-based integrations such as Meraki get device status.
- **Failure.** If a machine stops responding, the failover machine takes over its container, its config and any address it held, so no device is re-pointed, and the Overview raises an alert. Until the takeover, the failed machine's devices show as unknown rather than offline. A replacement machine joins and becomes the new failover machine.
- **Credentials that stop working.** When a team changes a community string, the Overview raises an alert. The agent tries the device's other allowed credentials in order and carries on with one that works.
- **Traps.** The Overview counts traps and lists devices that sent traps but aren't monitored, for the customer to add.
- **Flow.** A Flow page keeps or drops flow per device and per interface, and shows the monthly ingest that dropping saves.
- **Growth.** Besides the daily discovery, the customer can run one at any time. When a role nears capacity, an alert asks for one more machine.
- **Upgrades.** With a company registry, the upgrade offer lists the new images and waits until all of them are in the registry.
- **Several setups.** An account can have more than one setup to split devices by use case, as with several Meraki or Mist integrations.
- **Clusters.** When a cluster's machine fails, bringing it back or setting up another for the cluster is the customer's job. Every device carries a `cluster` tag, so dashboards and alerts can filter by site or team.

## Tags and sites shared with Mist and Meraki

Network management is a new section in New Relic for what Juniper Mist, Cisco Meraki and the Network Agent share. Its tagging rules apply across all three sources and are no longer set in the Mist and Meraki setup wizards. One sample rule puts `owner = optics-team` on optic receive and transmit power readings from every device, so a dashboard filtered on it gets every optic reading while CPU and interface data stay with the network team.

Sites come from a separate topology job and are named from SD-WAN tags. A tag that is a name is used as is. Otherwise an LLM suggests a name from the tag parts, such as `city=ATL` and `store=233` becoming "Atlanta Store 233", marked Suggested. If nothing can be worked out, the site shows its entity ID. A name the customer gives a site is always kept.

## What is still unproven

- **Discovery split across containers.** Whether splitting the ranges among several containers meets the 1 to 2 hours for a /16 is unproven.
- **Flow types.** Today Cisco ASA, Cisco NBAR and Palo Alto flow each need a container of their own. Setup doesn't ask which flow types a customer sends, so whether one flow machine can take them all is still open.
- **Machine sizing.** The plan assumes one container does about one core's work, which is why the sample customer needs 23 small machines. If a container scales further, fewer and bigger machines would do, with an equally big failover machine.
- **Ping decides status.** Devices and firewalls drop or rate-limit pings, which is why step 5 lets the customer change the missed-ping count. How a missed ping is counted is still open.
- **Out of scope.** SNMPv1, Podman or a Linux service, Kubernetes, and buffering at the edge. Docker only.

Reply with anything that doesn't match what you see at customers, naming the customer type if you can.
