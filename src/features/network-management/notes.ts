import type { Note } from '../../components/notes/types'
import { SD_WAN } from './logic/siteNaming'

// The text of the notes on the Network management screens: one on the tagging rule that gives
// optic readings an owner and one on how a site gets its name. It lives here, apart from the
// screens, so a note is quick to add or reword. A screen hands one of these notes to `Noted`,
// which pins it to its element. Each note explains one element in a What happens part and a
// Backend part. A note says SD-WAN with SD_WAN, the same non-breaking hyphen the screens use, so
// its card never breaks the word across two lines.

// One key for each note, named for the element the note is pinned to.
export type NmNoteKey = 'taggingOptics' | 'siteNames'

// Each note's `id` is its key.
export const NM_NOTES: Readonly<Record<NmNoteKey, Note>> = {
  taggingOptics: {
    id: 'taggingOptics',
    title: 'Optics team owns optic metrics',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          'Puts the tag owner = optics-team on two readings, optic receive power and ' +
          'optic transmit power, from every device in every source. ' +
          "The devices themselves aren't tagged.",
      },
      {
        label: 'Backend',
        text:
          'The rule runs on the data as it arrives, whatever its source. ' +
          'A dashboard or alert filtered on owner = optics-team then gets every optic reading ' +
          'across the network, while CPU, interface and other data from the same switches stays ' +
          'with the network team.',
      },
    ],
  },

  siteNames: {
    id: 'siteNames',
    title: 'Site names',
    kind: 'behaviour',
    parts: [
      {
        label: 'What happens',
        text:
          `A site takes the name its ${SD_WAN} tags give. ` +
          'When the tags only hold the parts, such as city=ATL and store=233, ' +
          'a name is suggested from them and marked Suggested. ' +
          'When nothing can be worked out, the site shows its entity ID. ' +
          'A rename always wins.',
      },
      {
        label: 'Backend',
        text:
          `The topology job reads the tags on each site's ${SD_WAN} edge device. ` +
          'A tag that is a name is used as is; otherwise an LLM proposes a name from the tags. ' +
          "Suggestions are made again only when a site's tags change, and renames are always kept.",
      },
    ],
  },
}
