// How a setup is told apart and what it is called before the customer names it. A customer can have
// several setups, to split their devices by use case. Each has an id, `setup-1`, `setup-2` and so
// on, and a name. This file imports nothing, so the initial state (data/initialState.ts) and the
// logic that adds and removes setups (logic/setups.ts) can both use it without a loop of imports.
// Every function here is pure.

// The N of a setup id: a whole number from 1, with no leading zero and 1 to 15 digits. A longer
// number is not counted, because it could not be added to without losing its last digits (the same
// limit as the other ids that come from a counter, in logic/ids.ts).
const SETUP_ID = /^setup-([1-9]\d{0,14})$/

// The id of the setup with this number.
export function setupId(seq: number): string {
  return `setup-${seq}`
}

// The N of a `setup-N` id, or null for anything else. It takes `unknown`, because a saved id can be
// anything.
export function setupIdNumber(id: unknown): number | null {
  if (typeof id !== 'string') return null
  const match = SETUP_ID.exec(id)
  return match === null ? null : Number(match[1])
}

// Whether a value is text with something in it besides spaces, which is what a setup's name has to
// be. It takes `unknown`, because a saved name can be anything. It only checks: the text itself is
// kept as it was typed, spaces and all.
export function hasText(v: unknown): v is string {
  return typeof v === 'string' && v.trim() !== ''
}

// What two names are compared by: they are the same when they differ only in the case of their
// letters and in the spaces round them. The name itself is kept as it was typed; only this
// comparison ignores those. The account normalizer (data/normalizeAccount.ts) and the check on a
// name the customer types (setupNameProblem, in logic/setups.ts) both use it, so a name the check
// lets through is one that loading the account leaves alone.
export function nameKey(name: string): string {
  return name.trim().toLowerCase()
}

// The name a setup is given until the customer types another: the first is the production one, the
// second the lab, and the rest are numbered. The dash is an en dash with a space either side.
export function defaultSetupName(seq: number): string {
  if (seq === 1) return 'Acme Retail – Production'
  if (seq === 2) return 'Acme Retail – Lab'
  return `Acme Retail – Setup ${seq}`
}

// The name for the setup with this number when it has none that can stand: its default name or, for
// as long as another setup has that name, the default with the setup's own id after it, so no two
// setups end up with the same name. `taken` holds the nameKey of every name in use. A setup that is
// added (logic/setups.ts) and a saved name that is blank or repeats another's
// (data/normalizeAccount.ts) are both named by this one rule, so the name a setup is given when it
// is added is one that loading the account leaves alone.
export function unusedSetupName(seq: number, taken: ReadonlySet<string>): string {
  let name = defaultSetupName(seq)
  while (taken.has(nameKey(name))) name = `${name} (${setupId(seq)})`
  return name
}
