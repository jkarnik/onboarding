import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import { updateState } from '../data/networkAgentStore'
import type { DraftModelId } from '../data/profiles'
import { advanceDiscovery, skipDiscovery, startDiscovery } from '../logic/discovery'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { advance } from '../logic/simulation'
import type { DraftStage } from '../types'
import { NewDeviceTypesPanel } from './NewDeviceTypesPanel'

beforeEach(() => localStorage.clear())

const RUCKUS: DraftModelId = 'ruckus-icx-8200-48pf'
const LTE: DraftModelId = 'northlink-lte-200'

const NONE_YET = 'None yet. A device model with no profile shows up here and gets one automatically.'
const BUILDING = 'Building a profile automatically'
const MONITORING = 'Monitoring with a draft profile'

// A demo in setup with the presenter's sample in step 2, discovery started and `ticks` ticks in.
function discovering(ticks: number) {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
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
  // The first device with no profile is found on the 16th tick.
  discovering(15)
  render(<NewDeviceTypesPanel />)

  expect(screen.getByRole('heading', { level: 3, name: 'New device types' })).toBeInTheDocument()
  expect(screen.getByText(NONE_YET)).toHaveStyle({ color: 'var(--muted)' })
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

  expect(draft.mark).toHaveTextContent('•')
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

test('starts every walk on the tick after a skip', () => {
  // A skip before any model is found lists all three with nothing started. The schedule is the
  // drafts' own to test: here the next tick only has to reach the screen.
  discovering(0)
  updateState(skipDiscovery)
  render(<NewDeviceTypesPanel />)

  expect(namesListed()).toHaveLength(3)
  for (const name of namesListed()) expect(marksOf(name)).toEqual(['○', '○', '○'])

  act(() => updateState(advance))

  for (const name of namesListed()) expect(marksOf(name)).toEqual(['•', '○', '○'])
})
