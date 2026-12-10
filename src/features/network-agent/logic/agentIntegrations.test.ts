import { expect, test } from 'vitest'
import { initialAccount, initialState } from '../data/initialState'
import type { NetworkAgentAccount, NetworkAgentState } from '../types'
import { agentIntegration, agentIntegrations } from './summary'
import { running } from './testStates'
import { startSetup } from './setup'

// The Integrations page lists one row per setup, so what is under test here is which setups get a
// row, in what order, and what names them. The numbers in a row are summary.test.ts's.

const named = (s: NetworkAgentState, id: string, name: string): NetworkAgentState => ({ ...s, id, name })

// A production setup that is live and a lab setup still in step 1, the lab one picked.
function twoSetups(): NetworkAgentAccount {
  return {
    ...initialAccount(),
    setups: [
      named(running(), 'setup-1', 'Acme Retail – Production'),
      named(startSetup(initialState()), 'setup-2', 'Acme Retail – Lab'),
    ],
    pickedId: 'setup-2',
    nextSetupSeq: 3,
  }
}

test('an account that has not started has no rows', () => {
  expect(agentIntegrations(initialAccount())).toEqual([])
})

test('one row per setup, named by the setup', () => {
  const rows = agentIntegrations(twoSetups())

  expect(rows.map(({ setupId, name }) => ({ setupId, name }))).toEqual([
    { setupId: 'setup-1', name: 'Acme Retail – Production' },
    { setupId: 'setup-2', name: 'Acme Retail – Lab' },
  ])
})

test('each row has its own status, summary and Delete message', () => {
  const [production, lab] = agentIntegrations(twoSetups())

  expect(production).toMatchObject({ status: 'running', resumeStep: null })
  expect(production.summary).toBe('9,870 devices · 3 machines · flow + syslog')
  expect(production.deleteMessage).toBe(
    'This stops monitoring 9,870 devices and disconnects 3 machines. The saved setup and its history are deleted.',
  )
  expect(lab).toMatchObject({ status: 'setup', resumeStep: 'install', summary: '' })
  expect(lab.deleteMessage).toBe('This stops the setup in progress. The saved setup and its history are deleted.')
})

// The same row the one-setup function gives for that setup, with the setup's id added.
test("a setup's row is agentIntegration's row for it, with its id", () => {
  expect(agentIntegrations(twoSetups())[0]).toEqual({ ...agentIntegration(running()), setupId: 'setup-1' })
})

test('rows follow the order of the setups, not which one is picked', () => {
  const account = { ...twoSetups(), pickedId: 'setup-1' }

  expect(agentIntegrations(account).map((r) => r.setupId)).toEqual(['setup-1', 'setup-2'])
})

test('a setup that has not started has no row, whatever its neighbours', () => {
  const account: NetworkAgentAccount = {
    ...twoSetups(),
    setups: [...twoSetups().setups, named(initialState(), 'setup-3', 'Acme Retail – Setup 3')],
  }

  expect(agentIntegrations(account).map((r) => r.setupId)).toEqual(['setup-1', 'setup-2'])
})

test('a renamed setup is listed under its new name', () => {
  const account = twoSetups()
  const renamed = { ...account, setups: account.setups.map((s) => (s.id === 'setup-2' ? { ...s, name: 'Lab 2' } : s)) }

  expect(agentIntegrations(renamed)[1].name).toBe('Lab 2')
})
