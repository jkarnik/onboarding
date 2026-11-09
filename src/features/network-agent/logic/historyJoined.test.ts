import { beforeEach, expect, test } from 'vitest'
import type { NetworkAgentState } from '../types'
import { startRoles } from './containers'
import { recordVersions, seedVersions, setupHistory } from './history'
import { addEveryMachine, joinMachine } from './joining'
import { addMachine } from './machines'
import { advance } from './simulation'
import { discovered, recorded, settle, settleRecorded } from './testStates'

// The machines that join in one queue are one version of the setup history (the `joined` step of
// history.ts), made when the queue ends. The tests run on the presenter's sample with discovery done,
// the way the simulation tests add every machine: the first machine only is in, the plan asks for 23,
// and the Demo's "Add every machine the plan needs" queues the other 22, one joining on each tick.

beforeEach(() => localStorage.clear())

// What the versions say, oldest first.
const whats = (s: NetworkAgentState): string[] => setupHistory(s).map(({ what }) => what)

// The versions that say a machine or machines joined.
const joinedIn = (s: NetworkAgentState): string[] =>
  s.history.versions.filter(({ step }) => step === 'joined').map(({ what }) => what)

// Monitoring started with only the first machine in, as the Start now path leaves it: the history is
// a log from here on, and every tick and change goes through recordVersions.
const startedAlone = (): NetworkAgentState => recorded(discovered(), startRoles)

// Every machine the plan needs has joined, one on each tick, and each tick was recorded.
const fleetOf23 = (): NetworkAgentState => settleRecorded(recorded(startedAlone(), addEveryMachine))

test('Add every machine the plan needs adds one version', () => {
  const started = startedAlone()
  const queued = recorded(started, addEveryMachine)
  const full = settleRecorded(queued)

  // The button only queues them: no machine has joined, so there is nothing to save yet.
  expect(queued.fleet.joining).toBe(22)
  expect(whats(queued)).toEqual(whats(started))

  // The 22 machines after the first are one version, and the first is the install's.
  expect(full.machines).toHaveLength(23)
  expect(whats(full)).toEqual([...whats(started), '22 machines joined'])
  expect(joinedIn(full)).toEqual(['22 machines joined'])
})

test('one machine joining later is its own version', () => {
  const full = fleetOf23()
  const later = recorded(full, joinMachine)

  expect(later.machines).toHaveLength(24)
  expect(whats(later).slice(-2)).toEqual(['22 machines joined', 'nyc-netagent-24 joined'])
  expect(joinedIn(later)).toEqual(['22 machines joined', 'nyc-netagent-24 joined'])
})

test('machines that have joined wait for the queue to end before they are a version', () => {
  const queued = recorded(startedAlone(), addEveryMachine)
  const part = recorded(queued, advance, advance, advance, advance, advance)

  expect(part.machines).toHaveLength(6)
  expect(part.fleet.joining).toBe(17)
  expect(whats(part)).toEqual(whats(queued))
})

test('a queue of one machine reads as the machine, and a second queue is its own version', () => {
  // The Demo's "Raise flow volume" takes flow above what eight machines carry, so the plan needs a
  // 24th: a ninth flow machine.
  const raised = recorded(fleetOf23(), (s) => ({ ...s, fleet: { ...s.fleet, flowRaised: true } }))
  const queued = recorded(raised, addEveryMachine)
  const grown = settleRecorded(queued)

  expect(queued.fleet.joining).toBe(1)
  expect(grown.machines).toHaveLength(24)
  expect(joinedIn(grown)).toEqual(['22 machines joined', 'nyc-netagent-24 joined'])
})

test('a queue that asked for more than the plan needs is one version when it ends', () => {
  // 30 are queued and the plan needs 22 more. The 23rd tick joins nobody and ends the queue, and that
  // tick is the one that saves the version.
  const asked = recorded(startedAlone(), (s) => ({ ...s, fleet: { ...s.fleet, joining: 30 } }))
  const full = settleRecorded(asked)

  expect(full.machines).toHaveLength(23)
  expect(full.fleet.joining).toBe(0)
  expect(joinedIn(full)).toEqual(['22 machines joined'])
})

test('machines that joined before monitoring started are one version too', () => {
  const ready = settle(addEveryMachine(discovered()))

  // A draft's history is worked out from the state, and the start saves what it shows.
  expect(ready.machines).toHaveLength(23)
  expect(whats(ready).slice(-1)).toEqual(['22 machines joined'])
  const live = recorded(ready, startRoles)
  expect(joinedIn(live)).toEqual(['22 machines joined'])
  expect(whats(live)).toEqual(whats(ready).flatMap((what) => (
    what === '22 machines joined' ? ['Started monitoring', what] : [what]
  )))
})

test('a queue running when monitoring starts is one version, with the machines that had joined', () => {
  // Three of the 22 are in when Start is pressed: the start saves none of them, since the queue goes on.
  const part = recorded(discovered(), addEveryMachine, advance, advance, advance)
  const live = recorded(part, startRoles)
  expect(live.machines).toHaveLength(4)
  expect(joinedIn(live)).toEqual([])

  const full = settleRecorded(live)
  expect(joinedIn(full)).toEqual(['22 machines joined'])
})

test('a host that the older Add a machine brings keeps a version of its own beside a queue', () => {
  // Round 1's Add a machine brings a bigger host, one at a time. The queue joins plain hosts.
  const alone = recorded(startedAlone(), addMachine)
  const full = settleRecorded(recorded(alone, addEveryMachine))

  expect(full.machines).toHaveLength(23)
  expect(joinedIn(full)).toEqual(['nyc-netagent-02 joined', '21 machines joined'])
})

test('a save from before the log was kept records a machine that joins as its own version', () => {
  const old = { ...fleetOf23(), history: { versions: [] } }
  const grown = recordVersions(old, joinMachine(old))

  expect(joinedIn(grown)).toEqual(['22 machines joined', 'nyc-netagent-24 joined'])
  expect(grown.history.versions.slice(0, -1)).toEqual(seedVersions(old))
})
