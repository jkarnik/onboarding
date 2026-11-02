// The rolling upgrade (step 7): the Network Agent on the machines moves to a newer version, one
// machine at a time. Only how far it has come is saved (NetworkAgentState.upgrade in types.ts); the
// version a machine runs and whether it is upgrading are worked out from that. This file must not
// import the store or the normalizers: the normalizer of the upgrade state imports UPGRADE_TICKS
// from here.

// The version every machine runs until it is upgraded.
export const AGENT_VERSION = '2.4.0'

// The version the Demo's "Offer an upgrade" makes available, and that a machine runs once it has
// been upgraded.
export const UPGRADE_VERSION = '2.4.1'

// How many ticks one machine takes to upgrade. It is upgrading for this many ticks and then runs
// UPGRADE_VERSION, so the ticks of the machine being upgraded go from 0 up to one less than this,
// and at this count the next machine in the queue starts.
export const UPGRADE_TICKS = 4
