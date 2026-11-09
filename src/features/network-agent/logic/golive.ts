import type { NetworkAgentState } from '../types'
import { collectorKey } from './collectorKeys'
import { takeUnscannedAnswers } from './discovery'
import { placement } from './machines'
import { oncePerState } from './memo'
import { collectorPlan } from './plan'

// Step 6, "Go live": starting the collectors of the plan, and how far each one has come up. Only
// the customer's choices are saved (NetworkAgentState.golive in types.ts): whether they pressed
// "Start monitoring", and how many ticks each started collector has had. The plan itself is worked
// out each time from the devices found, how they are monitored and the machines that have joined,
// so this file only asks it where each collector runs. It must not import the store or the
// normalizers: the normalizer of the go-live state imports STARTING_TICKS from here.

// How many ticks a collector is "Starting" after it starts: 6 ticks of 500 ms, which is 3 s, long
// enough for an audience to watch "Starting" turn into "Running". At this count it is "Running",
// and it stays there, so the ticks of a started collector go from 0 up to this number and no
// further.
export const STARTING_TICKS = 6

// How far a collector of the plan has come. `waiting`: it has no machine to run on right now,
// because the machine the plan gives it has not joined yet, or because that machine is being
// upgraded or has stopped responding and no other machine has room for it. `ready`: it has a
// machine, and monitoring has not been started. `starting`: monitoring is started and it has had
// fewer than STARTING_TICKS ticks since it started. `running`: it has had them all, which is where
// the screen shows "First data received".
export type CollectorStatus = 'waiting' | 'ready' | 'starting' | 'running'

// A collector of the plan, by its id, and the key it is saved under (collectorKeys.ts), which is
// null while it has no machine to run on.
interface KeyedCollector {
  readonly id: string
  readonly key: string | null
}

// Every collector of the plan, in the order of the plan, with its key if it has a machine.
function keyedCollectors(s: NetworkAgentState): KeyedCollector[] {
  const { machineOf } = placement(s)
  return collectorPlan(s).collectors.map((collector) => {
    const machine = machineOf[collector.id]
    const key = typeof machine === 'string' ? collectorKey(collector, machine) : null
    return { id: collector.id, key }
  })
}

// The keys of the collectors that have a machine, in the order of the plan.
function placedKeys(s: NetworkAgentState): string[] {
  return keyedCollectors(s).flatMap(({ key }) => (key === null ? [] : [key]))
}

// How far each collector of the plan has come, by the collector's id. A collector with no machine
// waits. One with a machine is ready until monitoring is started, and then it is starting until its
// key has had STARTING_TICKS ticks, and running after. A key with no entry yet is a collector that
// has only now been placed, say by a machine that has just joined: it is starting, at no ticks, and
// the next tick saves it.
function buildStatuses(s: NetworkAgentState): Readonly<Record<string, CollectorStatus>> {
  const { started, collectors } = s.golive
  const statuses: Record<string, CollectorStatus> = {}
  for (const { id, key } of keyedCollectors(s)) {
    if (key === null) statuses[id] = 'waiting'
    else if (!started) statuses[id] = 'ready'
    else statuses[id] = (collectors[key] ?? 0) >= STARTING_TICKS ? 'running' : 'starting'
  }
  return statuses
}

// The status of every collector of the plan for a state, by the collector's id, in the order of
// the plan. It is worked out once for each state, so a screen that asks on every render does not
// work it out again. The statuses are shared by everyone who asks about the state, so they are
// read-only.
export const collectorStatuses = oncePerState(buildStatuses)

// Whether the customer can start monitoring now: discovery is done, at least one collector has a
// machine to start on, and monitoring has not been started already. Starting is once: after it, the
// collectors that are up are not started again, and the ones that join later start on their own.
export function canStartMonitoring(s: NetworkAgentState): boolean {
  return (
    !s.golive.started &&
    s.discovery.status === 'done' &&
    keyedCollectors(s).some(({ key }) => key !== null)
  )
}

// Starts monitoring: the setup is finished (`status` is live), and every collector that has a
// machine starts, at no ticks. The ones still waiting for a machine start on their own when one
// takes them. The step 2 answers it starts with, the discovery's snapshot, are kept as the baseline
// that later changes to step 2 are compared with. Those answers are step 2's as the customer left
// it: a listener turned on or off since the snapshot was taken, with no press of step 2's button
// since, is taken into the snapshot first (takeUnscannedAnswers), so that what starts is what the
// customer last said and nothing is waiting to be saved. If monitoring cannot be started, the same
// state comes back.
export function startMonitoring(s: NetworkAgentState): NetworkAgentState {
  if (!canStartMonitoring(s)) return s
  const taken = takeUnscannedAnswers(s)
  const collectors: Record<string, number> = {}
  for (const key of placedKeys(taken)) collectors[key] = 0
  const golive = { started: true, collectors, baseline: taken.discovery.snapshot }
  return { ...taken, status: 'live', golive }
}

// One tick of the collectors once monitoring has started. Every collector that has a machine is
// saved under its key. One that is new there is added at no ticks, and each one below
// STARTING_TICKS goes up by one tick, the new one too, so a collector is starting for
// STARTING_TICKS ticks from when it is placed, whether the start or a machine that joined later
// placed it. The keys that no collector has now are dropped, so a collector that moved to another
// machine or took other ranges starts again under its new key and the old entry goes. Before the
// start, or with nothing to change, the same state comes back, so the store skips the write.
export function advanceGoLive(s: NetworkAgentState): NetworkAgentState {
  if (!s.golive.started) return s
  const before = s.golive.collectors
  const after: Record<string, number> = {}
  for (const key of placedKeys(s)) after[key] = Math.min((before[key] ?? 0) + 1, STARTING_TICKS)
  const keys = Object.keys(after)
  const unchanged =
    keys.length === Object.keys(before).length && keys.every((key) => after[key] === before[key])
  return unchanged ? s : { ...s, golive: { ...s.golive, collectors: after } }
}
