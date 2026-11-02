import type { CSSProperties } from 'react'

// The style for words that take no room and show nothing but are still read out: the name of a list
// in a row of a table, the heading of a tab's panel. Whatever holds them must be `position: 'relative'`.
// The words sit at `position: absolute`, and with nothing positioned around them they are placed
// against the whole page and not the scrolling area they are in, so one far down a long page stretches
// the page's own scroll. `clip` is written with commas: browsers take that and the space-separated
// form alike, and jsdom, which the tests run in, drops the second.
export const VISUALLY_HIDDEN: CSSProperties = {
  position: 'absolute', width: 1, height: 1, margin: -1, padding: 0, border: 0,
  overflow: 'hidden', clip: 'rect(0, 0, 0, 0)', whiteSpace: 'nowrap',
}
