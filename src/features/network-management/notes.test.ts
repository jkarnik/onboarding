import { expect, test } from 'vitest'
import type { Note } from '../../components/notes/types'
import { SD_WAN } from './logic/siteNaming'
import { NM_NOTES } from './notes'

const entries = Object.entries(NM_NOTES)

test('has a note for each Network management element', () => {
  // One on the tagging rule that gives optic readings an owner, one on how a site gets its name.
  // Sorted, so the order the file lists them in doesn't matter.
  expect(Object.keys(NM_NOTES).sort()).toEqual(['siteNames', 'taggingOptics'])
})

test('each note is titled for its element', () => {
  // The title is what names the note's card on the page, so a screen's test finds the card by it.
  expect(Object.fromEntries(entries.map(([key, note]) => [key, note.title]))).toEqual({
    taggingOptics: 'Optics team owns optic metrics',
    siteNames: 'Site names',
  })
})

test("each note's id is its key and every part has text", () => {
  // Both lists name the notes that fail, so a failure points at them.
  const wrongId = entries.filter(([key, note]) => note.id !== key).map(([key]) => key)
  const blank = entries
    .filter(
      ([, note]) =>
        note.parts.length === 0 || note.parts.some((p) => !p.label.trim() || !p.text.trim()),
    )
    .map(([key]) => key)
  expect(wrongId).toEqual([])
  expect(blank).toEqual([])
})

test('behaviour notes start with What happens, then Backend', () => {
  // Both notes are behaviour notes: overviewFailover, in the Network Agent's notes, is the only
  // engineering note of the nine.
  const behaviour = entries.filter(([, note]) => note.kind === 'behaviour')
  expect(behaviour).toHaveLength(2)
  for (const [key, note] of behaviour) {
    // The key goes into both sides, so a failure names the note.
    expect([key, note.parts.slice(0, 2).map((p) => p.label)]).toEqual([
      key,
      ['What happens', 'Backend'],
    ])
  }
})

test('no note names Kentik', () => {
  const everything = entries
    .flatMap(([, note]) => [note.title, ...note.parts.flatMap((p) => [p.label, p.text])])
    .join('\n')
  expect(everything).not.toMatch(/kentik/i)
})

// A note is text people read on screen, in a narrow card, so a plain hyphen could leave "SD-" ending one
// line and "WAN" starting the next (the same test as in logic/siteNaming.test.ts).
test('"SD‑WAN" never breaks', () => {
  const textOf = (note: Note) => [note.title, ...note.parts.flatMap((p) => [p.label, p.text])].join('\n')
  // The key goes into the check, so a failure names the note.
  for (const [key, note] of entries) expect(textOf(note), key).not.toContain('SD-WAN')
  // The Site names note does say it, so the check above has something to find.
  expect(textOf(NM_NOTES.siteNames)).toContain(SD_WAN)
})
