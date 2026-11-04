// A behaviour note explains one element of a screen. An engineering note covers a larger backend
// piece. The kind picks the colours of the note and of its pin (see NoteCard).
export type NoteKind = 'behaviour' | 'engineering'

// One part of a note: a label and the few words under it. The label is written as the part is named
// on the card: "What happens", "Backend", "Open question", "Open questions", "Today", "New",
// "Must get right", "Needs validation" or "Engineering's choice".
export interface NotePart {
  label: string
  text: string
}

// A short note pinned to one element of a screen. A screen hands the note object itself to `Noted`,
// and there is no registry of notes. The `id` tells one note from another and is never shown. The
// number on the pin and the card is not part of the note: it comes from where the element sits on
// the page now.
export interface Note {
  id: string
  title: string
  kind: NoteKind
  parts: readonly NotePart[]
}
