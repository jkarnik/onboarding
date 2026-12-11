import { beforeEach, expect, test, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getState, updateState } from '../data/networkAgentStore'
import { AUTH_PROTOCOLS, PRIV_PROTOCOLS, newCredential } from '../logic/credentials'
import { startSetup } from '../logic/setup'
import { connectInRegion, testCluster, withCluster } from '../logic/testStates'
import {
  CredentialList, CredentialsSection, SETUP_LIST_USERS, type CredentialEdits,
} from './CredentialsSection'

beforeEach(() => {
  localStorage.clear()
  updateState(startSetup)
  updateState(connectInRegion)
})

type User = ReturnType<typeof userEvent.setup>

const STORAGE_NOTE =
  'Credentials are stored encrypted in your New Relic account. New and replacement machines get them automatically.'
const NEED_COMMUNITY = 'Enter the community string.'
const NEED_USER = 'Enter the user name.'
const NEED_AUTH = 'Auth passphrase needs at least 8 characters.'
const NEED_PRIV = 'Privacy passphrase needs at least 8 characters.'

const addV2c = () => screen.getByRole('button', { name: '+ Add SNMPv2c community' })
const addV3 = () => screen.getByRole('button', { name: '+ Add SNMPv3 user' })

// The title of each row, top to bottom, like "1. SNMPv2c community".
const titles = () => screen.queryAllByText(/^\d+\. SNMP/).map((title) => title.textContent)

// What each saved credential is known by, in order: its community string, its user name, or for one
// kept in a secret manager its secret's name.
const tried = () => getState().monitor.credentials.map((c) =>
  (c.version === 'v2c' ? c.community : 'secretName' in c ? c.secretName : c.user))

// Text goes in by pasting, so a longer secret lands in the field in one go.
async function fill(user: User, field: HTMLElement, text: string) {
  await user.click(field)
  await user.paste(text)
}

test('opens with its heading, an intro line and no credentials yet', () => {
  render(<CredentialsSection />)

  expect(screen.getByRole('heading', { level: 3, name: 'SNMP credentials to try, in order' })).toBeInTheDocument()
  expect(screen.getByText('Discovery uses the first one that works for each device.')).toBeInTheDocument()
  expect(screen.getByText('No credentials yet.')).toBeInTheDocument()
  expect(titles()).toEqual([])
  expect(addV2c()).toBeInTheDocument()
  expect(addV3()).toBeInTheDocument()
})

test('adds a community and a v3 user in order', async () => {
  const user = userEvent.setup()
  render(<CredentialsSection />)

  await user.click(addV2c())
  await user.click(addV3())

  expect(titles()).toEqual(['1. SNMPv2c community', '2. SNMPv3 user'])
  expect(screen.queryByText('No credentials yet.')).not.toBeInTheDocument()
  expect(getState().monitor.credentials).toStrictEqual([
    { id: 'cred-1', version: 'v2c', community: '' },
    {
      id: 'cred-2', version: 'v3', user: '',
      authProtocol: 'SHA', authPassphrase: '', privProtocol: 'AES', privPassphrase: '',
    },
  ])

  // Each version has its own fields.
  const [communityRow, v3Row] = screen.getAllByRole('listitem')
  expect(within(communityRow).getByLabelText('Community string')).toBeInTheDocument()
  expect(within(communityRow).queryByLabelText('User name')).not.toBeInTheDocument()
  for (const label of ['User name', 'Auth protocol', 'Auth passphrase', 'Privacy protocol', 'Privacy passphrase']) {
    expect(within(v3Row).getByLabelText(label)).toBeInTheDocument()
  }
  expect(within(v3Row).queryByLabelText('Community string')).not.toBeInTheDocument()

  // The next one goes at the end, whichever version it is.
  await user.click(addV2c())
  expect(titles()).toEqual(['1. SNMPv2c community', '2. SNMPv3 user', '3. SNMPv2c community'])
})

test('saves every field as it is typed', async () => {
  const user = userEvent.setup()
  render(<CredentialsSection />)
  await user.click(addV2c())
  await user.click(addV3())

  await fill(user, screen.getByLabelText('Community string'), 'acme-ro-7Rq2')
  await fill(user, screen.getByLabelText('User name'), 'nr-poller')
  await user.selectOptions(screen.getByLabelText('Auth protocol'), 'SHA-256')
  await fill(user, screen.getByLabelText('Auth passphrase'), 'Acme-auth-2026')
  await user.selectOptions(screen.getByLabelText('Privacy protocol'), 'AES-256')
  await fill(user, screen.getByLabelText('Privacy passphrase'), 'Acme-priv-2026')

  expect(getState().monitor.credentials).toStrictEqual([
    { id: 'cred-1', version: 'v2c', community: 'acme-ro-7Rq2' },
    {
      id: 'cred-2', version: 'v3', user: 'nr-poller',
      authProtocol: 'SHA-256', authPassphrase: 'Acme-auth-2026',
      privProtocol: 'AES-256', privPassphrase: 'Acme-priv-2026',
    },
  ])
  // The fields show what was saved.
  expect(screen.getByLabelText('Community string')).toHaveValue('acme-ro-7Rq2')
  expect(screen.getByLabelText('Auth protocol')).toHaveValue('SHA-256')
  expect(screen.getByLabelText('Privacy protocol')).toHaveValue('AES-256')
})

test('offers every protocol, starting on SHA and AES', async () => {
  const user = userEvent.setup()
  render(<CredentialsSection />)
  await user.click(addV3())

  const auth = screen.getByLabelText('Auth protocol')
  const priv = screen.getByLabelText('Privacy protocol')
  expect(auth).toHaveValue('SHA')
  expect(priv).toHaveValue('AES')
  expect(within(auth).getAllByRole('option').map((option) => option.textContent)).toEqual([...AUTH_PROTOCOLS])
  expect(within(priv).getAllByRole('option').map((option) => option.textContent)).toEqual([...PRIV_PROTOCOLS])
})

test('masks every secret', async () => {
  const user = userEvent.setup()
  const { container } = render(<CredentialsSection />)
  // Two of each, so a second row is held to the same rule as the first.
  await user.click(addV2c())
  await user.click(addV3())
  await user.click(addV2c())
  await user.click(addV3())

  const inputs = Array.from(container.querySelectorAll('input'))
  expect(inputs).toHaveLength(2 + 2 * 3)
  // Each field is named by its label. Only the user name is shown as typed, so a secret added
  // later that is left unmasked fails here.
  for (const input of inputs) {
    const name = input.closest('label')?.textContent
    expect(input.type, name).toBe(name === 'User name' ? 'text' : 'password')
  }
  expect(screen.getAllByLabelText('Community string')).toHaveLength(2)
  expect(screen.getAllByLabelText('Auth passphrase')).toHaveLength(2)
  expect(screen.getAllByLabelText('Privacy passphrase')).toHaveLength(2)
})

test('reorders and removes', async () => {
  const user = userEvent.setup()
  render(<CredentialsSection />)
  await user.click(addV2c())
  await user.click(addV3())
  await user.click(addV2c())
  const [first, second] = screen.getAllByLabelText('Community string')
  await fill(user, first, 'first-community')
  await fill(user, screen.getByLabelText('User name'), 'second-user')
  await fill(user, second, 'third-community')
  expect(tried()).toEqual(['first-community', 'second-user', 'third-community'])

  // The v3 user moves up, and what was typed in it goes with it.
  await user.click(screen.getByRole('button', { name: 'Move up SNMPv3 user 2' }))
  expect(titles()).toEqual(['1. SNMPv3 user', '2. SNMPv2c community', '3. SNMPv2c community'])
  expect(tried()).toEqual(['second-user', 'first-community', 'third-community'])
  expect(within(screen.getAllByRole('listitem')[0]).getByLabelText('User name')).toHaveValue('second-user')

  // The first community string moves down past the last one.
  await user.click(screen.getByRole('button', { name: 'Move down SNMPv2c community 2' }))
  expect(titles()).toEqual(['1. SNMPv3 user', '2. SNMPv2c community', '3. SNMPv2c community'])
  expect(tried()).toEqual(['second-user', 'third-community', 'first-community'])

  // Removing one closes the gap in the numbers.
  await user.click(screen.getByRole('button', { name: 'Remove SNMPv3 user 1' }))
  expect(titles()).toEqual(['1. SNMPv2c community', '2. SNMPv2c community'])
  expect(tried()).toEqual(['third-community', 'first-community'])

  await user.click(screen.getByRole('button', { name: 'Remove SNMPv2c community 2' }))
  await user.click(screen.getByRole('button', { name: 'Remove SNMPv2c community 1' }))
  expect(titles()).toEqual([])
  expect(getState().monitor.credentials).toEqual([])
  expect(screen.getByText('No credentials yet.')).toBeInTheDocument()
})

test('has no move past either end of the list', async () => {
  const user = userEvent.setup()
  render(<CredentialsSection />)
  const button = (name: string) => screen.getByRole('button', { name })

  // Alone, a credential can't move, but it can be removed.
  await user.click(addV2c())
  expect(button('Move up SNMPv2c community 1')).toBeDisabled()
  expect(button('Move down SNMPv2c community 1')).toBeDisabled()
  expect(button('Remove SNMPv2c community 1')).toBeEnabled()

  await user.click(addV3())
  expect(button('Move up SNMPv2c community 1')).toBeDisabled()
  expect(button('Move down SNMPv2c community 1')).toBeEnabled()
  expect(button('Move up SNMPv3 user 2')).toBeEnabled()
  expect(button('Move down SNMPv3 user 2')).toBeDisabled()
})

test('shows what an unfinished credential needs', async () => {
  const user = userEvent.setup()
  render(<CredentialsSection />)
  await user.click(addV2c())
  await user.click(addV3())
  const [communityRow, v3Row] = screen.getAllByRole('listitem')

  // Both start empty, and each says what it needs, in muted text.
  expect(within(communityRow).getByText(NEED_COMMUNITY)).toHaveStyle({ color: 'var(--muted)' })
  expect(within(v3Row).getByText(NEED_USER)).toHaveStyle({ color: 'var(--muted)' })

  await fill(user, within(communityRow).getByLabelText('Community string'), 'acme-ro-7Rq2')
  expect(screen.queryByText(NEED_COMMUNITY)).not.toBeInTheDocument()

  // The v3 user names the next thing it needs at each step. A passphrase of 7 is one short.
  await fill(user, within(v3Row).getByLabelText('User name'), 'nr-poller')
  expect(screen.queryByText(NEED_USER)).not.toBeInTheDocument()
  expect(within(v3Row).getByText(NEED_AUTH)).toBeInTheDocument()
  await fill(user, within(v3Row).getByLabelText('Auth passphrase'), '1234567')
  expect(within(v3Row).getByText(NEED_AUTH)).toBeInTheDocument()
  await user.type(within(v3Row).getByLabelText('Auth passphrase'), '8')
  expect(screen.queryByText(NEED_AUTH)).not.toBeInTheDocument()
  expect(within(v3Row).getByText(NEED_PRIV)).toBeInTheDocument()

  // Once complete, the row says nothing more.
  await fill(user, within(v3Row).getByLabelText('Privacy passphrase'), 'priv-pass-1')
  expect(screen.queryByText(NEED_PRIV)).not.toBeInTheDocument()
  expect(within(v3Row).queryByText(/needs at least|^Enter the/)).not.toBeInTheDocument()
  expect(within(communityRow).queryByText(/^Enter the/)).not.toBeInTheDocument()
})

test('shows the storage note', async () => {
  const user = userEvent.setup()
  render(<CredentialsSection />)
  const note = screen.getByText(STORAGE_NOTE)
  // Whether `later` comes after `earlier` in the page.
  const isAfter = (earlier: HTMLElement, later: HTMLElement) =>
    Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING)

  // With nothing listed, it follows the buttons that add credentials.
  expect(isAfter(addV3(), note)).toBe(true)

  // With credentials listed, it is still last.
  await user.click(addV2c())
  await user.click(addV3())
  expect(isAfter(screen.getAllByRole('listitem')[1], note)).toBe(true)
  expect(isAfter(addV3(), note)).toBe(true)
})

test('says who the list is tried on once the setup has a cluster, and keeps its intro until then', () => {
  const intro = 'Discovery uses the first one that works for each device.'
  const { unmount } = render(<CredentialsSection />)
  expect(screen.getByText(intro)).toBeInTheDocument()
  expect(screen.queryByText(SETUP_LIST_USERS)).not.toBeInTheDocument()
  unmount()

  updateState((s) => withCluster(s, testCluster('stores', 'Stores', '10.64.0.0/19')))
  render(<CredentialsSection />)
  expect(SETUP_LIST_USERS).toBe(
    "Tried on devices in no cluster, and in clusters that use the setup's credentials.",
  )
  expect(screen.getByText(SETUP_LIST_USERS)).toBeInTheDocument()
  expect(screen.queryByText(intro)).not.toBeInTheDocument()
})

test("a list hands each edit to its owner and writes nothing to the setup's answers", async () => {
  const user = userEvent.setup()
  const edits: CredentialEdits = { add: vi.fn(), replace: vi.fn(), move: vi.fn(), remove: vi.fn() }
  const mine = [newCredential('own-1', 'v2c'), newCredential('own-2', 'v3')]
  const before = getState().monitor

  render(<CredentialList credentials={mine} edits={edits} />)
  expect(titles()).toEqual(['1. SNMPv2c community', '2. SNMPv3 user'])

  await user.click(addV2c())
  await user.click(addV3())
  await user.click(screen.getByRole('button', { name: 'Move down SNMPv2c community 1' }))
  await user.click(screen.getByRole('button', { name: 'Remove SNMPv3 user 2' }))
  await fill(user, screen.getByLabelText('Community string'), 'team-ro')

  expect(edits.add).toHaveBeenNthCalledWith(1, 'v2c')
  expect(edits.add).toHaveBeenNthCalledWith(2, 'v3')
  expect(edits.move).toHaveBeenCalledWith('own-1', 1)
  expect(edits.remove).toHaveBeenCalledWith('own-2')
  expect(edits.replace).toHaveBeenLastCalledWith({ id: 'own-1', version: 'v2c', community: 'team-ro' })
  expect(screen.getByText(STORAGE_NOTE)).toBeInTheDocument()
  expect(getState().monitor).toBe(before)
})
