import { FIRST_MACHINE } from '../data/sampleData'
import type { Machine, NetworkAgentState } from '../types'
import { isAgentConnected } from './install'
import { upgradeOnJoin } from './machines'
import { settleRoles } from './roles'
import { setupIdNumber } from './setupNames'
import { MACHINE_SIZE, totalNeeded } from './sizing'

// Step 6, "Go live": machines joining. Every machine after the first runs the same command, the one
// from step 1, and joins as the plain host the plan asks for (MACHINE_SIZE). It is named by its
// place in the order the machines joined its setup, and the control plane gives it its role in the
// same update (settleRoles), so a role is never saved without its machine. The Demo's "Add every
// machine the plan needs" queues the rest (`fleet.joining`), and the ticker joins one machine a
// tick. Round 1's "Add a machine" (addMachine, machines.ts) is not this: it adds a bigger host and
// stops at MAX_MACHINES, and it stays for round 1's Overview. The machines here have no cap. Every
// function here is pure.

// What a setup's machines are named after: the first setup is the production one, the second the
// lab, and the rest take their number. An id that doesn't read as `setup-N`, which a saved id
// always does, is named as the first.
function namePrefix(s: NetworkAgentState): string {
  const seq = setupIdNumber(s.id)
  if (seq === 2) return 'lab'
  return seq === null || seq === 1 ? 'nyc' : `s${seq}`
}

// The name of the machine that is the nth to join a setup, counting from 1: `nyc-netagent-02` is
// the second of the first setup, `lab-netagent-01` the first of the second and `s3-netagent-01` the
// first of the third. The number has two digits at least.
export function machineName(s: NetworkAgentState, n: number): string {
  return `${namePrefix(s)}-netagent-${String(n).padStart(2, '0')}`
}

// The name of the machine that joins next: the one after the last in the join order, and never a
// name that a machine has. Machines don't leave, so that name is free unless a save that was edited
// by hand named a machine ahead of its place, and then the next free one is taken. A role and a
// container go by the machine's name, so two machines must never share one.
function nextName(s: NetworkAgentState): string {
  const taken = new Set(s.machines.map(({ name }) => name))
  let n = s.machines.length + 1
  while (taken.has(machineName(s, n))) n++
  return machineName(s, n)
}

// The next machine joins: 1 vCPU / 1 GB, with the first machine's Docker, connected, and given its
// role in the same update (settleRoles). Once a new version of the Network Agent is on offer it
// joins on that version (upgradeOnJoin). Roles are not given before discovery is done, so a machine
// that joins earlier waits for its role. The queue (`joining`) is not touched here: advanceJoining
// counts it down. Nothing happens before the first machine has connected, and the same state comes
// back.
export function joinMachine(s: NetworkAgentState): NetworkAgentState {
  if (!isAgentConnected(s)) return s
  const machine: Machine = {
    name: nextName(s),
    ...MACHINE_SIZE,
    dockerVersion: FIRST_MACHINE.dockerVersion,
    status: 'connected',
  }
  const upgrade = upgradeOnJoin(s.upgrade, machine.name)
  return settleRoles({ ...s, machines: [...s.machines, machine], upgrade })
}

// The Demo's "Add every machine the plan needs": queues the machines still to join, which are the
// ones the plan needs (totalNeeded, the failover machine included) less the ones that have joined,
// and none when there are enough. It sets the count and does not add to it, so pressing it again,
// or after machines joined by hand, counts what is left. It does nothing until the first machine
// has connected and discovery is done, because before that what the plan needs is not known. When
// the count would not change, the same state comes back.
export function addEveryMachine(s: NetworkAgentState): NetworkAgentState {
  if (!isAgentConnected(s) || s.discovery.status !== 'done') return s
  const joining = Math.max(0, totalNeeded(s) - s.machines.length)
  return joining === s.fleet.joining ? s : { ...s, fleet: { ...s.fleet, joining } }
}

// One tick of the queue: the next machine joins (joinMachine) and one fewer is still to join. With
// nothing queued, and while the first machine has not connected (the queue waits for it), the same
// state comes back, so the store skips the write.
export function advanceJoining(s: NetworkAgentState): NetworkAgentState {
  const { joining } = s.fleet
  if (joining <= 0) return s
  const joined = joinMachine(s)
  if (joined === s) return s
  return { ...joined, fleet: { ...joined.fleet, joining: joining - 1 } }
}
