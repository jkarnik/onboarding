# Onboarding the Network Agent: today and with self-serve setup

Onboarding the Network Agent at a large customer takes weeks to months of hand-written files and hand-run containers. This page walks through that onboarding stage by stage, then through the same onboarding with the new self-serve setup, which exists as a clickable prototype with simulated data.

## Part 1: Onboarding today

The commands and files below follow New Relic's docs. Site names and addresses are examples.

### P1. Writing the files before discovery

Before starting any container, the customer pulls the image and copies the starter `snmp-base.yaml` out of it with `docker create` and `docker cp`. Each SNMP container needs its own copy, and discovery reads its targets and credentials from the same file the container polls from. In each file, the customer writes the ranges to scan, the IPs to skip and the credentials to try:

```yaml
# /etc/ktranslate/site07/snmp-base.yaml
discovery:
  cidrs:
    - 10.7.0.0/22            # core and access switches
  ignore_list:
    - 10.7.0.1
  default_v3:
    user_name: nr-monitor
    authentication_protocol: SHA
    authentication_passphrase: <secret>
    privacy_protocol: AES
    privacy_passphrase: <secret>
  threads: 4
  add_devices: true
  replace_devices: true
global:
  poll_time_sec: 300
  user_tags:
    site: site07
    region: east
```

The secrets sit in the file in plain text, which is a security risk: anyone who can read the file on the server can read them.

Large ranges are split across containers by hand. Discovery checks 4 IPs at a time with a 3-second timeout, so a /16 takes about 13.65 hours, and the docs advise splitting it. A data center's /16 becomes four files:

```text
dc-east-snmp-1   10.100.0.0/18
dc-east-snmp-2   10.100.64.0/18
dc-east-snmp-3   10.100.128.0/18
dc-east-snmp-4   10.100.192.0/18
```

Splitting is simple only when the ranges divide cleanly. When they don't, for example when a site's subnets also fall inside a data center's /16, the files overlap. Each container polls every device its file covers, so a device in two files is monitored twice and one in three files three times, and its data is ingested two or three times over.

### P2. Starting containers

The Network Agent runs one job per container: SNMP polling with traps, flow, or syslog. A flow container listens on one port, so each extra flow port needs its own container, as does Cisco ASA, Cisco NBAR or Palo Alto flow. Every container needs a unique service name, and each SNMP container mounts its own file (P1).

A site that sends flow and syslog as well needs three containers (`...` repeats the first command's flags):

```shell
# SNMP polling and traps, with discovery at start and every 3 hours
docker run -d --name ktranslate-site07-snmp --restart unless-stopped --pull=always \
  -p 162:1620/udp \
  -v /etc/ktranslate/site07/snmp-base.yaml:/snmp-base.yaml \
  -e NEW_RELIC_API_KEY=$NR_LICENSE_KEY \
  kentik/ktranslate:v2 \
  -snmp /snmp-base.yaml -nr_account_id=$NR_ACCOUNT_ID -metrics=jchf -tee_logs=true \
  -service_name=site07-snmp \
  -snmp_discovery_on_start=true -snmp_discovery_min=180 \
  nr1.snmp

# Flow: host networking, its own file, a different job
docker run -d --name ktranslate-site07-flow ... --net=host \
  -v /etc/ktranslate/site07/flow.yaml:/snmp-base.yaml ... \
  -service_name=site07-flow -flow_only=true nr1.flow

# Syslog: another file, a port mapping, a different job
docker run -d --name ktranslate-site07-syslog ... -p 514:5143/udp \
  -v /etc/ktranslate/site07/syslog.yaml:/snmp-base.yaml ... \
  -dns=local -service_name=site07-syslog nr1.syslog
```

The commands also change with the account and network: `-nr_region=EU` or `GOV` outside the US region, `-e HTTPS_PROXY=…` behind a proxy, and three AWS variables when SNMPv3 secrets come from AWS Secrets Manager (P7). At three containers per site, a customer with 32 sites runs 96 containers, each started and kept up by hand.

### P3. Running discovery

Discovery runs on the polling container's schedule (P2's two flags) or as a one-off container started with `-snmp_discovery`, which updates the file and exits. Either way, it writes one entry per device into the file, copies the credential that worked into the entry, and adds the device's MIBs to `global.mibs_enabled`:

```yaml
devices:
  rtr-07-edge__10.7.0.2:
    device_name: rtr-07-edge
    device_ip: 10.7.0.2
    snmp_v3:                       # copied from default_v3, secrets included
      user_name: nr-monitor
      ...
    oid: .1.3.6.1.4.1.9.1.544
    description: "Cisco IOS Software, 3800 Software (C3845-ADVENTERPRISEK9-M), Version 15.1(3)T4, ..."
    mib_profile: cisco-asr.yml
    provider: kentik-router
    discovered_mibs:
      - BGP4-MIB
      - CISCO-PROCESS-MIB
      - IF-MIB
    engine_id: "80:00:01:01:0a:14:1e:28"
```

### P4. Editing the files after discovery

Discovery doesn't set a device's own tags, polling interval or which interfaces to collect, so the customer adds them to each entry by hand:

```yaml
  rtr-07-edge__10.7.0.2:
    ...
    poll_time_sec: 60                      # poll edge routers every minute
    user_tags:
      owner: network-ops
      criticality: high
    match_attributes:
      if_interface_name: "^Ten.*|^Gig.*"   # collect only these interfaces
```

A device without its own `poll_time_sec` is polled at the file's `global.poll_time_sec`, and every 60 seconds if that isn't set either.

Tagging individual interfaces, for example to alert on critical uplinks, is possible only in these files.

The Network Agent reads the file when it starts, so an edit takes effect only after a restart, and the container polls nothing until it's back. The files are YAML, which is very sensitive to spaces and indentation. A line indented one space off, or with a tab, breaks the file, and a broken file can stop monitoring for every device it lists. With a tag indented one level too shallow, the file still loads, but the tag lands outside `user_tags`, so the device never gets it.

### P5. Keeping up with new devices

New devices are found by running discovery again, and each run rewrites the whole file. For devices already in the file, it keeps their own tags, polling interval and interface filters, but drops:

- comments and formatting;
- device names changed by hand, which go back to the name discovery finds;
- custom tags whose key is also set for all devices;
- edits made while discovery runs, which can take hours, because it writes back the device list it read when it started.

New devices arrive with no custom tags. Teams that hand-edit their files therefore back up the file before each run, rerun discovery, merge the backup into the new file by hand, add tags to the new devices and restart the container. Scheduled discovery (P2's flags) rewrites the file on a timer, so for these reasons most customers don't enable it, as the docs recommend where tagging is common.

Adding one device without discovery means writing its entry from scratch, with its sysObjectID, profile and MIBs, and adding those MIBs to `global.mibs_enabled`, or they aren't polled.

### P6. Profiles and custom metrics

A device whose sysObjectID matches no profile shows up as "Kentik Default". Writing a profile for it, or adding metrics to an existing one, starts with an SNMP walk of the device. From the walk, the customer works out which MIBs the device supports, picks the OIDs to collect as metrics or tags, and writes them into a profile:

```yaml
extends:                  # reuse shared profiles, then add what the walk turned up
  - system-mib.yml
  - ups-mib.yml
provider: kentik-ups
sysobjectid:
  - 1.3.6.1.4.1.318.1.3.*
metrics:
  - MIB: PowerNet-MIB_UPS
    symbol:
      OID: 1.3.6.1.4.1.318.1.1.1.2.2.3.0
      name: upsAdvBatteryRunTimeRemaining
```

Then the profile has to reach the containers, in one of two ways:

- **Contribute it.** Fork kentik/snmp-profiles, the public profile library, open a pull request and wait for the merge. Public profiles ship inside the image, so the device is covered only after an upgrade to an image that includes it (P10). New Relic doesn't support the repository's contents directly.
- **Keep it private.** Clone the repository, add the profile, and mount the folder into the container (`-v /etc/ktranslate/profiles:/etc/ktranslate/profiles`). If several containers poll devices of that model, the file has to be copied to each of their servers and mounted into each container, which then restarts. A profile kept inside a container instead is lost when the container is removed, which every upgrade requires.

### P7. Credentials

Discovery tries the community strings in `default_communities` on each device in order and keeps the first that works. Where one list covers several teams, a device can be tried with other teams' credentials before its own, and the failed logins set off security alerts.

The credential that works is copied into the device's entry (P3), so P1's plain-text secrets end up in every entry. Community strings can't come from a secret manager. SNMPv3 credentials can reference AWS Secrets Manager, Azure Key Vault or GCP Secret Manager (`default_v3: aws.sm.<name>`), but each container then needs that cloud's access keys in its environment. When a team changes a community string, polling its devices fails until the customer updates every entry that holds it and restarts those containers.

### P8. One device, several entities

Syslog messages and flow records aren't tied to the device that sent them. The flow and syslog containers keep their own device lists, so a device that sends syslog is listed again in the syslog container's file, and one that sends flow in the flow container's file, under exactly its SNMP name and with its tags repeated:

```yaml
# /etc/ktranslate/site07/syslog.yaml
devices:
  rtr-07-edge:
    device_name: rtr-07-edge     # must match the SNMP file exactly
    device_ip: 10.7.0.2
    ping_only: true
    user_tags:
      owner: network-ops
```

The entry gives the data the device's name and tags. Without it, the data is named from a DNS lookup of the sender's address. Ping entities are separate from SNMP ones too: ping-only monitoring, which uses the provider `kentik-ping`, creates an entity apart from the device's SNMP entity. Traps arrive as `KSnmpTrap` events that aren't tied to the device's entity either.

### P9. Failure and high availability

Everything the onboarding produced lives on the customer's servers: the files, the profiles folder and the credentials inside them. New Relic keeps no copy, so a lost server is rebuilt from whatever was backed up. Devices send flow, syslog and traps to a server's address, so they also have to be re-pointed, or the address moved to another server.

The Network Agent has no failover of its own, and the docs don't cover running it highly available. Customers who need it build it themselves, for example with standby containers in a second data center that someone starts by hand when the first fails.

### P10. Running it day to day

An upgrade means pulling the new image, then removing every container and starting it again with its original settings. Health comes from logs (`collector.name:"ktranslate"`) and NRQL queries the customer writes, and alerts on polling health are the customer's to build.

## Part 2: The same onboarding with self-serve setup

We plan to move the Network Agent's control plane, the part that decides what each container runs and with which settings, into New Relic. Customers will then configure their setup and manage all their Network Agent containers through New Relic, instead of through files and commands on each server. Everything is saved in the customer's account, and changes apply without restarts, so the file edits and restarts of P1 to P5 go away. This part follows the advanced setup, where a *machine* is a VM or server with Docker that the customer provides.

### Step 1. Install

![Step 1: the same install command for every machine](wireframes/1-install.png)

The customer names the setup, picks a data region (US, US FedRAMP, EU or JP) and, if needed, a proxy or the company's own image registry. Every machine runs the same `docker run` command, whatever it will do, which replaces P2's command per job, port and site. The agent registers with New Relic over an outbound-only connection, and the page shows the machine's checks.

### Step 2. What to monitor

![Step 2: ranges, IP exclusions, credentials and clusters](wireframes/2-what-to-monitor.png)

Ranges and single IPs to scan, ranges never to scan, and IP ranges to exclude from monitoring replace P1's discovery sections. Rules by MAC vendor or hostname pattern come in step 4, once discovery has found the devices. The control plane gives each device to one machine, so a device is polled and ingested once however the ranges overlap, and a device that another setup also monitors gets a warning (P1). SNMP credentials go in one ordered list, each device keeps the first that works, and the list is stored encrypted in the customer's New Relic account (P1, P7). Flow, syslog and traps are yes-or-no questions, and flow and syslog also take an expected volume, used for sizing. A site, region or team that needs its own settings becomes a cluster, added in step 2.1.

### Step 2.1. Add cluster

![Step 2.1: a cluster with its own ranges, exclusions, credentials, and flow and syslog machines](wireframes/2-1-add-cluster.png)

A cluster has its own name, IP ranges, ranges never to scan and IP ranges to exclude, so each site or team keeps its own ignore list (P1). Its SNMP credentials are its own and are never tried on devices outside it (P7). It can also have its own flow and syslog machines, so a site's or region's flow and syslog stay on machines of its own (P2).

### Step 3. Discover

![Step 3: discovery progress, devices by model, and models with no profile](wireframes/3-discover-by-model.png)

Discovery runs on the step 2 ranges and splits them among several containers to finish faster, aiming for 1 to 2 hours per /16 against today's 13.65 (see Part 3). Its results go into the setup in New Relic for step 4 to review, so no file is rewritten (P3, P5). Devices are listed by model: a collapsed row shows how many devices the model has, and an expanded one shows their IPs. A model with no profile is marked in the list, and a profile is drafted for it automatically (step 3.1). A range the first machine can't reach is flagged as a separate network, and a machine installed inside it joins the same setup.

### Step 3.1. Drafted profile

![Step 3.1: a profile drafted automatically, and its pull request to the public profile library](wireframes/3-1-drafted-profile.png)

For a model with no profile, the agent walks one of its devices, drafts a profile from the walk and uses it at once, so the model's devices are polled from the start. It also raises the pull request to the public profile library itself, which replaces P6's fork and hand-written pull request. When the pull request merges, an unchanged draft becomes Standard, and a draft the customer has edited stays Local (P6).

### Step 4. Exclude devices

![Step 4: exclusion rules, and what discovery found with each device's credential by position](wireframes/4-exclude-devices.png)

Here the customer adds exclusion rules by MAC vendor or hostname pattern, such as Zebra printers or hostnames starting `cam-`, and sees how many devices each one excludes. Later discoveries apply them too. A table of what discovery found handles what the rules miss, one device at a time. It shows which credential each device answered to by its place in the list, never the secret, and flags devices another setup also monitors. Devices that answer ping but not SNMP stay unmonitored until the customer chooses "Monitor with ping only", and a device moved to ping only, or back, keeps its entity and its history (P8).

### Step 5. Review and customize

![Step 5: polling defaults, profiles and the profile builder](wireframes/5-review-customize.png)

Polling defaults: ping and SNMP every minute, and a device shows offline after 3 missed pings in a row, a count the customer can change. Polling can be overridden per profile (P4). Profiles are Standard, from the public profile library, or Local, the customer's custom profiles. In the profile builder, the customer walks one of a profile's devices and picks metrics to add, which creates a custom profile that extends the standard one. Custom profiles are kept in the customer's New Relic account, so every machine gets them without copying, and replacing a container loses nothing (P6).

### Step 6. Go live

![Step 6: the plan by role, one command, and where to send data](wireframes/6-go-live.png)

The plan lists the machines to provision by role (SNMP polling, flow, syslog and one failover), each 1 vCPU and 1 GB, sized from New Relic's published figures. Machines join on the same screen, and "Start monitoring what fits now" begins with whatever has connected. Each flow and syslog machine shows its address as it connects, for devices to send to, and the page lists the machine addresses that devices must allow in their SNMP access lists. Each cluster gets its own row, with its own machines, and its own command, which names the clusters that machine polls (P2).

### After go live

![The Overview: machines, failover and what needs attention](wireframes/7-overview.png)

- **Overview and upgrades.** The Overview lists every machine with its role, status, CPU and memory, shows poll success rates and timeouts, and labels each problem as a device or network issue or an agent or machine issue. Upgrades roll out from it one machine at a time, with the failover machine standing in (P10).
- **New devices.** Discovery runs every 24 hours and whenever the customer starts it. New devices raise an alert and are added with one click, with exclusions and tagging rules applied (P5).
- **Failure.** If a machine stops responding, the failover machine takes over its container, its config and any address it held, so no device is re-pointed, and the Overview raises an alert. Until the takeover, the failed machine's devices show as unknown rather than offline. The config, credentials included, comes from the setup saved in New Relic, and a replacement machine joins and becomes the new failover machine (P9).
- **Credentials that stop working.** When a team changes a community string, the Overview raises an alert, and the agent tries the device's other allowed credentials in order and carries on with one that works (P7).
- **One entity per device.** Flow, syslog and trap senders are matched to discovered devices, so all of a device's data, every trap included, lands on its entity. Ping decides whether a device is online or offline (P8).

### Tags in Network management

![Network management: tagging rules for every source](wireframes/8-tagging-rules.png)

Tagging rules, shared with Juniper Mist and Cisco Meraki, turn hostname parts into tags, such as `TX-DAL-STR405-SW1` becoming state `TX`, city `DAL`, site `STR405` and type `Switch`. Custom tags go on picked devices, an IP range, a whole source or metrics, and every rule applies to devices found later (P4, P5).

## Part 3: What is still unproven or open

- **Discovery split across containers.** To finish faster, discovery splits the ranges among several containers. Whether that meets step 3's target of 1 to 2 hours per /16 is unproven.
- **Machine sizing.** The plan assumes one container does about one core's work, which sets step 6's machine size. If a container scales further, fewer and bigger machines would do, with an equally big failover machine.
- **Flow types.** Today Cisco ASA, Cisco NBAR and Palo Alto flow each need a container of their own (P2). Self-serve setup doesn't ask which flow types a customer sends, so whether one flow machine can take them all is still open.
- **Ping decides status.** A ping counts as missed when no reply arrives within its one-minute interval. Devices and firewalls that drop or rate-limit pings could still show as offline, which is why step 5 lets the customer change the missed-ping count.
- **Interface tags.** Tagging individual interfaces (P4) isn't in the design yet.