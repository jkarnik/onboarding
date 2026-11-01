import type { CSSProperties, ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Tabs } from '../../../components/ui/Tabs'

// The tabs there can be, which are also the words that `?tab=` takes.
export type ReviewTabId = 'devices' | 'profiles' | 'flow'

// One tab of the row. `show: false` is for a tab that doesn't apply just now (Flow while flow is
// off), and leaves out its tab and its panel alike.
export interface ReviewTab {
  id: ReviewTabId
  label: string
  show?: boolean
}

// A heading that takes no room and shows nothing, but is still read out. It hides the way TextArea's
// hidden label does, which is private to that file. `clip` is written with commas: browsers take
// that and the space-separated form alike, and jsdom, which the tests run in, drops the second.
const VISUALLY_HIDDEN: CSSProperties = {
  position: 'absolute', width: 1, height: 1, margin: -1, padding: 0, border: 0, overflow: 'hidden',
  clip: 'rect(0, 0, 0, 0)', whiteSpace: 'nowrap',
}

// The row of tabs and the panels under it that setup step 4 and the Devices page share. The caller
// lists the tabs and gives each its panel, keyed by the tab's id; `idPrefix` ("review", "devices")
// keeps the ids of one set of tabs apart from another's, and `label` names the row.
//
// The open tab is read from the address's `?tab=` on every render, so a link to `?tab=profiles`
// opens Profiles, and the profile editor can send the customer back to the tab they left. A name
// that isn't a shown tab, or no name, opens the first tab, and so does a tab that stops being shown
// while it is open (Flow, when flow is turned off). Picking a tab writes `?tab=` with a replace, so
// switching tabs adds nothing to the history, and keeps the rest of the query.
//
// Every shown panel stays in the page and the ones not open are hidden, so what the customer has
// searched, selected or opened in a tab is still there when they come back to it. The panel sets no
// display of its own, which would show it again. Each panel can be focused, and starts with a heading
// for its tab that only a screen reader sees: an h2, so the page goes from its h1 to the h3s inside.
//
// `Tabs` names the ids itself: "tab-<id>" for a tab and "panel-<id>" for the panel it points to. So
// the prefix goes into the id handed to `Tabs`, which makes "tab-review-devices" and so on.
export function ReviewTabs({
  idPrefix, label, tabs, panels,
}: {
  idPrefix: string
  label: string
  tabs: ReviewTab[]
  panels: Partial<Record<ReviewTabId, ReactNode>>
}) {
  const [query, setQuery] = useSearchParams()
  const shown = tabs.filter((t) => t.show !== false)
  const open = shown.find((t) => t.id === query.get('tab')) ?? shown[0]
  const keyOf = (id: ReviewTabId) => `${idPrefix}-${id}`

  const pick = (key: string) => {
    const picked = shown.find((t) => keyOf(t.id) === key)
    if (!picked) return
    setQuery(
      (current) => {
        const next = new URLSearchParams(current)
        next.set('tab', picked.id)
        return next
      },
      { replace: true },
    )
  }

  return (
    <>
      <Tabs
        label={label}
        tabs={shown.map((t) => ({ id: keyOf(t.id), label: t.label }))}
        active={open ? keyOf(open.id) : ''}
        onChange={pick}
      />
      {shown.map((t) => (
        <div
          key={t.id}
          role="tabpanel"
          id={`panel-${keyOf(t.id)}`}
          aria-labelledby={`tab-${keyOf(t.id)}`}
          hidden={t.id !== open?.id}
          tabIndex={0}
        >
          <h2 style={VISUALLY_HIDDEN}>{t.label}</h2>
          {panels[t.id]}
        </div>
      ))}
    </>
  )
}
