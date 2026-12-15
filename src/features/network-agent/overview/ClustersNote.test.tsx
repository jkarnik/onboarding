import { beforeEach, describe, expect, test } from 'vitest'
import { cleanup, screen, within } from '@testing-library/react'
import { setNotesOn } from '../../../components/notes/notesStore'
import { updateState } from '../data/networkAgentStore'
import { joinMachine } from '../logic/joining'
import { OVERVIEW_PATH } from '../logic/setup'
import {
  dcLive, dcPartlyLive, running, withClustersLive, withDataCenterLive,
} from '../logic/testStates'
import { networkAgentFeature } from '../networkAgent.feature'
import { LIVE_NOTES } from '../notes/liveNotes'
import { boxOfPin, numbersOf, once, renderRoutesAt } from '../testing'
import type { NetworkAgentState } from '../types'

// The Overview's note about clusters shows exactly once, in the one place the logic says
// (clustersNotePin): on a cluster's capacity alerts, else on the Machines table when a row names its
// cluster, else on the first problem of a cluster that waits for its machine.

beforeEach(() => {
  localStorage.clear()
  setNotesOn(true)
})

const SLOW_MS = 30_000
const WEST_ONLY = once(() => joinMachine(withClustersLive(), { clusters: ['west'] }))

// The numbers of the pins that carry the note on the Overview of the state.
function pinsOn(state: NetworkAgentState): number[] {
  updateState(() => state)
  renderRoutesAt(networkAgentFeature.routes, OVERVIEW_PATH)
  return numbersOf(LIVE_NOTES.liveClusters)
}

describe('the note about clusters on the Overview', () => {
  test('is on the first problem of a cluster that waits, when nothing else carries it', () => {
    const [n, ...rest] = pinsOn(withClustersLive())

    expect(rest).toHaveLength(0)
    // West waits first, so its problem's row is the one with the pin (its box holds the row's text).
    expect(n).toBeDefined()
    expect(within(boxOfPin(n)).getByText('West is waiting for its machine')).toBeInTheDocument()
    expect(screen.queryAllByText('North is waiting for its machine')).toHaveLength(1)
    expect(within(boxOfPin(n)).queryByText('North is waiting for its machine')).not.toBeInTheDocument()
  }, SLOW_MS)

  test("is on the machines' table when a row names its cluster, though another cluster waits", () => {
    const [n, ...rest] = pinsOn(WEST_ONLY())

    expect(rest).toHaveLength(0)
    expect(within(boxOfPin(n)).getByRole('table')).toBeInTheDocument()
    expect(screen.getByText('North is waiting for its machine')).toBeInTheDocument()
  }, SLOW_MS)

  test('is on the cluster capacity alerts, though a cluster waits and rows name their clusters', () => {
    for (const state of [dcPartlyLive(), withDataCenterLive()]) {
      cleanup()
      const [n, ...rest] = pinsOn(state)

      expect(rest).toHaveLength(0)
      expect(within(boxOfPin(n)).getAllByRole('button', { name: /^Add a machine for Data center/ }))
        .not.toHaveLength(0)
    }
  }, SLOW_MS)

  test('is on the machines table of a setup whose clusters all have machines', () => {
    const [n, ...rest] = pinsOn(dcLive())

    expect(rest).toHaveLength(0)
    expect(within(boxOfPin(n)).getByRole('table')).toBeInTheDocument()
  }, SLOW_MS)

  test('is not on the page of a setup with no cluster', () => {
    expect(pinsOn(running())).toHaveLength(0)
  }, SLOW_MS)
})
