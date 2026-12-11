import type { NetworkAgentState } from '../types'
import { carriedSnmpLoads } from './clusterPlan'
import { addressNumber } from './inventory'
import {
  COLLECTOR_CAPACITY, COLLECTOR_LIMIT, capacityAtLoads, capacityAtSettings, monitoredLoads,
  snmpLoadsOutsideClusters, totalLoad,
} from './load'
import type { LoadedDevice } from './load'
import { oncePerState } from './memo'
import { buildUnits, homeOf, packUnits, splitsOf, sumOf } from './packing'
import type { PlanSplit, PlanUnit } from './packing'

// Step 6, "Go live": the ranges of addresses the collector plan is built from. A collector takes
// whole subnets where it can, so the plan packs ranges and not single devices. Each range is a unit:
// the SNMP devices that sit in it, and what they load together. The devices are grouped by the
// range they sit in (a block of stores, the HQ's subnet, a data center's, or a /24), but the range
// a unit shows can be narrower than that group: see shownBlock in packing.ts, which holds how
// ranges are cut and packed. Nothing here is saved. The units are worked out from
// setupSnmpLoads, so changing a polling interval or the metrics of a profile in step 4
// changes them too, and a device that is only pinged or sits in a cluster is in none of them (a
// cluster's devices are packed by clusterPlan.ts, with the same buildUnits and packUnits), unless a
// cluster added or widened after go live carries it over until its machine connects. Every
// function here is pure. The units of a state are worked out in one pass and kept for as long as
// the state lives.

// The range a device with this address is kept in, as a CIDR: 10.64.21.14 is in the block of
// stores "10.64.20.0/22", 10.10.25.3 in the HQ's "10.10.24.0/22", 10.10.3.9 in the data center's
// "10.10.0.0/20", and 10.200.1.7, which nothing holds, in its own "10.200.1.0/24". This is the
// range that groups the device, not always the range its unit shows: when only some stores of a
// block are monitored, the unit shows the smaller range that covers them. An address that is not
// an address stops with an error.
export function unitCidrOf(ip: string): string {
  return homeOf(addressNumber(ip)).cidr
}

// What the setup's own SNMP machines carry: the devices polled with SNMP that sit in no cluster, and
// the ones a cluster added or widened after go live has taken that are still carried over until its
// machine for their block connects (carriedOver, clusterPlan.ts): the machines that polled them keep
// polling them. In the order the devices were found, as the loads of the state are. The devices that
// are only pinged are for the Ping only machines, and the ones in a cluster whose machine is in are
// for its machines, so neither is here. Worked out once for each state and shared, so read-only.
const setupSnmpLoads = oncePerState((s): ReadonlyArray<Readonly<LoadedDevice>> => {
  const outside = snmpLoadsOutsideClusters(s)
  const carried = carriedSnmpLoads(s)
  if (carried.length === 0) return outside
  const taken = new Set([...outside, ...carried])
  return monitoredLoads(s).filter((entry) => taken.has(entry))
})

// The units of the devices the setup's SNMP machines carry (setupSnmpLoads), for collectors that take
// COLLECTOR_LIMIT each.
function buildPlanUnits(s: NetworkAgentState): ReadonlyArray<Readonly<PlanUnit>> {
  return buildUnits(setupSnmpLoads(s), COLLECTOR_LIMIT)
}

// The units of a state, in address order. They are worked out once for each state, so a screen that
// asks on every render does not group the devices again. The array and its entries are shared by
// everyone who asks about the state, so they are read-only. There are none until a device is found.
export const planUnits = oncePerState(buildPlanUnits)

// The collector plan: the units packed into collectors. A collector takes whole units where it can,
// so several small subnets share one collector and a subnet is split across collectors only when it
// is alone bigger than one collector can take (buildUnits has already halved those). The plan is
// worked out from the units, so changing a polling interval or the metrics of a profile in step 4
// re-sizes it. The plan is shared by everyone who asks about the state, so it is read-only.

// One collector of the plan: the ranges it takes and the devices in them.
export interface PlannedCollector {
  // "collector-1", numbered in the order of the plan.
  readonly id: string
  // The name the screens show: "Collector 1".
  readonly name: string
  // The ranges it takes, in address order.
  readonly ranges: ReadonlyArray<Readonly<PlanUnit>>
  // How many SNMP devices are in those ranges, and what they load together.
  readonly devices: number
  readonly load: number
}

// The plan for the SNMP devices of a state.
export interface CollectorPlan {
  // How many devices the plan covers (the monitored ones among those found that are polled with
  // SNMP, not the ones only pinged), and what they load together.
  readonly devices: number
  readonly load: number
  // How many devices one collector can take at the settings now.
  readonly capacity: number
  // The SNMP collectors, in the order of their first range's address. There are none while nothing
  // is monitored.
  readonly collectors: ReadonlyArray<Readonly<PlannedCollector>>
  // The ranges that are split across collectors, in address order.
  readonly splits: ReadonlyArray<Readonly<PlanSplit>>
  // What the plan would be if every device were polled half as often: one collector could take
  // `capacity` devices, and `collectors` of them would do the work. With no SNMP device the
  // capacity is twice the 1,030 it is now.
  readonly whatIf: { readonly capacity: number; readonly collectors: number }
}

// A group of units from packUnits as the collector it makes, which is number `place` of the plan,
// counting from 1.
function collectorOf(ranges: PlanUnit[], place: number): PlannedCollector {
  return {
    id: `collector-${place}`,
    name: `Collector ${place}`,
    ranges,
    devices: sumOf(ranges, ({ devices }) => devices),
    load: totalLoad(ranges),
  }
}

// What the plan would be if every device were polled half as often. An SNMP device then loads half
// as much, so a collector could take twice the devices and fewer of them would be needed. It takes
// the loads of the SNMP devices only: a device that is only pinged is on no collector, and its load
// does not follow its interval (PING_LOAD) in any case. The units are made again from the new loads
// before they are packed, so a range that was too big for one collector and no longer is stays
// whole, and nothing is split that no longer needs to be. With no devices, or none that loads
// anything, capacityAtLoads has no load to divide by and gives the plain capacity, so the what-if
// gives twice that, as it does in every other state.
function whatIfOf(loads: ReadonlyArray<Readonly<LoadedDevice>>): CollectorPlan['whatIf'] {
  const slowed = loads.map((entry) => ({ ...entry, load: entry.load / 2 }))
  const anythingLoads = totalLoad(slowed) > 0
  return {
    capacity: anythingLoads ? capacityAtLoads(slowed) : 2 * COLLECTOR_CAPACITY,
    collectors: packUnits(buildUnits(slowed, COLLECTOR_LIMIT), COLLECTOR_LIMIT).length,
  }
}

// The plan for the SNMP devices of a state that sit in no cluster, and the ones carried over from a
// cluster whose machine is not in yet: its units packed into collectors.
function buildCollectorPlan(s: NetworkAgentState): CollectorPlan {
  const loads = setupSnmpLoads(s)
  const units = planUnits(s)
  return {
    devices: loads.length,
    load: totalLoad(loads),
    capacity: capacityAtSettings(s),
    collectors: packUnits(units, COLLECTOR_LIMIT).map((ranges, i) => collectorOf(ranges, i + 1)),
    splits: splitsOf(units),
    whatIf: whatIfOf(loads),
  }
}

// The plan of a state. It is worked out once for each state, so a screen that asks on every render
// does not pack the devices again. The plan and everything in it is shared by everyone who asks
// about the state, so it is read-only. With no device polled with SNMP there are no collectors, and
// no splits. It covers the devices in no cluster, and those carried over from a cluster (carriedOver)
// until its machine connects: each cluster has its plan for all its devices (clusterPlans).
export const collectorPlan = oncePerState(buildCollectorPlan)
