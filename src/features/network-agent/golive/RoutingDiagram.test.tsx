import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { updateState } from '../data/networkAgentStore'
import { clusterPlans } from '../logic/clusterPlan'
import { applyLiveMonitor } from '../logic/discovery'
import { failMachine } from '../logic/failover'
import { joinMachine } from '../logic/joining'
import { setFlow, setFlowRate } from '../logic/monitor'
import { settleRoles } from '../logic/roles'
import {
  dcJoined, discovered, raised, savedAs, settle, startedFleet, withClusters, withDataCenter,
} from '../logic/testStates'
import type { Machine, NetworkAgentState } from '../types'
import { RoutingDiagram } from './RoutingDiagram'

beforeEach(() => localStorage.clear())

// The diagrams on the presenter's sample with discovery done, whose plan asks for 23 machines:
// 12 SNMP polling (-01 to -12), 8 flow (-13 to -20, at 10.20.0.31 to 10.20.0.38 UDP 9995), 2 syslog
// (-21 and -22, at 10.20.0.41 and 10.20.0.42 UDP 514) and 1 failover (-23). Machines join in that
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

// A diagram on its own, for the demo saved as `state` first: the setup's, or a cluster's with its id.
function renderDiagram(state: NetworkAgentState, kind: 'flow' | 'syslog', clusterId?: string) {
  updateState(() => state)
  return render(<RoutingDiagram kind={kind} clusterId={clusterId} />)
}

const TIP = 'Tip: give each address a DNS name or a virtual IP, so devices never need re-pointing.'
const LEAD =
  'Point each device at one of these addresses. Spread the devices so no machine gets more than it can take.'
// A machine the plan needs now that has not joined: a dashed box with no name and no share.
const NEEDED_FLOW = 'Another flow machine · needed now'
const NEEDED_SYSLOG = 'Another syslog machine · needed now'

// The address of flow slot i, 10.20.0.31 for the first: the diagram's text for it and for its Copy.
const flowIp = (slot: number): string => `10.20.0.${31 + slot}`
const syslogIp = (slot: number): string => `10.20.0.${41 + slot}`

// The items of the list a diagram names "Flow machines" or "Flow addresses" (or syslog's), by the
// kind its region is named for.
function itemsOf(diagram: HTMLElement, what: 'machines' | 'addresses'): HTMLElement[] {
  const kind = /^How (?:.+ )?(\w+) reaches/.exec(diagram.getAttribute('aria-label') ?? '')?.[1]
  const name = `${kind === 'syslog' ? 'Syslog' : 'Flow'} ${what}`
  return within(within(diagram).getByRole('list', { name })).getAllByRole('listitem')
}

// What the machines box lists, one item to a machine, with the dashed ones that are not here yet.
const machineItems = (diagram: HTMLElement) => itemsOf(diagram, 'machines')

// What the addresses list lists, one item to a machine that holds a slot, in slot order.
const addressItems = (diagram: HTMLElement) => itemsOf(diagram, 'addresses')

test('draws devices, each machine at its own address, and New Relic', () => {
  // Every flow machine is in, so the eight addresses are live and the machines are drawn as one box.
  renderDiagram(joined(20), 'flow')

  const diagram = screen.getByRole('region', { name: 'How flow reaches New Relic' })
  const inside = within(diagram)
  expect(
    inside.getByText('How flow reaches New Relic · 12,000 records a second'),
  ).toBeInTheDocument()
  expect(inside.getByText('Your devices')).toBeInTheDocument()
  expect(inside.getByText("each device sends to one flow machine's address")).toBeInTheDocument()
  // The machines are one box for all eight, over the span of their addresses in the mono face, and
  // the one that joins only if volume grows is dashed.
  const [group, next] = machineItems(diagram)
  expect(machineItems(diagram)).toHaveLength(2)
  expect(group).toHaveTextContent('8 machines · ~1,500 records a second each')
  expect(group).toHaveStyle({ borderStyle: 'solid' })
  expect(within(group).getByText('10.20.0.31 to 10.20.0.38 UDP 9995').tagName).toBe('CODE')
  expect(within(next).getByText('Another flow machine')).toBeInTheDocument()
  expect(next).toHaveTextContent('joins when volume passes ~13,600 records a second')
  expect(next).toHaveStyle({ borderStyle: 'dashed', color: 'var(--muted)' })
  expect(inside.getByText('New Relic')).toBeInTheDocument()
  // Under the picture: the lead, one item for each machine in slot order, and the tip.
  expect(inside.getByText(LEAD)).toBeInTheDocument()
  const items = addressItems(diagram)
  expect(items).toHaveLength(8)
  items.forEach((item, i) => {
    expect(within(item).getByText(`${flowIp(i)} UDP 9995`).tagName).toBe('CODE')
    expect(within(item).getByText(`on ${nameOf(13 + i)}`)).toBeInTheDocument()
    expect(within(item).getByRole('button', { name: `Copy ${flowIp(i)}` })).toBeInTheDocument()
  })
  expect(inside.getByText(TIP)).toBeInTheDocument()
  // No machine forwards to another, and there is no one address to copy.
  expect(inside.queryByText(/forwards/)).not.toBeInTheDocument()
  expect(inside.queryByText('every device sends to one address')).not.toBeInTheDocument()
  expect(inside.queryByRole('button', { name: 'Copy the flow address' })).not.toBeInTheDocument()
})

test('syslog draws each of its two machines at its address', () => {
  renderDiagram(joined(22), 'syslog')

  const diagram = screen.getByRole('region', { name: 'How syslog reaches New Relic' })
  const inside = within(diagram)
  expect(
    inside.getByText('How syslog reaches New Relic · 3,000 messages a second'),
  ).toBeInTheDocument()
  expect(inside.getByText("each device sends to one syslog machine's address")).toBeInTheDocument()
  // Two machines are drawn one by one, each with its container, its share of the 3,000 and its
  // address. The third joins only if volume passes what the two take, so it is dashed and quiet.
  const [first, second, third] = machineItems(diagram)
  expect(machineItems(diagram)).toHaveLength(3)
  for (const [item, n, slot] of [[first, 21, 0], [second, 22, 1]] as const) {
    expect(item).toHaveTextContent(`${nameOf(n)} · 1 container · ~1,500 messages a second`)
    expect(within(item).getByText(`${syslogIp(slot)} UDP 514`).tagName).toBe('CODE')
    expect(item).toHaveStyle({ borderStyle: 'solid' })
  }
  expect(within(third).getByText('Another syslog machine')).toBeInTheDocument()
  expect(third).toHaveTextContent('joins when volume passes ~3,400 messages a second')
  expect(third).toHaveStyle({ borderStyle: 'dashed', color: 'var(--muted)' })
  // One item for each of the two machines under the picture.
  const items = addressItems(diagram)
  expect(items).toHaveLength(2)
  expect(within(items[0]).getByText('10.20.0.41 UDP 514')).toBeInTheDocument()
  expect(within(items[0]).getByText(`on ${nameOf(21)}`)).toBeInTheDocument()
  expect(within(items[1]).getByText('10.20.0.42 UDP 514')).toBeInTheDocument()
  expect(within(items[1]).getByRole('button', { name: 'Copy 10.20.0.42' })).toBeInTheDocument()
  expect(inside.queryByText(/forwards/)).not.toBeInTheDocument()
})

test('an address shows with Copy once its machine connects', async () => {
  const user = userEvent.setup()
  // Twelve machines are in and all of them poll SNMP: no machine holds a flow address yet.
  renderDiagram(joined(12), 'flow')

  const diagram = screen.getByRole('region', { name: 'How flow reaches New Relic' })
  // The plan is drawn before any of its machines is in: one dashed box for the 8 it needs now, and
  // no share, because no machine takes any of the load yet.
  expect(within(diagram).getByText('8 more flow machines · needed now')).toBeInTheDocument()
  expect(within(diagram).queryByText(/ each$/)).not.toBeInTheDocument()
  // Nothing to point devices at yet: no list of addresses, no lead, no button and no tip.
  expect(within(diagram).queryByRole('list', { name: 'Flow addresses' })).not.toBeInTheDocument()
  expect(within(diagram).queryByText(LEAD)).not.toBeInTheDocument()
  expect(within(diagram).queryByRole('button')).not.toBeInTheDocument()
  expect(within(diagram).queryByText(TIP)).not.toBeInTheDocument()

  // -13 joins while the diagram is on the page, and is given flow. Its address is live, and until
  // the next flow machine joins it takes all 12,000 records a second, with 7 machines still needed.
  act(() => updateState(joinMachine))

  expect(
    within(diagram).getByText('1 machine · ~12,000 records a second each'),
  ).toBeInTheDocument()
  expect(within(diagram).getByText('7 more flow machines · needed now')).toBeInTheDocument()
  const items = addressItems(diagram)
  expect(items).toHaveLength(1)
  expect(within(items[0]).getByText('10.20.0.31 UDP 9995')).toBeInTheDocument()
  expect(within(items[0]).getByText(`on ${nameOf(13)}`)).toBeInTheDocument()
  expect(within(diagram).getByText(LEAD)).toBeInTheDocument()
  expect(within(diagram).getByText(TIP)).toBeInTheDocument()
  await user.click(within(items[0]).getByRole('button', { name: 'Copy 10.20.0.31' }))
  expect(await navigator.clipboard.readText()).toBe('10.20.0.31 UDP 9995')
  expect(await within(items[0]).findByRole('button', { name: 'Copied' })).toBeInTheDocument()
})

test('a machine that is down keeps its address, without Copy', () => {
  // -13 goes offline: it still holds its address, so its item says so, but the address is not live
  // until the machine is back, so there is nothing to copy. The others keep theirs, and the tip
  // stays for them.
  renderDiagram(withStatus(joined(20), 13, 'offline'), 'flow')

  const diagram = screen.getByRole('region', { name: 'How flow reaches New Relic' })
  const items = addressItems(diagram)
  expect(items).toHaveLength(8)
  expect(within(items[0]).getByText('10.20.0.31 UDP 9995')).toBeInTheDocument()
  expect(within(items[0]).getByText(`on ${nameOf(13)} · offline`)).toBeInTheDocument()
  expect(within(items[0]).queryByRole('button')).not.toBeInTheDocument()
  expect(within(diagram).queryByRole('button', { name: 'Copy 10.20.0.31' })).not.toBeInTheDocument()
  for (const i of [1, 7]) {
    expect(within(items[i]).getByText(`${flowIp(i)} UDP 9995`)).toBeInTheDocument()
    expect(within(items[i]).getByText(`on ${nameOf(13 + i)}`)).toBeInTheDocument()
    expect(within(items[i]).getByRole('button', { name: `Copy ${flowIp(i)}` })).toBeInTheDocument()
  }
  expect(within(diagram).getByText(TIP)).toBeInTheDocument()

  act(() => updateState((s) => withStatus(s, 13, 'connected')))

  expect(within(items[0]).getByText(`on ${nameOf(13)}`)).toBeInTheDocument()
  expect(within(items[0]).getByRole('button', { name: 'Copy 10.20.0.31' })).toBeInTheDocument()
})

test("the failover machine is at the failed machine's address", () => {
  // -13 stops responding and -23, the failover machine, takes over its flow slot, so it is now at
  // 10.20.0.31 and the other seven keep theirs.
  renderDiagram(failMachine(startedFleet(), nameOf(13)), 'flow')

  const diagram = screen.getByRole('region', { name: 'How flow reaches New Relic' })
  const items = addressItems(diagram)
  expect(items).toHaveLength(8)
  expect(within(items[0]).getByText('10.20.0.31 UDP 9995')).toBeInTheDocument()
  expect(within(items[0]).getByText(`on ${nameOf(23)}`)).toBeInTheDocument()
  expect(within(items[0]).getByRole('button', { name: 'Copy 10.20.0.31' })).toBeInTheDocument()
  expect(within(items[1]).getByText(`${flowIp(1)} UDP 9995`)).toBeInTheDocument()
  expect(within(items[1]).getByText(`on ${nameOf(14)}`)).toBeInTheDocument()
  expect(within(diagram).queryByText(new RegExp(`on ${nameOf(13)}`))).not.toBeInTheDocument()
})

test('the ninth flow machine shows its address', () => {
  // Raise flow volume needs a ninth flow machine. -24 joins, takes flow slot 8 and its address, and
  // the group says so over the span of the nine.
  renderDiagram(settle(joinMachine(raised(startedFleet()))), 'flow')

  const diagram = screen.getByRole('region', { name: 'How flow reaches New Relic' })
  const [group] = machineItems(diagram)
  expect(group).toHaveTextContent('9 machines · ~1,667 records a second each')
  expect(within(group).getByText('10.20.0.31 to 10.20.0.39 UDP 9995')).toBeInTheDocument()
  const items = addressItems(diagram)
  expect(items).toHaveLength(9)
  expect(within(items[8]).getByText('10.20.0.39 UDP 9995')).toBeInTheDocument()
  expect(within(items[8]).getByText(`on ${nameOf(24)}`)).toBeInTheDocument()
  expect(within(items[8]).getByRole('button', { name: 'Copy 10.20.0.39' })).toBeInTheDocument()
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
  // no share, because it takes none of the load until it is in. No address is listed until the
  // first is in.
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
  expect(within(diagram).queryByRole('list', { name: 'Syslog addresses' })).not.toBeInTheDocument()
})

// The diagram is not drawn again for a machine that joins: the slot that was needed becomes the machine.
test('a slot still needed turns into the machine that joins it, in the same box', () => {
  // Twenty machines are in, so both syslog machines are still to join and no address is listed.
  renderDiagram(joined(20), 'syslog')

  const diagram = screen.getByRole('region', { name: 'How syslog reaches New Relic' })
  const [first, second] = machineItems(diagram)
  expect(first).toHaveTextContent(new RegExp(`^${NEEDED_SYSLOG}$`))
  expect(within(diagram).queryByRole('list', { name: 'Syslog addresses' })).not.toBeInTheDocument()

  // -21 joins with the diagram on the page and is given the first syslog slot. It is the only
  // syslog machine in, so it takes all 3,000 messages a second for now.
  act(() => updateState(joinMachine))

  const [now, still] = machineItems(diagram)
  expect(now).toBe(first)
  expect(now.firstElementChild).toHaveTextContent(
    new RegExp(`^${nameOf(21)} · 1 container · ~3,000 messages a second$`),
  )
  expect(within(now).getByText('10.20.0.41 UDP 514')).toBeInTheDocument()
  expect(now).toHaveStyle({ borderStyle: 'solid' })
  // The slot behind it is still needed, and the first address is now held and live.
  expect(still).toBe(second)
  expect(still).toHaveTextContent(new RegExp(`^${NEEDED_SYSLOG}$`))
  const [held] = addressItems(diagram)
  expect(addressItems(diagram)).toHaveLength(1)
  expect(within(held).getByText('10.20.0.41 UDP 514')).toBeInTheDocument()
  expect(within(held).getByText(`on ${nameOf(21)}`)).toBeInTheDocument()
  expect(within(held).getByRole('button', { name: 'Copy 10.20.0.41' })).toBeInTheDocument()

  // -22 joins the second slot, in its box, and the two share the load: -21's share falls to 1,500.
  act(() => updateState(joinMachine))

  expect(machineItems(diagram)[1]).toBe(second)
  expect(now.firstElementChild).toHaveTextContent(
    new RegExp(`^${nameOf(21)} · 1 container · ~1,500 messages a second$`),
  )
  expect(second.firstElementChild).toHaveTextContent(
    new RegExp(`^${nameOf(22)} · 1 container · ~1,500 messages a second$`),
  )
  expect(within(second).getByText('10.20.0.42 UDP 514')).toBeInTheDocument()
  expect(within(diagram).queryByText(NEEDED_SYSLOG)).not.toBeInTheDocument()
  expect(addressItems(diagram)).toHaveLength(2)
  expect(within(addressItems(diagram)[1]).getByText(`on ${nameOf(22)}`)).toBeInTheDocument()
})

// §10's "Raise flow volume" with all 8 flow machines in: the plan now needs a ninth. The group line
// counts the 8 that are in and their share of the raised load, and the slot the ninth will take is
// needed now, until it joins and the share falls.
test('with the group line, a slot still needed follows it, dashed, until its machine joins', () => {
  renderDiagram(raised(joined(23)), 'flow')

  const diagram = screen.getByRole('region', { name: 'How flow reaches New Relic' })
  const [group, needed, next] = machineItems(diagram)
  expect(machineItems(diagram)).toHaveLength(3)
  expect(group.firstElementChild).toHaveTextContent(/^8 machines · ~1,875 records a second each$/)
  expect(group).toHaveStyle({ borderStyle: 'solid' })
  expect(needed).toHaveTextContent(new RegExp(`^${NEEDED_FLOW}$`))
  expect(needed).toHaveStyle({ borderStyle: 'dashed', color: 'var(--muted)' })
  expect(next).toHaveTextContent('joins when volume passes ~15,300 records a second')

  // The ninth flow machine joins with the diagram on the page. The group says so where it stands.
  act(() => updateState(joinMachine))

  expect(machineItems(diagram)).toHaveLength(2)
  expect(machineItems(diagram)[0]).toBe(group)
  expect(group.firstElementChild).toHaveTextContent(/^9 machines · ~1,667 records a second each$/)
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
  expect(group.firstElementChild).toHaveTextContent(/^1 machine · ~12,000 records a second each$/)
  expect(still).toBe(needed)
  expect(needed).toHaveTextContent(/^7 more flow machines · needed now$/)

  // Six more join, so one is still needed, and the box says it as it says one machine.
  for (let i = 0; i < 6; i++) act(() => updateState(joinMachine))
  expect(group.firstElementChild).toHaveTextContent(/^7 machines · ~1,714 records a second each$/)
  expect(needed).toHaveTextContent(new RegExp(`^${NEEDED_FLOW}$`))

  // The eighth joins and the box goes: the line, then the machine that would join if volume grew.
  act(() => updateState(joinMachine))
  const [line, last] = machineItems(diagram)
  expect(machineItems(diagram)).toHaveLength(2)
  expect(line).toBe(group)
  expect(last).toBe(next)
  expect(group.firstElementChild).toHaveTextContent(/^8 machines · ~1,500 records a second each$/)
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
  expect(group.firstElementChild).toHaveTextContent(/^8 machines · ~2,125,000 records a second each$/)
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

// With a cluster's id the diagram is the cluster's. Data center (dcJoined) keeps 4,000 flow records
// and 800 syslog messages a second on machines of its own, in its range 10.30.1.*: after the setup's
// first machine come its k SNMP polling machines, then its 3 flow machines (-<k+2> to -<k+4>, at
// 10.30.1.31 to .33 UDP 9995) and its 1 syslog machine (at 10.30.1.41 UDP 514).
const DC = 'data-center'
const dcFlowDiagram = () =>
  screen.getByRole('region', { name: "How Data center's flow reaches New Relic" })

test("a cluster's diagram draws its machines, each at its own address", () => {
  const s = dcJoined()
  const first = 2 + clusterPlans(s)[0].machines
  renderDiagram(s, 'flow', DC)

  const diagram = dcFlowDiagram()
  const inside = within(diagram)
  expect(
    inside.getByText("How Data center's flow reaches New Relic · 4,000 records a second"),
  ).toBeInTheDocument()
  // The first box is the cluster's devices, with phase 12's line under it.
  expect(inside.getByText("Data center's devices")).toBeInTheDocument()
  expect(inside.getByText("each device sends to one flow machine's address")).toBeInTheDocument()
  expect(inside.queryByText('Your devices')).not.toBeInTheDocument()
  // Its three machines are a box each, at their own addresses, and the one that would join is dashed.
  const boxes = machineItems(diagram)
  expect(boxes).toHaveLength(4)
  boxes.slice(0, 3).forEach((box, i) => {
    expect(box).toHaveTextContent(`${nameOf(first + i)} · 1 container · ~1,333 records a second`)
    expect(within(box).getByText(`10.30.1.${31 + i} UDP 9995`).tagName).toBe('CODE')
    expect(box).toHaveStyle({ borderStyle: 'solid' })
  })
  expect(boxes[3]).toHaveTextContent('Another flow machine')
  expect(boxes[3]).toHaveTextContent('joins when volume passes ~5,100 records a second')
  expect(boxes[3]).toHaveStyle({ borderStyle: 'dashed', color: 'var(--muted)' })
  // Under the picture: its addresses with Copy, each named for the address it copies, and the tip.
  const items = addressItems(diagram)
  expect(items).toHaveLength(3)
  items.forEach((item, i) => {
    expect(within(item).getByText(`10.30.1.${31 + i} UDP 9995`).tagName).toBe('CODE')
    expect(within(item).getByText(`on ${nameOf(first + i)}`)).toBeInTheDocument()
    expect(within(item).getByRole('button', { name: `Copy 10.30.1.${31 + i}` })).toBeInTheDocument()
  })
  expect(inside.getByText(LEAD)).toBeInTheDocument()
  expect(inside.getByText(TIP)).toBeInTheDocument()
})

test("a cluster's missing machines are dashed, and a machine that joins fills its box in place", () => {
  // Data center's first flow machine is in: it takes all 4,000 records a second, with 2 still needed.
  let s = withDataCenter()
  const k = clusterPlans(s)[0].machines
  for (let i = 0; i < k + 1; i++) s = joinMachine(s, { clusters: [DC] })
  renderDiagram(s, 'flow', DC)

  const diagram = dcFlowDiagram()
  const [held, second, third, next] = machineItems(diagram)
  expect(machineItems(diagram)).toHaveLength(4)
  expect(held).toHaveTextContent(`${nameOf(2 + k)} · 1 container · ~4,000 records a second`)
  expect(within(held).getByText('10.30.1.31 UDP 9995')).toBeInTheDocument()
  for (const needed of [second, third]) {
    expect(needed).toHaveTextContent(new RegExp(`^${NEEDED_FLOW}$`))
    expect(needed).toHaveStyle({ borderStyle: 'dashed', color: 'var(--muted)' })
  }
  expect(next).toHaveTextContent('joins when volume passes ~5,100 records a second')
  // Only the machine that is in has an address to copy.
  expect(addressItems(diagram)).toHaveLength(1)

  // The next machine joins while the diagram is on the page and takes the second box where it stands.
  act(() => updateState((t) => joinMachine(t, { clusters: [DC] })))
  expect(machineItems(diagram)[1]).toBe(second)
  expect(second).toHaveTextContent(`${nameOf(3 + k)} · 1 container · ~2,000 records a second`)
  expect(second).toHaveStyle({ borderStyle: 'solid' })
  expect(addressItems(diagram)).toHaveLength(2)
})

test("a cluster's diagram draws nothing for a kind it doesn't keep or for an id that is no cluster", () => {
  // West keeps neither flow nor syslog.
  const west = renderDiagram(withClusters(), 'flow', 'west')
  expect(west.container).toBeEmptyDOMElement()
  west.unmount()
  // The setup doesn't collect syslog, so Data center's Yes to it keeps nothing.
  const noSyslog = renderDiagram(withDataCenter({ syslog: false }), 'syslog', DC)
  expect(noSyslog.container).toBeEmptyDOMElement()
  noSyslog.unmount()
  const stranger = renderDiagram(withDataCenter(), 'flow', 'nowhere')
  expect(stranger.container).toBeEmptyDOMElement()
})

test("the setup's first box says other devices while a cluster keeps the kind", () => {
  const withDc = renderDiagram(withDataCenter(), 'flow')
  const flow = screen.getByRole('region', { name: 'How flow reaches New Relic' })
  expect(within(flow).getByText('Your other devices')).toBeInTheDocument()
  expect(within(flow).queryByText('Your devices')).not.toBeInTheDocument()
  // Phase 12's line stays under it.
  expect(within(flow).getByText("each device sends to one flow machine's address")).toBeInTheDocument()
  withDc.unmount()

  // With clusters that keep nothing the box is phase 12's.
  renderDiagram(withClusters(), 'flow')
  const plain = screen.getByRole('region', { name: 'How flow reaches New Relic' })
  expect(within(plain).getByText('Your devices')).toBeInTheDocument()
  expect(within(plain).queryByText('Your other devices')).not.toBeInTheDocument()
})
