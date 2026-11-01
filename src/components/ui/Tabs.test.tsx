import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { Tabs } from './Tabs'

beforeEach(() => localStorage.clear())

const TABS = [
  { id: 'devices', label: 'Devices' },
  { id: 'profiles', label: 'Profiles' },
  { id: 'flow', label: 'Flow' },
]

// Tabs is controlled, so changing tab needs a parent that keeps the open one. Like a real caller,
// it renders the panel itself.
function Harness({ onChange = () => {} }: { onChange?: (id: string) => void }) {
  const [active, setActive] = useState('devices')
  return (
    <>
      <Tabs
        label="Review"
        tabs={TABS}
        active={active}
        onChange={(id) => { setActive(id); onChange(id) }}
      />
      <div role="tabpanel" id={`panel-${active}`} aria-labelledby={`tab-${active}`}>
        Open: {active}
      </div>
    </>
  )
}

const tab = (name: string) => screen.getByRole('tab', { name })
// The line under a tab, read from its inline style: jsdom's computed style drops a border-bottom
// that sits beside a color set with var().
const lineUnder = (name: string) => tab(name).style.borderBottom
const BLUE_LINE = '2px solid var(--blue)'
const NO_LINE = '2px solid transparent'

test('marks the active tab and switches on click', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(<Harness onChange={onChange} />)

  expect(screen.getByRole('tablist', { name: 'Review' })).toBeInTheDocument()
  expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Devices', 'Profiles', 'Flow'])
  // Each tab is a button that names its panel, and only the open tab is a stop for the Tab key.
  expect(tab('Profiles').tagName).toBe('BUTTON')
  expect(tab('Profiles')).toHaveAttribute('id', 'tab-profiles')
  expect(tab('Profiles')).toHaveAttribute('aria-controls', 'panel-profiles')
  expect(tab('Devices')).toHaveAttribute('aria-selected', 'true')
  expect(tab('Devices')).toHaveAttribute('tabindex', '0')
  expect(lineUnder('Devices')).toBe(BLUE_LINE)
  for (const name of ['Profiles', 'Flow']) {
    expect(tab(name)).toHaveAttribute('aria-selected', 'false')
    expect(tab(name)).toHaveAttribute('tabindex', '-1')
    expect(lineUnder(name)).toBe(NO_LINE)
  }

  await user.click(tab('Profiles'))

  expect(onChange).toHaveBeenCalledWith('profiles')
  expect(tab('Profiles')).toHaveAttribute('aria-selected', 'true')
  expect(tab('Profiles')).toHaveAttribute('tabindex', '0')
  expect(lineUnder('Profiles')).toBe(BLUE_LINE)
  expect(tab('Devices')).toHaveAttribute('aria-selected', 'false')
  expect(tab('Devices')).toHaveAttribute('tabindex', '-1')
  expect(lineUnder('Devices')).toBe(NO_LINE)
  // The panel the caller renders is the one the open tab controls.
  const panel = screen.getByRole('tabpanel', { name: 'Profiles' })
  expect(panel).toHaveAttribute('id', tab('Profiles').getAttribute('aria-controls'))
})

test('moves with the arrow keys, wrapping', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(<Harness onChange={onChange} />)

  // The Tab key lands on the open tab, and the arrows take it from there.
  await user.tab()
  expect(tab('Devices')).toHaveFocus()

  await user.keyboard('{ArrowRight}')
  expect(tab('Profiles')).toHaveFocus()
  expect(onChange).toHaveBeenLastCalledWith('profiles')
  expect(tab('Profiles')).toHaveAttribute('aria-selected', 'true')
  expect(tab('Profiles')).toHaveAttribute('tabindex', '0')
  expect(tab('Devices')).toHaveAttribute('tabindex', '-1')

  await user.keyboard('{ArrowRight}')
  expect(tab('Flow')).toHaveFocus()
  expect(onChange).toHaveBeenLastCalledWith('flow')

  // Past the last tab comes the first.
  await user.keyboard('{ArrowRight}')
  expect(tab('Devices')).toHaveFocus()
  expect(onChange).toHaveBeenLastCalledWith('devices')
  expect(tab('Devices')).toHaveAttribute('aria-selected', 'true')

  // Before the first tab comes the last, then back along the row.
  await user.keyboard('{ArrowLeft}')
  expect(tab('Flow')).toHaveFocus()
  expect(onChange).toHaveBeenLastCalledWith('flow')
  await user.keyboard('{ArrowLeft}')
  expect(tab('Profiles')).toHaveFocus()
  expect(onChange).toHaveBeenLastCalledWith('profiles')
  expect(screen.getByRole('tabpanel', { name: 'Profiles' })).toBeInTheDocument()
})

test('leaves the arrow keys to the browser when a modifier is held', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(<Harness onChange={onChange} />)

  // Alt+Left is the browser's Back, so a tab must not take it.
  await user.tab()
  await user.keyboard('{Alt>}{ArrowRight}{ArrowLeft}{/Alt}')

  expect(onChange).not.toHaveBeenCalled()
  expect(tab('Devices')).toHaveFocus()
  expect(tab('Devices')).toHaveAttribute('aria-selected', 'true')
})
