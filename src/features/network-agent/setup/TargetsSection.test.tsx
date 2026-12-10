import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getState, updateState } from '../data/networkAgentStore'
import { connectAgentNow } from '../logic/install'
import { setNeverScanText, startDiscoveryProblem } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { testCluster, withCluster } from '../logic/testStates'
import { TargetsSection } from './TargetsSection'

beforeEach(() => {
  localStorage.clear()
  updateState(startSetup)
  updateState(connectAgentNow)
})

type User = ReturnType<typeof userEvent.setup>

const NOT_A_TARGET = 'Not an IP address, CIDR range or start–end range'
const SAMPLE_RANGES = '10.10.0.0/16\n10.64.0.0/16\n10.200.0.0/16'

// A box's hint or error sits inside its label, so the boxes are found by the start of their name.
const targetsBox = () => screen.getByRole('textbox', { name: /^IP ranges and individual IPs/ })
const neverScanBox = () => screen.getByRole('textbox', { name: /^Never scan/ })

// Text goes in by pasting, so a multi-line list lands in the box in one go.
async function enter(user: User, box: HTMLElement, text: string) {
  await user.click(box)
  await user.paste(text)
}

test('has a heading and a box for each list, with a hint and an example', () => {
  render(<TargetsSection />)

  expect(screen.getByRole('heading', { level: 3, name: 'IP ranges and individual IPs' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 3, name: 'Never scan (optional)' })).toBeInTheDocument()
  expect(screen.getByText('One per line: a CIDR range, a single IP, or a start–end range.')).toBeInTheDocument()
  expect(screen.getByText('Same formats. These addresses are never touched.')).toBeInTheDocument()

  expect(targetsBox()).toHaveAttribute('rows', '6')
  expect(targetsBox()).toHaveAttribute('placeholder', '10.64.0.0/16\n10.10.5.20\n10.10.1.1-10.10.1.200')
  expect(neverScanBox()).toHaveAttribute('rows', '3')
  // Addresses are easier to read in a fixed-width face.
  expect(targetsBox().style.fontFamily).toContain('monospace')
  expect(neverScanBox().style.fontFamily).toContain('monospace')
})

test("shows each box's label once, in the heading above it", () => {
  render(<TargetsSection />)

  // The headings already say what the boxes are for. Each box keeps its own label for a screen
  // reader, but out of sight, so the same words are not printed twice in a row.
  const labelText = (box: HTMLElement, text: string) =>
    within(box.closest('label') as HTMLElement).getByText(text)
  const OUT_OF_SIGHT = { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden' }

  expect(labelText(targetsBox(), 'IP ranges and individual IPs')).toHaveStyle(OUT_OF_SIGHT)
  expect(labelText(neverScanBox(), 'Never scan')).toHaveStyle(OUT_OF_SIGHT)
})

test('lists each valid entry with its size', async () => {
  const user = userEvent.setup()
  render(<TargetsSection />)

  await enter(user, targetsBox(), '10.10.0.0/16\n10.10.5.20\n10.10.1.1-10.10.1.200')

  expect(screen.getByText('10.10.0.0/16 — 65,536 IPs')).toBeInTheDocument()
  expect(screen.getByText('10.10.5.20 — 1 IP')).toBeInTheDocument()
  expect(screen.getByText('10.10.1.1-10.10.1.200 — 200 IPs')).toBeInTheDocument()
  expect(getState().monitor.targetsText).toBe('10.10.0.0/16\n10.10.5.20\n10.10.1.1-10.10.1.200')
})

test('marks bad lines with their line number', async () => {
  const user = userEvent.setup()
  render(<TargetsSection />)

  // The blank line counts, so the bad line is line 3.
  await enter(user, targetsBox(), '10.10.0.0/16\n\nbanana')

  const problem = screen.getByText(`Line 3: banana — ${NOT_A_TARGET}`)
  expect(problem).toHaveStyle({ color: 'var(--red)' })
  // The good line beside it is still listed, and not in red.
  expect(screen.getByText('10.10.0.0/16 — 65,536 IPs')).not.toHaveStyle({ color: 'var(--red)' })
})

test('shows the total and the estimate for the sample ranges', async () => {
  const user = userEvent.setup()
  render(<TargetsSection />)

  await enter(user, targetsBox(), SAMPLE_RANGES)

  expect(screen.getByText('196,608 IPs to scan · Discovery ≈1 h 30 min')).toBeInTheDocument()
  expect(screen.queryByText(/Never scan skips/)).not.toBeInTheDocument()
})

test('says there are no addresses yet until something valid is typed', async () => {
  const user = userEvent.setup()
  render(<TargetsSection />)
  expect(screen.getByText('No addresses yet')).toBeInTheDocument()

  // A line that can't be read adds nothing to scan.
  await enter(user, targetsBox(), 'banana')
  expect(screen.getByText('No addresses yet')).toBeInTheDocument()
  expect(screen.queryByText('Nothing left to scan')).not.toBeInTheDocument()

  // Neither does a never-scan list with no addresses for it to take off.
  await user.clear(targetsBox())
  await enter(user, neverScanBox(), '10.10.5.0/24')
  expect(screen.getByText('No addresses yet')).toBeInTheDocument()
  expect(screen.queryByText('Nothing left to scan')).not.toBeInTheDocument()

  await user.clear(neverScanBox())
  await enter(user, targetsBox(), '10.10.5.20')
  expect(screen.queryByText('No addresses yet')).not.toBeInTheDocument()
  expect(screen.getByText('1 IP to scan · Discovery ≈1 min')).toBeInTheDocument()
})

test('subtracts never-scan and flags its bad lines', async () => {
  const user = userEvent.setup()
  render(<TargetsSection />)
  await enter(user, targetsBox(), '10.10.0.0/16')
  expect(screen.getByText('65,536 IPs to scan · Discovery ≈30 min')).toBeInTheDocument()

  await enter(user, neverScanBox(), '10.10.250.0/24')

  expect(screen.getByText('65,280 IPs to scan · Discovery ≈30 min')).toBeInTheDocument()
  expect(screen.getByText('Never scan skips 256 IPs')).toBeInTheDocument()
  expect(startDiscoveryProblem(getState())).not.toBe('Fix the lines marked in red.')

  // A line that is not an address is flagged in red under the never-scan box, and the range above
  // it keeps its effect.
  await user.click(neverScanBox())
  await user.paste('\nnope')

  expect(screen.getByText(`Line 2: nope — ${NOT_A_TARGET}`)).toHaveStyle({ color: 'var(--red)' })
  expect(screen.getByText('Never scan skips 256 IPs')).toBeInTheDocument()
  // This is the text the footer's Start discovery button shows beside it while it is blocked.
  expect(startDiscoveryProblem(getState())).toBe('Fix the lines marked in red.')

  // Clearing the list takes the skip line away.
  await user.clear(neverScanBox())
  expect(screen.queryByText(/Never scan skips/)).not.toBeInTheDocument()
  expect(screen.queryByText(/Line 2: nope/)).not.toBeInTheDocument()
  expect(screen.getByText('65,536 IPs to scan · Discovery ≈30 min')).toBeInTheDocument()
})

test('says so when never-scan takes off every address', async () => {
  const user = userEvent.setup()
  render(<TargetsSection />)

  await enter(user, targetsBox(), '10.10.5.0/24')
  await enter(user, neverScanBox(), '10.10.5.0/24')

  // Addresses were listed, so this is not "No addresses yet": the list took them all off.
  expect(screen.getByText('Nothing left to scan')).toHaveStyle({ color: 'var(--muted)' })
  expect(screen.queryByText('No addresses yet')).not.toBeInTheDocument()
  expect(screen.queryByText(/IPs? to scan/)).not.toBeInTheDocument()
  expect(screen.getByText('Never scan skips 256 IPs')).toBeInTheDocument()

  // Taking the never-scan list away brings the addresses back.
  await user.clear(neverScanBox())
  expect(screen.queryByText('Nothing left to scan')).not.toBeInTheDocument()
  expect(screen.getByText('256 IPs to scan · Discovery ≈1 min')).toBeInTheDocument()
})

test('says "1 IP" when never-scan takes off one address', async () => {
  const user = userEvent.setup()
  render(<TargetsSection />)

  await enter(user, targetsBox(), '10.10.5.0/30')
  await enter(user, neverScanBox(), '10.10.5.1')

  expect(screen.getByText('3 IPs to scan · Discovery ≈1 min')).toBeInTheDocument()
  expect(screen.getByText('Never scan skips 1 IP')).toBeInTheDocument()
})

test('numbers the lines of each box on its own', async () => {
  const user = userEvent.setup()
  render(<TargetsSection />)

  await enter(user, targetsBox(), '10.10.0.0/16\nnot-an-ip')
  await enter(user, neverScanBox(), 'also-not-an-ip')

  expect(screen.getByText(`Line 2: not-an-ip — ${NOT_A_TARGET}`)).toBeInTheDocument()
  expect(screen.getByText(`Line 1: also-not-an-ip — ${NOT_A_TARGET}`)).toBeInTheDocument()
})

test('keeps the text in order while typing, and shows it again when reopened', async () => {
  const user = userEvent.setup()
  const { unmount } = render(<TargetsSection />)

  await user.type(targetsBox(), '10.10.5.20{Enter}10.64.0.0/16')
  await user.type(neverScanBox(), '10.64.0.0/24')

  expect(targetsBox()).toHaveValue('10.10.5.20\n10.64.0.0/16')
  expect(neverScanBox()).toHaveValue('10.64.0.0/24')

  // What was typed is saved, so the section opens with it when the customer comes back.
  unmount()
  render(<TargetsSection />)

  expect(targetsBox()).toHaveValue('10.10.5.20\n10.64.0.0/16')
  expect(neverScanBox()).toHaveValue('10.64.0.0/24')
  expect(screen.getByText('65,281 IPs to scan · Discovery ≈30 min')).toBeInTheDocument()
  expect(screen.getByText('Never scan skips 256 IPs')).toBeInTheDocument()
})

// Step 2's lists are the setup's own and every cluster's, so "nothing left to scan" is about all of them:
// the setup's own box being empty does not make a cluster's ranges, which a Never scan list covers, "no
// addresses yet".
test('says nothing is left to scan when the setup lists none and a cluster\'s ranges are all never-scanned', () => {
  updateState((s) => withCluster(s, testCluster('dc', 'Data center', '10.10.0.0/24', { neverScanText: '10.10.0.0/24' })))
  render(<TargetsSection />)
  expect(screen.getByText('Nothing left to scan')).toBeInTheDocument()
  expect(screen.queryByText('No addresses yet')).not.toBeInTheDocument()
})

test("says nothing is left to scan when the setup's Never scan covers every cluster's ranges", () => {
  updateState((s) => withCluster(s, testCluster('dc', 'Data center', '10.10.0.0/24')))
  updateState((s) => setNeverScanText(s, '10.10.0.0/16'))
  render(<TargetsSection />)
  expect(screen.getByText('Nothing left to scan')).toBeInTheDocument()
  expect(screen.queryByText('No addresses yet')).not.toBeInTheDocument()
})

test("counts a cluster's ranges as addresses to scan when the setup lists none", () => {
  updateState((s) => withCluster(s, testCluster('dc', 'Data center', '10.10.0.0/24')))
  render(<TargetsSection />)
  expect(screen.getByText(/^256 IPs to scan/)).toBeInTheDocument()
  expect(screen.queryByText('No addresses yet')).not.toBeInTheDocument()
  expect(screen.queryByText('Nothing left to scan')).not.toBeInTheDocument()
})

test('still says no addresses yet when no list holds an address that can be read', () => {
  updateState((s) => withCluster(s, testCluster('dc', 'Data center', '')))
  updateState((s) => withCluster(s, testCluster('west', 'West', 'banana', { neverScanText: '10.10.5.0/24' })))
  render(<TargetsSection />)
  expect(screen.getByText('No addresses yet')).toBeInTheDocument()
  expect(screen.queryByText('Nothing left to scan')).not.toBeInTheDocument()
})
