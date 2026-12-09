import { FIRST_MACHINE } from '../data/sampleData'
import type { Machine, MonitorState, NetworkAgentState, UpgradeState } from '../types'
import { collectorKey } from './collectorKeys'
import { listenersInForce } from './discovery'
import { oncePerState } from './memo'
import { collectorPlan } from './plan'
import type { PlannedCollector } from './plan'

// Step 6, "Go live": the machines the plan of collectors needs, and the machine each collector runs
// on. Only the machines that have joined are saved (NetworkAgentState.machines). What the plan
// needs and where each collector runs is worked out each time from the plan, those machines and
// the listeners in force (listenersInForce), so changing a polling interval or the metrics of a
// profile in step 4 re-sizes it. Once monitoring has started, a re-size leaves a collector that is
// running on the machine it runs on, as long as its ranges are still in the plan and every machine
// stays within one of the number it is meant to take (shareOut): the keys that are saved for the
// started collectors (collectorKeys.ts) say where each one runs. A machine that can't run
// collectors right now (one being upgraded, or one that has stopped responding) sends its
// collectors to the other machines that have room, the ones that already run on one of them first,
// and the ones that find none wait. Every function here is pure. The placement of a state is worked
// out in one pass and kept for as long as the state lives.

// An amount of CPU and memory: what a collector or a listener takes of a machine, or what a
// machine has.
export interface Size {
  readonly vcpu: number
  readonly memoryGb: number
}

// What one collector takes of a machine.
export const COLLECTOR_SIZE: Size = { vcpu: 0.75, memoryGb: 1.5 }

// What a machine the plan asks the customer to add has: 4 vCPU and 8 GB.
export const NEW_MACHINE_SIZE: Size = { vcpu: 4, memoryGb: 8 }

// The most machines the demo lets the customer add up to, the first one included.
export const MAX_MACHINES = 9

// Nothing taken: the size of the listeners on a machine that runs none.
const NOTHING: Size = { vcpu: 0, memoryGb: 0 }

// What each listener takes of the first machine while step 2 has it on.
const FLOW_LISTENER: Size = { vcpu: 0.75, memoryGb: 1 }
const SYSLOG_LISTENER: Size = { vcpu: 0.5, memoryGb: 1 }

// The sum of the numbers. The fleet view (fleet.ts) adds up with this too.
export const sumOf = (numbers: ReadonlyArray<number>): number =>
  numbers.reduce((sum, n) => sum + n, 0)

// The sizes added up.
function together(sizes: ReadonlyArray<Size>): Size {
  return {
    vcpu: sumOf(sizes.map(({ vcpu }) => vcpu)),
    memoryGb: sumOf(sizes.map(({ memoryGb }) => memoryGb)),
  }
}

// What the listeners in force take together (listenersInForce), all of them on the first machine.
// Nothing is taken while flow and syslog are both off.
export function listenerSize(monitor: Pick<MonitorState, 'flow' | 'syslog'>): Size {
  const running: Size[] = []
  if (monitor.flow) running.push(FLOW_LISTENER)
  if (monitor.syslog) running.push(SYSLOG_LISTENER)
  return together(running)
}

// What the listeners take of the machine in place `i`, counting from 0 in the order the machines
// joined: all of them (`listeners`, from listenerSize) on the first machine, and nothing on any
// other. This is the one place that says where the listeners run, so what a machine holds and how
// full its card says it will be cannot disagree.
function listenersAt(i: number, listeners: Size): Size {
  return i === 0 ? listeners : NOTHING
}

// How far apart two amounts can be and still be the same. Sizes are sums of decimals, and a
// computer adds those with a little noise: 1.15 - 0.4 comes to 0.7499999999999999. The noise is far
// under this, and sizes that really differ are far over it.
const SIZE_TOLERANCE = 1e-9

// How many whole `each` fit in `room`, allowing for the noise of adding decimals. If there is no
// room, or less than none, then none fit.
function fits(room: number, each: number): number {
  return Math.max(0, Math.floor(room / each + SIZE_TOLERANCE))
}

// How many collectors a machine of this size holds beside these listeners: as many as both its CPU
// and its memory have room for once the listeners have taken theirs. A machine that runs no
// listeners has them at 0 vCPU and 0 GB.
export function collectorsHeld(size: Size, listeners: Size): number {
  return Math.min(
    fits(size.vcpu - listeners.vcpu, COLLECTOR_SIZE.vcpu),
    fits(size.memoryGb - listeners.memoryGb, COLLECTOR_SIZE.memoryGb),
  )
}

// One machine of the plan: one that has joined, or one the customer still has to add.
export interface MachinePlan {
  // The name it joined with, or "Machine 2", "Machine 3" by its place in the list for one that is
  // still needed.
  readonly name: string
  readonly vcpu: number
  readonly memoryGb: number
  readonly joined: boolean
  // The collectors the plan gives it, in the order of the plan: "collector-4", "collector-5", …
  // Before monitoring starts they follow one another in the plan. After it a machine keeps the ones
  // that already run on it, so they may not. They run on it unless it can't run collectors right
  // now (see Placement.moved).
  readonly collectorIds: ReadonlyArray<string>
  // Whether it runs the listeners in force. Only the first machine does, and only while there is a
  // listener on.
  readonly listeners: boolean
  // How full it will be, as a whole percent: the larger of the share of its CPU and the share of
  // its memory that its collectors and listeners take.
  readonly loadPercent: number
}

// Where a collector of a machine that can't run collectors right now went: `from` is the machine
// the plan put it on, and `to` is the machine that runs it instead, or null while it waits for one.
// The collector may have been running on `to` already, and never on `from`: after a machine joins,
// the plan can give the machine that is away a collector that runs on another machine, and it stays
// there.
export interface Move {
  readonly from: string
  readonly to: string | null
}

// Where the collectors of the plan run. The placement is shared by everyone who asks about the
// state, so it is read-only.
export interface Placement {
  // The machines that have joined, in the order they joined, then the ones still needed. Every
  // machine that has joined is here, whether or not it can run collectors right now, and each one
  // has the collectors the plan gives it and the load that comes with them. Where the collectors
  // run right now is `machineOf`.
  readonly machines: ReadonlyArray<MachinePlan>
  // The machine each collector runs on right now, by the collector's id: the name of a machine that
  // has joined, or null for a collector that waits, because its machine has not joined yet or
  // because its machine can't run it right now and no other machine has room for it.
  readonly machineOf: Readonly<Record<string, string | null>>
  // How many machines the plan needs (the fewest that hold every collector, and at least the first
  // one, which runs the listeners), and the vCPU of those machines together.
  readonly needed: number
  readonly neededVcpu: number
  // Whether one more machine than the plan needs is still to be added, for failover: while fewer
  // than `needed + 1` machines have joined.
  readonly recommendFailover: boolean
  // How many devices can start now: the ones on collectors that have a machine.
  readonly startNow: number
  // The collectors of the machines that can't run collectors right now (isMachineAvailable), by the
  // collector's id: where the plan put each, and where it runs instead (`machineOf` says the same).
  // Empty while every machine is available, and then every collector runs where the plan put it.
  readonly moved: Readonly<Record<string, Readonly<Move>>>
}

// How much of what a machine has the work takes, as a fraction. A machine that has none of it is
// full as soon as anything is asked of it, and idle while nothing is. The fleet view (fleet.ts)
// reads a machine's CPU and memory with this too, so they stay in step with its planned load.
export function shareOf(takes: number, has: number): number {
  if (has > 0) return takes / has
  return takes > 0 ? 1 : 0
}

// How full a machine of this size will be with `count` collectors and these listeners: the larger
// of the share of its CPU and the share of its memory that they take, as a whole percent.
function loadPercentOf(size: Size, count: number, listeners: Size): number {
  const vcpu = listeners.vcpu + count * COLLECTOR_SIZE.vcpu
  const memoryGb = listeners.memoryGb + count * COLLECTOR_SIZE.memoryGb
  return Math.round(100 * Math.max(shareOf(vcpu, size.vcpu), shareOf(memoryGb, size.memoryGb)))
}

// How many collectors the machine in place `i` has in a sharing so far. A sharing is the place of
// the machine each collector goes to, by the place of the collector in the plan, or -1 while it has
// none.
const takenBy = (machineAt: ReadonlyArray<number>, i: number): number =>
  machineAt.filter((at) => at === i).length

// The collectors that keep running where they run. Before monitoring starts, none do. Once it has,
// each machine that has joined in turn, in the order they joined, keeps the collectors saved under
// its name (collectorKey) whose ranges are still in the plan, up to `limits[i]` of them. If more
// run on it, it keeps the ones the plan would give it by place first (the first `counts[0]`
// collectors of the plan, then the next `counts[1]`, and so on), then the others, each in the order
// of the plan. What it does not keep is left for the others. Gives the sharing so far, with -1 for
// those.
function keepRunning(
  s: NetworkAgentState,
  collectors: ReadonlyArray<PlannedCollector>,
  counts: ReadonlyArray<number>,
  limits: ReadonlyArray<number>,
): number[] {
  const machineAt = collectors.map(() => -1)
  if (!s.golive.started) return machineAt
  const ends = counts.map((_count, i) => sumOf(counts.slice(0, i + 1)))
  const homeOf = (k: number): number => ends.findIndex((end) => k < end)
  s.machines.forEach(({ name }, i) => {
    const running = collectors.flatMap((collector, k) =>
      machineAt[k] === -1 && s.golive.collectors[collectorKey(collector, name)] !== undefined
        ? [k]
        : [],
    )
    const own = running.filter((k) => homeOf(k) === i)
    const others = running.filter((k) => homeOf(k) !== i)
    for (const k of [...own, ...others].slice(0, limits[i])) machineAt[k] = i
  })
  return machineAt
}

// Gives the collectors that have no place yet (-1 in `machineAt`) to the machines, in the order of
// the plan, machine by machine: the machine in place `i` takes the next `takes[i]` of them.
function handOut(machineAt: number[], takes: ReadonlyArray<number>): void {
  const unplaced = machineAt.flatMap((at, k) => (at === -1 ? [k] : []))
  let next = 0
  takes.forEach((take, i) => {
    for (const k of unplaced.slice(next, next + take)) machineAt[k] = i
    next += take
  })
}

// The steady sharing (see shareOut), or null when monitoring has not started or the steady sharing
// is not fair. `takes[i]` is how many of the collectors that are not kept the machine in place `i`
// takes, worked out one collector at a time from how far below its count each machine is.
function steadySharing(
  s: NetworkAgentState,
  collectors: ReadonlyArray<PlannedCollector>,
  counts: ReadonlyArray<number>,
  holds: ReadonlyArray<number>,
): number[] | null {
  if (!s.golive.started) return null
  const machineAt = keepRunning(s, collectors, counts, holds)
  const kept = counts.map((_count, i) => takenBy(machineAt, i))
  const takes = counts.map(() => 0)
  for (let left = takenBy(machineAt, -1); left > 0; left--) {
    const below = counts.map((count, i) => count - kept[i] - takes[i])
    const furthest = Math.max(...below)
    const at =
      furthest > 0
        ? below.indexOf(furthest)
        : holds.findIndex((held, i) => held - kept[i] - takes[i] > 0)
    if (at === -1) return null
    takes[at] += 1
  }
  const fair = s.machines.every((_machine, i) => Math.abs(counts[i] - kept[i] - takes[i]) <= 1)
  if (!fair) return null
  handOut(machineAt, takes)
  return machineAt
}

// Shares the collectors of the plan out to the machines, in the order of the machines: the machine
// in place `i` is meant to take `counts[i]` of them (shareCounts) and holds `holds[i]`. Each
// machine comes back with its collectors in the order of the plan.
//
// Before monitoring starts, the first machine takes the first collectors of the plan, the next
// machine the ones after them, and so on. Once it has started, a collector that runs on a machine
// (its key under that machine's name is in golive.collectors, collectorKey) and whose ranges are
// still in the plan is left where it runs when that is fair: a move to another machine starts it
// again, and a move to a machine that has not joined stops it. A re-size can shift the counts by
// one without a collector changing, as the first machine runs the listeners, so turning flow or
// syslog off gives it room for one more and the counts go from 3 / 5 / 4 to 4 / 4 / 4. That must
// not move one. So once monitoring has started, a *steady* sharing is tried first:
//   1. Each machine keeps every collector it runs whose ranges are still in the plan, up to what
//      it holds (`holds`, the room shareCounts uses for it), not just up to its count. When it runs
//      more than it holds, it keeps the ones the plan would give it by place first, then the
//      others, each in the order of the plan.
//   2. The collectors that are not kept, the new and the changed ones and those left over, go to
//      the machines one at a time: to the one furthest below its count, a tie going to the earlier
//      machine, and when none is below its count, to the first one with room left. The ones that
//      fall to a machine are the next in the order of the plan, machine by machine.
//   3. It is kept only if it is fair: every machine that has joined ends up within one collector
//      of its count, neither more than one below it nor more than one above.
// If it is not fair, today's sharing is used (evenSharing): a machine keeps what it runs only up to
// its count, and the rest take the places that are left. So a machine that joins after the start
// (it runs nothing and is meant to take several), a replacement for a failed machine, and a saved
// state that is far from the counts all get the full share, while a small shift moves nothing. A
// collector that was lent to another machine while its own upgraded is a collector like any
// other: when that machine is back within one of its count the lent collector stays where it was
// lent, so it starts no more than once. The steady sharing leaves the collectors that run exactly
// as it places them, so the next tick shares them the same way.
function shareOut(
  s: NetworkAgentState,
  collectors: ReadonlyArray<PlannedCollector>,
  counts: ReadonlyArray<number>,
  holds: ReadonlyArray<number>,
): PlannedCollector[][] {
  const machineAt =
    steadySharing(s, collectors, counts, holds) ?? evenSharing(s, collectors, counts)
  return counts.map((_count, i) => collectors.filter((_collector, k) => machineAt[k] === i))
}

// Today's sharing: each machine keeps the collectors that run on it up to its count only, and every
// other collector takes the places that are left, in the order of the plan, machine by machine. The
// place of the machine each collector goes to comes back, by the place of the collector in the
// plan.
function evenSharing(
  s: NetworkAgentState,
  collectors: ReadonlyArray<PlannedCollector>,
  counts: ReadonlyArray<number>,
): number[] {
  const machineAt = keepRunning(s, collectors, counts, counts)
  handOut(machineAt, counts.map((count, i) => count - takenBy(machineAt, i)))
  return machineAt
}

// The size of the machine in place `i`, counting from 0: one that has joined, else a new one that
// the plan still needs. Round 1's plan was made for a first machine of NEW_MACHINE_SIZE, which holds
// the listeners and 3 collectors, and the first machine is 1 vCPU / 1 GB now like every other
// (FIRST_MACHINE). Until round 1's collector plan is removed, the plan sizes a first machine of that
// default as it was made to, so the collectors and listeners it places do not move; the machine's own
// card and the preflight say 1 vCPU / 1 GB. A first machine of any other size is sized as it is. This
// goes with the plan.
export function sizeAt(s: NetworkAgentState, i: number): Size {
  if (i >= s.machines.length) return NEW_MACHINE_SIZE
  const machine = s.machines[i]
  const isDefaultFirst =
    i === 0 && machine.vcpu === FIRST_MACHINE.vcpu && machine.memoryGb === FIRST_MACHINE.memoryGb
  return isDefaultFirst ? NEW_MACHINE_SIZE : machine
}

// How many collectors the machine in place `i` holds beside the listeners that run on it.
function heldAt(s: NetworkAgentState, i: number, listeners: Size): number {
  return collectorsHeld(sizeAt(s, i), listenersAt(i, listeners))
}

// How many machines the plan needs, and how many collectors each machine takes, when the plan has
// `collectorCount` collectors. The plan needs the fewest machines that hold every collector, and at
// least the first. The machines are the ones that have joined, in the order they joined, then the
// ones the plan still needs, which are new machines of NEW_MACHINE_SIZE. The first machine also
// runs the listeners, so it holds fewer collectors.
//
// Each machine in turn takes a share of the collectors: the collectors left divided by the
// machines left, rounded up. The machines that have joined share the work among themselves first,
// so a machine that has joined is not kept below what it holds by machines that are not there yet,
// and what fits now can start now. Whatever they cannot hold goes to the machines still needed,
// which share it the same way. A machine takes no more than it holds, and no fewer than the
// machines after it need it to, so that every collector gets a place. That fixes how many each
// machine is meant to take, from the number of collectors alone, and `shareOut` says which ones
// (once monitoring has started it may leave a machine one more or one fewer). Every machine that
// has joined is taken to be available here: `placement` moves the collectors of the ones that are
// not. `holds` is what each machine holds (heldAt), which `shareOut` needs as well.
function shareCounts(
  s: NetworkAgentState,
  collectorCount: number,
): { needed: number; counts: number[]; holds: number[] } {
  const listeners = listenerSize(listenersInForce(s))
  const joinedMachines = s.machines

  // The machines the plan needs: the first, and then one more at a time until they hold every
  // collector. With no collector the first is still needed, for the listeners.
  let needed = 1
  let room = heldAt(s, 0, listeners)
  while (room < collectorCount) {
    room += heldAt(s, needed, listeners)
    needed += 1
  }

  // The machines the work is shared over: those that have joined, even if the plan needs fewer, and
  // those it still needs. `holdsAfter[i]` is what the machines after the one in place `i` hold.
  const total = Math.max(joinedMachines.length, needed)
  const holds = Array.from({ length: total }, (_, i) => heldAt(s, i, listeners))
  const holdsAfter = holds.map((_, i) => sumOf(holds.slice(i + 1)))

  // How many collectors each machine takes.
  const counts: number[] = []
  let placed = 0
  for (let i = 0; i < total; i++) {
    const left = collectorCount - placed
    const sharedWith = (i < joinedMachines.length ? joinedMachines.length : total) - i
    const share = Math.ceil(left / sharedWith)
    const count = Math.min(holds[i], left, Math.max(share, left - holdsAfter[i]))
    counts.push(count)
    placed += count
  }
  return { needed, counts, holds }
}

// How full each machine that has joined would be, as a whole percent, if the plan had
// `collectorCount` collectors in place of the ones it has, shared out the way the plan shares them:
// the planned load that its card would show. They come in the order the machines joined, and the
// machines the plan still needs are not among them. How full a machine is depends only on how many
// collectors it takes, so which ones are not worked out. It is the number each machine is meant to
// take (shareCounts), so once monitoring has started a machine that runs one more or one fewer
// (shareOut) has a card that differs from this by that collector.
export function plannedLoadsWith(s: NetworkAgentState, collectorCount: number): number[] {
  const listeners = listenerSize(listenersInForce(s))
  const { counts } = shareCounts(s, collectorCount)
  return s.machines.map((_machine, i) =>
    loadPercentOf(sizeAt(s, i), counts[i], listenersAt(i, listeners)),
  )
}

// The plan's collectors placed on machines: how many each machine is meant to take (shareCounts),
// and which ones it takes (shareOut), which can be one more or one fewer once monitoring has
// started. Each machine that has joined comes with the collectors it takes and how full they make
// it, and the machines the plan still needs come after them.
function buildPlacement(s: NetworkAgentState): Placement {
  const { collectors } = collectorPlan(s)
  const listeners = listenerSize(listenersInForce(s))
  const joinedMachines = s.machines
  const { needed, counts, holds } = shareCounts(s, collectors.length)

  const machines: MachinePlan[] = []
  const machineOf: Record<string, string | null> = {}
  let startNow = 0
  shareOut(s, collectors, counts, holds).forEach((mine, i) => {
    const isJoined = i < joinedMachines.length
    const own = listenersAt(i, listeners)
    const name = isJoined ? joinedMachines[i].name : `Machine ${i + 1}`
    for (const { id } of mine) machineOf[id] = isJoined ? name : null
    if (isJoined) startNow += sumOf(mine.map(({ devices }) => devices))
    machines.push({
      name,
      vcpu: sizeAt(s, i).vcpu,
      memoryGb: sizeAt(s, i).memoryGb,
      joined: isJoined,
      collectorIds: mine.map(({ id }) => id),
      listeners: own.vcpu > 0 || own.memoryGb > 0,
      loadPercent: loadPercentOf(sizeAt(s, i), mine.length, own),
    })
  })

  return {
    machines,
    machineOf,
    needed,
    neededVcpu: sumOf(Array.from({ length: needed }, (_, i) => sizeAt(s, i).vcpu)),
    recommendFailover: joinedMachines.length < needed + 1,
    startNow,
    moved: {},
  }
}

// Whether a machine has stopped responding: the customer failed it (step 8) and its replacement has
// not joined yet. It says nothing about whether the machine has joined.
export function isMachineFailed(s: NetworkAgentState, name: string): boolean {
  return s.recovery.failed.includes(name)
}

// The machines that have stopped responding and left a collector with no machine to run on: at
// least one of their collectors found no room on the others (movedFrom has a null), so it waits.
// They are in the order of `recovery.failed`, which is the order they failed in. A failure whose
// collectors all found room is covered, and so is one with no collector to move and one named for a
// machine that has not joined. This is the one place that says whether a failure is covered: the
// banner (recovery.ts), the row's need for attention (summary.ts) and the problems of the Overview
// (fleetAlerts.ts) all ask it, so they never disagree.
export function uncoveredFailures(s: NetworkAgentState): string[] {
  return s.recovery.failed.filter((name) => movedFrom(s, name).includes(null))
}

// Whether a machine can run collectors right now. A machine that is being upgraded can't, until its
// upgrade is over, and one that has stopped responding can't, until it is replaced. A machine that
// fails while it is being upgraded stays unavailable when the upgrade is over. It says nothing
// about whether the machine has joined.
export function isMachineAvailable(s: NetworkAgentState, name: string): boolean {
  return s.upgrade.current !== name && !isMachineFailed(s, name)
}

// The plan's placement once the machines that can't run collectors right now have sent theirs
// elsewhere. `base` has every collector on the machine the plan gives it. The collectors the plan
// gives a machine that is not available go to the machines that are, which have only the room that
// is left: what each holds less the collectors the plan gives it already. They are placed in two
// passes. First, a collector that is saved under the name of an available machine, which means it
// runs there, stays on it if that machine has room. Without this, the plan could give the machine
// that is away a collector that runs on another machine (the plan shares the work again when a
// machine joins), and the collectors would trade places from one tick to the next and start again
// each time. Then the rest go, in the order of the plan, to the first machine that is available (in
// the order they joined) and still has room, and a collector that finds no room waits. Every other
// collector stays where the plan put it, and so do the machines of the plan: how many are needed,
// the dashed cards and the failover card count every machine that has joined, available or not.
function moveFromUnavailable(s: NetworkAgentState, base: Placement): Placement {
  const unavailable = new Set(
    s.machines.filter(({ name }) => !isMachineAvailable(s, name)).map(({ name }) => name),
  )
  if (unavailable.size === 0) return base

  // The room that each available machine has left, in the order they joined: what it holds (heldAt,
  // which is less for the first machine, as it runs the listeners) less what the plan gives it.
  const listeners = listenerSize(listenersInForce(s))
  const room: Array<{ name: string; left: number }> = []
  s.machines.forEach((machine, i) => {
    if (unavailable.has(machine.name)) return
    const held = heldAt(s, i, listeners)
    const has = base.machines[i].collectorIds.length
    room.push({ name: machine.name, left: Math.max(0, held - has) })
  })

  // The collectors that have to move, in the order of the plan, each with the machine the plan
  // gives it. One the plan puts on a machine that has not joined is not among them: it was not
  // running on a machine that went away.
  const { collectors } = collectorPlan(s)
  const leaving = collectors.flatMap((collector) => {
    const from = base.machineOf[collector.id]
    return from !== null && unavailable.has(from) ? [{ collector, from }] : []
  })

  // Takes one place from the first available machine (in the order they joined) that has room left
  // and suits, and says which machine it is, or null when there is none.
  const takePlace = (suits: (name: string) => boolean): string | null => {
    const machine = room.find(({ name, left }) => left > 0 && suits(name))
    if (machine === undefined) return null
    machine.left -= 1
    return machine.name
  }

  // Where each collector goes, by its id. In the first pass a collector saved under the name of an
  // available machine, which means it runs there, takes a place on that machine if there is one.
  // What is saved counts only once monitoring has started, as it does for the plan.
  const goesTo = new Map<string, string | null>()
  if (s.golive.started) {
    for (const { collector } of leaving) {
      const isSaved = (name: string): boolean =>
        s.golive.collectors[collectorKey(collector, name)] !== undefined
      const stays = takePlace(isSaved)
      if (stays !== null) goesTo.set(collector.id, stays)
    }
  }
  // In the second pass the rest take the places that are left, or null for the ones that find none.
  for (const { collector } of leaving) {
    if (!goesTo.has(collector.id)) goesTo.set(collector.id, takePlace(() => true))
  }

  const machineOf: Record<string, string | null> = { ...base.machineOf }
  const moved: Record<string, Move> = {}
  for (const { collector, from } of leaving) {
    const to = goesTo.get(collector.id) ?? null
    machineOf[collector.id] = to
    moved[collector.id] = { from, to }
  }

  // What can start now is the devices on the collectors that have a machine.
  const placed = collectors.filter(({ id }) => machineOf[id] !== null)
  return { ...base, machineOf, moved, startNow: sumOf(placed.map(({ devices }) => devices)) }
}

// The placement of a state: the plan's collectors on machines, and the moves of the collectors of
// a machine that can't run them right now. It is worked out once for each state, so a screen that
// asks on every render does not place the collectors again. The placement and everything in it is
// shared by everyone who asks about the state, so it is read-only.
export const placement = oncePerState((s) => moveFromUnavailable(s, buildPlacement(s)))

// Where the collectors of one machine went while it can't run collectors right now: one entry for
// each, in the order of the plan, which is the name of the machine that runs it now, or null while
// it waits for one. The list is empty for a machine that is available, for a name that is no machine
// that has joined, and for a machine that had no collector to send.
export function movedFrom(s: NetworkAgentState, name: string): Array<string | null> {
  return Object.values(placement(s).moved)
    .filter(({ from }) => from === name)
    .map(({ to }) => to)
}

// What the names of the machines the demo adds start with: the first machine's name without its
// number, "nyc-netagent-" for "nyc-netagent-01".
const NAME_BEFORE_NUMBER = FIRST_MACHINE.name.replace(/\d+$/, '')

// Round 1's "Add a machine", which the tests still use to build a fleet (the Demo's is now
// joinMachine, joining.ts): the next machine joins, named after the first (nyc-netagent-02, -03,
// …), with 4 vCPU / 8 GB and the first machine's Docker, connected. Once a new version of the
// Network Agent is on offer it joins on that version (upgradeOnJoin). Nothing happens before the
// first machine has connected, or once nine machines have joined, and the same state comes back.
export function addMachine(s: NetworkAgentState): NetworkAgentState {
  const count = s.machines.length
  if (count === 0 || count >= MAX_MACHINES) return s
  const machine: Machine = {
    name: `${NAME_BEFORE_NUMBER}${String(count + 1).padStart(2, '0')}`,
    ...NEW_MACHINE_SIZE,
    dockerVersion: FIRST_MACHINE.dockerVersion,
    status: 'connected',
  }
  const upgrade = upgradeOnJoin(s.upgrade, machine.name)
  return { ...s, machines: [...s.machines, machine], upgrade }
}

// The upgrade part when the machine `name` joins: one more machine (joinMachine, joining.ts, which
// the Demo's "Add a machine" runs, or round 1's addMachine), or the new machine that takes the
// place of one that stopped responding (joinReplacement, recovery.ts). The
// install command pulls the latest Network Agent, so once a new version is on offer a machine joins
// on it: it is done, and the offer does not come back for it. Before the offer there is no new
// version, and the same upgrade part comes back. So does a name that the upgrade holds already:
// the machine that a replacement takes the place of, if it was upgraded before it stopped
// responding, or in a save that was edited, a name before its machine joins. It keeps the place it
// has, as a name is in one place only.
export function upgradeOnJoin(upgrade: UpgradeState, name: string): UpgradeState {
  const { offered, queue, current, done } = upgrade
  const held = queue.includes(name) || current === name || done.includes(name)
  return offered && !held ? { ...upgrade, done: [...done, name] } : upgrade
}
