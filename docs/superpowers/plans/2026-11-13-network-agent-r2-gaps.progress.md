# Network Agent revision 2 additions — progress

**Scratch folder:** `~/.superpowers/scratch/onboarding/network-agent-r2-gaps/` (give it to every
subagent; worktrees go in its `worktrees/`). The project's last task stops anything using it and
deletes it, and also deletes the brainstorm folder
`~/.superpowers/scratch/onboarding/credentials-by-range/` once its mockup server is stopped.

**Spec:** `docs/superpowers/specs/2026-11-10-network-agent-r2-gaps-design.md` (the user asked for
the plan on 2026-11-13, after a point-by-point check of the doc against their messages).
**Builds on:** revision 2 (`2026-11-04-network-agent-r2.progress.md`). Its phases 06b, 08a, 08b T2,
08c and 09 are merged first; its phase 11 and end steps run after these additions.
**Index plan:** `2026-11-13-network-agent-r2-gaps-00-index.md`.

## Status

Plan written: 66 tasks in 11 phases (01: 10, 02: 6, 03: 6, 04: 5, 05: 6, 06: 8, 07: 9, 08: 4, 09: 4,
10: 4, 11: 4). Execution has not started: the user said to write the plan and not execute yet
(2026-11-13), and the offline count was added on 2026-11-16 (01 T10, 05 T5 and T6). When they say go: finish revision 2's remaining lanes first (its progress file), then
these phases in the index's order and lanes, then revision 2's phase 11 and end steps, then this
project's 11 T4 cleanup.

## Planning steps

- [x] Read the code and revision 2's unbuilt plans for the interfaces the additions touch
- [x] Index plan (7e6e41b)
- [x] Phase plans, one file each (listed in the index): 01–11
- [x] Self-review against the spec (coverage, placeholders, names, review focus); fixes applied

## Log

**2026-11-13** — progress file created; scratch folder made.

**2026-11-13** — index and phase plans 01–11 written and committed; self-review fixes applied
(missing notes for each device's credential, the company registry, Ping always on and images
waiting; the `cluster` tag; cluster machines in the rolling upgrade). Execution waits for the user.

**2026-11-16** — the user added the offline count (missed pings in a row before a device shows
offline, 3 by default, the customer's to change), ping once a minute, and kept step 5's SNMP
interval. Spec §9, §10–§14 and `ping-offline.html` updated; plans: index (constraint, state, review
focus 1, phases), 01 T10, 05 T5–T6, 07 T2 and T9, 08 T3–T4, 10 T2–T3, 11 T3. Still not executing.

**2026-12-09** — six of the user's changes from `docs/todo.md` (items 1, 2 and 12 to 15) went into
the designs: see the "Updated 2026-12-09" notes at the top of both specs. The 2026-11-30 removal of
the single flow and syslog address is in the design but not yet in the prototype. Neither has a
plan yet. The kickoff prompt (`2026-11-13-network-agent-r2-gaps-prompt.md`) now has them planned
first, as phases 12 onward, amending any unbuilt plan they touch, then the order above.

**2026-12-09, session 2 (user: go — run everything to the end, parallelize).** Kickoff:
`2026-11-13-network-agent-r2-gaps-prompt.md`. Tools for every subagent (standing instructions):
`~/.superpowers/scratch/onboarding/network-agent-r2-gaps/tools/` (`implementer.md`,
`task-reviewer.md`, `re-reviewer.md`, `phase-reviewer.md`, `planner.md`, `browser.md`, `drive.mjs`).
Test runs use `--minWorkers=1 --maxWorkers=2` (vitest 2.1.9 refuses `--maxWorkers=2` alone).
- Index amended for phases 12–16 (order, lanes, constraints, review focus 6–10, cross-phase
  decisions of 2026-12-09, the click path's new part). Rulings, all mine:
  - Ruling: 12 (an address per flow and syslog machine) runs in 08a's lane before 08a T7, and 15
    (devices more than one setup monitors) in 09's lane before 09 T12 — why: those lanes are
    finishing the very screens the changes touch, so nothing is built twice — cost if wrong: two
    lanes run a little longer before their merges.
  - Ruling: 13 (rules in step 4) and 14 (step 3 by model, drafted profiles) run in worktrees of
    their own beside revision 2's lanes and land, 13 then 14, after 09 and before 01 — why: they
    change built code no unbuilt plan rebuilds, and 01–05 build on them — cost if wrong: merge
    conflicts in StepExclude/StepMonitor when they land.
  - Ruling: 16 (secret managers) is a phase of its own after 10, adding its own state — why: it
    extends 03's editor, 02's and 06's commands, 07's alerts and 10's rule without rebuilding any
    of them, and runs alone — cost if wrong: a field 01 could have added.
  - Ruling: the clusters' 2026-12-09 changes (own flow, syslog, Never scan, IP exclusions, own
    screen, own trap address) amend plans 01, 03–07, 09–11 instead of a new phase — why: none of
    those phases has run — cost if wrong: none.
  - Ruling: addresses are per slot, `10.20.<r>.<h>` for the setup's and `10.<30+r>.<seq>.<h>` for a
    cluster's (h: traps 23, flow 31+i, syslog 41+i) — why: keeps revision 2's sample addresses and
    survives a cluster's removal — cost if wrong: address text in tests.
  - Ruling: todo item 10 (no version history) isn't in the designs yet, so the history stays — why:
    the kickoff scopes the run to the designs' notes of 2026-11-30 and 2026-12-09.
- Planners dispatched (opus): plan12, plan13, plan14, plan15, plan16 (new plans 12–16) and
  amendA1 (01, 03, 04, 05), amendA2 (06, 07, 09), amendA3 (02, 08, 10, 11).
- amendA3 done (02 T6 control-plane note; 08 T3–T4 cluster fields; 10 T1 ordered switch-back list, T2b hides the drafted screen's Edit in simple; 11 T1–T3 Data center's Never scan `10.10.8.61-10.10.8.110` and IP exclusion `10.10.19.0/27`, flow 4,000, syslog 800). Ruling: the advanced sample monitors 9,788 devices (10,164 found, 376 excluded; 26 machines, 25 once Stores north and south share) while simple keeps 9,870 — why: Data center's own lists exclude real devices, which shows what they do; the spec's "still 9,870" predates them — cost if wrong: the advanced counts in 11's tests. Requests passed: 04 (Also excluded counts a cluster's IP exclusions), 06 (summary's machines grouped by cluster with address spans), 09 (no second version for a moved flow or syslog), 14 (Edit in profile builder stays one button → p14 T9), 16 (secret manager in step 1's notes and simpleSetup.test.tsx; one wording for the switch-back item).
- plan14 done (11 tasks, 8db1254) → executing in p14 (T1–T4 at once). plan15 done (8 tasks + 09 T12 amended, 1dc9ccd) → executing in the 09 lane (T1, T2, T5 at once).
- plan13 done (13 tasks, 37ac77c) → executing in p13 (T1 ∥ T2). plan16 done (13 tasks, 561 lines). Rulings on 16: every secret in the mock holds the user `nr-poller` whatever its name or cloud; a Demo control "Run the command again on the listed machines" clears the re-run list (a replacement machine leaves it; a listed machine still reads the secret in the mock); the firewall rule adds the clouds' sign-in addresses (`login.microsoftonline.com`, `oauth2.googleapis.com`); GCP's key at the absolute `/gcp_snmp_sa_key.json`; step 4's Answered to reads `SNMPv3 secret <name>`; commands follow step 2 as it stands; the Lab's fill is marked too in advanced — cost if wrong: wording and one Demo control.
- amendA2 done (06: 2b, 4b, 5b added, 715 lines; 07: 3b, 3c, 3d, 5b added; 09: 1b, 1c added). Rulings accepted: a cluster's machine can't come back as the failover machine, so a stand-in ends when the cluster has a machine again; a Demo control "Put a cluster in another network" and `FleetState.otherNetwork` trigger "the failover machine can't take this address"; during a flow move the setup's machines keep the share the cluster's machines haven't taken; a cluster's spare machine holds no role; the allow list covers all of a cluster's machines; machine IPs `10.21.<r>.<n>` — cost if wrong: one Demo control and some wording.
- plan12 done (8 tasks, 21b6a48; 08a T7–T9 and T12 amended) → executing in the 08a lane (T1 ∥ T5 ∥ T6).
- amendA1 done (01: T8b snapshot clusters, T8c clustersInForce + volumeLeft; 03: T2b cluster draft and Save, T3b ClusterScreen.tsx, T5b other setups' check covers clusters; 04: T1b a cluster's Never scan, T3b a cluster's IP exclusions, T4b ping-only devices count as shared; 05: T3b the setup's flow and syslog machines take what clusters don't keep). Rulings: clusters (and, by my ruling, credentials through a new `credentialsInForce`) are read as last saved once the first discovery is done, so an edit moves nothing before Save; `volumeLeft` lives in sizing.ts (import cycle); step 2's Yes/No are aria-pressed buttons in 03's tests; `snapshotDevices` may take the state — cost if wrong: one helper's home.
- **All plans written** (12–16 new; 01–11, 08a T7–T12 and 09 T12 amended). Every plan is committed on network-agent-deployment.

### Lanes (2026-12-09, evening) — each lane's ledger holds its task lines, rulings and carries
| Lane | Worktree (branch) | Ledger | State |
|---|---|---|---|
| 12 addresses (in 08a's lane) | merged into r2 `nm` (f79b473) | main `.superpowers/sdd/2026-11-13-…-12-addresses/` | **done**; its minors merged into nm (ac0e4b8) |
| 08a | r2 `nm` (network-agent-r2-fleet) | main `.superpowers/sdd/2026-11-04-…-08a-running-fleet/` | **landed** (6b8a0ac) |
| 13 rules in step 4 | gaps `p13` (removed; branch merged) | main `.superpowers/sdd/2026-11-13-…-13-rules-in-step-4/` (copied from p13) | **landed** (f0df207; phase end clean, landing merge reviewed; suite 185 / 4,380) |
| 14 step 3 by model | gaps `p14` (removed; branch merged) | main `.superpowers/sdd/2026-11-13-…-14-step-3-by-model/` (copied from p14) | **landed** (8e9478c; landing merge edb34ad without conflicts; suite 191 / 4,435 at the lane) |
| 15 shared devices (in 09's lane) | r2 `notes` (network-agent-r2-setups) | main `.superpowers/sdd/2026-11-13-…-15-shared-devices/` | **landed** with revision 2's 09 (a264ae8; phase end, fix wave and re-review clean) |
| 01 groundwork | gaps `a01` (network-agent-r2-gaps-01: lanes A, B, C merged, 8b89fb4) | main `.superpowers/sdd/2026-11-13-…-01-groundwork/` | **landed** (landing merge 8451210, 3f31caf; suite 199 / 4,574 at the lane) |
| 08c | r2 `disc` | main `…-r2-08c-…/` | **landed** (513ab73) |
| 02 step 1 | gaps `a02` (removed; branch merged) | main `.superpowers/sdd/2026-11-13-…-02-step-1/` | **landed** (3d0adc1; landing merge 2eb379f, suite 203 / 4,670 at the lane) |
| 05 ping sizing | gaps `a05` (removed; branch merged) | main `.superpowers/sdd/2026-11-13-…-05-ping-sizing/` | **landed** (3767b58; landing merges 140de6b, 1aee4e6, suite 208 / 4,829 at the lane) |
| 03 step 2 | gaps `a03` (removed; branch merged) | main `.superpowers/sdd/2026-11-13-…-03-step-2/` | **landed** (landing merges 89015f9, 844c5c4 and their commits; suite 208 / 4,768 at the lane) |
| 04 step 4 | — | main `.superpowers/sdd/2026-11-13-…-04-discovery-step-4/` | landed (2861832); phase end clean after one fix wave (deffa11..225832b); landing merge with 08's carries (69add9f..b52a279, 5,117 tests) |
| 06 step 6 with clusters | — | main `.superpowers/sdd/2026-11-13-…-06-step-6-clusters/` | landed (5c2c8eb) after its phase end and one fix round (01b849e); worktree and branch removed |
| 07 Overview status and alerts | — (a07 removed; branch merged) | main `.superpowers/sdd/2026-11-13-…-07-overview/` | **landed** (335f3c9; phase end after one fix wave, c15c53c..7f75294, re-review clean) |
| 09 editing after go live | — (a09 removed; branch merged) | main `.superpowers/sdd/2026-11-13-…-09-editing-live/` | **landed** (10f9a50; phase end after one fix wave in two pieces, ced2082..53f9bc9, both re-reviews clean; suite 226 / 5,700 at the lane) |
| 16 secret managers | — (a16 removed; branch merged) | main `.superpowers/sdd/2026-11-13-…-16-secret-managers/` | **landed** (b4976f5) after its phase end, the seam walk across 09, 10 and 16, and one seam fix round (8635f27..30ce1c5); deployment's full suite 5,973 passed, 3 load timeouts in ExcludeTable.test.tsx that pass alone |
| 10 simple and advanced | — (a10 removed; branch merged) | main `.superpowers/sdd/2026-11-13-…-10-simple-advanced/` | **landed** (3cf7000) |
| 11 sample and wrap-up | — (a11 removed; branch merged) | main `.superpowers/sdd/2026-11-13-…-11-sample-wrap-up/` | **landed** (6cdda37; T1–T3; no phase-end review, by the 2026-12-15 ruling) |
| 08 registry, summary, history | — | main `.superpowers/sdd/2026-11-13-…-08-registry-summary-history/` | landed (9829212); phase end clean after one fix wave (c5818e1..6f33ebf, 4,961 tests) |
| 08b T2 | r2 `n08b-t2` (network-agent-r2-08b-t2, from 08a's e80d8dc) | main `.superpowers/sdd/2026-11-04-…-08b-discovery-live/` | **landed** (7b3f2f4) |
| 06b | — | — | merged (62ba21a) |
Tools: `~/.superpowers/scratch/onboarding/network-agent-r2-gaps/tools/` (`merge-side.sh` merges a reviewed side branch into its lane).

**2026-12-09 ~22:20 — more parallel work (user: "Can nothing else be parallelized?").** Rulings:
- Ruling: later phases start before earlier ones merge, on branches that merge the earlier work in when it lands — 01 now, in three lanes by state slice (worktrees `a01-A` T1, T2, T3, T7; `a01-B` T4, T8, T8b, T8c, T9; `a01-C` T5, T6, T10; ledger main `.superpowers/sdd/2026-11-13-network-agent-r2-gaps-01-groundwork/`); 02 and 05 follow 01's lanes A and C early; 08a T7 ∥ T9 beside 12 T4; 08b T2 and 15 T8 start once 08a T8 lays out the Overview — why: the remaining chain was ~39 hours; this takes ~8–10 off — cost if wrong: larger merge tasks (additive state, resolved by keeping both).
- 14: all 11 tasks done; phase review running (opus). 12: T1–T3, T5–T7 done, T4 in review, T8 next.
- 2026-12-10 ~01:00: the machine's load reached 93 (13 test processes at once; a suite took 35 minutes). Ruling: one full suite per task or fix round, in the foreground, never two at once (implementer.md), and about six agents at a time — cost if wrong: none. ~01:30: HTTP 418 (VPN off) stopped four agents; all resumed by name once the API answered.
- 2026-12-10 ~20:05 — 05 landed (3767b58). 08 started beside 04 (its two chains share no file, so they run at once); 06 waits for 04's Task 4b.
- 2026-12-11 ~04:25 — 08 landed (9829212) after its phase end and one fix wave; the 04/08 cross-carries go to 04's landing merge. 04 in its phase-end fix wave; 06 T1, T4 and T7 done, T2 in fix round 1, T2b running.
- 2026-12-11 ~06:45 — 04 landed (2861832) after its phase end, its landing merge with 08 in and the 04/08 carries. 06 T1–T4b, T5b and T7 done; T5 running; 06 merges deployment (04 and 08 in) before it lands.
- 2026-12-11 ~08:05 — 06 T6 done (2e62d59, review running) and its deployment merge's cycle fix merged into the lane (089fb93); T8 running beside T6's review. 07 started early in a07 from 06's lane (37db40a) after its pre-flight (rulings Q1–Q24); T1 running. Early pre-flights of 09 and 16 running, to find tasks that can start before 07 and 10 land.
- 2026-12-11 ~10:00 — 06 done (T8 847951b), phase-end review running. 07 T1–T3 done; T4 and T3b running in two lanes. The early pre-flights of 09 and 16 found work that needn't wait: 09's T1 (split in three), T6 and T5 (two new tasks for the 09 carries), and 16's T1–T8 start now from 06's lane with 07 T1 merged in.
- 2026-12-11 ~16:40 — 06 landed (5c2c8eb). 16 T2 and T3 done, T4 running. 09 T6 done; T1-ii and T5 in review, T1-iii running. 07 3c done; 3b and 5-i need fix rounds in roles.ts (a stand-in's alert text; a machine named for one of two sharing clusters must take its slot, ruling Q25), queued behind 3d and 5-ii and a merge of 07's two lanes. 10's pre-flight started early.
- 2026-12-11 ~23:20 — 07 landed (335f3c9) after its phase end and one fix wave (the stand-in's banner after a double failure, the header's device total counting monitored ping responders, a device whose credential answers none reading offline). 09's T3 (with one fix round) and T4 done; 10 took 09's lane early for 3-iii; 16's phase end runs before 10 lands; 11's pre-flight runs early. An HTTP 418 (VPN) stop at ~22:50 paused four agents, resumed by name.
- 2026-12-12 ~04:50 — 09 landed (10f9a50) after its phase end and a fix wave in two pieces at once (I1 the moved-back kinds from what a cluster's machines held, I2 no false capacity alert while a cluster added live carries its devices, M1 answers told apart by list and match, M2–M4 the problems' commands and wording). 10's phase end is clean; it took 09's lane early and lands after its suite. 16 took 10's lane early (12 files resolved); its merge fix round runs. Revision 2's phase 11: pre-flight done (F1–F17), its four early Task 7 pieces done in r11 (`~/.superpowers/scratch/onboarding/network-agent-r2/worktrees/r11`); they land after 16, before 11's lane is made.
- 2026-12-13 ~16:30 — 10 landed (3cf7000), then 16 (b4976f5) after a walk across the seams of 09, 10 and 16 and one fix round (the GCP secret name kept whole; Discard changes only when it would undo something; Save changes and Discover the new ranges off while a credential is unfinished, "Finish or remove the unfinished SNMP credential."; the switch-back refusal says "Keep every SNMPv3 credential in New Relic first."). Revision 2's polish lane (`r11`, 6615097, 16 and this project's 11 T1 merged in) passes its full suite (235 files, 6,140 tests). At ~14:00 the account's monthly usage limit stopped every agent; the user raised the budget and asked that the tasks in flight be finished and nothing new started. Not started: polish T1 piece iii, 2b, Task 8, C12, the polish phase end and landing; this project's 11 phase end, landing and T4; the click-through, the PR description, the rulings files, cleanup and the hand-over. Open question for the polish phase end: "A machine can't read a secret" in the plain sample stops polling for all 710 of the machine's devices (plan 16's sample), where revision 2's §10 says they carry on with their other credentials. Each ledger lists its deferred minors; the click path's four are to fix before the click-through.
- Click path notes (11 T3, Ruling P13), for the click-through: (1) after Replace machine the machine put back becomes the failover machine, so `-24` takes 10.20.0.31 only on the first failure; the path fails `-14` first, and "860 unknown, never offline" shows only while the failover machine already stands in. (2) Step 4 has no select-all for the 542 ping-only devices, so the path moves the 20 HQ PDUs and one responder (9,871 to monitor, 21 ping only, 24 machines); Task 2's tests pin 600 and 10,412. (3) Add every machine the plan needs after Connect a cluster's machine for Stores north and south ends at "25 of 26 connected" (one machine serves both). (4) Check the three secret-manager lines against the merged app. (5) "kTranslate" shows in step 1's image list and the image-pull alert, the two exceptions the constraints allow. (6) After the Demo's Reset the panel stays open and asks for a second click on Reset.

**2026-12-10 ~16:10 — two more tasks beside others.**
- Ruling: 09 T12 runs now in a side worktree beside 15 T8 — why: their files don't overlap and T12's inputs are in f3b07f4 — cost if wrong: one conflict at the side merge. 
- Ruling: 13 T5 merges network-agent-r2-setups once 09 T12 is in it and reviewed, without waiting for 09's phase end and landing; 13 merges network-agent-deployment again after 09 lands — why: 13 is on the longest path and its T6–T8 build on T12's sample fill and Demo; 09's phase end takes about 2–3 hours — cost if wrong: a second merge into 13, with conflicts where 09's phase-end fixes touch the sample fill or the Demo.

**2026-12-10 ~18:15 — lanes take each other's work before landing.** Ruling: the lanes that land in a row take what lands ahead of them now, while 13 and 09 finish their phase ends: 14 takes 13's lane, then 01 takes 14's, then 02, 03 and 05 take 01's; 04 takes 13's lane for its Tasks 3–5 — why: the landing chain (09, 13, 14, 01, 02, 03, 05, each merging network-agent-deployment with conflicts and a review) is longer than 04's remaining work, so it would hold 06 back; done early and in parallel, each landing only brings the phase-end fixes — cost if wrong: a second, small merge per lane and its review.

### Carries to phases not started yet (each phase's pre-flight reads this list)
- 08: `UpgradeState.imagesFound` reads as 2 unless the registry source is `'company'` (01 T7's review; 02 T4 had no reader for it).
- Done at 03's landing (d955e70): 02's `logic/firewall.ts` reads `trapsInForce` from `logic/traps`. (The `'traps' in` guard and the widened test helper went at 02's merge of 01.)
- 10 T1: the company registry is among what to remove before switching back to simple (02 T4's review), or a simple setup shows `REGISTRY_NEEDED`, and since 02's phase end keeps Continue off ("Enter your registry's address first."), with no section to type the address in.
- 01's merge of network-agent-deployment with 08a: done (d39ff04; `'ping'` entries behave as SNMP polling). 02, at its merge: 08a's tests that connect a machine without a region use `connectInRegion` (02's region hold). 05 T3: the ping branches in roleCapacity.ts get their own capacity, and `WORK_WORDS.ping` ("ping polling") its wording.
- 05, at its merge of network-agent-deployment: planHeader goes with 08a T11; fleetAlerts.ts ~191's stale ping comment, if it survives; deviceRows.ts:85's dead `?? defaults.ping.seconds`.
- 16: `credentialMatch` (`logic/deviceCredentials.ts`, 04 T1) matches a v3 credential by its user name; one kept in a secret manager has none, so 16 makes it match by what the secret manager holds.
- 10: step 4's Cluster column keys off `clustersInForce`, not the setup's mode (04 T4's review); simple has no clusters, so it holds; 10 checks it when simple hides clusters.
- 07: `logic/machineRows.ts` (~282) and `review/FlowTab.tsx` (~209) read `addresses(s)`, which after 06 T2b holds the setup's places only, so a cluster's flow or syslog machine shows no address in the Overview's rows until 07 reads `clusterAddresses` or `addressOfMachine` (06's pre-flight, finding 11). Also, since 06 T2b, with a cluster that keeps flow the Flow page lists only the setup's flow machines while its device count includes the cluster's; it lists the cluster's flow machines too (06 T2b's report).
- 07: since 06 T2b, `overview/FleetOverview.tsx` (~149) draws the Overview's flow and syslog diagrams from the setup's addresses only, and `logic/roleCapacity.ts` (~98) reads only the setup's figures, so a cluster's flow or syslog machines show in neither the Overview's diagrams nor its capacity alerts; 07 adds the clusters' (06 T2b's review).
- Every lane whose tests deep-equal a discovery snapshot: add 04 T1's optional `credentialMatches` at its merge.
- 07: the Overview's Machines table is 985 px wide and scrolls inside its box with notes on (581 px at 1280, 633 at 1366), against revision 2's rule that tables fit with notes on (05's landing check; it was so before). 07 adds its online and offline columns there, so it fits the table at both widths. 08 T1's look (2026-12-10): at 1280 the Load column doesn't show at all, and at 1366 it is cut at the right edge.
- 07: a flow or syslog takeover shows no gap (revision 2 §7's "A short gap shows, then data continues" shows only for SNMP, as a dash in Polls); 07's status during failover should show it (08a's phase review, Minor 5).
- 08 T4: `logic/history.ts`'s `kindsRemoved` reads the discovery snapshot's own device list; since 04 T1 a removal acts at once through `scopeInForce`, so the history should count from what's in force (04 T1's fix round).
- 03 or 04, whichever lands second: 03 T5 (`monitorTargets`, logic/monitor.ts) and 04 T1b (the scope, logic/discovery.ts) each clip a cluster's Never scan to its own ranges; one helper serves both after the merge.
- 08 T3: since 04 T3b a cluster's IP exclusions take its devices out; `logic/setupSummary.ts`'s `ipExclusionsLine` names neither the cluster's lines nor their devices, and `decisionCounts` doesn't count Include on such a device as an exception (04 T3b's report).
- 08 T3: `logic/setupSummary.test.ts` reads What to monitor by line position; 08 adds a line there, so read it by text (13's phase review). Done in 08 (its phase review).
- 08 T4: `logic/history.ts` (~159-160) counts ranges and IPs by hand; switch it to 14's `countTargetLines` (`logic/targets.ts`), as 14 did for the setup summary (14's merge review). Done in 08 (its phase review).
- 08 T4: a cluster's IP exclusions (04 T3b) have no excluding rule (`logic/history.ts` ~194 asks `excludingRule`), so the history names no version for them; 08 T4 decides whether it should. Done in 08 (its phase review).
- 08 T4: `logic/history.ts` (~431) reads only the setup's Never scan; a cluster's own Never scan (04 T1b) should count too.
- 09: after go live, step 2's traps answer takes effect at once (the version, the firewall rules and the summary change, and Discard doesn't undo it), while spec §6 edits traps like flow and syslog, which wait for Save changes; 03's `trapsInForce` reads the unsaved answer, and 09 makes it read the saved one (08's phase review, I1).
- 09: the history's credentials version (`credentialsDiffer`, logic/history.ts ~663-675) is lost when one save switches a cluster's credentials and edits a list in place, removes a cluster with its own credentials and rotates the setup's community, or adds a cluster with its own list along with the rotation; compare the setup's credentials apart from the clusters' (04's landing merge review). Also check that `devicesInForce` (logic/discovery.ts ~650) leaving out what a running added-range scan holds back is right for `kindsRemoved`.
- 04 or 08, whichever lands second: `pingOnlyBetween` (logic/history.ts ~358-371) logs 04's "Don't monitor" on a ping-only device as "Moved 1 device back to SNMP"; name 04's "Monitor with ping only" and "Don't monitor" as they are (08's phase review, I2).
- 04 or 08, whichever lands second: a save that changes only a cluster has no history line (08 T4's concern 1), and the cluster-only `liveSaveLine` string and the guard at logic/history.ts ~834 need a re-check against 04's fingerprint change 2e387c6 (08's phase review, M4).
- 07 T3b: since 06 T2 a failed cluster machine that `takeOver` (logic/failover.ts) puts in the failover list leaves it at the next settle and waits with no role; when its replacement joins, the takeover record is dropped, so the failover machine's place reads as the setup's until 07 T3b hands it back (06 T2's report) Meanwhile the setup's failover reads held 0 / missing 1 while Add every machine queues none; 07 decides what the cards say then (06 T2's review).
- 02, at its merge of network-agent-deployment: confirm 08a T13 removed the extra flow listener (UDP 9996, `extraFlowListener`); then step 1's firewall rules need no inbound 9996 line. Since 02's phase end the image has its own last line in every command (tests elsewhere that pin the command follow).
- 04 T4 (or whichever of 03 or 04 lands second): 03's `trapsAvailable` (logic/traps.ts) counts devices polled over SNMP without the ones moved to ping only one by one (`review.pingOnly`), so the traps question goes off when every device left is ping only.
- 14, at its merge of network-agent-deployment (08c in): `logic/setupSummary.ts`'s range and IP count (~79-87) switches to 14's `countTargetLines` (logic/targets.ts).
- 06 T1: when clusters keep all of a kind, `provisionRows` (logic/sizing.ts) still lists the setup's own Flow (or Syslog) row as "0 records a second" with 0 machines (05 T3b's review); no routing, cards or share lines draw for it (`addressHolders` gives null). Task 1's rows per cluster and "one for the rest" decide whether that row shows; check against the spec.
- 01, at its second merge of network-agent-deployment (09 in): 09 Task 12's `fillLabSample` (logic/monitor.ts) builds a MonitorState without 01's `clusters`, `nextClusterSeq` and `traps`, and the Lab's role counts lack the Ping only role; take 04's fixes (30a2ba2, 133bbec: the same code), so 04's later merge agrees.
- 04, at its landing merge (01's half done, 3f31caf): `data/normalizeDiscovery.ts` ~70's comment drops "listener" ("extra flow listener answer"), as a5a575b did on network-agent-deployment (01's merge review; both lanes' resolutions kept the old word).
- 04, at its merge of 13: its new tests that call `fillSampleMonitor` only to build the sample switch to 13 T6's `filledSample`.
- Any later phase that adds sample devices or ranges at a store address (06, 09, 11's clusters and fill): 04 T2's ping-only responders take every store's free address (250 of 250); cap a site in `quotas` (logic/pingResponders.ts) first, or pick addresses at the HQ or a data center.
- 11: its fill turns traps on for Production's sample only; the Lab (`fillLabSample`, logic/monitor.ts) keeps traps off, and its comment says so (ruled at 04's merge review: the Lab is the small sample).
- 14, at its merge of network-agent-deployment (13 in): its tests that build the presenter's sample with `fillSampleMonitor` switch to `filledSample` (logic/testStates.ts), with 13 T6's script (`~/.superpowers/scratch/onboarding/network-agent-r2-gaps/p13-t6/switch.mjs`); the fill now sets only step 2's IP exclusion (13's request to 14).

**2026-12-15 — delivered (user: do the polish phase's tasks only if they're more than minor UI fixes; short of credits, deliver the project).**
- Ruling: the polish phase's remaining items (T1 piece iii, Task 2b, Task 8, C12 and the click-through's layout checks) are minor UI or presenter-note fixes, none a workflow change, so they go to `docs/ui-todos.md` instead of being built; the two phase-11 lanes land without their phase-end reviews, and the browser click-through is left to the user's review — why: the user is short of credits and asked to deliver rather than spend them on minor UI fixes; every task had its review and the full suite passes — cost if wrong: a cross-task slip found in the user's review instead of here.
- Landed: the additions' 11 (6cdda37; one import conflict in logic/monitor.test.ts, settled as r11 settled it at 9b19418), then revision 2's phase 11 (6e90284, clean). network-agent-deployment: 236 files / 6,162 tests, tsc and build clean. PR description draft updated (`.superpowers/sdd/pr-description.md`); the click path's four deferred text slips fixed in the additions' index (Save changes after an unfinished credential, the refusal's two sentences, the scan's moving figures, the small clusters' order).
- Cleanup done: worktrees a11 and r11 removed; 33 merged branches deleted (round 1's six side branches and every `network-agent-r2-*`); `.superpowers/sdd/2026-10-31-network-agent-10b-edit-setup` and the scratch folders `network-agent-r2/`, `network-agent-r2-gaps/` and `credentials-by-range/` deleted after their mockup servers were stopped (the additions' 11 T4). Both projects are done; the hand-over went to the user, who reviews before anything is pushed.

**2026-12-15, later (user: fix every Mac item in `docs/ui-todos.md` and review them, ignore the Windows ones; then walk the whole journey in the browser, fix what breaks, and do a final review).**
- Seven Mac fixes by one agent, one commit each (4386b08..ee4c8d1); the doc keeps only what's left (35d5c72).
- Ruling: the fixes share the final review instead of a reviewer each — why: the user asked that minor fixes not get an agent and a reviewer apiece — cost if wrong: none found.
- Browser walk of both click-path passes at 1280 and 1366 px, notes on and off, with Mac scrollbars: every step works as written; fixed a missing page icon (41e905a, a60de78) and a click path typo (0e359d7).
- Final review (opus) of b4976f5..a60de78, standing in for the two phase-11 reviews skipped earlier: ready, nothing Critical or Important. Its three minors, three nits and the walk's two layout leftovers fixed in e839288..508009c.
- Ruling: "kTranslate" in step 1's registry check line stands, under the image list exception — why: it names the same images as the list — cost if wrong: one line's wording.
- network-agent-deployment at 508009c: 239 files / 6,196 tests, tsc and build clean. PR description draft updated. Scratch folder `network-agent-ui-todos/` deleted at the end.

**2026-12-16 (user: review of the built mocks, eight changes. Answers: remove Exclude IP ranges; v2c rows say "Kept in New Relic"; always receive traps; carry on in this session. The unidentified devices' message given word for word).**
- Batch A, one agent (sonnet), five changes: step 1 names Docker Hub and the Network Agent image only (9849d4c); the Never scan line counts only the setup's own list (c5045ec); every credential row says where it's kept (e9b7ce4); step 4's Vendor and Model columns, status Monitored or Excluded (0f87159); Customize on every standard profile (a284135).
- The designs take the review: the "Updated 2026-12-15" notes in both specs (de0626a).
- Batch B, one agent (sonnet) with helpers for the test re-pins, four changes: Exclude IP ranges removed, the sample's ranges moved into Never scan (5d103e9); traps always received (aa7dd58); six devices discovery can't identify, in two groups, with snmpwalk output and the Account Executive message (b960cfb); unchosen ping-only devices read Excluded (ae06de6). It ran 2 h 18 min and grew to about 910K tokens; next time, one agent per bigger change.
- Ruling: step 4's count line includes the 542 unchosen ping-only devices (828 excluded in the sample) — why: it matches the Excluded filter and the user's Monitored-or-Excluded rule — cost if wrong: step 4's count line and the summary's.
- Final review (opus) of 9849d4c..ae06de6: two Critical (Customize then Save multiplied a profile's load, through the one shared Ruckus walk; saves from before lost their IP exclusions), one Important (the summary's Excluded count differed from step 4's), three Minor ("images" plural; Add on a trap sender on Never scan; Customize only in advanced setups).
- Click path walk (sonnet) at 1280 px, notes on, both passes and the Lab: the section rewritten to match the app (2ad8fd0, 6145cff). Of its nine finds, four went to the fix round, two are by design (reasons on hover in step 4), one didn't reproduce (step 4's range caption) and four small ones are in docs/ui-todos.md.
- Fixes (sonnet, worktree final-fixes, merged at 0a30be8): Customize keeps the profile's own count on Save and in the editor (0b05c86, 17b6b2e); saved-state key v2, so old saves start fresh (04a8d1d); the summary counts as step 4 does and names the ping-only and unidentified parts (cb684af); "image" singular (47e57af); Add off for a sender on Never scan (db9432e); a test for the range caption (a1240b8); "this device" in the one-device snmpwalk window (148f593).
- Ruling: a device with no working credential stays listed twice (its credential alert and a Problems device issue), so the fix 4917802 was reverted (0c4c40d) — why: the r2 gaps design lists it under Problems too, and the user did not object — cost if wrong: one change in fleetAlerts.ts.
- Ruling: Customize stays in advanced setups only — why: the design says so, and the user's ask was about device types — cost if wrong: one condition in ProfilesTable.tsx.
- The code at 0a30be8: 241 files / 6,186 tests, tsc and build clean. PR description draft, docs/ui-todos.md and the click path updated. Scratch folders network-agent-review-changes/ and review-2026-12-16/ deleted at the end.
