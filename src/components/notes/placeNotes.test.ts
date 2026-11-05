import { expect, test } from 'vitest'
import { placeNotes } from './placeNotes'

test("keeps each note at its element's top when there is room", () => {
  expect(
    placeNotes([
      { top: 0, height: 50 },
      { top: 200, height: 40 },
    ]),
  ).toEqual([0, 200])
})

test('pushes a note below the one above', () => {
  // The first card ends at 100, and the default gap of 12 under it puts the second at 112, not 40.
  expect(
    placeNotes([
      { top: 0, height: 100 },
      { top: 40, height: 30 },
    ]),
  ).toEqual([0, 112])
})

test('places nothing for no notes', () => {
  expect(placeNotes([])).toEqual([])
})

test('the first note is level with its element', () => {
  expect(placeNotes([{ top: 340, height: 60 }])).toEqual([340])
})

test('pushes a note below where the card above was placed, not where its element is', () => {
  // The second card is pushed to 112 and ends at 162, so the third goes to 174. Measured from the
  // second element's own top (10) it would be 72, which is still inside the first card.
  expect(
    placeNotes([
      { top: 0, height: 100 },
      { top: 10, height: 50 },
      { top: 20, height: 30 },
    ]),
  ).toEqual([0, 112, 174])
})

test('a card with room goes back to its own top after cards that were pushed', () => {
  expect(
    placeNotes([
      { top: 0, height: 100 },
      { top: 40, height: 30 },
      { top: 300, height: 20 },
    ]),
  ).toEqual([0, 112, 300])
})

test('puts the second of two notes with the same top under the first', () => {
  expect(
    placeNotes([
      { top: 100, height: 40 },
      { top: 100, height: 40 },
    ]),
  ).toEqual([100, 152])
})

// The card above ends at 100, so the lowest the next may start is 112: an element at 111 is pushed
// down by one, and elements at 112 and 113 keep their own tops.
test.each([
  [111, 112],
  [112, 112],
  [113, 113],
])('leaves exactly the gap under the card above: element at %i', (top, placed) => {
  expect(
    placeNotes([
      { top: 0, height: 100 },
      { top, height: 30 },
    ]),
  ).toEqual([0, placed])
})

test('uses the gap it is given', () => {
  const items = [
    { top: 0, height: 100 },
    { top: 40, height: 30 },
  ]
  expect(placeNotes(items, 0)).toEqual([0, 100])
  expect(placeNotes(items, 20)).toEqual([0, 120])
})

test('keeps the cards in the order given, even when a later element sits higher', () => {
  // The numbers follow the order of the elements in the page, the tops follow how they are laid
  // out, and the two can differ. Card 2 still goes under card 1, so the numbers read downwards.
  expect(
    placeNotes([
      { top: 200, height: 40 },
      { top: 0, height: 30 },
    ]),
  ).toEqual([200, 252])
})
