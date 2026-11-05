import type { NetworkAgentState } from '../types'
import { addressHolder } from './containers'
import { setupIdNumber } from './setupNames'
import { FLOW_PER_MACHINE, NO_VOLUME, SYSLOG_PER_MACHINE, roleLoads, roleNeeds } from './sizing'
import { countOf } from './targets'

// Step 6's and the Overview's diagrams of flow and syslog. Devices send each kind of data to one
// address, held by the first machine of that kind, which forwards each device's data to the machine
// that handles it, so no device is ever pointed at a particular machine. This file works out what
// the diagrams draw: the address and the machine that holds it, the load, the machines with their
// share, one line for many machines together, and the machine that would join if volume grew.
// Nothing here is saved: it all comes from the roles, the machines and the plan each time. Every
// function here is pure.

// The two kinds of data that have an address and machines of their own.
export type DataKind = 'flow' | 'syslog'

// What sets the two kinds apart: the last number of the address and the port devices send to, what
// one unit of the load is called, and how many of them a second one machine takes.
const KINDS: Record<DataKind, { host: number; port: string; noun: string; perMachine: number }> = {
  flow: { host: 21, port: 'UDP 9995', noun: 'record', perMachine: FLOW_PER_MACHINE },
  syslog: { host: 22, port: 'UDP 514', noun: 'message', perMachine: SYSLOG_PER_MACHINE },
}

// Where devices send a kind of data and who holds that address. `address` is the text the customer
// copies. `holder` is the first machine of the kind, or null until one has joined, and it keeps the
// address while it is down. `live` is whether the holder is connected, which is when flow or syslog
// start to be received.
export interface AddressInfo {
  address: string
  holder: string | null
  live: boolean
}

// The text of the address a setup keeps for a kind of data. Each setup has a range of its own, so
// that two setups never share an address: the first is 10.20.0.x, the second 10.20.1.x and so
// on. An id that doesn't read as `setup-N`, which a saved id always does, is taken as the first.
function addressText(s: NetworkAgentState, kind: DataKind): string {
  const range = (setupIdNumber(s.id) ?? 1) - 1
  const { host, port } = KINDS[kind]
  return `10.20.${range}.${host} ${port}`
}

// The address of a kind of data, or null for a kind that is off. Who holds it, and whether that
// machine is connected, is the one rule the start of monitoring goes by too (addressHolder,
// containers.ts), so a kind is off as the plan sees it: the answer in force, which once live is the
// saved one, and an edit of step 2 that is not saved yet moves nothing.
function addressOf(s: NetworkAgentState, kind: DataKind): AddressInfo | null {
  const held = addressHolder(s, kind)
  if (held === null) return null
  return { address: addressText(s, kind), holder: held.name, live: held.connected }
}

// The flow and syslog addresses: one per kind of data that is on, and null for a kind that is off.
export function addresses(
  s: NetworkAgentState,
): { flow: AddressInfo | null; syslog: AddressInfo | null } {
  return { flow: addressOf(s, 'flow'), syslog: addressOf(s, 'syslog') }
}

// A machine in a diagram: its name, or null while the machine that will take its place has not
// joined, and the share of the load it takes, in the words its card uses (machineShare,
// containers.ts).
export interface RoutedMachine {
  name: string | null
  share: string
}

// What the diagram of one kind of data draws, from the devices to New Relic: `address` and who
// holds it, `machines` with their share, and `total`, the load they carry together. `group` is one
// line for all the machines when there are many, to draw in place of a box for each. `next` is the
// machine drawn dashed, which would join only if volume grew, and the volume it joins at.
export interface Routing {
  total: string
  address: AddressInfo
  machines: RoutedMachine[]
  group: string | null
  next: string
}

// The most machines a diagram draws one by one: a kind that takes more is drawn as a group.
const MOST_DRAWN = 3

// A load of flow or syslog as the screen says it: "12,000 records a second", or what a Yes whose
// volume can't be read says (the same words as the provision table and the machine's card).
function perSecondText(n: number | null, noun: string): string {
  return n === null ? NO_VOLUME : `${countOf(n, noun)} a second`
}

// What the diagram of a kind of data draws, or null for a kind that is off. Every machine of a kind
// takes the same share, the load over the machines the plan needs (1,500 for Acme's 8 flow
// machines), whichever of them have joined. `machines` is one box for each machine of a plan of up
// to MOST_DRAWN, a machine still to join having no name; a bigger plan is drawn by `group`, and its
// `machines` are the ones that have joined, so the list is never as long as a mistyped volume could
// make the plan. A kind is sized by its volume as entered, not by the devices found, so the diagram
// stands while a discovery runs. `next` is the volume the machines now planned take, which is where
// one more joins.
export function routing(s: NetworkAgentState, kind: DataKind): Routing | null {
  const address = addressOf(s, kind)
  if (address === null) return null
  const { noun, perMachine } = KINDS[kind]
  const load = roleLoads(s)[kind]
  const need = roleNeeds(s)[kind]
  const each = load === null ? null : Math.round(load / need)
  const share = perSecondText(each, noun)
  const joined = s.fleet.roles[kind].slice(0, need)
  const grouped = need > MOST_DRAWN
  const drawn = grouped ? joined.length : need
  return {
    total: perSecondText(load, noun),
    address,
    machines: Array.from({ length: drawn }, (_, slot) => ({ name: joined[slot] ?? null, share })),
    group: grouped && each !== null
      ? `${countOf(need, 'machine')} · ~${countOf(each, noun)} a second each`
      : null,
    next: `joins when volume passes ~${countOf(need * perMachine, noun)} a second`,
  }
}
