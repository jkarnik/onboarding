# UI todos

What's left of the Network Agent mocks' polish phase (revision 2's phase 11). The Mac fixes landed
on 2026-12-15 (commits 4386b08 to ee4c8d1). What remains shows only on Windows, adds nothing you'd
see, or needs a decision.

## Windows only (not planned)

| Where | What's wrong | When it shows |
|---|---|---|
| Step 2's footer after go live | The buttons wrap to three rows instead of two. | 1280 px with always-shown scrollbars. |
| The Overview's controls | The setup picker's pin may drop under the controls, which take 580 px of a 583 px column. Inferred from measurements, not seen. | 1280 px, notes on, always-shown scrollbars. |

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
