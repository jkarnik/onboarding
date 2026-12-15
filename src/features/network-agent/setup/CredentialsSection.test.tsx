import { beforeEach, expect, test, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NotesLayout } from '../../../components/notes/NotesLayout'
import { setNotesOn } from '../../../components/notes/notesStore'
import { getState, updateState } from '../data/networkAgentStore'
import { AUTH_PROTOCOLS, PRIV_PROTOCOLS, newCredential } from '../logic/credentials'
import { addCredential } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { connectInRegion, testCluster, withCluster } from '../logic/testStates'
import {
  CredentialList, CredentialsSection, SETUP_LIST_USERS, type CredentialEdits,
} from './CredentialsSection'

beforeEach(() => {
  localStorage.clear()
  setNotesOn(false)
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

// Step 2's choice of where each SNMPv3 credential is kept, advanced setups only.
const SECRET_LINE = "Every machine's install command now includes this cloud's access settings, to fill in on the machine."
const ONE_MANAGER = 'A setup uses one secret manager, so this applies to every credential kept in one.'
const SECRET_NOTE =
  'Community strings and credentials kept in New Relic are stored encrypted in your account. For one in your secret manager, New Relic keeps only where it is, and the machines read it from there.'

const advancedV3 = (count = 1) => updateState((s) => {
  let next: ReturnType<typeof addCredential> = { ...s, mode: 'advanced' }
  for (let i = 0; i < count; i++) next = addCredential(next, 'v3')
  return next
})
const group = (name: string) => screen.getByRole('radiogroup', { name: `Where ${name} is kept` })
const inManager = (name: string) => within(group(name)).getByRole('radio', { name: 'In your secret manager' })

test('an SNMPv3 user moved to the secret manager keeps only where it is', async () => {
  advancedV3(); render(<CredentialsSection />)
  const choice = group('SNMPv3 user 1')
  expect(within(choice).getByRole('radio', { name: 'Kept in New Relic' })).toBeChecked()
  await userEvent.click(within(choice).getByRole('radio', { name: 'In your secret manager' }))
  expect(screen.queryByLabelText('Auth passphrase')).not.toBeInTheDocument()
  await userEvent.type(screen.getByLabelText('Secret name'), 'snmp/acme-retail-v3')
  expect(screen.getByText('AWS Secrets Manager · snmp/acme-retail-v3')).toBeInTheDocument()
  expect(screen.getByText(SECRET_LINE)).toBeInTheDocument()
  expect(getState().monitor.credentials).toEqual([{ id: 'cred-1', version: 'v3', secretName: 'snmp/acme-retail-v3' }])
})

test("a row in the secret manager shows the manager's fields and no user, protocols or passphrases", async () => {
  advancedV3(); render(<CredentialsSection />)
  await userEvent.click(inManager('SNMPv3 user 1'))
  for (const label of ['User name', 'Auth protocol', 'Auth passphrase', 'Privacy protocol', 'Privacy passphrase']) {
    expect(screen.queryByLabelText(label)).not.toBeInTheDocument()
  }
  expect(screen.getByLabelText('Secret manager')).toHaveValue('aws')
  expect(screen.getByLabelText('Secret name')).toHaveAttribute('placeholder', 'snmp/acme-retail-v3')
  // AWS needs neither a vault nor a project, and the row says what is missing while the name is blank.
  expect(screen.queryByRole('textbox', { name: /^Key vault name/ })).not.toBeInTheDocument()
  expect(screen.queryByRole('textbox', { name: /^Project ID/ })).not.toBeInTheDocument()
  expect(screen.getByText("Enter the secret's name.")).toBeInTheDocument()
  // Nothing is added to the title until the secret has a name.
  expect(titles()).toEqual(['1. SNMPv3 user'])
  expect(screen.queryByText(/ · /)).not.toBeInTheDocument()
})

test('Azure Key Vault asks for the vault, GCP Secret Manager for the project, and each says so while it is blank', async () => {
  advancedV3(); render(<CredentialsSection />)
  await userEvent.click(inManager('SNMPv3 user 1'))
  const manager = screen.getByLabelText('Secret manager')
  expect(within(manager).getAllByRole('option').map((o) => o.textContent))
    .toEqual(['AWS Secrets Manager', 'Azure Key Vault', 'GCP Secret Manager'])

  // The manager is the setup's, so a pick is saved at once.
  await userEvent.selectOptions(manager, 'Azure Key Vault')
  expect(getState().monitor.secretManager.kind).toBe('azure')
  const vault = screen.getByRole('textbox', { name: /^Key vault name/ })
  expect(vault).toHaveAttribute('placeholder', 'acme-netops')
  expect(screen.getByText("Enter the key vault's name.")).toBeInTheDocument()
  expect(screen.queryByRole('textbox', { name: /^Project ID/ })).not.toBeInTheDocument()
  await fill(userEvent.setup(), vault, 'acme-netops')
  expect(getState().monitor.secretManager.vaultName).toBe('acme-netops')
  expect(screen.queryByText("Enter the key vault's name.")).not.toBeInTheDocument()

  await userEvent.selectOptions(manager, 'GCP Secret Manager')
  expect(getState().monitor.secretManager.kind).toBe('gcp')
  const project = screen.getByRole('textbox', { name: /^Project ID/ })
  expect(project).toHaveAttribute('placeholder', 'acme-net-prod')
  expect(screen.getByText('Enter the project ID.')).toBeInTheDocument()
  expect(screen.queryByRole('textbox', { name: /^Key vault name/ })).not.toBeInTheDocument()
  await fill(userEvent.setup(), project, 'acme-net-prod')
  expect(getState().monitor.secretManager).toEqual({ kind: 'gcp', vaultName: 'acme-netops', projectId: 'acme-net-prod' })
})

test('the header says where a named secret is, in the manager as the customer reads it', async () => {
  advancedV3(); render(<CredentialsSection />)
  await userEvent.click(inManager('SNMPv3 user 1'))
  await userEvent.selectOptions(screen.getByLabelText('Secret manager'), 'Azure Key Vault')
  await fill(userEvent.setup(), screen.getByRole('textbox', { name: /^Key vault name/ }), 'acme-netops')
  await fill(userEvent.setup(), screen.getByLabelText('Secret name'), '  snmp/acme-retail-v3 ')
  expect(screen.getByText('Azure Key Vault acme-netops · snmp/acme-retail-v3')).toBeInTheDocument()
  // The title is still its own words, and the secret is saved as typed.
  expect(titles()).toEqual(['1. SNMPv3 user'])
  expect(tried()).toEqual(['  snmp/acme-retail-v3 '])
})

test('a community string has no choice, and a simple setup offers none for an SNMPv3 user', async () => {
  updateState((s) => addCredential(addCredential({ ...s, mode: 'advanced' }, 'v2c'), 'v3'))
  const { unmount } = render(<CredentialsSection />)
  expect(screen.queryByRole('radiogroup', { name: 'Where SNMPv2c community 1 is kept' })).not.toBeInTheDocument()
  expect(screen.getAllByRole('radiogroup')).toHaveLength(1)
  expect(group('SNMPv3 user 2')).toBeInTheDocument()
  unmount()

  updateState((s) => ({ ...s, mode: 'simple' }))
  render(<CredentialsSection />)
  expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
  expect(screen.queryByRole('radio', { name: 'In your secret manager' })).not.toBeInTheDocument()
  expect(screen.getByLabelText('Auth passphrase')).toBeInTheDocument()
})

// Every row says where its secret is kept. An advanced SNMPv3 row picks, so its choice says it; the others
// have no choice and say "Kept in New Relic" in the same place, under the header and above the fields.
const rowOf = (title: string) => screen.getByText(title).closest('li') as HTMLElement
const plainKept = (row: HTMLElement) => within(row).queryByText('Kept in New Relic', { selector: 'p' })

test('a community string says it is kept in New Relic, in an advanced setup and in a simple one', () => {
  updateState((s) => addCredential(addCredential({ ...s, mode: 'advanced' }, 'v2c'), 'v3'))
  const { unmount } = render(<CredentialsSection />)
  const community = rowOf('1. SNMPv2c community')
  expect(plainKept(community)).toBeInTheDocument()
  expect(within(community).queryByRole('radio')).not.toBeInTheDocument()
  // The SNMPv3 row has the choice, which names it, and no second label.
  const user = rowOf('2. SNMPv3 user')
  expect(plainKept(user)).not.toBeInTheDocument()
  expect(within(user).getByRole('radio', { name: 'Kept in New Relic' })).toBeChecked()
  // The label comes before the fields, under the header.
  expect(plainKept(community)!.compareDocumentPosition(within(community).getByLabelText('Community string')))
    .toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  unmount()

  updateState((s) => ({ ...s, mode: 'simple' }))
  render(<CredentialsSection />)
  expect(plainKept(rowOf('1. SNMPv2c community'))).toBeInTheDocument()
})

test('an SNMPv3 user in a simple setup says it is kept in New Relic, with no choice', () => {
  updateState((s) => ({ ...addCredential(s, 'v3'), mode: 'simple' }))
  render(<CredentialsSection />)
  const row = rowOf('1. SNMPv3 user')
  expect(plainKept(row)).toBeInTheDocument()
  expect(within(row).queryByRole('radio')).not.toBeInTheDocument()
  expect(within(row).getByLabelText('Auth passphrase')).toBeInTheDocument()
})

test('a row moved to the secret manager says where it is, not "Kept in New Relic"', async () => {
  advancedV3(); render(<CredentialsSection />)
  await userEvent.click(inManager('SNMPv3 user 1'))
  expect(plainKept(rowOf('1. SNMPv3 user'))).not.toBeInTheDocument()
})

test('moving a credential back to New Relic starts it empty, and the list shows the note that fits', async () => {
  advancedV3(2); render(<CredentialsSection />)
  expect(screen.getByText(STORAGE_NOTE)).toBeInTheDocument()
  await userEvent.click(inManager('SNMPv3 user 2'))
  await userEvent.type(screen.getByLabelText('Secret name'), 'snmp/acme-retail-v3')

  // While one credential is kept in the secret manager the note says so, in place of the storage note.
  expect(screen.getByText(SECRET_NOTE)).toBeInTheDocument()
  expect(screen.queryByText(STORAGE_NOTE)).not.toBeInTheDocument()

  await userEvent.click(within(group('SNMPv3 user 2')).getByRole('radio', { name: 'Kept in New Relic' }))
  expect(screen.getByText(STORAGE_NOTE)).toBeInTheDocument()
  expect(screen.queryByText(SECRET_NOTE)).not.toBeInTheDocument()
  expect(screen.queryByText(SECRET_LINE)).not.toBeInTheDocument()
  expect(getState().monitor.credentials[1]).toEqual(newCredential('cred-2', 'v3'))
  expect(screen.getAllByLabelText('User name')).toHaveLength(2)
})

// Moving a row back to New Relic keeps the secret's name on the screen, so the next click on "In your secret
// manager" gives it back. What was typed in New Relic still goes when the row moves into the manager.
test("moving a row back to New Relic and into the manager again gives the secret's name back", async () => {
  advancedV3(2); render(<CredentialsSection />)
  await userEvent.click(inManager('SNMPv3 user 2'))
  await userEvent.type(screen.getByLabelText('Secret name'), 'snmp/acme-retail-v3')
  const inNewRelic = () =>
    userEvent.click(within(group('SNMPv3 user 2')).getByRole('radio', { name: 'Kept in New Relic' }))
  await inNewRelic()
  expect(getState().monitor.credentials[1]).toEqual(newCredential('cred-2', 'v3'))

  await userEvent.click(inManager('SNMPv3 user 2'))
  expect(screen.getByLabelText('Secret name')).toHaveValue('snmp/acme-retail-v3')
  expect(screen.getByText('AWS Secrets Manager · snmp/acme-retail-v3')).toBeInTheDocument()
  expect(getState().monitor.credentials[1]).toEqual({ id: 'cred-2', version: 'v3', secretName: 'snmp/acme-retail-v3' })

  // A user typed in New Relic in between is dropped on the way in, as ever, and the name is still there.
  await inNewRelic()
  await userEvent.type(screen.getAllByLabelText('User name')[1], 'nr-poller')
  await userEvent.click(inManager('SNMPv3 user 2'))
  expect(getState().monitor.credentials[1]).toEqual({ id: 'cred-2', version: 'v3', secretName: 'snmp/acme-retail-v3' })
  await inNewRelic()
  expect(getState().monitor.credentials[1]).toEqual(newCredential('cred-2', 'v3'))

  // The other row never had a secret, so it starts blank, and the name is its row's alone.
  await userEvent.click(inManager('SNMPv3 user 1'))
  expect(getState().monitor.credentials[0]).toEqual({ id: 'cred-1', version: 'v3', secretName: '' })
})

// Where the secret is sits under the row's header, on a line of its own that has the whole row to use
// and not what is left beside the title and the three buttons, and it is one run of text that can't be
// broken: the secret's name is never split across two lines, whichever manager it is in. Which layout the
// browser draws is its own; jsdom has none, so the style and where the block stands are what is checked.
test.each([
  ['AWS Secrets Manager', null, 'AWS Secrets Manager · snmp/acme-retail-v3'],
  ['Azure Key Vault', /^Key vault name/, 'Azure Key Vault acme-netops · snmp/acme-retail-v3'],
  ['GCP Secret Manager', /^Project ID/, 'GCP Secret Manager, project acme-net-prod · snmp/acme-retail-v3'],
])("the place of a secret in %s is one run that can't break, under the row's header", async (label, field, words) => {
  advancedV3(); render(<CredentialsSection />)
  await userEvent.click(inManager('SNMPv3 user 1'))
  await userEvent.selectOptions(screen.getByLabelText('Secret manager'), label)
  if (field !== null) {
    await fill(userEvent.setup(), screen.getByRole('textbox', { name: field }), label === 'GCP Secret Manager' ? 'acme-net-prod' : 'acme-netops')
  }
  await fill(userEvent.setup(), screen.getByLabelText('Secret name'), 'snmp/acme-retail-v3')
  const place = screen.getByText(words)
  expect(place).toHaveStyle({ whiteSpace: 'nowrap' })
  const header = screen.getByText('1. SNMPv3 user').closest('div')
  expect(header).not.toContainElement(place)
  expect(header).toContainElement(screen.getByRole('button', { name: 'Remove SNMPv3 user 1' }))
})

test('the one-manager line shows with two credentials kept there, and not with one', async () => {
  advancedV3(2); render(<CredentialsSection />)
  await userEvent.click(inManager('SNMPv3 user 1'))
  expect(screen.getByText(SECRET_LINE)).toBeInTheDocument()
  expect(screen.queryByText(ONE_MANAGER)).not.toBeInTheDocument()

  await userEvent.click(inManager('SNMPv3 user 2'))
  // Each secret row says it: the line applies to every credential kept in the manager.
  expect(screen.getAllByText(ONE_MANAGER)).toHaveLength(2)
  expect(screen.getAllByText(SECRET_LINE)).toHaveLength(2)
  // Both rows show the one manager, so a change in either is the other's.
  const [first, second] = screen.getAllByLabelText('Secret manager')
  await userEvent.selectOptions(second, 'GCP Secret Manager')
  expect(first).toHaveValue('gcp')
  expect(getState().monitor.secretManager.kind).toBe('gcp')
})

test("a secret in a cluster's own list counts toward the line, though it is another list", async () => {
  updateState((s) => withCluster(addCredential({ ...s, mode: 'advanced' }, 'v3'), testCluster(
    'dc', 'Data center', '10.10.0.0/20',
    { credentials: 'own', ownCredentials: [{ id: 'dc-cred-1', version: 'v3', secretName: 'snmp/dc-v3' }] },
  )))
  render(<CredentialsSection />)
  await userEvent.click(inManager('SNMPv3 user 1'))
  expect(screen.getAllByText(ONE_MANAGER)).toHaveLength(1)
})

// The note on the choice of where an SNMPv3 credential is kept (phase 16, Task 13): on the first SNMPv3 row
// of the setup's list, in an advanced setup, and never on a cluster's own list.
const NOTE_TITLE = 'Kept in your secret manager'
const cardTitles = () => screen.queryAllByLabelText(/^Note \d+: /)
  .map((card) => card.getAttribute('aria-label')!.replace(/^Note \d+: /, ''))
const pins = () => screen.queryAllByRole('img', { name: /^Note \d+$/ })

test("with notes on, the first SNMPv3 row's choice has the note, and no other row has one", () => {
  setNotesOn(true)
  updateState((s) => addCredential(addCredential(addCredential({ ...s, mode: 'advanced' }, 'v2c'), 'v3'), 'v3'))
  render(<NotesLayout><CredentialsSection /></NotesLayout>)

  expect(cardTitles()).toEqual([NOTE_TITLE])
  // The pin is in the box round the first choice (the second row's is the one under the community's).
  const box = pins()[0].parentElement!.parentElement!
  expect(box).toContainElement(group('SNMPv3 user 2'))
  expect(box).not.toContainElement(group('SNMPv3 user 3'))
  expect(pins()).toHaveLength(1)
  // The note is on the choice and not on the row: the row's title and fields stand outside the box.
  expect(box).not.toContainElement(screen.getByText('2. SNMPv3 user'))
})

test('the note stays on the choice of the first SNMPv3 row while it moves to the secret manager', async () => {
  setNotesOn(true)
  advancedV3(); render(<NotesLayout><CredentialsSection /></NotesLayout>)
  const box = pins()[0].parentElement!.parentElement!

  await userEvent.click(inManager('SNMPv3 user 1'))

  expect(cardTitles()).toEqual([NOTE_TITLE])
  expect(pins()[0].parentElement!.parentElement).toBe(box)
  expect(box).toContainElement(group('SNMPv3 user 1'))
})

test('a simple setup, a list of community strings and notes off have no pin on the choice', () => {
  setNotesOn(true)
  updateState((s) => addCredential(addCredential({ ...s, mode: 'simple' }, 'v2c'), 'v3'))
  const simple = render(<NotesLayout><CredentialsSection /></NotesLayout>)
  expect(cardTitles()).toEqual([])
  simple.unmount()

  updateState((s) => ({ ...s, mode: 'advanced', monitor: { ...s.monitor, credentials: [newCredential('cred-9', 'v2c')] } }))
  const community = render(<NotesLayout><CredentialsSection /></NotesLayout>)
  expect(cardTitles()).toEqual([])
  community.unmount()

  setNotesOn(false)
  advancedV3(); render(<NotesLayout><CredentialsSection /></NotesLayout>)
  expect(pins()).toHaveLength(0)
  // The choice is there, as the second row, after the community string set above.
  expect(group('SNMPv3 user 2')).toBeInTheDocument()
})

test("a cluster's own list, which is given no note, has no second pin", () => {
  setNotesOn(true)
  updateState((s) => ({ ...s, mode: 'advanced' }))
  const edits: CredentialEdits = { add: vi.fn(), replace: vi.fn(), move: vi.fn(), remove: vi.fn() }
  render(<NotesLayout><CredentialList credentials={[newCredential('own-1', 'v3')]} edits={edits} /></NotesLayout>)

  // The list still offers the choice, as an advanced setup's cluster has it, but there is nothing to pin.
  expect(group('SNMPv3 user 1')).toBeInTheDocument()
  expect(pins()).toHaveLength(0)
  expect(cardTitles()).toEqual([])
})

test("both lists at once give the note once: the setup's carries it and a cluster's does not", () => {
  setNotesOn(true)
  updateState((s) => withCluster(addCredential({ ...s, mode: 'advanced' }, 'v3'), testCluster(
    'dc', 'Data center', '10.10.0.0/20',
    { credentials: 'own', ownCredentials: [newCredential('dc-cred-1', 'v3')] },
  )))
  const edits: CredentialEdits = { add: vi.fn(), replace: vi.fn(), move: vi.fn(), remove: vi.fn() }
  render(
    <NotesLayout>
      <CredentialsSection />
      <CredentialList credentials={getState().monitor.clusters[0].ownCredentials} edits={edits} />
    </NotesLayout>,
  )

  expect(screen.getAllByRole('radiogroup')).toHaveLength(2)
  expect(cardTitles()).toEqual([NOTE_TITLE])
  expect(pins()).toHaveLength(1)
})
