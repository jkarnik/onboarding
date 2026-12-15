# UI todos

Minor UI and presenter-note fixes left from the Network Agent mocks' polish phase (revision 2's
phase 11), deferred on 2026-12-15 so the project could be delivered. None of them changes a setup
step or what a customer can do: each shows only in one Demo state, at one window width, or with
notes on. The demo runs at 1280 and 1366 px.

## Fixes

| Where | What's wrong | When it shows |
|---|---|---|
| Step 4's device table | Long values break mid-word, such as the Lab's hostnames (`lab_router_01`) and the APC model `SMT1500RM2U`: the seven columns need 623 px and get 581. | Advanced setup with clusters, notes on, at 1280 and 1366 px. |
| Step 6's machine cards | A failed cluster machine has no card while the failover machine stands in for it, though the cluster's heading still counts it. It should show an Offline card in its cluster's group. | After Demo controls > Fail a machine, on a cluster's machine. |
| The Overview's presenter note about clusters | The note can go missing, or show twice, while clusters wait for machines. Fix: one rule for where it pins (a cluster capacity alert, else a Machines row's cluster line, else the first waiting problem). | A live setup with clusters, notes on. |
| Step 2's footer after go live | The buttons wrap to three rows instead of two. | 1280 px with always-shown scrollbars, as on Windows. macOS's default scrollbars are fine. |
| Step 6's start button | The line saying why the button is off lands under the note card. | Notes on, in a window about 800 px wide. |
| Note cards on step 4, step 5 and Profiles | When the notes rail is crowded, cards sit 280 to 720 px below the pins they belong to. Worst on Profiles with two setups (seven cards). | Notes on, at 1280 px. |
| Demo controls button | The floating button covers the rail's lowest note card while scrolling. | Notes on. |
| The Overview's controls | The setup picker's pin may drop under the controls, which take 580 px of a 583 px column. Inferred from measurements, not seen. | 1280 px, notes on, always-shown scrollbars. |
| The Flow page | Empty for a Lab set up by hand, since its flow never goes live; the seeded Lab shows flow. | Add a setup > Fill in > go live. |

## Tests not written

Automated checks that three Demo controls do what the revision design's §10 says: Fail a machine
on a cluster's machine, Run the topology job, and Reset from the Demo panel (polish Task 1,
piece iii). No screen changes.

## A demo question to decide first

Demo controls > "A machine can't read a secret" stops polling for all 710 of that machine's
devices, because the sample gives them no other credential. The revision design's §10 says devices
carry on with their other credentials. Either the sample gives those devices a second credential,
or the demo keeps showing the stop, which its alert explains.

## Smaller items

Stale code comments and repeated test helpers are listed as "minor (deferred)" in the two phase
ledgers, `.superpowers/sdd/2026-11-04-network-agent-r2-11-demo-polish/progress.md` and
`.superpowers/sdd/2026-11-13-network-agent-r2-gaps-11-sample-wrap-up/progress.md` (on this
machine only; the folder isn't committed).
