import { POLLED_OUTSIDE_IDS } from '../data/sampleData'
import type { NetworkAgentAccount, NetworkAgentState } from '../types'
import { foundDevices } from './discovery'
import { exclusionOf, monitoredPingResponders } from './exclusions'
import { oncePerState } from './memo'
import { setupView } from './setups'
import { formatCount } from './targets'

// Which devices a setup monitors that another agent monitors too, and which agent. Nothing stops
// two setups from monitoring the same device, and nothing is taken from either: each monitors,
// counts and sizes for it, and the customer is warned, in step 4 ("Also monitored by Acme Retail –
// Lab") and on the Overview. No setup knows what the others hold, so this is worked out from the
// account as a whole and not from a view of one setup. Besides the customer's other setups there
// is an agent outside them, which polls the sample's 2 routers (POLLED_OUTSIDE_IDS) from the start.
// Every function here is pure.

// How the agent outside the customer's setups reads in "Also monitored by …".
export const OUTSIDE_AGENT = 'an agent outside your setups'

// What step 4 calls the devices that more than one agent monitors: the fourth choice of its Show, and the
// words that step 2 promises their devices will show.
export const MONITORED_BY_SEVERAL = 'Monitored by more than one agent'

// The devices a setup monitors that another agent does too, by device id, each with who the others
// are: "Acme Retail – Lab", "Acme Retail – Lab and an agent outside your setups". In the order the
// setup found them.
export type AlsoBy = ReadonlyMap<string, string>

// The devices a setup monitors: those it has found, by the answers of its step 2 in force
// (foundDevices reads the discovery's snapshot, so an edit that is pending until the customer
// applies it changes nothing yet), that no rule or exclusion of its own takes out, live or not, and
// the devices that answer only ping that it monitors with ping only. In the order found, and as a
// set to ask in, and their addresses as a set too (the traps' senders are asked by address).
interface Monitored {
  readonly order: readonly string[]
  readonly has: ReadonlySet<string>
  readonly ips: ReadonlySet<string>
}

// Kept for each stored setup object. A setup stored in an account is never changed once it is
// made, and another setup's tick makes a new account but not a new object for the setups it leaves
// alone, so the devices of each are worked out once however often the account changes. What a
// setup monitors does not depend on the profiles that setupView lays in, so the account's
// changing profiles does not change it either.
const monitoredOf = new WeakMap<NetworkAgentState, Monitored>()

function monitoredBy(a: NetworkAgentAccount, setup: NetworkAgentState): Monitored {
  let kept = monitoredOf.get(setup)
  if (kept === undefined) {
    const view = setupView(a, setup)
    // A device that answers only ping is no device found, yet a setup that monitors it with ping only
    // monitors it as much as any other, so two setups that do both warn of it. They come after the
    // inventory's devices, as step 4 lists them.
    const devices = [
      ...foundDevices(view).filter((device) => exclusionOf(view, device).kind === 'monitored'),
      ...monitoredPingResponders(view),
    ]
    const order = devices.map(({ id }) => id)
    kept = { order, has: new Set(order), ips: new Set(devices.map(({ ip }) => ip)) }
    monitoredOf.set(setup, kept)
  }
  return kept
}

// Names as a sentence reads them: "A", "A and B", "A, B and C".
function joined(names: readonly string[]): string {
  if (names.length < 2) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

// Whether two maps hold the same entries in the same order.
function sameEntries(x: AlsoBy, y: AlsoBy): boolean {
  if (x.size !== y.size) return false
  const theirs = y.entries()
  for (const [id, names] of x) {
    const next = theirs.next()
    if (next.done === true || next.value[0] !== id || next.value[1] !== names) return false
  }
  return true
}

// What is kept for an account: the answer for each setup that asked, under its id. An account is
// never changed once it is made, and the memory of it goes when the account does, so a screen that
// asks on every render costs a lookup and not another pass over the devices. Only `alsoMonitoredBy`
// changes it.
const keptOf = new WeakMap<NetworkAgentAccount, Map<string, AlsoBy>>()

// The last answer handed out for each setup id, whatever the account. Step 4's table of a setup is
// kept for the map it was built with, so a new map would rebuild its 10,214 rows. Another setup's
// tick makes a new account though what this setup shares has not changed, and then this setup is
// handed the map it had.
const lastOf = new Map<string, AlsoBy>()

// The answer for an id that no setup has, shared because nothing can change it.
const NOTHING: AlsoBy = new Map()

// The devices this setup monitors that another agent monitors too, by id, each with the others'
// names: the other setups that monitor it, in the order the setups were added, and then the agent
// outside the setups if it polls the device. A device that this setup or the other excludes is not
// in it: only a device both monitor is, and excluding it in either setup is how the customer ends
// it. It is the very map for the same account and setup while the account lasts, and for another
// account the very map the setup last had when it holds the same entries in the same order, so it
// is read-only. An id that no setup has gets an empty one.
export function alsoMonitoredBy(a: NetworkAgentAccount, setupId: string): AlsoBy {
  const asked = a.setups.find(({ id }) => id === setupId)
  if (asked === undefined) return NOTHING
  let kept = keptOf.get(a)
  if (kept === undefined) {
    kept = new Map()
    keptOf.set(a, kept)
  }
  const known = kept.get(setupId)
  if (known !== undefined) return known

  const others = a.setups
    .filter(({ id }) => id !== setupId)
    .map((other) => ({ name: other.name, has: monitoredBy(a, other).has }))
  const map = new Map<string, string>()
  for (const id of monitoredBy(a, asked).order) {
    const names = others.filter(({ has }) => has.has(id)).map(({ name }) => name)
    if (POLLED_OUTSIDE_IDS.includes(id)) names.push(OUTSIDE_AGENT)
    if (names.length > 0) map.set(id, joined(names))
  }
  const last = lastOf.get(setupId)
  const answer = last !== undefined && sameEntries(last, map) ? last : map
  lastOf.set(setupId, answer)
  kept.set(setupId, answer)
  return answer
}

// One device of the list the Overview shows: the device and who else monitors it.
export interface SharedDeviceRow {
  id: string
  hostname: string
  ip: string
  alsoBy: string
}

// The rows for a state and the map of its shared devices, in the order the devices were found. A
// map comes from the account and not the state, so the rows are kept for the state and then for
// the map (as excludeRows keeps its tables), and go when either does. A state asked about with the
// map of another setup finds the devices the two have in common.
const rowsOf = oncePerState((s: NetworkAgentState) => {
  const known = new WeakMap<AlsoBy, ReadonlyArray<Readonly<SharedDeviceRow>>>()
  return (alsoBy: AlsoBy): ReadonlyArray<Readonly<SharedDeviceRow>> => {
    let rows = known.get(alsoBy)
    if (rows === undefined) {
      // The devices that answer only ping come after the devices found, as monitoredBy puts them, and
      // read as step 4's row reads one: the address is the hostname.
      const responders = monitoredPingResponders(s).map(({ id, ip }) => ({ id, hostname: ip, ip }))
      const subjects = [...foundDevices(s), ...responders]
      rows = subjects.flatMap(({ id, hostname, ip }) => {
        const names = alsoBy.get(id)
        return names === undefined ? [] : [{ id, hostname, ip, alsoBy: names }]
      })
      known.set(alsoBy, rows)
    }
    return rows
  }
})

// The devices of a setup that another agent monitors too, each with who else monitors it, in the
// order the setup found them, and then the devices that answer only ping that it monitors with
// ping only and another agent does too. The same state and map give back the very same array, so a screen
// can ask on every render. The array and its rows are shared, so they are read-only.
export function sharedDeviceRows(
  s: NetworkAgentState,
  alsoBy: AlsoBy,
): ReadonlyArray<Readonly<SharedDeviceRow>> {
  return rowsOf(s)(alsoBy)
}

// The line step 4 and the Overview show above the list: how many devices are shared, and that each
// agent that monitors one sends its data, so the customer is sent it more than once.
export function alsoMonitoredLine(n: number): string {
  return n === 1
    ? `${formatCount(n)} device is also monitored by another agent · its data is sent once by each`
    : `${formatCount(n)} devices are also monitored by another agent · their data is sent once by each`
}

// The addresses that sent traps and no device of the setup monitors (`devices.traps.unknownSenders`),
// less any that another setup in the account monitors, in the order they sent: what New devices lists
// and the Overview counts. A trap from such an address is tied to its device all the same, in the
// setup that monitors it, so it is no unknown sender to review here. A device that the other setup
// excludes, or has not found, is not one it monitors. Like alsoMonitoredBy it asks the account, which
// knows the other setups, and not the setup's own state, which knows none; the senders are those of
// the state it is given, which may be a view of the setup the account stores. A new list each time.
export function trapSendersToList(a: NetworkAgentAccount, s: NetworkAgentState): string[] {
  const { unknownSenders } = s.devices.traps
  if (unknownSenders.length === 0) return []
  const others = a.setups.filter(({ id }) => id !== s.id).map((other) => monitoredBy(a, other).ips)
  return unknownSenders.filter((address) => !others.some((ips) => ips.has(address)))
}
