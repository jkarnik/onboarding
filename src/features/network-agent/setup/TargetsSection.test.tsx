import { beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TestRouter } from '../../../test/router'
import { getState, updateAccount, updateSetup, updateState } from '../data/networkAgentStore'
import { skipDiscovery, startDiscovery } from '../logic/discovery'
import { setNeverScanText, setTargetsText, startDiscoveryProblem } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { pickSetup, startNewSetup } from '../logic/setups'
import { connectInRegion, filledSample, testCluster, withCluster } from '../logic/testStates'
import { StepMonitor } from './StepMonitor'
import { TargetsSection } from './TargetsSection'

beforeEach(() => {
  localStorage.clear()
  updateState(startSetup)
  updateState(connectInRegion)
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
  // The setup's own box is empty, so it skips nothing: the cluster's list is the cluster's to count.
  expect(screen.queryByText(/Never scan skips/)).not.toBeInTheDocument()
})

test("says nothing is left to scan when the setup's Never scan covers every cluster's ranges", () => {
  updateState((s) => withCluster(s, testCluster('dc', 'Data center', '10.10.0.0/24')))
  updateState((s) => setNeverScanText(s, '10.10.0.0/16'))
  render(<TargetsSection />)
  expect(screen.getByText('Nothing left to scan')).toBeInTheDocument()
  expect(screen.queryByText('No addresses yet')).not.toBeInTheDocument()
  // The setup's list skips the cluster's 256 addresses.
  expect(screen.getByText('Never scan skips 256 IPs')).toBeInTheDocument()
})

test("with the setup's Never scan empty, a cluster's own Never scan adds no skip line", () => {
  updateState((s) => withCluster(s, testCluster('dc', 'Data center', '10.10.8.0/24', { neverScanText: '10.10.8.61-10.10.8.110' })))
  render(<TargetsSection />)
  expect(screen.getByText(/^206 IPs to scan/)).toBeInTheDocument()
  expect(neverScanBox()).toHaveValue('')
  expect(screen.queryByText(/Never scan skips/)).not.toBeInTheDocument()
})

test("the skip line counts the setup's own list only, whatever a cluster's own list takes off", async () => {
  const user = userEvent.setup()
  updateState((s) => withCluster(s, testCluster('dc', 'Data center', '10.10.8.0/24', { neverScanText: '10.10.8.61-10.10.8.110' })))
  render(<TargetsSection />)
  await enter(user, neverScanBox(), '10.10.8.100-10.10.8.139')
  // 79 of the cluster's addresses are never scanned between the two lists, and the setup's own list is 40 of them.
  expect(screen.getByText(/^177 IPs to scan/)).toBeInTheDocument()
  expect(screen.getByText('Never scan skips 40 IPs')).toBeInTheDocument()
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

// Several setups. The account has Acme Retail – Production, picked, and the lab (startNewSetup adds the
// second setup and picks it, so Production is picked again once the lab's ranges are typed).
const PRODUCTION = 'Acme Retail – Production'
const LAB = 'Acme Retail – Lab'
const BOTH = "Devices both setups monitor will show 'Monitored by more than one agent'."

function addLab(ranges: string) {
  updateAccount(startNewSetup)
  updateSetup('setup-2', (s) => setTargetsText(s, ranges))
  updateAccount((a) => pickSetup(a, 'setup-1'))
}

// Whether `first` comes before `second` on the page.
const precedes = (first: Node, second: Node) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING)

test("a range that overlaps another setup's is flagged", async () => {
  const user = userEvent.setup()
  addLab('10.10.30.0/24')
  render(<TargetsSection />)
  expect(screen.queryByText(/overlaps/)).not.toBeInTheDocument()

  // The second range shares no address with the lab's, so only the first is flagged.
  await enter(user, targetsBox(), '10.10.0.0/16\n10.64.0.0/16')

  const flag = screen.getByText(`10.10.0.0/16 overlaps ${LAB}. ${BOTH}`)
  expect(flag).toHaveStyle({ color: 'var(--amber)' })
  expect(screen.getAllByText(/ overlaps /)).toHaveLength(1)
  // It stands under the ranges box and its list, and above the never-scan list.
  expect(precedes(screen.getByText('10.64.0.0/16 — 65,536 IPs'), flag)).toBe(true)
  expect(precedes(flag, screen.getByRole('heading', { name: 'Never scan (optional)' }))).toBe(true)

  // A range typed twice is flagged once, and a range that no longer overlaps takes its line away.
  await enter(user, targetsBox(), '\n10.10.0.0/16')
  expect(screen.getAllByText(/ overlaps /)).toHaveLength(1)
  await user.clear(targetsBox())
  await enter(user, targetsBox(), '10.64.0.0/16')
  expect(screen.queryByText(/overlaps/)).not.toBeInTheDocument()
})

test('the flag is for the picked setup and names the setup it overlaps', () => {
  addLab('10.10.30.0/24')
  updateState((s) => setTargetsText(s, '10.10.0.0/16'))
  render(<TargetsSection />)
  expect(screen.getByText(`10.10.0.0/16 overlaps ${LAB}. ${BOTH}`)).toBeInTheDocument()

  // Picking the lab shows its box, with its range flagged against Production's.
  act(() => updateAccount((a) => pickSetup(a, 'setup-2')))

  expect(targetsBox()).toHaveValue('10.10.30.0/24')
  expect(screen.getByText(`10.10.30.0/24 overlaps ${PRODUCTION}. ${BOTH}`)).toBeInTheDocument()
  expect(screen.getAllByText(/ overlaps /)).toHaveLength(1)
})

test("the flag doesn't stop Continue", async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  // Production's sample covers the lab's range, and has everything else step 2 asks for.
  updateState(filledSample)
  addLab('10.10.30.0/24')
  render(<StepMonitor onBack={() => {}} onContinue={onContinue} />)

  // The overlap is said, but nothing is wrong with the step: Start discovery is on, and pressing it
  // starts the discovery and moves on.
  expect(screen.getByText(`10.10.0.0/16 overlaps ${LAB}. ${BOTH}`)).toBeInTheDocument()
  expect(startDiscoveryProblem(getState())).toBeNull()
  const start = screen.getByRole('button', { name: 'Start discovery' })
  expect(start).toBeEnabled()

  await user.click(start)

  expect(onContinue).toHaveBeenCalledTimes(1)
  expect(getState().discovery.status).toBe('running')
})

// Once the first discovery is done, step 2's footer is the one that saves (LiveFooter, which needs a
// router), and its Continue is on while there is nothing to save, flag or no flag.
test('after discovery, with the line showing, Continue is on', async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  updateState(filledSample)
  updateState(startDiscovery)
  updateState(skipDiscovery)
  addLab('10.10.30.0/24')
  render(
    <TestRouter>
      <StepMonitor onBack={() => {}} onContinue={onContinue} />
    </TestRouter>,
  )

  expect(getState().discovery.status).toBe('done')
  expect(screen.getByText(`10.10.0.0/16 overlaps ${LAB}. ${BOTH}`)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Start discovery' })).not.toBeInTheDocument()
  const next = screen.getByRole('button', { name: 'Continue' })
  expect(next).toBeEnabled()
  expect(next).not.toHaveAttribute('aria-disabled', 'true')

  await user.click(next)

  expect(onContinue).toHaveBeenCalledTimes(1)
})

test('two ranges of one setup inside mine are one line', async () => {
  const user = userEvent.setup()
  addLab('10.10.30.0/24\n10.10.31.0/24')
  render(<TargetsSection />)

  // Both of the lab's ranges are inside this one, and the line names the lab, so it is said once.
  await enter(user, targetsBox(), '10.10.0.0/16')

  expect(screen.getByText(`10.10.0.0/16 overlaps ${LAB}. ${BOTH}`)).toBeInTheDocument()
  expect(screen.getAllByText(/ overlaps /)).toHaveLength(1)
})

test('one setup: no flag', async () => {
  const user = userEvent.setup()
  render(<TargetsSection />)

  // Two ranges of the same setup that share addresses are nobody else's.
  await enter(user, targetsBox(), '10.10.0.0/16\n10.10.30.0/24')

  expect(screen.getByText('10.10.0.0/16 — 65,536 IPs')).toBeInTheDocument()
  expect(screen.getByText('10.10.30.0/24 — 256 IPs')).toBeInTheDocument()
  expect(screen.queryByText(/overlaps/)).not.toBeInTheDocument()
})
