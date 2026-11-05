import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import { updateState } from '../data/networkAgentStore'
import type { DraftModelId } from '../data/profiles'
import { advanceDiscovery, skipDiscovery, startDiscovery } from '../logic/discovery'
import { mergeDraftPr } from '../logic/drafts'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor, setTargetsText } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { advance } from '../logic/simulation'
import type { DraftStage } from '../types'
import { NewDeviceTypesPanel } from './NewDeviceTypesPanel'

beforeEach(() => localStorage.clear())

const RUCKUS: DraftModelId = 'ruckus-icx-8200-48pf'
const LTE: DraftModelId = 'northlink-lte-200'

const NONE_YET = 'None yet. A device model with no profile shows up here and gets one automatically.'
const NO_NEW_TYPES = 'No new device types. Every device matched a profile.'
const BUILDING = 'Building a profile automatically'
const MONITORING = 'Monitoring with a draft profile'
const MONITORING_STANDARD = 'Monitoring with a standard profile'

// A demo in setup with the presenter's sample in step 2 (or just `targets` in place of its ranges),
// discovery started and `ticks` ticks in.
function discovering(ticks: number, targets?: string) {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  if (targets !== undefined) updateState((s) => setTargetsText(s, targets))
  updateState(startDiscovery)
  for (let i = 0; i < ticks; i++) updateState(advanceDiscovery)
}

// Puts one model at a stage, whatever the drafts' own schedule would have it at by now. That
// schedule is drafts.test.ts's to test, so these tests set the stage they want to see.
function setStage(id: DraftModelId, stage: DraftStage) {
  updateState((s) => ({
    ...s, drafts: { ...s.drafts, [id]: { stage, ticksInStage: 0, merged: false } },
  }))
}

// A model listed is a section named after it, so the sections are the models in the order shown.
const namesListed = () =>
  screen.queryAllByRole('region').map((section) => section.getAttribute('aria-label') as string)

const sectionOf = (name: string) => screen.getByRole('region', { name })

// A model's three lines, each as its mark and its words.
function linesOf(name: string) {
  return within(sectionOf(name)).getAllByRole('listitem').map((item) => ({
    mark: item.children[0] as HTMLElement,
    text: item.children[1] as HTMLElement,
  }))
}

const marksOf = (name: string) => linesOf(name).map((line) => line.mark.textContent)

test('lists nothing before a model is found', () => {
  // The first device with no profile is found on the 15th tick.
  discovering(14)
  render(<NewDeviceTypesPanel />)

  expect(screen.getByRole('heading', { level: 3, name: 'New device types' })).toBeInTheDocument()
  expect(screen.getByText(NONE_YET)).toHaveStyle({ color: 'var(--muted)' })
  expect(screen.queryByText(NO_NEW_TYPES)).not.toBeInTheDocument()
  expect(namesListed()).toEqual([])
})

test('lists the models found, in catalog order', () => {
  // The PDU is found before the LTE router, but the list follows the catalog, not the finding.
  discovering(18)
  render(<NewDeviceTypesPanel />)

  expect(namesListed()).toEqual(['Northlink LTE-200', 'Voltrix PDU-24'])
  expect(screen.queryByText(/None yet/)).not.toBeInTheDocument()

  // A skip finds the rest at once, while every model is still waiting for its turn.
  act(() => updateState(skipDiscovery))

  expect(namesListed()).toEqual(['RUCKUS ICX 8200-48PF', 'Northlink LTE-200', 'Voltrix PDU-24'])
  expect(screen.queryByText(NO_NEW_TYPES)).not.toBeInTheDocument()
  expect(screen.getByText('RUCKUS ICX 8200-48PF').tagName).toBe('STRONG')
  for (const name of namesListed()) {
    expect(within(sectionOf(name)).getByText(BUILDING)).toHaveStyle({ color: 'var(--amber)' })
    expect(marksOf(name)).toEqual(['○', '○', '○'])
  }
  // Nothing has started, so no line says a pull request is open.
  expect(screen.queryByText(/PR #/)).not.toBeInTheDocument()
})

test('shows each line with its mark', () => {
  discovering(0)
  updateState(skipDiscovery)
  setStage(RUCKUS, 'draft')
  render(<NewDeviceTypesPanel />)

  // The walk is done, the draft is under way and monitoring has not begun.
  const [walk, draft, monitoring] = linesOf('RUCKUS ICX 8200-48PF')
  expect(walk.mark).toHaveTextContent('✓')
  expect(walk.mark).toHaveStyle({ color: 'var(--green)' })
  expect(walk.text.textContent).toBe(
    'Pulling an SNMP walk from a RUCKUS ICX 8200-48PF at 10.64.21.14… 84 OIDs answered',
  )
  expect(walk.text).not.toHaveStyle({ color: 'var(--muted)' })

  // A solid circle, as big as the other two marks, so that a line under way can be seen.
  expect(draft.mark.textContent).toBe('●')
  expect(draft.mark).toHaveStyle({ color: 'var(--blue)' })
  expect(draft.text.textContent).toBe('Drafting a profile with the SNMP profile creation skill…')
  expect(draft.text).not.toHaveStyle({ color: 'var(--muted)' })

  expect(monitoring.mark).toHaveTextContent('○')
  expect(monitoring.mark).toHaveStyle({ color: 'var(--muted)' })
  expect(monitoring.text.textContent).toBe(
    'Monitor with the draft and open a pull request to the New Relic profile repo',
  )
  expect(monitoring.text).toHaveStyle({ color: 'var(--muted)' })

  // The profile is still being built until the last line is done.
  expect(within(sectionOf('RUCKUS ICX 8200-48PF')).getByText(BUILDING)).toBeInTheDocument()
})

test('says when a model is monitoring with its draft', () => {
  discovering(0)
  updateState(skipDiscovery)
  setStage(LTE, 'monitoring')
  render(<NewDeviceTypesPanel />)

  const lte = within(sectionOf('Northlink LTE-200'))
  expect(lte.getByText(MONITORING)).toHaveStyle({ color: 'var(--green)' })
  expect(lte.queryByText(BUILDING)).not.toBeInTheDocument()
  expect(marksOf('Northlink LTE-200')).toEqual(['✓', '✓', '✓'])
  const [, , monitoring] = linesOf('Northlink LTE-200')
  expect(monitoring.text.textContent).toBe(
    'Monitoring now with the draft · PR #483 opened to the New Relic profile repo',
  )
  expect(monitoring.text).not.toHaveStyle({ color: 'var(--muted)' })

  // The other models have not got that far.
  const pdu = within(sectionOf('Voltrix PDU-24'))
  expect(pdu.getByText(BUILDING)).toHaveStyle({ color: 'var(--amber)' })
  expect(pdu.queryByText(MONITORING)).not.toBeInTheDocument()
})

// The Demo menu's merge reaches the panel while it is open: the sub-line of that model follows the
// draft into a standard profile, and stays green. The last line says so too.
test('says a model is monitoring with a standard profile once its pull request has merged', () => {
  discovering(0)
  updateState(skipDiscovery)
  setStage(LTE, 'monitoring')
  setStage(RUCKUS, 'monitoring')
  render(<NewDeviceTypesPanel />)
  const lte = within(sectionOf('Northlink LTE-200'))
  expect(lte.getByText(MONITORING)).toBeInTheDocument()

  act(() => updateState((s) => mergeDraftPr(s, LTE)))

  expect(lte.getByText(MONITORING_STANDARD)).toHaveStyle({ color: 'var(--green)' })
  expect(lte.queryByText(MONITORING)).not.toBeInTheDocument()
  expect(lte.queryByText(BUILDING)).not.toBeInTheDocument()
  expect(marksOf('Northlink LTE-200')).toEqual(['✓', '✓', '✓'])
  expect(linesOf('Northlink LTE-200')[2].text.textContent).toBe('PR #483 merged · now a standard profile')

  // The merge is that model's alone: another that is monitoring still has the draft, and one that is
  // still being built still says so.
  const ruckus = within(sectionOf('RUCKUS ICX 8200-48PF'))
  expect(ruckus.getByText(MONITORING)).toBeInTheDocument()
  expect(ruckus.queryByText(MONITORING_STANDARD)).not.toBeInTheDocument()
  const pdu = within(sectionOf('Voltrix PDU-24'))
  expect(pdu.getByText(BUILDING)).toBeInTheDocument()
  expect(pdu.queryByText(MONITORING_STANDARD)).not.toBeInTheDocument()
})

// A merged flag saved while the model was at an earlier stage is not a merge: no pull request was
// open to merge, so the model is still being built.
test('does not read a merged flag from before the model is monitoring as a merge', () => {
  discovering(0)
  updateState(skipDiscovery)
  updateState((s) => ({
    ...s, drafts: { ...s.drafts, [RUCKUS]: { stage: 'draft', ticksInStage: 0, merged: true } },
  }))
  render(<NewDeviceTypesPanel />)

  const ruckus = within(sectionOf('RUCKUS ICX 8200-48PF'))
  expect(ruckus.getByText(BUILDING)).toHaveStyle({ color: 'var(--amber)' })
  expect(ruckus.queryByText(MONITORING_STANDARD)).not.toBeInTheDocument()
})

test('starts every walk on the tick after a skip', () => {
  // A skip before any model is found lists all three with nothing started. The schedule is the
  // drafts' own to test: here the next tick only has to reach the screen.
  discovering(0)
  updateState(skipDiscovery)
  render(<NewDeviceTypesPanel />)

  expect(namesListed()).toHaveLength(3)
  for (const name of namesListed()) expect(marksOf(name)).toEqual(['○', '○', '○'])

  act(() => updateState(advance))

  for (const name of namesListed()) expect(marksOf(name)).toEqual(['●', '○', '○'])
})

test('gives each mark a text alternative', () => {
  discovering(0)
  updateState(skipDiscovery)
  setStage(RUCKUS, 'draft')
  render(<NewDeviceTypesPanel />)

  // The walk is done, the draft is under way and monitoring has not begun. A screen reader says
  // what the mark means and not what shape it is.
  const [walk, draft, monitoring] = within(sectionOf('RUCKUS ICX 8200-48PF')).getAllByRole('listitem')
  expect(within(walk).getByRole('img', { name: 'Done' })).toHaveTextContent('✓')
  expect(within(draft).getByRole('img', { name: 'In progress' })).toHaveTextContent('●')
  expect(within(monitoring).getByRole('img', { name: 'Not started' })).toHaveTextContent('○')

  // Every line of every model has one, and the two models still waiting have not started any.
  expect(screen.getAllByRole('img')).toHaveLength(9)
  expect(screen.getAllByRole('img', { name: 'Done' })).toHaveLength(1)
  expect(screen.getAllByRole('img', { name: 'In progress' })).toHaveLength(1)
  expect(screen.getAllByRole('img', { name: 'Not started' })).toHaveLength(7)
})

test('says there are no new device types once discovery is done and none turned up', () => {
  // The HQ holds only devices that already have a profile, so a scan of it meets no new model.
  discovering(0, '10.10.24.0/22')
  render(<NewDeviceTypesPanel />)

  // While it runs, a model may yet turn up.
  expect(screen.getByText(NONE_YET)).toBeInTheDocument()
  expect(screen.queryByText(NO_NEW_TYPES)).not.toBeInTheDocument()

  act(() => updateState(skipDiscovery))

  expect(screen.getByText(NO_NEW_TYPES)).toHaveStyle({ color: 'var(--muted)' })
  expect(screen.queryByText(/None yet/)).not.toBeInTheDocument()
  expect(namesListed()).toEqual([])
})
