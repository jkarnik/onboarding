# UI todos

What's left of the Network Agent mocks' polish phase (revision 2's phase 11). The Mac fixes landed
on 2026-12-15 (commits 4386b08 to ee4c8d1), and the changes from the PM's review of the built mocks
on 2026-12-16 (9849d4c to 0a30be8). What remains shows only on Windows, is small, adds nothing you'd
see, or needs a decision.

## Windows only (not planned)

| Where | What's wrong | When it shows |
|---|---|---|
| Step 2's footer after go live | The buttons wrap to three rows instead of two. | 1280 px with always-shown scrollbars. |
| The Overview's controls | The setup picker's pin may drop under the controls, which take 580 px of a 583 px column. Inferred from measurements, not seen. | 1280 px, notes on, always-shown scrollbars. |

## Small things on screen (Mac)

Left by the browser walk of 2026-12-16 at 1280 px.

| Where | What's wrong |
|---|---|
| Step 3, discovery | The table's header says "Found 10,156 devices", and the saved setup's history says "Discovered 10,156 devices", while the banner says 10,698 found, 10,156 of them answering SNMP. |
| Step 2, advanced setup | "196,270 IPs to scan" also leaves out the Data center cluster's own Never scan list (82 IPs), which the "Never scan skips 256 IPs" line beside it no longer counts, so the two don't add up. |
| Step 3's table | "5,030 devices" on the Poly VVX 450 row sits a few pixels out of line, nearly touching the table's edge. |
| The setup summary | The Excluded line wraps after "2 rules", so its second line starts with "· 0 by you". |

## Tests not written

Automated checks that three Demo controls do what the revision design's §10 says: Fail a machine
on a cluster's machine, Run the topology job, and Reset from the Demo panel (polish Task 1,
piece iii). No screen changes.

## A demo question to decide first

Demo controls > "A machine can't read a secret" stops polling for all 710 of that machine's
devices, because the sample gives them no other credential. The revision design's §10 says devices
carry on with their other credentials. Either the sample gives those devices a second credential,
or the demo keeps showing the stop, which its alert explains.

## Code leftovers

Stale code comments and repeated test helpers are listed as "minor (deferred)" in the two phase
ledgers, `.superpowers/sdd/2026-11-04-network-agent-r2-11-demo-polish/progress.md` and
`.superpowers/sdd/2026-11-13-network-agent-r2-gaps-11-sample-wrap-up/progress.md` (on this
machine only; the folder isn't committed).
