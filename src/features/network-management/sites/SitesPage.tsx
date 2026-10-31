import { Button } from '../../../components/ui/Button'
import { nmStore, useNetworkManagement } from '../data/networkManagementStore'
import { runTopologyNow, sitesView } from '../logic/topology'
import type { SiteRow } from '../logic/topology'
import { NamingRuleEditor } from './NamingRuleEditor'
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

function SitesList({ rows }: { rows: SiteRow[] }) {
  return (
    <div style={{ marginTop: 20 }}>
      <div style={{ fontWeight: 600, margin: '0 0 8px' }}>{`${rows.length} sites`}</div>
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
      <h1 style={{ margin: '0 0 12px' }}>Sites & topology</h1>
      <p style={{ margin: '0 0 16px' }}>
        A background topology job combines Juniper Mist, Cisco Meraki and the Network Agent, including
        LLDP/CDP neighbors, into one cross-vendor topology and creates sites from it.
      </p>
      <TopologyStatus topology={state.topology} onRunNow={runNow} />
      {rows.length === 0 ? (
        <FirstRun running={running} onRunNow={runNow} />
      ) : (
        <>
          <NamingRuleEditor />
          <SitesList rows={rows} />
        </>
      )}
    </div>
  )
}
