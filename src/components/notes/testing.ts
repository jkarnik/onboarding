// Helpers that the notes' test files, and the pages' tests that check the notes' layout, share. Only
// tests import this file.

// What `getBoundingClientRect` says of an element that is `width` px wide. jsdom does no layout, so
// without this every element is 0 wide, and a layout that can't measure itself counts as wide.
export function widthOf(width: number): DOMRect {
  return {
    width, height: 0, x: 0, y: 0, top: 0, left: 0, right: width, bottom: 0, toJSON: () => ({}),
  }
}
