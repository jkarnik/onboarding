import type { CSSProperties } from 'react'
import { CopyButton } from '../../../components/ui/CopyButton'
import { useNetworkAgent } from '../data/networkAgentStore'
import { installCommand } from '../data/sampleData'
import { commandOptions, registryAddressMissing } from '../logic/install'
import { joinToken } from '../logic/recovery'
import { rerunGroups, rerunLine } from '../logic/secretAccess'
import { AlertRow } from '../overview/AlertRow'
import { namesKept } from '../overview/namesKept'
import { REGISTRY_NEEDED } from './InstallCommand'

// The sentence, with no gap around it: the row has its own room.
const TEXT: CSSProperties = { margin: 0 }

// What stands where Copy would, in the muted colour of the hints on the page.
const MISSING: CSSProperties = { color: 'var(--muted)', fontSize: 13 }

// The machines that must run their install command again because it now carries a secret manager's access
// settings and they ran it before (rerunGroups, logic/secretAccess.ts), as one row of the page's alerts
// (AlertRow) for each group. A group is the machines named for the same clusters, since a cluster's machine
// runs its cluster's command: the setup's own first, then each cluster's. A row says which machines and
// why (rerunLine) and, beside it, "Copy the command", which copies the command of that group with the
// whole token, as the Copy of step 1's box does (the same joinToken, and commandOptions with the group's
// clusters, so what it copies is the command the machines run). Step 1 shows the list under its
// command's two lines and the Overview in its alerts, and both come from here, so the two cannot differ.
// While the company's registry has no address there is no command to copy, so REGISTRY_NEEDED stands
// where Copy would, in every row, as it stands in step 1's box. With no machine listed there is nothing:
// no row and no room taken.
//
// The sentence is in a status region, so a screen reader announces it when the list comes, and the
// machines' names are kept on one line (namesKept), as the Overview's other alerts keep theirs. A cluster
// is named by its name. A cluster removed since is not named (rerunGroups leaves it out): its machines run
// the setup's own command, as the Overview's problem for them says.
export function RerunCommands() {
  const state = useNetworkAgent()
  const groups = rerunGroups(state)
  if (groups.length === 0) return null
  const needsRegistry = registryAddressMissing(state)
  const token = joinToken(state)
  const nameOf = (id: string) => state.monitor.clusters.find((c) => c.id === id)?.name ?? id
  return (
    <>
      {groups.map(({ clusters, machines }) => {
        const text = rerunLine(machines, clusters.map(nameOf))
        const action = needsRegistry
          ? <span style={MISSING}>{REGISTRY_NEEDED}</span>
          : <CopyButton text={installCommand(token, commandOptions(state, clusters))} label="Copy the command" />
        return (
          <AlertRow key={clusters.join(',')} action={action}>
            <p role="status" style={TEXT}>{namesKept(text, machines)}</p>
          </AlertRow>
        )
      })}
    </>
  )
}
