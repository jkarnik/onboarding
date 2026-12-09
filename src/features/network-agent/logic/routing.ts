import type { NetworkAgentState } from '../types'
import { FLOW_PORT, SYSLOG_PORT, TRAPS_PORT } from '../data/sampleData'
import { addressHolders, liveShare } from './containers'
import { roleFill } from './roles'
import { setupIdNumber } from './setupNames'
import { FLOW_PER_MACHINE, SYSLOG_PER_MACHINE, VOLUME_NOUN, roleLoads, volumeText } from './sizing'
import type { DataKind } from './sizing'
import { countOf } from './targets'

// The addresses of flow and syslog, and Step 6's and the Overview's diagrams of them. Each flow and
// syslog machine receives at an address of its own, the one of the slot it holds (addressIp), and
// each device is pointed at one of the kind's machines: no machine forwards data to another. This
// file works out the addresses and who holds them, and what the diagrams draw: the load, the
// machines with their share and how many are still missing, one line for many machines together,
// and the machine that would join if volume grew.
// Nothing here is saved: it all comes from the roles, the machines and the plan each time. Every
// function here is pure.

// What sets the two kinds apart: how many records or messages a second one machine takes.
const KINDS: Record<DataKind, { perMachine: number }> = {
  flow: { perMachine: FLOW_PER_MACHINE },
  syslog: { perMachine: SYSLOG_PER_MACHINE },
}

// The kinds of data that have an address: flow and syslog, and the SNMP traps devices send.
export type AddressKind = DataKind | 'traps'

// The UDP port devices send each kind to.
export const ADDRESS_PORTS: Readonly<Record<AddressKind, number>> = {
  flow: FLOW_PORT,
  syslog: SYSLOG_PORT,
  traps: TRAPS_PORT,
}

// The last number of a kind's addresses. The first ten slots (0 to 9) count up from `first`: flow
// takes .31 to .40 and syslog .41 to .50. A setup's slots from 10 on leave that range for a block
// of the kind's own (OVERFLOW_NETS), counting from .1, so the two kinds' addresses never meet and
// the numbers last to slot 264, far past what the plans ask for. A cluster's range has no such
// block: its slots from 10 on count up from `past`, flow from .111 and syslog from .161. Traps
// have one address, .23.
const HOSTS: Record<DataKind, { first: number; past: number }> = {
  flow: { first: 31, past: 101 },
  syslog: { first: 41, past: 151 },
}
const TRAPS_HOST = 23
const FIRST_SLOTS = 10

// The second number of the block a setup's slots from the tenth on are in: flow's slot 10 is
// 10.22.<r>.1 and syslog's 10.23.<r>.1. Neither meets the setups' 10.20.<r> range or a cluster's
// 10.<30 + r>.
const OVERFLOW_NETS: Record<DataKind, number> = { flow: 22, syslog: 23 }

// Devices send both kinds over UDP.
const PROTOCOL = 'UDP'

// The address of one slot of a kind of data, where devices pointed at that slot's machine send it,
// and who holds it: `kind` and `slot` say whose address it is. `address` is the text the customer
// copies, "10.20.0.31 UDP 9995", and `ip` and `port` are the two parts it is made of. `holder` is
// the machine that holds the slot, and it keeps the address while it is down; the lists here hold
// only slots a machine holds, so it is null only for an address built for a slot no machine holds.
// `live` is whether the holder is connected, whether or not monitoring has started: it says the
// address can be used, not that data arrives.
export interface AddressInfo {
  kind: AddressKind
  slot: number
  address: string
  ip: string
  port: number
  holder: string | null
  live: boolean
}

// The IP address of one machine's slot of a kind of data: the one rule every screen and note takes
// an address from. Each setup has a range of its own, so that two setups never share an address:
// the first is 10.20.0.x, the second 10.20.1.x and so on, and an id that doesn't read as
// `setup-N`, which a saved id always does, is taken as the first. The last number is the kind's and
// the slot's (HOSTS), or 23 for traps whatever the slot. A setup's slots from the tenth on go on in
// a block per kind: flow's slot i is 10.22.<N-1>.<i - 9>, syslog's 10.23.<N-1>.<i - 9>. A cluster
// of a setup (`seq`) has 10.<30 + N-1>.<seq>.x, the same last numbers (HOSTS) in a range of its
// own, past its tenth slot too.
export function addressIp(
  s: NetworkAgentState,
  kind: AddressKind,
  slot: number,
  cluster: { readonly seq: number } | null = null,
): string {
  const r = (setupIdNumber(s.id) ?? 1) - 1
  const range = cluster === null ? `10.20.${r}` : `10.${30 + r}.${cluster.seq}`
  if (kind === 'traps') return `${range}.${TRAPS_HOST}`
  if (slot < FIRST_SLOTS) return `${range}.${HOSTS[kind].first + slot}`
  if (cluster === null) return `10.${OVERFLOW_NETS[kind]}.${r}.${slot - FIRST_SLOTS + 1}`
  return `${range}.${HOSTS[kind].past + slot}`
}

// The address of one slot of a kind, by the rule (addressIp) and at the kind's port, on `holder`.
function slotInfo(
  s: NetworkAgentState, kind: DataKind, slot: number, holder: string | null, live: boolean,
): AddressInfo {
  const ip = addressIp(s, kind, slot)
  const port = ADDRESS_PORTS[kind]
  return { kind, slot, address: `${ip} ${PROTOCOL} ${port}`, ip, port, holder, live }
}

// The addresses of a kind of data, one for each slot a machine holds, in slot order, each live
// while its machine is connected. Who holds the slots is the one rule the start of monitoring goes
// by too (addressHolders, containers.ts). A slot no machine holds yet has no address to show, and a
// kind that is off has none, as the plan sees it: the answer in force, which once live is the saved
// one, so an edit of step 2 that is not saved yet moves nothing.
function kindAddresses(s: NetworkAgentState, kind: DataKind): AddressInfo[] {
  return (addressHolders(s, kind) ?? []).map(({ name, connected }, slot) =>
    slotInfo(s, kind, slot, name, connected),
  )
}

// The flow and syslog addresses, each kind's in slot order: none for a kind that is off.
export function addresses(
  s: NetworkAgentState,
): { flow: AddressInfo[]; syslog: AddressInfo[] } {
  return { flow: kindAddresses(s, 'flow'), syslog: kindAddresses(s, 'syslog') }
}

// The address a machine holds, of flow or of syslog, or null for a machine that holds none: an
// SNMP machine, the failover machine, one past the slots the plan needs, or a name no machine has.
export function addressOfMachine(s: NetworkAgentState, name: string): AddressInfo | null {
  const { flow, syslog } = addresses(s)
  return [...flow, ...syslog].find(({ holder }) => holder === name) ?? null
}

// Whether `ip` is the address after `before`: the same first three numbers, and the last one up by
// one.
function follows(before: string, ip: string): boolean {
  const cut = (address: string) => {
    const dot = address.lastIndexOf('.')
    return { net: address.slice(0, dot), host: Number(address.slice(dot + 1)) }
  }
  const [a, b] = [cut(before), cut(ip)]
  return a.net === b.net && b.host === a.host + 1
}

// A kind's addresses together, in a few words, or null for none: the IPs in slot order, whatever
// the order of the list, cut into runs of addresses that follow each other (follows), each run
// "<first> to <last>" or its one IP, joined by ", ", then the protocol and the port. "10.20.0.31 to
// 10.20.0.38 UDP 9995" for Acme's eight flow machines, "10.20.0.41 UDP 514" for one syslog machine,
// and past the tenth slot "10.20.0.31 to 10.20.0.40, 10.22.0.1 to 10.22.0.2 UDP 9995".
export function addressSpan(list: readonly AddressInfo[]): string | null {
  if (list.length === 0) return null
  const runs: string[][] = []
  for (const { ip } of [...list].sort((a, b) => a.slot - b.slot)) {
    const run = runs[runs.length - 1]
    if (run !== undefined && follows(run[run.length - 1], ip)) run.push(ip)
    else runs.push([ip])
  }
  const text = runs.map((run) =>
    run.length === 1 ? run[0] : `${run[0]} to ${run[run.length - 1]}`,
  )
  return `${text.join(', ')} ${PROTOCOL} ${list[0].port}`
}

// A machine in a diagram: the machine that holds a slot of the kind, the share of the load it
// takes, in the words its card uses (machineShare, containers.ts), and the address of its slot,
// which the diagram draws it at. The share is the live share of the kind, the same for every
// machine. A slot that no machine holds yet is not a machine here, has no share and no address,
// because it takes no data: `missing` in Routing counts it.
export interface RoutedMachine {
  name: string
  share: string
  address: AddressInfo
}

// What the diagram of one kind of data draws, from the devices to New Relic: `machines`, the ones
// that hold the kind's slots, each at its own address, with its share, and `total`, the load they
// carry together. `span` says their addresses together (addressSpan), "10.20.0.31 to 10.20.0.38
// UDP 9995", or is null while no machine holds a slot. `group` is one line for all the machines
// when the plan has many, to draw in place of a box for each, with `span` under it. `missing` is
// how many machines the plan needs that no machine holds yet, which the diagram draws as machines
// needed now. `next` is the machine drawn dashed, which would join only if volume grew, and the
// volume it joins at.
export interface Routing {
  total: string
  machines: RoutedMachine[]
  span: string | null
  group: string | null
  missing: number
  next: string
}

// The most machines a plan can have and be drawn without a group line: a kind whose plan asks for
// more is drawn by one line (`group`) for the machines that are in. The diagram draws such a
// plan's missing machines as one box too, by the same number (golive/RoutingDiagram.tsx).
export const MOST_DRAWN = 3

// What the diagram of a kind of data draws, or null for a kind that is off. It counts what is
// there. `machines` are the ones that hold the kind's slots, for a plan of any size, each at the
// address of its slot (kindAddresses) with the live share of the kind (liveShare, containers.ts):
// the load over those machines, whichever of them are connected, so 1,500 for Acme's 8 flow
// machines, and with flow raised it is 1,875 while the ninth is missing and 1,667 once it joins. A
// slot no machine holds carries no share and is no box: `missing` counts it, plans of up to
// MOST_DRAWN included, so the list is never as long as a mistyped volume could make the plan. A
// bigger plan is also drawn by `group`, which counts the machines that hold slots; with none in
// there is no group. A kind is sized by its volume as entered, not by the devices found, so the
// diagram stands while a discovery runs. `next` is the volume the machines now planned take, which
// is where one more joins. A kind is off as its addresses go by (addressHolders, containers.ts).
export function routing(s: NetworkAgentState, kind: DataKind): Routing | null {
  if (addressHolders(s, kind) === null) return null
  const { perMachine } = KINDS[kind]
  const noun = VOLUME_NOUN[kind]
  const { need, missing } = roleFill(s)[kind]
  const { perSecond, text } = liveShare(s, kind)
  const machines = kindAddresses(s, kind).flatMap((address) =>
    address.holder === null ? [] : [{ name: address.holder, share: text, address }],
  )
  return {
    total: volumeText(roleLoads(s)[kind], noun),
    machines,
    span: addressSpan(machines.map(({ address }) => address)),
    group: need > MOST_DRAWN && perSecond !== null
      ? `${countOf(machines.length, 'machine')} · ~${countOf(perSecond, noun)} a second each`
      : null,
    missing,
    next: `joins when volume passes ~${countOf(need * perMachine, noun)} a second`,
  }
}
