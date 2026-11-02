import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

// A notice one page sends another through the router's state: the editor sends the customer back to
// the page they opened it from with "Saved to your account". The page that gets the notice shows it
// once, and this is how: it takes the notice into its own state when it opens, and clears it from
// the history entry. Both pages that the editor leads back to, the Profiles tab and step 5, use it.

// The notice that came with the router's state, or null for a state with none, or one that holds
// something else than text.
function noticeOf(state: unknown): string | null {
  if (typeof state !== 'object' || state === null) return null
  const notice = (state as { notice?: unknown }).notice
  return typeof notice === 'string' && notice !== '' ? notice : null
}

// The notice the page opened with, or null, and a function that takes it off the page. The notice
// is kept in the page's own state, so it stays through the page's changes until the page clears it,
// and the router's state is not read again. When the page opens with a notice, the history entry is
// replaced by itself without the state. It is the same path and query (`?tab=` stays), so the page
// stays where it is: the app shell only scrolls back to the top for another path. A reload, or Back
// and Forward to the entry, find it without the notice. An entry with no notice is left alone.
export function useRoutedNotice(): [notice: string | null, clearNotice: () => void] {
  const { pathname, search, state } = useLocation()
  const navigate = useNavigate()
  const [notice, setNotice] = useState(() => noticeOf(state))

  useEffect(() => {
    if (noticeOf(state) !== null) navigate({ pathname, search }, { replace: true, state: null })
  }, [])

  return [notice, () => setNotice(null)]
}
