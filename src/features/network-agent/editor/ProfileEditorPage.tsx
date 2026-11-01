import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { getState, updateState } from '../data/networkAgentStore'
import { isRecord } from '../data/normalizeHelpers'
import { normalizeSelection } from '../data/normalizeProfiles'
import {
  backPathFrom, editorTargetFor, isOidData, loadingLine, saveCustomizedProfile, selectionCounts,
} from '../logic/profileEditor'
import type { EditorTarget, OidData } from '../logic/profileEditor'

// The profile editor page, /network-agent/profiles/:profileId/edit. The editor is a page of its own,
// public/profile-editor/editor.html, shown here full width in a frame under a top bar with a way
// back. The two sides talk with messages, in both directions only between this page and the frame it
// holds, at this origin, each message naming its sender in `source`:
//   editor -> app  { source: 'snmp-profile-editor', type: 'ready' }, once, while its page loads;
//   app -> editor  { source: 'network-agent', type: 'open', device, oidData, selection };
//   editor -> app  { source: 'snmp-profile-editor', type: 'save', selection }, on "Save to your account".
// The page fetches the profile's OID data, posts `open` when it has the data and the editor can hear
// it, and on a save keeps the selection as a Customized profile and goes back with a notice.

const EDITOR_PAGE = '/profile-editor/editor.html'
const EDITOR_NAME = 'snmp-profile-editor'
const APP_NAME = 'network-agent'

const CANT_OPEN = "This profile can't be opened in the editor."
const NOT_LOADED = "Couldn't load this profile's SNMP data."
const SAVED_NOTICE = 'Saved to your account'

// A link that looks like a ghost Button: an outline on the page, in the text colour, with the
// button's padding and corners.
const BACK_LINK: CSSProperties = {
  display: 'inline-block', padding: '8px 14px', borderRadius: 'var(--radius)',
  background: 'transparent', color: 'var(--text)', border: '1px solid var(--border)',
  textDecoration: 'none',
}
const TOP_BAR: CSSProperties = { display: 'flex', alignItems: 'center', gap: 16, margin: '0 0 12px' }
const TITLE: CSSProperties = { margin: 0, fontSize: 18 }

// The frame fills the rest of the content area. The line that covers it while the editor is not
// open yet sits on top of the frame, so the editor is never seen as an empty page.
const FRAME_AREA: CSSProperties = { position: 'relative', height: 'calc(100vh - 140px)' }
const FRAME: CSSProperties = { display: 'block', width: '100%', height: '100%', border: 0 }
const COVER: CSSProperties = {
  position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
  color: 'var(--muted)',
}

// Keyed by the profile, so a move to another profile's address starts the page afresh.
export function ProfileEditorPage() {
  const { profileId = '' } = useParams()
  return <ProfileEditor key={profileId} profileId={profileId} />
}

function ProfileEditor({ profileId }: { profileId: string }) {
  const [params] = useSearchParams()
  const back = backPathFrom(params.get('back'))
  // Worked out once, from the state as it is when the page opens. The state goes on changing under
  // the page, with the demo's ticks and with the save the page makes itself, and the editor must not
  // be opened again on what it has just saved.
  const [target] = useState(() => editorTargetFor(getState(), profileId))

  return (
    <div>
      <div style={TOP_BAR}>
        <Link to={back} style={BACK_LINK}><span aria-hidden="true">←</span> Back to profiles</Link>
        {target !== null && <h1 style={TITLE}>{target.name}</h1>}
      </div>
      {target === null ? (
        <p style={{ margin: 0, color: 'var(--muted)' }}>{CANT_OPEN}</p>
      ) : (
        <EditorFrame target={target} back={back} />
      )}
    </div>
  )
}

// The frame, and everything that has to happen before and after the editor in it is used. `data` is
// the profile's OID data once fetched, `ready` is whether the editor can hear a message (it said so,
// or its page has loaded, which is after its script has run and so the same) and `opened` is whether
// the open message has been posted. `covered` is whether the line is still on the frame, which comes
// off just after the message is posted (see below).
function EditorFrame({ target, back }: { target: EditorTarget; back: string }) {
  const navigate = useNavigate()
  const frame = useRef<HTMLIFrameElement>(null)
  const [data, setData] = useState<OidData | null>(null)
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(false)
  const [opened, setOpened] = useState(false)
  const [covered, setCovered] = useState(true)

  // Fetch the OID data of the profile. A file that cannot be had, or is not OID data, leaves the
  // line on the frame saying so.
  useEffect(() => {
    let current = true
    fetch(target.dataFile)
      .then((response) => {
        if (!response.ok) throw new Error(`${target.dataFile} answered ${response.status}`)
        return response.json()
      })
      .then((json: unknown) => {
        if (!current) return
        if (isOidData(json)) setData(json)
        else setFailed(true)
      })
      .catch(() => {
        if (current) setFailed(true)
      })
    return () => {
      current = false
    }
  }, [target])

  // Open the editor once, when it has the data to open with and can hear.
  useEffect(() => {
    const win = frame.current?.contentWindow
    if (data === null || !ready || opened || !win) return
    const open = { source: APP_NAME, type: 'open', device: target.device, oidData: data, selection: target.selection }
    win.postMessage(open, window.location.origin)
    setOpened(true)
  }, [data, ready, opened, target])

  // Take the line off the frame one task after the message is posted, not in the same one. The
  // editor builds its page when the message reaches it, in a task that is queued already, and for
  // the Ruckus data that takes a few hundred milliseconds. With the line off at once, the frame
  // could be seen as the empty page it still is until the editor has had its turn.
  useEffect(() => {
    if (!opened) return
    const timer = setTimeout(() => setCovered(false), 0)
    return () => clearTimeout(timer)
  }, [opened])

  // Hear the editor. A message counts only from the window of this frame, from this origin, and
  // naming the editor as its sender. A save counts only once the editor has been opened, and only
  // with a selection that fits: the Customized profile it makes is kept, then the page goes back.
  useEffect(() => {
    function hear(event: MessageEvent) {
      const win = frame.current?.contentWindow
      if (!win || event.source !== win || event.origin !== window.location.origin) return
      const message: unknown = event.data
      if (!isRecord(message) || message.source !== EDITOR_NAME) return
      if (message.type === 'ready') {
        setReady(true)
        return
      }
      if (message.type !== 'save' || !opened || data === null) return
      const selection = normalizeSelection(message.selection)
      if (selection === null) return
      const customized = { selection, ...selectionCounts(data, selection) }
      updateState((s) => saveCustomizedProfile(s, target.profileId, customized))
      navigate(back, { state: { notice: SAVED_NOTICE } })
    }
    window.addEventListener('message', hear)
    return () => window.removeEventListener('message', hear)
  }, [data, opened, target, back, navigate])

  return (
    <div style={FRAME_AREA}>
      <iframe
        ref={frame}
        title="SNMP profile editor"
        src={EDITOR_PAGE}
        style={FRAME}
        onLoad={() => setReady(true)}
      />
      {covered && (
        <div style={COVER}>
          {failed ? <p role="alert">{NOT_LOADED}</p> : <p role="status">{loadingLine(target)}</p>}
        </div>
      )}
    </div>
  )
}
