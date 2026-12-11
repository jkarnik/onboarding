import type { MachineRole, NetworkAgentState } from '../types'
import { containerStatus, machineShare } from './containers'
import type { MachineShare } from './containers'
import { isMachineFailed, shareOf } from './machines'
import { PING_LOAD } from './load'
import { oncePerState } from './memo'
import { takesOne } from './roleCapacity'
import { roleOf } from './roles'
import type { WorkRole } from './roles'
import { addresses } from './routing'
import { ROLE_LABELS } from './sizing'
import { parseTargets } from './targets'
import { UPGRADE_VERSION, machineUpgradeStatus, machineVersion, standsInFor } from './upgrade'

// Step 7, "Fleet view": the rows of the Overview's table of machines, one for each machine that has
// joined, in the order they joined. A row says the role the machine holds, whether it is online,
// upgrading, standing in for another or not responding, the version it runs, the share of the work
// its one container takes, how full that makes it, the figures of its host and, for a machine that
// polls SNMP, how its polls go. Nothing here is saved. Every row is worked out from the roles, the
// plan and the upgrade each time. The figures are the demo's own, from fixed rules with no
// randomness and no dates, so the same state always gives the same numbers. There is nothing to
// show before monitoring has started, and until then the list is empty. Every function here is
// pure. The rows of a state are worked out once and kept for as long as the state lives.
//
// The rules for the figures are round 1's, kept as they were. Every machine is the same host, so a
// machine's figures follow how much of one core its container takes, and where the container runs:
// on the failover machine while the machine it belongs to upgrades.

// A number with one decimal place, a 0 too: 2.34 reads "2.3" and 100 reads "100.0".
const oneDecimal = (n: number): string => (Math.round(n * 10) / 10).toFixed(1)

// How the demo makes up a host's numbers. Its CPU and memory are the share of what it has that its
// work takes, where a full machine reads 80% of CPU and 90% of memory: the system and the agent
// keep the rest. Its disk is 18% for the system and the agent, and 2% more for the data of each
// container that runs on it. Network in is 0.8 kB/s for each device it polls, a tenth of that
// (PING_LOAD) for each device it only pings, 0.1 kB/s for each flow record a second it takes and 0.3
// kB/s for each syslog message a second. Network out is 15% of network in.
export const CPU_WHEN_FULL = 80
export const MEMORY_WHEN_FULL = 90
export const DISK_BASE = 18
export const DISK_PER_CONTAINER = 2
export const KB_PER_DEVICE = 0.8
export const KB_PER_FLOW = 0.1
export const KB_PER_MESSAGE = 0.3
export const OUT_PER_IN = 0.15

// A rate of kB/s written in MB/s, as in "2.3 MB/s", or in kB/s, as in "25 kB/s", while it is under 0.1
// MB/s: a machine that sends flow on would otherwise read as sending none. A rate that rounds up to 100
// kB/s is written as the 0.1 MB/s it reads, so no rate is "100 kB/s".
export const rateText = (kilobytes: number): string =>
  Math.round(kilobytes) < 100 ? `${Math.round(kilobytes)} kB/s` : `${oneDecimal(kilobytes / 1000)} MB/s`

// A whole percent for a machine that has `has` of something and is asked for `takes` of it, where
// all of it reads as `whenFull`. The share is the one the machine's planned load is worked out
// from (shareOf, machines.ts), so a machine that has none of it is full as soon as anything is
// asked of it, and idle while nothing is, and a saved machine of no size reads as a number and not
// as NaN.
export const percentOf = (takes: number, has: number, whenFull: number): number =>
  Math.round(whenFull * shareOf(takes, has))

// The store (a /26) where devices don't answer their polls, and how many devices that is. The
// machine with a range that holds the store is the one with the problem, whatever its number is.
export const PROBLEM_RANGE = '10.64.21.0/26'
export const PROBLEM_DEVICES = 6

// How long a machine takes to answer a poll: 18 ms, and 41 ms for the one with the problem.
const RESPONSE_MS = 18
const PROBLEM_RESPONSE_MS = 41

// The store with the problem, as the first and last address it covers.
const [PROBLEM_STORE] = parseTargets(PROBLEM_RANGE).entries

// Whether one of these ranges (CIDRs, as the plan gives them) holds all of the store with the
// problem.
function holdsProblemStore(ranges: ReadonlyArray<string>): boolean {
  return ranges.some((cidr) => {
    const [range] = parseTargets(cidr).entries
    return range.start <= PROBLEM_STORE.start && PROBLEM_STORE.end <= range.end
  })
}

// How the polls of `devices` devices in these ranges go: all answer, in 18 ms, except where the
// ranges hold the store with the problem. There 6 of the devices (PROBLEM_DEVICES, or all of them
// if there are fewer) don't answer, each of those is a timeout, and the polls take 41 ms. The
// success rate is the share of the devices that do answer, written "99.3%". It needs at least one
// device: with none there is nothing to poll and no rate, so a caller leaves such a machine out.
export interface PollFigures {
  successRate: string
  timeouts: number
  responseMs: number
}

export function pollFigures(devices: number, ranges: ReadonlyArray<string>): PollFigures {
  const problem = holdsProblemStore(ranges)
  const timeouts = problem ? Math.min(PROBLEM_DEVICES, devices) : 0
  return {
    successRate: `${oneDecimal((100 * (devices - timeouts)) / devices)}%`,
    timeouts,
    responseMs: problem ? PROBLEM_RESPONSE_MS : RESPONSE_MS,
  }
}

// What a machine's row says it is doing: running, taking the new version of the Network Agent,
// standing in for a machine that is, or not responding.
export type FleetMachineStatus =
  | 'Online'
  | 'Offline'
  | `Upgrading to ${typeof UPGRADE_VERSION}`
  | `Standing in for ${string}`

// One machine of the fleet. `role` is the role it holds in words, with the address it holds if any
// ("Flow · holds 10.20.0.31 UDP 9995"). `share` is what its one container takes: an SNMP machine's
// devices and the ranges they sit in ("710 devices · 10.10.0.0/21"), a Ping only machine's devices
// ("58 devices"), a flow or syslog machine's records or messages a second, and "none; stands in
// for any machine" for the failover machine.
// `paused` is whether the machine's work is paused for its own upgrade, which is when it holds
// work, is upgrading and no failover machine stands in for it; its `share` then says
// PAUSED_FOR_UPGRADE. `load` is the share as a whole percent of what one core takes (takesOne,
// roleCapacity.ts), null where there is none to measure: the failover machine when it stands in for
// none, a volume that can't be read, and a flow or syslog machine whose container is still starting,
// which takes no data in yet (the short gap before data goes on, as an SNMP machine's is its polls).
// `cpu`, `memory` and `disk` are whole percents of what the
// machine has, and `networkIn` and `networkOut` are written as "2.3 MB/s", or "25 kB/s" under 0.1
// MB/s. A machine that has stopped responding reports nothing, so all its figures are null: no
// figure, which a table shows as a dash, since a 0 would read as an idle machine that is up.
// `successRate` ("99.3%"), `timeouts` and `responseMs` are the polls of a running SNMP container,
// and null on any other row.
//
// The figures follow the work, as they did in round 1. A machine that is upgrading hands its
// container to the failover machine that stands in for it, or pauses it: its row reads load 0, an
// idle host and no polls. The failover machine's row then carries the share, the load, the host
// figures and the polls of the machine it stands in for, and its share says for whom:
// "710 devices · 10.10.0.0/21; stands in for nyc-netagent-01". The share of the machine that is
// stood in for says where its work runs: "710 devices · 10.10.0.0/21; running on nyc-netagent-23".
export interface FleetMachineRow {
  readonly name: string
  readonly role: string
  readonly status: FleetMachineStatus
  readonly version: string
  readonly share: string
  readonly paused: boolean
  readonly load: number | null
  readonly cpu: number | null
  readonly memory: number | null
  readonly disk: number | null
  readonly networkIn: string | null
  readonly networkOut: string | null
  readonly successRate: string | null
  readonly timeouts: number | null
  readonly responseMs: number | null
}

// What the share of a machine says while its work is paused for its own upgrade.
export const PAUSED_FOR_UPGRADE = 'paused for its upgrade'

// What the row of a machine that holds no role says, which only a saved fleet can have.
const NO_ROLE = 'No role yet'
const NO_SHARE = 'none'

// The figures of a machine that has stopped responding: none.
const NO_FIGURES = {
  load: null, cpu: null, memory: null, disk: null, networkIn: null, networkOut: null,
  successRate: null, timeouts: null, responseMs: null,
}

// The role in words: its name, and for a machine of flow or of syslog the address of the slot it
// holds, the one the addresses name it for (addresses, routing.ts). A takeover moves the slot and
// the address with it, but a failover machine that only stands in for the holder while it upgrades
// takes neither: the address stays on the holder's row, and the row of the machine that stands in
// is still Failover.
function roleText(
  role: MachineRole | null, held: ReturnType<typeof addresses>, name: string,
): string {
  if (role === null) return NO_ROLE
  const label = ROLE_LABELS[role]
  const address = role === 'flow' || role === 'syslog'
    ? held[role].find((info) => info.holder === name)
    : undefined
  return address === undefined ? label : `${label} · holds ${address.address}`
}

// The share in words: the cards' words for it, and for an SNMP machine the ranges its devices sit
// in, after a dot.
function shareText(share: MachineShare | null): string {
  if (share === null) return NO_SHARE
  const { ranges } = share
  return ranges === undefined || ranges.length === 0
    ? share.text
    : `${share.text} · ${ranges.join(', ')}`
}

// What a machine's container works on, in the unit of its role: devices for SNMP polling and ping
// only, records or messages a second for flow and syslog. `amount` is null where the volume can't
// be read, a Yes with no number. The failover machine and a machine with no role have no work.
interface Work {
  role: WorkRole
  amount: number | null
}

function workOf(share: MachineShare | null): Work | null {
  if (share === null || share.role === 'failover') return null
  const amount = share.role === 'snmp' || share.role === 'ping' ? share.devices : share.perSecond
  return { role: share.role, amount: amount ?? null }
}

// How much network a unit of each role's work brings in, in kB/s.
const KB_PER_UNIT: Record<WorkRole, number> = {
  snmp: KB_PER_DEVICE, ping: KB_PER_DEVICE * PING_LOAD, flow: KB_PER_FLOW, syslog: KB_PER_MESSAGE,
}

// The polls of a machine, or null when it has none. Only an SNMP machine whose container is running
// has polled, so there are none while it starts, and one with no devices has nothing to poll.
function pollsOf(
  s: NetworkAgentState, name: string, share: MachineShare | null,
): PollFigures | null {
  if (share?.role !== 'snmp' || containerStatus(s, name) !== 'running') return null
  const devices = share.devices ?? 0
  return devices === 0 ? null : pollFigures(devices, share.ranges ?? [])
}

// Whether a container of flow or syslog is still starting, so the machine takes no data in yet. It is
// the gap the Overview shows after a takeover, as an SNMP machine's is its polls (pollsOf): a flow or
// syslog machine has no polls, so its load is what waits. Once the container runs, the data continues.
function takesNoDataYet(s: NetworkAgentState, owner: string, work: Work | null): boolean {
  return (work?.role === 'flow' || work?.role === 'syslog') && containerStatus(s, owner) === 'starting'
}

// The figures of a machine that responds, from what its container takes of its one core right now.
// `share` is the share whose work the container does: the machine's own, or for the failover
// machine that stands in, the share of the machine it stands in for, whose container (`owner`) the
// polls are read from. `away` is whether the machine's own work has left it for its upgrade, to the
// failover machine or to a pause: it then takes nothing of its core. The host counts for the
// container as soon as the machine holds the slot, starting or running: only the polls, and the load
// of a flow or syslog machine (takesNoDataYet), wait for it to run. A machine with nothing to do is
// idle, not dashed: the system and the agent are on it.
function figuresOf(
  s: NetworkAgentState, owner: string, share: MachineShare | null, away: boolean,
): Omit<FleetMachineRow, 'name' | 'role' | 'status' | 'version' | 'share' | 'paused'> {
  const work = workOf(share)
  const taken = away || work === null ? 0 : work.amount ?? 0
  const core = work === null ? 1 : takesOne(s, work.role)
  const kilobytesIn = (work === null ? 0 : KB_PER_UNIT[work.role]) * taken
  const polls = away ? null : pollsOf(s, owner, share)
  return {
    load: work === null || work.amount === null || takesNoDataYet(s, owner, work)
      ? null
      : percentOf(taken, core, 100),
    cpu: percentOf(taken, core, CPU_WHEN_FULL),
    memory: percentOf(taken, core, MEMORY_WHEN_FULL),
    disk: DISK_BASE + (work === null || away ? 0 : DISK_PER_CONTAINER),
    networkIn: rateText(kilobytesIn),
    networkOut: rateText(OUT_PER_IN * kilobytesIn),
    successRate: polls?.successRate ?? null,
    timeouts: polls?.timeouts ?? null,
    responseMs: polls?.responseMs ?? null,
  }
}

// What the share of a row says. While the machine's work is paused it says why. The failover
// machine that stands in for a machine (`standingFor`) carries that machine's share and says for
// whom, in the words of its own idle share: "none; stands in for any machine" becomes
// "710 devices · 10.10.0.0/21; stands in for nyc-netagent-01". The machine stood in for keeps its
// share, as the work is still its own, and says where it runs meanwhile (`runningOn`, the failover
// machine): "710 devices · 10.10.0.0/21; running on nyc-netagent-23". Otherwise both rows would list
// the same devices, one beside a load of 0%.
function shareWords(
  share: MachineShare | null, paused: boolean,
  standingFor: string | null, runningOn: string | null,
): string {
  if (paused) return PAUSED_FOR_UPGRADE
  const words = shareText(share)
  if (standingFor !== null) return `${words}; stands in for ${standingFor}`
  return runningOn === null ? words : `${words}; running on ${runningOn}`
}

// What the row of a machine says it is doing. A machine that has stopped responding is offline
// whatever else it was doing. One that is being upgraded says so, the failover machine in its own
// turn too, and the failover machine that stands in for it says for which machine (standsInFor).
function statusOf(
  s: NetworkAgentState, name: string, offline: boolean, standIn: ReturnType<typeof standsInFor>,
): FleetMachineStatus {
  if (offline) return 'Offline'
  if (machineUpgradeStatus(s, name) === 'upgrading') return `Upgrading to ${UPGRADE_VERSION}`
  return standIn !== null && standIn.by === name ? `Standing in for ${standIn.for}` : 'Online'
}

// The rows of the machines that have joined, in the order they joined. A machine that has stopped
// responding is offline whether or not its work has moved, and has no figures. A machine that is
// upgrading hands its work away: to the failover machine that stands in for it (standsInFor,
// upgrade.ts), whose row then carries that machine's share and figures, or, when there is none and
// the machine holds work, to a pause. Either way the upgrading machine's own row is idle.
function buildRows(s: NetworkAgentState): ReadonlyArray<Readonly<FleetMachineRow>> {
  if (!s.golive.started) return []
  const held = addresses(s)
  const standIn = standsInFor(s)
  return s.machines.map((machine): FleetMachineRow => {
    const { name } = machine
    const own = machineShare(s, name)
    const offline = machine.status === 'offline' || isMachineFailed(s, name)
    const upgrading = machineUpgradeStatus(s, name) === 'upgrading'
    const paused = !offline && upgrading && standIn === null && workOf(own) !== null
    const standingFor = standIn !== null && standIn.by === name ? standIn.for : null
    const runningOn = standIn !== null && standIn.for === name ? standIn.by : null
    const carried = standingFor === null ? own : machineShare(s, standingFor)
    // A failover machine that is down can't stand in for anything, so its share is none. A machine
    // that holds a slot of work keeps its share: it is the work that waits.
    const idleDown = offline && workOf(own) === null
    return {
      name,
      role: roleText(roleOf(s, name)?.role ?? null, held, name),
      status: statusOf(s, name, offline, standIn),
      version: machineVersion(s, name),
      share: shareWords(idleDown ? null : carried, paused, standingFor, runningOn),
      paused,
      ...(offline ? NO_FIGURES : figuresOf(s, standingFor ?? name, carried, upgrading)),
    }
  })
}

// The machines of a state, once monitoring has started. They are worked out once for each state.
// The rows are shared by everyone who asks about the state, so they are read-only.
export const fleetMachineRows = oncePerState(buildRows)
