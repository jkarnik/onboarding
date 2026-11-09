import type { CSSProperties } from 'react'
import type { DraftLineStatus, DraftStageLine } from '../logic/drafts'

// What the pull request link says when the pointer rests on it. The link goes nowhere: there is no
// repo behind it in this demo.
const PR_TITLE = 'The pull request in the New Relic profile repo'

const STAGE: CSSProperties = { display: 'flex', alignItems: 'baseline', gap: 8, fontSize: 13 }

// Every mark is the same width, so the words of the three lines start at the same place.
const MARK: CSSProperties = { flex: 'none', width: 14, textAlign: 'center', fontWeight: 600 }

const PENDING_TEXT: CSSProperties = { color: 'var(--muted)' }

const PR_LINK: CSSProperties = { color: 'var(--blue)' }

// The mark for a line that is done, under way or yet to start, its color, and what it means in
// words, which a screen reader says in place of the mark.
const MARKS: Record<DraftLineStatus, { mark: string; label: string; color: string }> = {
  done: { mark: '✓', label: 'Done', color: 'var(--green)' },
  running: { mark: '●', label: 'In progress', color: 'var(--blue)' },
  pending: { mark: '○', label: 'Not started', color: 'var(--muted)' },
}

// The words of a line, with the model's pull request, "PR #482", made a link that goes nowhere: a
// click is cancelled, so the page and its address stay as they are. Only the line that says a pull
// request is open or merged has one in it. The rest of the words are as they came.
function LineWords({ label, pr }: { label: string; pr: number }) {
  const request = `PR #${pr}`
  const at = label.indexOf(request)
  if (at < 0) return <>{label}</>
  return (
    <>
      {label.slice(0, at)}
      <a href="#" title={PR_TITLE} style={PR_LINK} onClick={(event) => event.preventDefault()}>
        {request}
      </a>
      {label.slice(at + request.length)}
    </>
  )
}

// One of the three lines of a device model that had no profile, which say how its profile is being
// built: the mark in front, then the words, which are muted until the line has started. The mark is an
// image with a name, so that it is read as "Done", "In progress" or "Not started" and not as the shape
// it is drawn as. The page that reviews the devices a scheduled discovery found shows a new model's
// lines with this, in a list of its own.
export function StageLine({ line, pr }: { line: Readonly<DraftStageLine>; pr: number }) {
  const { mark, label, color } = MARKS[line.status]
  return (
    <li style={STAGE}>
      <span role="img" aria-label={label} style={{ ...MARK, color }}>{mark}</span>
      <span style={line.status === 'pending' ? PENDING_TEXT : undefined}>
        <LineWords label={line.label} pr={pr} />
      </span>
    </li>
  )
}
