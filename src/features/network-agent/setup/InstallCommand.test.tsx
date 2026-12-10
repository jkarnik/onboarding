import { beforeEach, describe, expect, test, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NotesLayout } from '../../../components/notes/NotesLayout'
import { updateState } from '../data/networkAgentStore'
import { JOIN_TOKEN, MASKED_JOIN_TOKEN, installCommand } from '../data/sampleData'
import { failMachine } from '../logic/failover'
import { setInstallRegion, setRegistryAddress, setRegistrySource } from '../logic/install'
import { REPLACEMENT_TOKEN, startReplacement } from '../logic/recovery'
import { running } from '../logic/testStates'
import { SETUP_NOTES } from '../notes/setupNotes'
import { InstallCommand, REGION_NEEDED, REGISTRY_NEEDED } from './InstallCommand'

// The command needs a data region, so most of these tests have one picked. The tests of the command
// before a region is picked clear it again in their own block, at the end.
beforeEach(() => {
  localStorage.clear()
  updateState((s) => setInstallRegion(s, 'US'))
})

test('shows the masked command and keeps the token off the screen', () => {
  const { container } = render(<InstallCommand />)

  // Exactly the masked command, line breaks and indentation included.
  expect(container.querySelector('pre')?.textContent).toBe(installCommand(MASKED_JOIN_TOKEN))
  expect(container).not.toHaveTextContent(JOIN_TOKEN)
})

test('copy puts the full command on the clipboard', async () => {
  const user = userEvent.setup()
  const { container } = render(<InstallCommand />)

  await user.click(screen.getByRole('button', { name: 'Copy' }))

  expect(await navigator.clipboard.readText()).toBe(installCommand(JOIN_TOKEN))
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  // The full token goes to the clipboard and stays off the screen.
  expect(container).not.toHaveTextContent(JOIN_TOKEN)
})

// Step 1 shows what comes next once the command has been copied, so the button's press is handed on.
test('a press of Copy is told to the page that asked to hear of it', async () => {
  const user = userEvent.setup()
  const onCopy = vi.fn()
  render(<InstallCommand onCopy={onCopy} />)
  expect(onCopy).not.toHaveBeenCalled()

  await user.click(screen.getByRole('button', { name: 'Copy' }))

  expect(onCopy).toHaveBeenCalledTimes(1)
})

// Step 1 pins its note on the Copy button: the pin comes right after the button. The command is drawn
// inside the notes layout, as the setup page does, and the layout numbers the pin 1. jsdom does no layout
// and the layout counts a width it cannot measure as wide, so the card is listed in the rail and not
// under the button, and it is still found by its label.
test('a note that is given is pinned to the Copy button', () => {
  render(<NotesLayout><InstallCommand note={SETUP_NOTES.installCopy} /></NotesLayout>)

  const copy = screen.getByRole('button', { name: 'Copy' })
  expect(copy.nextElementSibling).toBe(screen.getByRole('img', { name: 'Note 1' }))
  expect(screen.getByLabelText('Note 1: Copy')).toBeInTheDocument()
})

// Step 3's callout and the setup summary show the same command and ask for no note.
test('with no note given nothing is pinned', () => {
  render(<InstallCommand />)

  expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument()
  expect(screen.queryByRole('img', { name: /^Note \d+$/ })).not.toBeInTheDocument()
  expect(screen.queryAllByLabelText(/^Note \d+: /)).toHaveLength(0)
})

// Step 1 also pins a note on the command's box (`commandNote`), a block pin whose box holds the command
// and not the Copy button. The pin is found by its number, and its box is the one round the pin's corner
// span, as in StepInstall.test.tsx.
describe("the note on the command's box", () => {
  const pin = (n: number) => screen.queryByRole('img', { name: `Note ${n}` })
  const boxOfPin = (n: number) => pin(n)!.parentElement!.parentElement!

  test('with no commandNote there is no pin at all', () => {
    render(<NotesLayout><InstallCommand /></NotesLayout>)

    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: /^Note \d+$/ })).not.toBeInTheDocument()
    expect(screen.queryAllByLabelText(/^Note \d+: /)).toHaveLength(0)
  })

  test('a commandNote is one pin, whose box holds the command and not the Copy button', () => {
    const { container } = render(
      <NotesLayout><InstallCommand commandNote={SETUP_NOTES.installControlPlane} /></NotesLayout>,
    )

    expect(screen.getAllByRole('img', { name: /^Note \d+$/ })).toHaveLength(1)
    expect(screen.getByLabelText('Note 1: Config from the control plane')).toBeInTheDocument()
    const box = boxOfPin(1)
    expect(box).toContainElement(container.querySelector('pre'))
    expect(box).not.toContainElement(screen.getByRole('button', { name: 'Copy' }))
  })

  test('it comes before the Copy button\'s own note, which stays on the button', () => {
    render(
      <NotesLayout>
        <InstallCommand commandNote={SETUP_NOTES.installControlPlane} note={SETUP_NOTES.installCopy} />
      </NotesLayout>,
    )

    expect(screen.getByLabelText('Note 1: Config from the control plane')).toBeInTheDocument()
    expect(screen.getByLabelText('Note 2: Copy')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy' }).nextElementSibling).toBe(pin(2))
  })

  test('the pin is on the box where the region or the registry address is asked for, too', () => {
    localStorage.clear() // no region is picked
    const { unmount } = render(
      <NotesLayout><InstallCommand commandNote={SETUP_NOTES.installControlPlane} /></NotesLayout>,
    )
    expect(boxOfPin(1)).toContainElement(screen.getByText(REGION_NEEDED))
    unmount()

    updateState((s) => setRegistrySource(setInstallRegion(s, 'US'), 'company'))
    render(<NotesLayout><InstallCommand commandNote={SETUP_NOTES.installControlPlane} /></NotesLayout>)
    expect(boxOfPin(1)).toContainElement(screen.getByText(REGISTRY_NEEDED))
  })

  test('the same pin carries on when the region is picked', () => {
    localStorage.clear()
    render(<NotesLayout><InstallCommand commandNote={SETUP_NOTES.installControlPlane} /></NotesLayout>)
    const box = boxOfPin(1)
    expect(box).toContainElement(screen.getByText(REGION_NEEDED))

    act(() => updateState((s) => setInstallRegion(s, 'US')))

    expect(boxOfPin(1)).toBe(box) // the same box, so the card is not made anew
    expect(box).toContainElement(document.querySelector('pre'))
  })
})

test('sets the command in a box that scrolls sideways on a narrow screen', () => {
  const { container } = render(<InstallCommand />)

  expect(container.querySelector('pre')).toHaveStyle({
    background: 'var(--panel-2)', overflowX: 'auto',
  })
})

// A replacement machine joins with a token of its own (step 8), and its command looks the same: the
// box and the button are both built from the token the component is given.
const OTHER_TOKEN = 'nrjt-acme-0123456789ab'

test('a token that is given is the one in the command Copy puts on the clipboard', async () => {
  const user = userEvent.setup()
  const { container } = render(<InstallCommand token={OTHER_TOKEN} />)

  await user.click(screen.getByRole('button', { name: 'Copy' }))

  expect(await navigator.clipboard.readText()).toBe(installCommand(OTHER_TOKEN))
  expect(container).not.toHaveTextContent('0123456789ab')
})

test('the box shows the command of that token masked as step 1 masks its own', () => {
  const { container } = render(<InstallCommand token={OTHER_TOKEN} />)

  expect(container.querySelector('pre')?.textContent).toBe(installCommand(MASKED_JOIN_TOKEN))
  expect(container).not.toHaveTextContent(OTHER_TOKEN)
})

test('what is shown is what is copied: the same command, with the token masked', async () => {
  const user = userEvent.setup()
  const { container } = render(<InstallCommand token={OTHER_TOKEN} />)

  await user.click(screen.getByRole('button', { name: 'Copy' }))

  const copied = await navigator.clipboard.readText()
  const shown = container.querySelector('pre')?.textContent
  expect(shown).not.toBe(copied)
  expect(shown?.replace(MASKED_JOIN_TOKEN, OTHER_TOKEN)).toBe(copied)
})

// The mask keeps how the token starts, up to its first dash, and hides the rest, so the box is built
// from the token it was given and not from a text of its own.
test('the box keeps the start of the token it is given and hides the rest', () => {
  const { container } = render(<InstallCommand token="nrjx-acme-0123456789ab" />)

  const bullets = MASKED_JOIN_TOKEN.slice('nrjt-'.length)
  expect(container.querySelector('pre')?.textContent).toBe(installCommand(`nrjx-${bullets}`))
  expect(container).not.toHaveTextContent('0123456789ab')
})

// The setup summary puts the command under its machines and words the button for what it is for there:
// adding a machine. The label is the only thing it changes, so the command and its token are as they are.
test('a label that is given is the words on the button, which still copies the whole command', async () => {
  const user = userEvent.setup()
  const { container } = render(<InstallCommand label="Copy install command" />)

  expect(screen.queryByRole('button', { name: 'Copy' })).not.toBeInTheDocument()
  expect(container.querySelector('pre')?.textContent).toBe(installCommand(MASKED_JOIN_TOKEN))

  await user.click(screen.getByRole('button', { name: 'Copy install command' }))

  expect(await navigator.clipboard.readText()).toBe(installCommand(JOIN_TOKEN))
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  expect(container).not.toHaveTextContent(JOIN_TOKEN)
})

// The token that works is the first install's until a replacement is asked for, and the replacement's
// from then on (joinToken). Step 1 and step 3's callout give the command with no token of their own,
// so they follow it; a token that is given (the replacement's box has its own) is still the one used.
test('with no token given, the command carries the token that works now', async () => {
  const user = userEvent.setup()
  updateState(() => startReplacement(failMachine(running(), 'nyc-netagent-02'), 'nyc-netagent-02'))
  const { container } = render(<InstallCommand />)

  await user.click(screen.getByRole('button', { name: 'Copy' }))

  expect(await navigator.clipboard.readText()).toBe(installCommand(REPLACEMENT_TOKEN))
  expect(container).not.toHaveTextContent(REPLACEMENT_TOKEN.slice('nrjt-'.length))
})

test('a token that is given is used even while a replacement is on its way', async () => {
  const user = userEvent.setup()
  updateState(() => startReplacement(failMachine(running(), 'nyc-netagent-02'), 'nyc-netagent-02'))
  render(<InstallCommand token={OTHER_TOKEN} />)

  await user.click(screen.getByRole('button', { name: 'Copy' }))

  expect(await navigator.clipboard.readText()).toBe(installCommand(OTHER_TOKEN))
})

// Until a region is picked there is no command: a box says so where the command would be, with no Copy
// and nothing to pin a note on, whoever shows the command.
describe('before a data region is picked', () => {
  beforeEach(() => localStorage.clear())

  test('the command is replaced by the words, with no Copy', () => {
    const { container } = render(<InstallCommand />)

    expect(screen.getByText(REGION_NEEDED)).toBeInTheDocument()
    expect(container.querySelector('pre')).not.toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(container).not.toHaveTextContent('docker')
  })

  test('a token or a label that is given changes nothing, and a note has no button to sit on', () => {
    render(
      <NotesLayout>
        <InstallCommand token={OTHER_TOKEN} label="Copy install command" note={SETUP_NOTES.installCopy} />
      </NotesLayout>,
    )

    expect(screen.getByText(REGION_NEEDED)).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByRole('img', { name: /^Note \d+$/ })).not.toBeInTheDocument()
  })

  test('picking a region brings the command', () => {
    render(<InstallCommand />)
    expect(screen.queryByRole('button', { name: 'Copy' })).not.toBeInTheDocument()

    act(() => updateState((s) => setInstallRegion(s, 'JP')))

    expect(screen.queryByText(REGION_NEEDED)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument()
  })
})

// The company's registry names the image by its address, so with none typed there is no command.
describe("the company's registry", () => {
  const registry = { source: 'company' as const, address: 'artifactory.acme.com/netops-mirror' }

  test('with no address typed, what the command needs stands in its place, with no Copy', () => {
    updateState((s) => setRegistrySource(s, 'company'))
    render(<InstallCommand label="Copy install command" />)

    expect(screen.getByText(REGISTRY_NEEDED)).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(document.querySelector('pre')).toBeNull()
  })

  test('typing the address brings the command, at the pinned version and never latest', async () => {
    const user = userEvent.setup()
    updateState((s) => setRegistrySource(s, 'company'))
    const { container } = render(<InstallCommand />)

    act(() => updateState((s) => setRegistryAddress(s, registry.address)))

    expect(screen.queryByText(REGISTRY_NEEDED)).not.toBeInTheDocument()
    expect(container.querySelector('pre')?.textContent)
      .toBe(installCommand(MASKED_JOIN_TOKEN, { registry, version: '2.4.0' }))
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    const copied = await navigator.clipboard.readText()
    expect(copied).toBe(installCommand(JOIN_TOKEN, { registry, version: '2.4.0' }))
    expect(copied).not.toContain('latest')
  })
})
