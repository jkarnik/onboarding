import { useId, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Select } from '../../components/ui/Select'
import { updateState, useNetworkAgent } from './data/networkAgentStore'
import { canShare, clusterPlans } from './logic/clusterPlan'
import { clustersInForce, possessive } from './logic/clusters'
import { changeDeviceCredentials } from './logic/credentialAlerts'
import { stopSnmpOnDevices, takeDevicesOffline } from './logic/deviceStatus'
import { listenersInForce, skipDiscovery } from './logic/discovery'
import { mergeDraftPr, nextMergeable } from './logic/drafts'
import { addSampleExclusionRules } from './logic/exclusions'
import { canFailMachine, canPutInOtherNetwork, failMachine, putInOtherNetwork } from './logic/failover'
import { refuseFailoverSample } from './logic/fleetAlerts'
import { REGION_FIRST, connectAgentNow, waitingForRegion } from './logic/install'
import { addEveryMachine, joinMachine } from './logic/joining'
import { isMachineFailed } from './logic/machines'
import { fillSampleMonitor } from './logic/monitor'
import { placeClusters } from './logic/places'
import { growSmallClusters, raiseFlowVolume } from './logic/roleCapacity'
import { clusterRoleFill, clusterStandIns } from './logic/roles'
import { triggerScheduledDiscovery } from './logic/scheduled'
import { cutSecretAccess, rerunCommands } from './logic/secretAccess'
import { sendTraps, trapsInForce } from './logic/traps'
import { failImagePull, offerUpgrade, releaseMissingVersion } from './logic/upgrade'
import type { NetworkAgentState } from './types'

// Merges the pull request of the next draft profile: the first model the current scan has found a
// device of, in the order of the catalog, that is monitoring and has not merged. With none to merge
// it hands back the state it was given, which is what turns the button off.
function mergeNextDraftPr(s: NetworkAgentState): NetworkAgentState {
  const id = nextMergeable(s)
  return id === null ? s : mergeDraftPr(s, id)
}

// Raises flow volume once monitoring has started, while the customer collects flow. Measured flow
// exists only then, and with flow off (in force, as the plan reads it) a rise needs no machine and
// shows nothing. Otherwise it hands back the state it was given, which is what turns the button off.
// Once raised, the reducer does the same.
function raiseFlow(s: NetworkAgentState): NetworkAgentState {
  return s.golive.started && listenersInForce(s).flow ? raiseFlowVolume(s) : s
}

// Grows the clusters small enough to share a machine once monitoring has started, as a live fleet's
// stores grow: their devices then load four times as much. Before the start there is no live fleet to
// grow, and with no small cluster, or all grown, it hands back the state it was given, which is what
// turns the button off.
function growStores(s: NetworkAgentState): NetworkAgentState {
  return s.golive.started ? growSmallClusters(s) : s
}

// Sends traps once monitoring has started, while traps are in force: the setup takes 1,204 more today,
// and the senders New devices lists grow. Before the start nothing receives a trap, and with traps off
// (or SNMP off everywhere) no machine listens for them. Otherwise it hands back the state it was given,
// which is what turns the button off.
function sendTrapsNow(s: NetworkAgentState): NetworkAgentState {
  return s.golive.started && trapsInForce(s) ? sendTraps(s) : s
}

// Runs the install command again on the machines listed for it once monitoring has started, as the live
// controls around it wait for the start. The list itself shows on step 1 as well, but the Demo clears it
// with the rest of the live fleet. Otherwise it hands back the state it was given, which is what turns the
// button off. (A machine's being cut off from the secret waits for the start in cutSecretAccess itself.)
function rerunNow(s: NetworkAgentState): NetworkAgentState {
  return s.golive.started ? rerunCommands(s) : s
}

// The machines the Demo can pick to fail: the ones that are connected and have not failed already,
// in the order they joined.
function failableMachines(s: NetworkAgentState): string[] {
  return s.machines
    .filter(({ name, status }) => status === 'connected' && !isMachineFailed(s, name))
    .map(({ name }) => name)
}

// What the list holds while no machine is picked, and the words it shows then. It is no machine's
// name, so the reducer finds nothing to fail under it and Fail is off.
const NONE = ''
const PICK_ONE = 'Pick a machine'

// "Fail a machine" (step 8): a machine stops responding. Unlike the buttons around it this needs a
// choice, so it is a list of the machines that can fail and a button that fails the one picked. The
// pick is this panel's own and is not saved, and it is one of three things:
//   - not made yet (null): the list starts on the second machine, the one the story fails, or on the
//     first when that is the only one;
//   - NONE: the list reads "Pick a machine" and Fail is off until one is picked;
//   - a machine the presenter picked, which stands for as long as that machine is in the list.
// Fail clears the pick to NONE, so a double-click fails one machine and not the next as well, and a
// machine that a replacement brings back under the same name is not picked again. The panel stays
// mounted when the demo is reset (the Reset button is in the open panel), so a pick whose machine has
// gone from the list is cleared to NONE there and then, not just hidden, or it would come back when a
// machine of that name joins again. A list nobody has used has no pick to take away, so it starts on
// the second machine again. The button follows its reducer like the others, asking it whether the
// machine can fail (canFailMachine), so it is off before monitoring has started and when no machine
// is left that can fail, and the list is off with it: it has nothing to offer then.
function FailAMachine({ state }: { state: NetworkAgentState }) {
  const [picked, setPicked] = useState<string | null>(null)
  const names = failableMachines(state)
  if (picked !== null && picked !== NONE && !names.includes(picked)) setPicked(NONE)
  const chosen = picked ?? names[1] ?? names[0] ?? NONE
  const machines = names.map((name) => ({ value: name, label: name }))
  const options =
    chosen === NONE && machines.length > 0 ? [{ value: NONE, label: PICK_ONE }, ...machines] : machines
  const nothingToFail = !names.some((name) => canFailMachine(state, name))
  // A column, like the panel, so the button spreads to the same width as the others.
  return (
    <div role="group" aria-label="Fail a machine" style={{ display: 'flex', flexDirection: 'column' }}>
      <Select
        label="Machine to fail"
        value={chosen}
        onChange={setPicked}
        options={options}
        disabled={nothingToFail}
      />
      <Button
        variant="ghost"
        disabled={!canFailMachine(state, chosen)}
        onClick={() => {
          updateState((s) => failMachine(s, chosen))
          setPicked(NONE)
        }}
      >
        Fail
      </Button>
    </div>
  )
}

// What the "Cluster" list offers: the ids of the clusters a machine would be named for (its command's
// `-e NR_CLUSTERS=`), and the words that name them.
interface ClusterChoice {
  ids: string[]
  label: string
}

// The list's value for a choice. An id is lowercase letters, digits and hyphens, so a comma tells the
// ids of a choice apart.
const choiceValue = ({ ids }: ClusterChoice): string => ids.join(',')

// The choices of "Connect a cluster's machine": each cluster in force that is still short of a machine
// of any role it keeps, which is its SNMP polling, its flow or its syslog (clusterRoleFill), in the
// order of step 2's list, and, when two or more small clusters (canShare: they keep neither flow nor
// syslog) are short, one more naming those together, "Stores north + Stores south", whose one machine
// they share. None before discovery is done, because the clusters' plans are not known until then.
function clusterChoices(s: NetworkAgentState): ClusterChoice[] {
  if (s.discovery.status !== 'done') return []
  const short = clusterPlans(s).filter(({ cluster }) => {
    const { snmp, flow, syslog } = clusterRoleFill(s, cluster.id)
    return snmp.missing + flow.missing + syslog.missing > 0
  })
  const own = short.map(({ cluster }): ClusterChoice => ({ ids: [cluster.id], label: cluster.name }))
  const small = short.filter((plan) => canShare(s, plan)).map(({ cluster }) => cluster)
  if (small.length < 2) return own
  return [...own, { ids: small.map(({ id }) => id), label: small.map(({ name }) => name).join(' + ') }]
}

// "Connect a cluster's machine" (step 6): a machine joins named for the cluster picked, as the machine
// of the cluster's command does (`joinMachine`), so it takes the cluster's next role. Like "Fail a
// machine" it needs a choice, a list and a button. The pick is this panel's own and is not saved: the
// list starts on its first choice, and a pick that is no longer offered, because its cluster has its
// machine, gives way to the first again. The button follows its reducer like the others, so it is off
// when no cluster is short of a machine, and the list is off with it.
function ConnectAClusterMachine({ state }: { state: NetworkAgentState }) {
  const [picked, setPicked] = useState<string | null>(null)
  const choices = clusterChoices(state)
  const chosen = choices.find((choice) => choiceValue(choice) === picked) ?? choices[0]
  const options = choices.map((choice) => ({ value: choiceValue(choice), label: choice.label }))
  const ids = chosen?.ids ?? []
  return (
    <div
      role="group"
      aria-label="Connect a cluster's machine"
      style={{ display: 'flex', flexDirection: 'column' }}
    >
      <Select
        label="Cluster"
        value={chosen === undefined ? '' : choiceValue(chosen)}
        onChange={setPicked}
        options={options}
        disabled={chosen === undefined}
      />
      <Button
        variant="ghost"
        disabled={chosen === undefined || joinMachine(state, { clusters: ids }) === state}
        onClick={() => updateState((s) => joinMachine(s, { clusters: ids }))}
      >
        Connect a cluster's machine
      </Button>
    </div>
  )
}

// The clusters "Put a cluster in another network" offers: those it can put there (canPutInOtherNetwork:
// in force, keeping flow or syslog on machines of their own, not there yet), in the order of step 2's
// list.
function otherNetworkChoices(s: NetworkAgentState) {
  return clustersInForce(s).filter(({ id }) => canPutInOtherNetwork(s, id))
}

// Whether the failover machine stands in now at a flow or syslog place of the cluster. Where a cluster's
// machines sit doesn't change in the middle of a failure, so the Demo leaves the cluster where it is
// until the place is handed back. A place of its SNMP polling is no such place: the failover machine
// stands in there with the cluster in the other network too (it only can't take the trap address).
function dataTakenOver(s: NetworkAgentState, clusterId: string): boolean {
  return clusterStandIns(s).some(({ role, slot }) =>
    (role === 'flow' || role === 'syslog') && placeClusters(s, role, slot).includes(clusterId))
}

// Puts the cluster in another network, unless the failover machine stands in at one of its flow or
// syslog places (dataTakenOver). Otherwise it hands back the state it was given, which is what turns
// the button off.
function putInOtherNetworkNow(s: NetworkAgentState, clusterId: string): NetworkAgentState {
  return dataTakenOver(s, clusterId) ? s : putInOtherNetwork(s, clusterId)
}

// "Put a cluster in another network": the failover machine is in another network than the cluster's
// machines, so it can't take the cluster's flow, syslog or trap addresses over. Like "Connect a
// cluster's machine" it needs a choice, a list of the clusters that can be put there and a button, and
// the pick is this panel's own and is not saved: the list starts on its first choice, and a pick that
// is no longer offered, because the cluster is there now, gives way to the first again. The list is off
// when no cluster can be put there. With the cluster picked taken over, the button is off and says why
// under it.
function PutInAnotherNetwork({ state }: { state: NetworkAgentState }) {
  const reasonId = useId()
  const [picked, setPicked] = useState<string | null>(null)
  const choices = otherNetworkChoices(state)
  const chosen = choices.find(({ id }) => id === picked) ?? choices[0]
  const options = choices.map(({ id, name }) => ({ value: id, label: name }))
  const held = chosen !== undefined && dataTakenOver(state, chosen.id)
  return (
    <div
      role="group"
      aria-label="Put a cluster in another network"
      style={{ display: 'flex', flexDirection: 'column' }}
    >
      <Select
        label="Cluster"
        value={chosen?.id ?? ''}
        onChange={setPicked}
        options={options}
        disabled={chosen === undefined}
      />
      <Button
        variant="ghost"
        disabled={chosen === undefined || putInOtherNetworkNow(state, chosen.id) === state}
        aria-describedby={held ? reasonId : undefined}
        onClick={() => chosen !== undefined && updateState((s) => putInOtherNetworkNow(s, chosen.id))}
      >
        Put a cluster in another network
      </Button>
      {held && (
        <span id={reasonId} style={{ color: 'var(--muted)' }}>
          Not while the failover machine stands in for one of {possessive(chosen.name)} flow or syslog
          machines.
        </span>
      )}
    </div>
  )
}

// The Network Agent's section of the shared Demo controls panel: one ghost button per jump
// ahead or event to simulate, stacked in a column. Later phases add their buttons below the
// existing ones.
//
// Each button runs one reducer and is disabled while that reducer would change nothing. A reducer
// with nothing to do returns the very same state (the store relies on that to skip a write), so
// `reducer(state) === state` is the whole check. New buttons do the same and never restate a
// reducer's guard, which would let the two drift apart.
//
// "Connect the agent now" is off while a setup has no region picked, and says why under the button: no
// machine joins before a region is picked, or the region would lock with none chosen.
export function NetworkAgentDemoControls() {
  const state = useNetworkAgent()
  const reasonId = useId()
  const needsRegion = waitingForRegion(state)

  // The Button primitive has no size option, but theme.css makes buttons inherit their font, so
  // the column's font size sets how small they look.
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
      <Button
        variant="ghost"
        disabled={connectAgentNow(state) === state}
        aria-describedby={needsRegion ? reasonId : undefined}
        onClick={() => updateState(connectAgentNow)}
      >
        Connect the agent now
      </Button>
      {needsRegion && <span id={reasonId} style={{ color: 'var(--muted)' }}>{REGION_FIRST}</span>}
      <Button
        variant="ghost"
        disabled={fillSampleMonitor(state) === state}
        onClick={() => updateState(fillSampleMonitor)}
      >
        Fill in Acme Retail's ranges and credentials
      </Button>
      <Button
        variant="ghost"
        disabled={skipDiscovery(state) === state}
        onClick={() => updateState(skipDiscovery)}
      >
        Skip discovery to the end
      </Button>
      <Button
        variant="ghost"
        disabled={addSampleExclusionRules(state) === state}
        onClick={() => updateState(addSampleExclusionRules)}
      >
        Add Acme Retail's exclusion rules
      </Button>
      <Button
        variant="ghost"
        disabled={mergeNextDraftPr(state) === state}
        onClick={() => updateState(mergeNextDraftPr)}
      >
        Merge a draft profile's PR
      </Button>
      <Button
        variant="ghost"
        disabled={joinMachine(state) === state}
        onClick={() => updateState(joinMachine)}
      >
        Add a machine
      </Button>
      <Button
        variant="ghost"
        disabled={addEveryMachine(state) === state}
        onClick={() => updateState(addEveryMachine)}
      >
        Add every machine the plan needs
      </Button>
      <ConnectAClusterMachine state={state} />
      <Button
        variant="ghost"
        disabled={raiseFlow(state) === state}
        onClick={() => updateState(raiseFlow)}
      >
        Raise flow volume
      </Button>
      <Button
        variant="ghost"
        disabled={growStores(state) === state}
        onClick={() => updateState(growStores)}
      >
        Grow the small store clusters
      </Button>
      <Button
        variant="ghost"
        disabled={sendTrapsNow(state) === state}
        onClick={() => updateState(sendTrapsNow)}
      >
        Send traps
      </Button>
      <Button
        variant="ghost"
        disabled={refuseFailoverSample(state) === state}
        onClick={() => updateState(refuseFailoverSample)}
      >
        Make some devices refuse the failover machine
      </Button>
      <Button
        variant="ghost"
        disabled={triggerScheduledDiscovery(state) === state}
        onClick={() => updateState(triggerScheduledDiscovery)}
      >
        Trigger a scheduled discovery
      </Button>
      <Button
        variant="ghost"
        disabled={changeDeviceCredentials(state) === state}
        onClick={() => updateState(changeDeviceCredentials)}
      >
        Change a credential on the devices
      </Button>
      <Button
        variant="ghost"
        disabled={cutSecretAccess(state) === state}
        onClick={() => updateState(cutSecretAccess)}
      >
        A machine can't read a secret
      </Button>
      <Button
        variant="ghost"
        disabled={rerunNow(state) === state}
        onClick={() => updateState(rerunNow)}
      >
        Run the command again on the listed machines
      </Button>
      <Button
        variant="ghost"
        disabled={offerUpgrade(state) === state}
        onClick={() => updateState(offerUpgrade)}
      >
        Offer an upgrade
      </Button>
      <Button
        variant="ghost"
        disabled={releaseMissingVersion(state) === state}
        onClick={() => updateState(releaseMissingVersion)}
      >
        Release a version that isn't in the company's registry yet
      </Button>
      <Button
        variant="ghost"
        disabled={failImagePull(state) === state}
        onClick={() => updateState(failImagePull)}
      >
        Make a machine fail to get an image
      </Button>
      <Button
        variant="ghost"
        disabled={takeDevicesOffline(state) === state}
        onClick={() => updateState(takeDevicesOffline)}
      >
        Take some devices offline
      </Button>
      <Button
        variant="ghost"
        disabled={stopSnmpOnDevices(state) === state}
        onClick={() => updateState(stopSnmpOnDevices)}
      >
        Stop SNMP on a device that still answers ping
      </Button>
      <PutInAnotherNetwork state={state} />
      <FailAMachine state={state} />
    </div>
  )
}
