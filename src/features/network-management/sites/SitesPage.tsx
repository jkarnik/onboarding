import { Noted } from '../../../components/notes/Noted'
import { NotesLayout } from '../../../components/notes/NotesLayout'
import { NotesSwitch } from '../../../components/notes/NotesSwitch'
import { Button } from '../../../components/ui/Button'
import { nmStore, useNetworkManagement } from '../data/networkManagementStore'
import { runTopologyNow, sitesSummary, sitesView } from '../logic/topology'
import type { SiteRow } from '../logic/topology'
import { NM_NOTES } from '../notes'
import { SitesTable } from './SitesTable'
import { TopologyStatus } from './TopologyStatus'

// Before the first run there are no sites to list. The message has a Run now of its own, so the
// customer does not have to look for the one in the status strip.
function FirstRun({ running, onRunNow }: { running: boolean; onRunNow: () => void }) {
  return (
    <div style={{ textAlign: 'center', padding: '64px 16px', color: 'var(--muted)' }}>
      <p style={{ margin: '0 0 20px' }}>Sites appear after the topology job runs</p>
      <Button disabled={running} onClick={onRunNow}>Run now</Button>
    </div>
  )
}

// The line above the list counts the sites and says where their names came from, and the site names
// note is pinned to it. It is not pinned to the table's "Named from" heading: in a narrow window the
// card goes under its element, and one in that heading, which stays in view, would hide the rows.
// The 8px under the line are the outer box's, so they also fall under the card where the card shows.
function SitesList({ rows }: { rows: SiteRow[] }) {
  return (
    <div style={{ marginTop: 20 }}>
      <div style={{ marginBottom: 8 }}>
        <Noted note={NM_NOTES.siteNames}>
          <div style={{ fontWeight: 600 }}>{sitesSummary(rows)}</div>
        </Noted>
      </div>
      <SitesTable rows={rows} />
    </div>
  )
}

export function SitesPage() {
  const state = useNetworkManagement()
  const rows = sitesView(state)
  const running = state.topology.status === 'running'
  const runNow = () => nmStore.update(runTopologyNow)

  return (
    <div>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>Sites & topology</h1>
        <NotesSwitch />
      </header>
      {/* The notes sit beside everything under the title row, so the switch stays where it is. */}
      <NotesLayout>
        <p style={{ margin: '0 0 16px' }}>
          A background topology job combines Juniper Mist, Cisco Meraki and the Network Agent, including
          LLDP/CDP neighbors, into one cross-vendor topology and creates sites from it.
        </p>
        <TopologyStatus topology={state.topology} onRunNow={runNow} />
        {rows.length === 0 ? (
          <FirstRun running={running} onRunNow={runNow} />
        ) : (
          <SitesList rows={rows} />
        )}
      </NotesLayout>
    </div>
  )
}
