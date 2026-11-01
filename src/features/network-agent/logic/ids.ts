// How the ids that come from a counter are read back. Credentials are `cred-1`, `cred-2` and so on,
// rules are `rule-1`, `rule-2`, and each has a counter that gives the next number. Every function
// here is pure.

// What has to follow the prefix and its dash for an id to count: 1 to 15 digits. A longer number is
// not counted, because it could not be added to without losing its last digits.
const COUNTED_NUMBER = /^\d{1,15}$/

// The first value of a counter that is past every id of the form "<prefix>-3" in the list, so a new
// item never gets an id that is already in use. 1 for a list with no such id. The order does not
// matter, and an id of any other form does not count. The prefix is taken as text, not as a
// pattern.
export function seqPastIds(ids: readonly string[], prefix: string): number {
  const head = `${prefix}-`
  let past = 1
  for (const id of ids) {
    if (!id.startsWith(head)) continue
    const digits = id.slice(head.length)
    if (COUNTED_NUMBER.test(digits)) past = Math.max(past, Number(digits) + 1)
  }
  return past
}
