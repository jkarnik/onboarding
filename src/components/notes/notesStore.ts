import { createPersistedStore, usePersistedStore } from '../../lib/persistedStore'

export const NOTES_KEY = 'onboarding.notes.v1'

interface NotesState {
  on: boolean
}

// Notes show until someone turns them off.
function initialNotes(): NotesState {
  return { on: true }
}

// A save whose `on` is not true or false loads as on, so a hand-edited or damaged save never hides
// the notes. Nothing else in the save is kept, and nothing here throws.
function normalizeNotes(saved: Record<string, unknown>, initial: NotesState): NotesState {
  return { on: typeof saved.on === 'boolean' ? saved.on : initial.on }
}

// The Notes: On / Off switch is saved under its own key. No feature's reset touches it (Reset demo
// calls only each feature's own reset), so turning notes off lasts until someone turns them on.
const notesStore = createPersistedStore<NotesState>(NOTES_KEY, initialNotes, normalizeNotes)

export function getNotesOn(): boolean {
  return notesStore.get().on
}

export function setNotesOn(on: boolean): void {
  // Setting what it already is returns the same state, which the store treats as no change.
  notesStore.update((s) => (s.on === on ? s : { on }))
}

export function useNotesOn(): boolean {
  return usePersistedStore(notesStore).on
}
