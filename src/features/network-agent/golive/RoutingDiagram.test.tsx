import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { updateState } from '../data/networkAgentStore'
import { applyLiveMonitor } from '../logic/discovery'
import { joinMachine } from '../logic/joining'
import { setFlow, setFlowRate } from '../logic/monitor'
import { settleRoles } from '../logic/roles'
import { discovered, raised, savedAs } from '../logic/testStates'
import type { Machine, NetworkAgentState } from '../types'
import { RoutingDiagram } from './RoutingDiagram'

beforeEach(() => localStorage.clear())

// The diagrams on the presenter's sample with discovery done, whose plan asks for 23 machines:
// 12 SNMP polling (-01 to -12), 8 flow (-13 to -20, and -13 holds 10.20.0.21 UDP 9995), 2 syslog
// (-21 and -22, and -21 holds 10.20.0.22 UDP 514) and 1 failover (-23). Machines join in that
// order, each given its role as it joins, as in the Demo. With discovery done an answer of step 2
// counts once step 2 is saved, so a test that changes one saves it as step 2's button does
// (applyLiveMonitor), or with savedAs for the one answer the button refuses: a Yes with no number.
const nameOf = (n: number): string => `nyc-netagent-${String(n).padStart(2, '0')}`

// The sample with its first `count` machines in.
function joined(count: number): NetworkAgentState {
  let s = settleRoles(discovered())
  for (let i = 1; i < count; i++) s = joinMachine(s)
  return s
}

// The state with machine `n` set to a status, for one that goes offline and comes back.
const withStatus = (
  s: NetworkAgentState, n: number, status: Machine['status'],
): NetworkAgentState => ({
  ...s, machines: s.machines.map((m) => (m.name === nameOf(n) ? { ...m, status } : m)),
})

// A diagram on its own, for the demo saved as `state` first.
function renderDiagram(state: NetworkAgentState, kind: 'flow' | 'syslog') {
  updateState(() => state)
  return render(<RoutingDiagram kind={kind} />)
}

const TIP = 'Tip: give this address a DNS name or a virtual IP, so devices never need re-pointing.'
const FLOW_ADDRESS = '10.20.0.21 UDP 9995'
// Step 6 has three Copy buttons (the command's and one under each diagram), so the diagrams' say
// which address they copy.
const COPY_FLOW = 'Copy the flow address'
const COPY_SYSLOG = 'Copy the syslog address'
// A machine the plan needs now that has not joined: a dashed box with no name and no share.
const NEEDED_FLOW = 'Another flow machine · needed now'
const NEEDED_SYSLOG = 'Another syslog machine · needed now'

// What the machines box lists, one item to a machine, with the dashed ones that are not here yet.
const machineItems = (diagram: HTMLElement) =>
  within(within(diagram).getByRole('list')).getAllByRole('listitem')

test('draws devices, the address, the machines and New Relic', () => {
  // Every flow machine is in, so the address is live and eight machines are drawn as one line.
  renderDiagram(joined(20), 'flow')

  const diagram = screen.getByRole('region', { name: 'How flow reaches New Relic' })
  const inside = within(diagram)
  expect(
    inside.getByText('How flow reaches New Relic · 12,000 records a second'),
  ).toBeInTheDocument()
  expect(inside.getByText('Your devices')).toBeInTheDocument()
  expect(inside.getByText('every device sends to one address')).toBeInTheDocument()
  // The address is in its box, on the machine that holds it, and again under the picture. The holder's
  // box is found by its line, matched whole so that no other box can be taken for it.
  expect(inside.getAllByText(FLOW_ADDRESS)).toHaveLength(2)
  const holder = inside.getByText(new RegExp(`^on ${nameOf(13)}$`)).parentElement as HTMLElement
  expect(within(holder).getByText(FLOW_ADDRESS)).toBeInTheDocument()
  expect(within(holder).getByText("forwards each device's records")).toBeInTheDocument()
  // The machines are one line for all eight, and the one that joins only if volume grows is dashed.
  const [group, next] = machineItems(diagram)
  expect(machineItems(diagram)).toHaveLength(2)
  expect(group).toHaveTextContent('8 machines · ~1,500 records a second each')
  expect(group).toHaveStyle({ borderStyle: 'solid' })
  expect(within(next).getByText('Another flow machine')).toBeInTheDocument()
  expect(next).toHaveTextContent('joins when volume passes ~13,600 records a second')
  expect(next).toHaveStyle({ borderStyle: 'dashed', color: 'var(--muted)' })
  expect(inside.getByText('New Relic')).toBeInTheDocument()
})

test('syslog lists its two machines and the third dashed', () => {
  renderDiagram(joined(22), 'syslog')

  const diagram = screen.getByRole('region', { name: 'How syslog reaches New Relic' })
  const inside = within(diagram)
  expect(
    inside.getByText('How syslog reaches New Relic · 3,000 messages a second'),
  ).toBeInTheDocument()
  expect(inside.getAllByText('10.20.0.22 UDP 514')).toHaveLength(2)
  expect(inside.getByText(`on ${nameOf(21)}`)).toBeInTheDocument()
  expect(inside.getByText("forwards each device's messages")).toBeInTheDocument()
  // Two machines are drawn one by one, each with its container and its share of the 3,000. The
  // third joins only if volume passes what the two take, so it is dashed and quiet.
  const [first, second, third] = machineItems(diagram)
  expect(machineItems(diagram)).toHaveLength(3)
  for (const [item, n] of [[first, 21], [second, 22]] as const) {
    expect(item).toHaveTextContent(`${nameOf(n)} · 1 container · ~1,500 messages a second`)
    expect(item).toHaveStyle({ borderStyle: 'solid' })
  }
  expect(within(third).getByText('Another syslog machine')).toBeInTheDocument()
  expect(third).toHaveTextContent('joins when volume passes ~3,400 messages a second')
  expect(third).toHaveStyle({ borderStyle: 'dashed', color: 'var(--muted)' })
})

test('the address shows with Copy and the tip once its machine connects', async () => {
  const user = userEvent.setup()
  // Twelve machines are in and all of them poll SNMP: no machine holds the flow address yet.
  renderDiagram(joined(12), 'flow')

  const diagram = screen.getByRole('region', { name: 'How flow reaches New Relic' })
  expect(within(diagram).getAllByText(FLOW_ADDRESS)).toHaveLength(1)
  expect(within(diagram).getByText('on the first flow machine to join')).toBeInTheDocument()
  // The plan is drawn before any of its machines is in: one dashed box for the 8 it needs now, and
  // no share, because no machine takes any of the load yet.
  expect(within(diagram).getByText('8 more flow machines · needed now')).toBeInTheDocument()
  expect(within(diagram).queryByText(/ each$/)).not.toBeInTheDocument()
  // Nothing to copy yet: the diagram has no button at all.
  expect(within(diagram).queryByRole('button')).not.toBeInTheDocument()
  expect(within(diagram).queryByText(TIP)).not.toBeInTheDocument()

  // -13 joins while the diagram is on the page, and is given flow. Its address is live, and until
  // the next flow machine joins it takes all 12,000 records a second, with 7 machines still needed.
  act(() => updateState(joinMachine))

  expect(
    within(diagram).getByText('1 machine · ~12,000 records a second each'),
  ).toBeInTheDocument()
  expect(within(diagram).getByText('7 more flow machines · needed now')).toBeInTheDocument()
  expect(within(diagram).getAllByText(FLOW_ADDRESS)).toHaveLength(2)
  expect(within(diagram).getByText(`on ${nameOf(13)}`)).toBeInTheDocument()
  expect(within(diagram).getByText(TIP)).toBeInTheDocument()
  await user.click(within(diagram).getByRole('button', { name: COPY_FLOW }))
  expect(await navigator.clipboard.readText()).toBe(FLOW_ADDRESS)
  expect(await within(diagram).findByRole('button', { name: 'Copied' })).toBeInTheDocument()
})

test('the machine keeps the address while it is down, and Copy and the tip wait for it', () => {
  // -13 goes offline: it still holds the address, so the box says so, but the address is not live
  // until the machine is back, so there is nothing to copy and no tip.
  renderDiagram(withStatus(joined(20), 13, 'offline'), 'flow')

  const diagram = screen.getByRole('region', { name: 'How flow reaches New Relic' })
  expect(within(diagram).getByText(`on ${nameOf(13)}`)).toBeInTheDocument()
  expect(within(diagram).getAllByText(FLOW_ADDRESS)).toHaveLength(1)
  expect(within(diagram).queryByRole('button')).not.toBeInTheDocument()
  expect(within(diagram).queryByText(TIP)).not.toBeInTheDocument()

  act(() => updateState((s) => withStatus(s, 13, 'connected')))

  expect(within(diagram).getAllByText(FLOW_ADDRESS)).toHaveLength(2)
  expect(within(diagram).getByRole('button', { name: COPY_FLOW })).toBeInTheDocument()
  expect(within(diagram).getByText(TIP)).toBeInTheDocument()
})

test('a kind that is off draws nothing', () => {
  // Flow is saved off in step 2: no flow diagram, though its roles still list machines. Syslog is
  // as it was.
  const noFlow = applyLiveMonitor(setFlow(joined(23), false))
  const { container } = renderDiagram(noFlow, 'flow')

  expect(container).toBeEmptyDOMElement()
  expect(screen.queryByRole('region')).not.toBeInTheDocument()
  render(<RoutingDiagram kind="syslog" />)
  expect(screen.getByRole('region', { name: 'How syslog reaches New Relic' })).toBeInTheDocument()
})

test('a machine the plan needs that has not joined is dashed, needed now and takes no share', () => {
  // Thirteen machines are in: 12 poll SNMP and -13 handles flow, so both syslog machines are still
  // to join. Neither is listed as a machine: each is a dashed box that says it is needed now, with
  // no share, because it takes none of the load until it is in. The address waits for the first.
  renderDiagram(joined(13), 'syslog')

  const diagram = screen.getByRole('region', { name: 'How syslog reaches New Relic' })
  const [first, second, next] = machineItems(diagram)
  expect(machineItems(diagram)).toHaveLength(3)
  for (const item of [first, second]) {
    expect(item).toHaveTextContent(new RegExp(`^${NEEDED_SYSLOG}$`))
    expect(item).toHaveStyle({ borderStyle: 'dashed', color: 'var(--muted)' })
  }
  expect(within(next).getByText('Another syslog machine')).toBeInTheDocument()
  expect(next).toHaveTextContent('joins when volume passes ~3,400 messages a second')
  expect(within(diagram).getByText('on the first syslog machine to join')).toBeInTheDocument()
})

// The diagram is not drawn again for a machine that joins: the slot that was needed becomes the machine.
test('a slot still needed turns into the machine that joins it, in the same box', () => {
  // Twenty machines are in, so both syslog machines are still to join and the address has no holder.
  renderDiagram(joined(20), 'syslog')

  const diagram = screen.getByRole('region', { name: 'How syslog reaches New Relic' })
  const [first, second] = machineItems(diagram)
  expect(first).toHaveTextContent(new RegExp(`^${NEEDED_SYSLOG}$`))
  expect(within(diagram).getByText('on the first syslog machine to join')).toBeInTheDocument()

  // -21 joins with the diagram on the page and is given the first syslog slot. It is the only
  // syslog machine in, so it takes all 3,000 messages a second for now.
  act(() => updateState(joinMachine))

  const [now, still] = machineItems(diagram)
  expect(now).toBe(first)
  expect(now).toHaveTextContent(new RegExp(`^${nameOf(21)} · 1 container · ~3,000 messages a second$`))
  expect(now).toHaveStyle({ borderStyle: 'solid' })
  // The slot behind it is still needed, and the address is now held and live.
  expect(still).toBe(second)
  expect(still).toHaveTextContent(new RegExp(`^${NEEDED_SYSLOG}$`))
  expect(within(diagram).getByText(new RegExp(`^on ${nameOf(21)}$`))).toBeInTheDocument()
  expect(within(diagram).getAllByText('10.20.0.22 UDP 514')).toHaveLength(2)
  expect(within(diagram).getByRole('button', { name: COPY_SYSLOG })).toBeInTheDocument()

  // -22 joins the second slot, in its box, and the two share the load: -21's share falls to 1,500.
  act(() => updateState(joinMachine))

  expect(machineItems(diagram)[1]).toBe(second)
  expect(now).toHaveTextContent(new RegExp(`^${nameOf(21)} · 1 container · ~1,500 messages a second$`))
  expect(second).toHaveTextContent(new RegExp(`^${nameOf(22)} · 1 container · ~1,500 messages a second$`))
  expect(within(diagram).queryByText(NEEDED_SYSLOG)).not.toBeInTheDocument()
})

// §10's "Raise flow volume" with all 8 flow machines in: the plan now needs a ninth. The group line
// counts the 8 that are in and their share of the raised load, and the slot the ninth will take is
// needed now, until it joins and the share falls.
test('with the group line, a slot still needed follows it, dashed, until its machine joins', () => {
  renderDiagram(raised(joined(23)), 'flow')

  const diagram = screen.getByRole('region', { name: 'How flow reaches New Relic' })
  const [group, needed, next] = machineItems(diagram)
  expect(machineItems(diagram)).toHaveLength(3)
  expect(group).toHaveTextContent(/^8 machines · ~1,875 records a second each$/)
  expect(group).toHaveStyle({ borderStyle: 'solid' })
  expect(needed).toHaveTextContent(new RegExp(`^${NEEDED_FLOW}$`))
  expect(needed).toHaveStyle({ borderStyle: 'dashed', color: 'var(--muted)' })
  expect(next).toHaveTextContent('joins when volume passes ~15,300 records a second')

  // The ninth flow machine joins with the diagram on the page. The group says so where it stands.
  act(() => updateState(joinMachine))

  expect(machineItems(diagram)).toHaveLength(2)
  expect(machineItems(diagram)[0]).toBe(group)
  expect(group).toHaveTextContent(/^9 machines · ~1,667 records a second each$/)
  expect(within(diagram).queryByText(NEEDED_FLOW)).not.toBeInTheDocument()
})

// A plan of more than three machines stays summed up while it fills: one line for the machines that
// are in, and one dashed box that counts the ones still needed, down in place as they join.
test('a big plan counts its machines still needed in one dashed box', () => {
  // Twelve machines are in and all of them poll SNMP, so none of flow's 8 is in.
  renderDiagram(joined(12), 'flow')

  const diagram = screen.getByRole('region', { name: 'How flow reaches New Relic' })
  const [needed, next] = machineItems(diagram)
  expect(machineItems(diagram)).toHaveLength(2)
  expect(needed).toHaveTextContent(/^8 more flow machines · needed now$/)
  expect(needed).toHaveStyle({ borderStyle: 'dashed', color: 'var(--muted)' })
  expect(within(next).getByText('Another flow machine')).toBeInTheDocument()

  // -13 joins: the group line comes, and the same box counts one fewer.
  act(() => updateState(joinMachine))
  const [group, still] = machineItems(diagram)
  expect(group).toHaveTextContent(/^1 machine · ~12,000 records a second each$/)
  expect(still).toBe(needed)
  expect(needed).toHaveTextContent(/^7 more flow machines · needed now$/)

  // Six more join, so one is still needed, and the box says it as it says one machine.
  for (let i = 0; i < 6; i++) act(() => updateState(joinMachine))
  expect(group).toHaveTextContent(/^7 machines · ~1,714 records a second each$/)
  expect(needed).toHaveTextContent(new RegExp(`^${NEEDED_FLOW}$`))

  // The eighth joins and the box goes: the line, then the machine that would join if volume grew.
  act(() => updateState(joinMachine))
  const [line, last] = machineItems(diagram)
  expect(machineItems(diagram)).toHaveLength(2)
  expect(line).toBe(group)
  expect(last).toBe(next)
  expect(group).toHaveTextContent(/^8 machines · ~1,500 records a second each$/)
})

test('a volume that is not entered is said so and not drawn as a share', () => {
  // A Yes with no number: the one machine holds the address, but there is nothing to split.
  renderDiagram(savedAs(joined(13), { flowRate: '' }), 'flow')

  const diagram = screen.getByRole('region', { name: 'How flow reaches New Relic' })
  expect(
    within(diagram).getByText('How flow reaches New Relic · volume not entered'),
  ).toBeInTheDocument()
  const [only, next] = machineItems(diagram)
  expect(only).toHaveTextContent(`${nameOf(13)} · 1 container · volume not entered`)
  expect(within(next).getByText('Another flow machine')).toBeInTheDocument()
  expect(next).toHaveTextContent('joins when volume passes ~1,700 records a second')
})

// A volume typed with a few zeros too many plans thousands of machines. It is a big plan, so the
// machines still needed are one box however many they are, and the page never draws a box for each.
test('a volume far past any fleet counts its machines still needed in one box', () => {
  // 17 million records a second plans 10,000 flow machines: the 8 that are in, and 9,992 missing.
  renderDiagram(applyLiveMonitor(setFlowRate(joined(20), '17,000,000')), 'flow')

  const diagram = screen.getByRole('region', { name: 'How flow reaches New Relic' })
  const [group, needed, next] = machineItems(diagram)
  expect(machineItems(diagram)).toHaveLength(3)
  expect(group).toHaveTextContent(/^8 machines · ~2,125,000 records a second each$/)
  expect(needed).toHaveTextContent(/^9,992 more flow machines · needed now$/)
  expect(needed).toHaveStyle({ borderStyle: 'dashed', color: 'var(--muted)' })
  expect(next).toHaveTextContent('joins when volume passes ~17,000,000 records a second')
})

test('is one element, whatever it draws, so a note can pin on it', () => {
  // Before the address is live there is no Copy or tip, and after, there are. Either way it is one.
  const before = renderDiagram(joined(12), 'flow')
  expect(before.container.children).toHaveLength(1)
  before.unmount()

  const after = renderDiagram(joined(20), 'flow')
  expect(after.container.children).toHaveLength(1)
})
