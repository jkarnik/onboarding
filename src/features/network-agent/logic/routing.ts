import type { NetworkAgentState } from '../types'
import { FLOW_PORT, SYSLOG_PORT, TRAPS_PORT } from '../data/sampleData'
import { addressHolder, liveShare } from './containers'
import { roleFill } from './roles'
import { setupIdNumber } from './setupNames'
import { FLOW_PER_MACHINE, SYSLOG_PER_MACHINE, VOLUME_NOUN, roleLoads, volumeText } from './sizing'
import type { DataKind } from './sizing'
import { countOf } from './targets'

// Step 6's and the Overview's diagrams of flow and syslog. Devices send each kind of data to one
// address, held by the first machine of that kind, which forwards each device's data to the machine
// that handles it, so no device is ever pointed at a particular machine. This file works out what
// the diagrams draw: the address and the machine that holds it, the load, the machines with their
// share and how many are still missing, one line for many machines together, and the machine that
// would join if volume grew.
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

// The last number of a kind's addresses: the first slots (0 to 9) count up from `first`, and the
// slots from 10 on count up from `past`, so a kind's two runs never meet the other kind's: flow
// takes .31 to .40 and from .111, syslog .41 to .50 and from .161. Traps have one address, .23.
const HOSTS: Record<DataKind, { first: number; past: number }> = {
  flow: { first: 31, past: 101 },
  syslog: { first: 41, past: 151 },
}
const TRAPS_HOST = 23
const FIRST_SLOTS = 10

// Devices send both kinds over UDP.
const PROTOCOL = 'UDP'

// Where devices send a kind of data and who holds that address. `address` is the text the customer
// copies, "10.20.0.31 UDP 9995", and `ip` and `port` are the two parts it is made of. `holder` is
// the first machine of the kind, or null until one has joined, and it keeps the address while it is
// down. `live` is whether the holder is connected, whether or not monitoring has started: it says
// the address can be used, not that data arrives.
export interface AddressInfo {
  address: string
  ip: string
  port: number
  holder: string | null
  live: boolean
}

// The IP address of one machine's slot of a kind of data: the one rule every screen and note takes
// an address from. Each setup has a range of its own, so that two setups never share an address:
// the first is 10.20.0.x, the second 10.20.1.x and so on, and an id that doesn't read as
// `setup-N`, which a saved id always does, is taken as the first. A cluster of a setup (`seq`) has
// 10.<30 + N-1>.<seq>.x, the same last numbers in a range of its own. The last number is the
// kind's and the slot's (HOSTS), or 23 for traps whatever the slot.
export function addressIp(
  s: NetworkAgentState,
  kind: AddressKind,
  slot: number,
  cluster: { readonly seq: number } | null = null,
): string {
  const r = (setupIdNumber(s.id) ?? 1) - 1
  const host = kind === 'traps'
    ? TRAPS_HOST
    : (slot < FIRST_SLOTS ? HOSTS[kind].first : HOSTS[kind].past) + slot
  return cluster === null ? `10.20.${r}.${host}` : `10.${30 + r}.${cluster.seq}.${host}`
}

// The address of a kind of data, or null for a kind that is off. Who holds it, and whether that
// machine is connected, is the one rule the start of monitoring goes by too (addressHolder,
// containers.ts), so a kind is off as the plan sees it: the answer in force, which once live is the
// saved one, and an edit of step 2 that is not saved yet moves nothing.
function addressOf(s: NetworkAgentState, kind: DataKind): AddressInfo | null {
  const held = addressHolder(s, kind)
  if (held === null) return null
  const ip = addressIp(s, kind, 0)
  const port = ADDRESS_PORTS[kind]
  const address = `${ip} ${PROTOCOL} ${port}`
  return { address, ip, port, holder: held.name, live: held.connected }
}

// The flow and syslog addresses: one per kind of data that is on, and null for a kind that is off.
export function addresses(
  s: NetworkAgentState,
): { flow: AddressInfo | null; syslog: AddressInfo | null } {
  return { flow: addressOf(s, 'flow'), syslog: addressOf(s, 'syslog') }
}

// A machine in a diagram: the machine that holds a slot of the kind, and the share of the load it
// takes, in the words its card uses (machineShare, containers.ts). It is the live share of the
// kind, the same for every machine. A slot that no machine holds yet is not a machine here and has
// no share, because it takes no data: `missing` in Routing counts it.
export interface RoutedMachine {
  name: string
  share: string
}

// What the diagram of one kind of data draws, from the devices to New Relic: `address` and who
// holds it, `machines`, the ones that hold the kind's slots, with their share, and `total`, the
// load they carry together. `group` is one line for all the machines when the plan has many, to
// draw in place of a box for each. `missing` is how many machines the plan needs that no machine
// holds yet, which the diagram draws as machines needed now. `next` is the machine drawn dashed,
// which would join only if volume grew, and the volume it joins at.
export interface Routing {
  total: string
  address: AddressInfo
  machines: RoutedMachine[]
  group: string | null
  missing: number
  next: string
}

// The most machines a plan can have and be drawn without a group line: a kind whose plan asks for
// more is drawn by one line (`group`) for the machines that are in. The diagram draws such a
// plan's missing machines as one box too, by the same number (golive/RoutingDiagram.tsx).
export const MOST_DRAWN = 3

// What the diagram of a kind of data draws, or null for a kind that is off. It counts what is
// there. `machines` are the ones that hold the kind's slots, for a plan of any size, each with the
// live share of the kind (liveShare, containers.ts): the load over those machines, whichever of
// them are connected, so 1,500 for Acme's 8 flow machines, and with flow raised it is 1,875 while
// the ninth is missing and 1,667 once it joins. A slot no machine holds carries no share and is no
// box: `missing` counts it, plans of up to MOST_DRAWN included, so the list is never as long as a
// mistyped volume could make the plan. A bigger plan is also drawn by `group`, which counts the
// machines that hold slots; with none in there is no group. A kind is sized by its volume as
// entered, not by the devices found, so the diagram stands while a discovery runs. `next` is the
// volume the machines now planned take, which is where one more joins.
export function routing(s: NetworkAgentState, kind: DataKind): Routing | null {
  const address = addressOf(s, kind)
  if (address === null) return null
  const { perMachine } = KINDS[kind]
  const noun = VOLUME_NOUN[kind]
  const { need, held, missing } = roleFill(s)[kind]
  const { perSecond, text } = liveShare(s, kind)
  const holders = s.fleet.roles[kind].slice(0, held)
  return {
    total: volumeText(roleLoads(s)[kind], noun),
    address,
    machines: holders.map((name) => ({ name, share: text })),
    group: need > MOST_DRAWN && perSecond !== null
      ? `${countOf(held, 'machine')} · ~${countOf(perSecond, noun)} a second each`
      : null,
    missing,
    next: `joins when volume passes ~${countOf(need * perMachine, noun)} a second`,
  }
}
