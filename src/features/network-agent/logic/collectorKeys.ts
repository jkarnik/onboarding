import type { PlannedCollector } from './plan'

// The key a collector is saved under in NetworkAgentState.golive.collectors: its ranges, in address
// order and joined by commas, then `@` and the name of the machine it runs on, as in
// `10.10.0.0/21@nyc-netagent-01`. A collector that moves to another machine or takes other ranges
// has another key, so it starts again. The normalizer of a saved state accepts this shape only.
//
// Only the placement (machines.ts) reads it now, to keep a collector that is running on the machine
// it runs on, and it goes with the placement.
export function collectorKey(collector: Readonly<PlannedCollector>, machine: string): string {
  return `${collector.ranges.map(({ cidr }) => cidr).join(',')}@${machine}`
}
