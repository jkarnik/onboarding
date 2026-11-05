// Where the cards in the notes rail go. A card belongs level with its element, but two elements
// that sit close together would put their cards on top of each other, so a card that would overlap
// the one above is moved down to just under it. This is only the sum, with no page in it: jsdom
// does no layout, so NotesLayout measures the elements and the cards and hands the numbers here.
//
// It does the sum and checks nothing, so the numbers it is handed must be clean. Every `top` and
// `height` is finite: one NaN would leave every card below it without a place. Every `top` is 0 or
// more, which the caller makes sure of by clamping it, because a card above the top of the column
// would be above the rail. The `height` of a card that has not been measured is 0.

// The top of each card, in the order given (the order of the numbers on the pins). A card goes at
// the top of its element or `gap` below the bottom of the card above, whichever is lower, so it
// never sits higher than its element and is never closer than `gap` to the card above. `top` is
// the top of the element and `height` is the height of the card, both measured from the same point
// (the top of the content column). Each card is set against where the card above was placed, not
// against the card above's element, so a run of crowded elements stacks down the rail. A card with
// room goes back to its own top, and the first card has no card above, so it is always level with
// its element.
export function placeNotes(
  items: ReadonlyArray<{ top: number; height: number }>,
  gap = 12,
): number[] {
  const tops: number[] = []
  // The lowest the next card may start: `gap` under the card placed last. Nothing is above the
  // first card, so there is no lowest yet.
  let lowest = -Infinity
  for (const { top, height } of items) {
    const placed = Math.max(top, lowest)
    tops.push(placed)
    lowest = placed + height + gap
  }
  return tops
}
