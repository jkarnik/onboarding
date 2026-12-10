import type { Machine } from '../types'
import { formatCount } from './targets'

// Step 6, "Go live": the words about a plan that are still in use: a list of names in a sentence, and
// a machine's size. Round 1's notes on how its plan of collectors was sized, a range's text and its
// collectors table's status words are gone: step 6 says its plan by role now (sizing.ts).
// Every function here is pure.

// Names in a sentence: "A", "A and B", "A, B and C". The capacity alert's line of the machines that
// are near full (roleCapacity.ts) says its names this way.
export function listOf(names: ReadonlyArray<string>): string {
  if (names.length < 2) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

// How big a machine is: "1 vCPU / 1 GB".
export function machineSizeText({ vcpu, memoryGb }: Pick<Machine, 'vcpu' | 'memoryGb'>): string {
  return `${formatCount(vcpu)} vCPU / ${formatCount(memoryGb)} GB`
}
