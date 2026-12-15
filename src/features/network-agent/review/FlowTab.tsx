import { useId, useState } from 'react'
import type { CSSProperties } from 'react'
import { Button } from '../../../components/ui/Button'
import { Checkbox } from '../../../components/ui/Checkbox'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import {
  deviceFlowState, flowDevices, flowIngest, flowSavingLine, formatIngest, interfaceKept,
  setDeviceKept, setInterfaceKept,
} from '../logic/flowSources'
import type { FlowDevice, FlowDeviceState, FlowInterface } from '../logic/flowSources'
import { clustersInForce, possessive } from '../logic/clusters'
import { addresses, addressSpan, clusterAddresses } from '../logic/routing'
import { countOf, formatCount } from '../logic/targets'
import type { NetworkAgentState } from '../types'

// The Flow page: the flow senders discovery matched to devices, a box to keep or drop the flow
// of each device and of each of its interfaces, and the ingest a month that dropping the rest at
// the edge saves. The flow senders, their interfaces, the figures and the saving line come from the
// logic, and so does whether each interface is kept. The one figure worked out here is the volume a
// card still keeps once some of its interfaces are dropped: it is summed in this file from the
// logic's interface figures, those of the interfaces still kept. The choices are saved with the
// demo, so they are there after a reload. Which cards have their interfaces showing is not saved:
// an open card stays open for as long as the page stays mounted, and a reload closes it.

const NOTHING = 'No flow senders found.'

const EMPTY: CSSProperties = { margin: 0, color: 'var(--muted)', fontSize: 13 }

const ARRIVES: CSSProperties = { margin: '0 0 12px' }

const SAVING: CSSProperties = { margin: '0 0 4px', fontWeight: 700 }

const KEPT: CSSProperties = { margin: '0 0 16px', color: 'var(--muted)', fontSize: 13 }

// A card narrower than this would squeeze its values into dots, so the list scrolls sideways
// instead, as the table of devices does. Its line needs 964px of room inside the card's padding and
// border (see COLUMNS), so 990px.
const CARD_MIN_WIDTH = 990

const CARDS: CSSProperties = { display: 'grid', rowGap: 8, overflowX: 'auto' }

// The card sets no font size of its own. Its words are 13px, set on each of them, because the
// button in it takes the size of whatever it sits in, and a button is the page's size everywhere
// else.
const CARD: CSSProperties = {
  minWidth: CARD_MIN_WIDTH, padding: '10px 12px',
  background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// The columns of a card's first line: the box with its label, the hostname, the IP, the vendor and
// model, how many interfaces and how much flow, and the button. Each column that holds words keeps
// the room its longest value needs at 13px, as the browser measured the sample's: the hostname 144px
// ("TX-DAL-STR405-RTR1"), the IP 81px (its widest is an interface's role, "WAN uplink 2", under it; an
// address is 70px), the vendor and model 172px ("Palo Alto Networks PA-3220") and the volume 277px for
// a line like "6 interfaces · 466 GB of 478 GB a month kept". What is left over is shared by the
// fractions. A card is 992px wide at a 1280px window, 966px inside its padding, so the line has no room
// to spare: the columns add up to 924px and the five gaps to 40px. With 12px gaps and the room the
// others had, the vendor and model could not hold its longest name. The box has the 87px of "Keep flow"
// and its checkbox, and the button, the page's size, 147px.
// Each interface under it is a line of the same columns, so its name stands under the hostname, its
// role under the IP and its volume under the card's.
const COLUMNS =
  '90px minmax(146px, 1.3fr) minmax(84px, 0.7fr) minmax(174px, 1.5fr) minmax(280px, 2.2fr) 150px'
const VOLUME_COLUMN = 5

const LINE: CSSProperties = {
  display: 'grid', gridTemplateColumns: COLUMNS, columnGap: 8, alignItems: 'center',
}

// A device or interface whose flow is all dropped goes quiet, as an ignored device does in the
// table.
const QUIET: CSSProperties = { color: 'var(--muted)' }

// A value is one line. What does not fit ends in an ellipsis; the title has all of it.
const VALUE: CSSProperties = {
  minWidth: 0, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', fontSize: 13,
}

// The device's box with its label, the label as small as the other words of the card.
const KEEP_BOX: CSSProperties = { display: 'flex', fontSize: 13 }

const HOSTNAME: CSSProperties = { ...VALUE, fontWeight: 600 }

// The button keeps its column to itself, whether it says Show or Hide, and sits at the right edge.
const TOGGLE: CSSProperties = { justifySelf: 'end' }

const INTERFACES: CSSProperties = { listStyle: 'none', margin: '10px 0 0', padding: 0 }

const INTERFACE: CSSProperties = { ...LINE, padding: '6px 0', borderTop: '1px solid var(--border)' }

// An interface has nothing for the vendor and model's column, so its volume skips ahead to the
// column that holds the card's.
const VOLUME: CSSProperties = { ...VALUE, gridColumn: VOLUME_COLUMN }

// One interface of a device: a box to keep or drop its flow, its name, what it is used for and the
// flow it sends in a month. The box has no label beside it, so it is named for the interface and
// the device, as many devices have an interface of the same name.
function InterfaceRow({
  hostname, iface, kept,
}: { hostname: string; iface: Readonly<FlowInterface>; kept: boolean }) {
  return (
    <li style={kept ? INTERFACE : { ...INTERFACE, ...QUIET }}>
      <Checkbox
        checked={kept}
        onChange={(on) => updateState((s) => setInterfaceKept(s, iface.id, on))}
        ariaLabel={`Keep flow from ${iface.name} on ${hostname}`}
      />
      <span style={VALUE} title={iface.name}>{iface.name}</span>
      <span style={VALUE} title={iface.role}>{iface.role}</span>
      <span style={VOLUME}>{formatIngest(iface.monthlyGb)}</span>
    </li>
  )
}

// What a card says of the flow its device sends: how many interfaces, and how much flow a month.
// Once some of them are dropped it says how much of that is kept, and with all of them dropped,
// that all of it is. An amount is written as the saving line writes one.
function sendsLine(
  state: NetworkAgentState,
  device: Readonly<FlowDevice>,
  flow: FlowDeviceState,
): string {
  const interfaces = `${device.interfaces.length} interfaces`
  const total = formatIngest(device.monthlyGb)
  if (flow === 'kept') return `${interfaces} · ${total} a month`
  if (flow === 'dropped') return `${interfaces} · all ${total} a month dropped`
  const keptGb = device.interfaces.reduce(
    (gb, { id, monthlyGb }) => (interfaceKept(state, id) ? gb + monthlyGb : gb),
    0,
  )
  return `${interfaces} · ${formatIngest(keptGb)} of ${total} a month kept`
}

// One flow sender: a box that keeps or drops the flow of all its interfaces, shown partly checked
// while only some are dropped, then who it is, the flow it sends in a month, and a button that
// shows or hides its interfaces. A partly checked box is not checked, so a click on it checks it
// and keeps all of them. The card is a group named for the device, so a screen reader says which
// of the many boxes called "Keep flow" is in hand. The button is named for the device too, as every
// card has one: it says "Show interfaces" or "Hide interfaces", whether the rows are showing, and
// which list the rows are. The card reads its choices from the saved demo and holds only whether
// its interfaces are showing.
function DeviceCard({ device }: { device: Readonly<FlowDevice> }) {
  const state = useNetworkAgent()
  const [open, setOpen] = useState(false)
  const rowsId = useId()
  const flow = deviceFlowState(state, device)
  const sends = sendsLine(state, device, flow)
  const toggle = open ? 'Hide interfaces' : 'Show interfaces'
  return (
    <div role="group" aria-label={device.hostname} style={CARD}>
      <div style={flow === 'dropped' ? { ...LINE, ...QUIET } : LINE}>
        <span style={KEEP_BOX}>
          <Checkbox
            label="Keep flow"
            checked={flow === 'kept'}
            indeterminate={flow === 'partly'}
            onChange={(on) => updateState((s) => setDeviceKept(s, device.deviceId, on))}
          />
        </span>
        <span style={HOSTNAME} title={device.hostname}>{device.hostname}</span>
        <span style={VALUE} title={device.ip}>{device.ip}</span>
        <span style={VALUE} title={device.vendorModel}>{device.vendorModel}</span>
        <span style={VALUE} title={sends}>{sends}</span>
        <div style={TOGGLE}>
          <Button
            type="button"
            variant="ghost"
            aria-label={`${toggle} for ${device.hostname}`}
            aria-expanded={open}
            aria-controls={rowsId}
            onClick={() => setOpen((was) => !was)}
          >
            {toggle}
          </Button>
        </div>
      </div>
      {open && (
        <ul id={rowsId} aria-label={`Interfaces of ${device.hostname}`} style={INTERFACES}>
          {device.interfaces.map((iface) => (
            <InterfaceRow
              key={iface.id}
              hostname={device.hostname}
              iface={iface}
              kept={interfaceKept(state, iface.id)}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

// The line above the cards: how many devices send flow, and where it arrives: the flow machines that
// hold an address and the addresses together. The setup's own come first and then, in step 2's order, those
// of each cluster that keeps flow on machines of its own, with its name: "arrives at 5 + 3 flow machines:
// 10.20.0.31 to 10.20.0.35 UDP 9995, and Data center's 10.30.1.31 to 10.30.1.33 UDP 9995". With no flow
// machine in, or flow off, there is no address to give.
function arrivesLine(count: number, state: NetworkAgentState): string {
  const from = `Flow from ${countOf(count, 'device')}`
  const owners = [
    { whose: '', list: addresses(state).flow },
    ...clustersInForce(state).map(({ id, name }) => (
      { whose: `${possessive(name)} `, list: clusterAddresses(state, id).flow }
    )),
  ].filter(({ list }) => list.length > 0)
  if (owners.length === 0) return from
  const machines = owners.reduce((sum, { list }) => sum + list.length, 0)
  const counts = owners.map(({ list }) => formatCount(list.length)).join(' + ')
  const places = owners.map(({ whose, list }) => `${whose}${addressSpan(list)}`)
  const where = places.length < 2
    ? places[0]
    : `${places.slice(0, -1).join(', ')}, and ${places[places.length - 1]}`
  return `${from} arrives at ${counts} flow machine${machines === 1 ? '' : 's'}: ${where}`
}

// The Flow page: where flow arrives, the ingest a month that dropping the rest at the edge saves and
// what is kept, then a card for each flow sender. The figures sit in a live region, so a screen
// reader hears them change as boxes are checked. The choices are made on the saved demo, not held
// here, so wherever it is shown it has the same ones. With no flow sender found, a line says
// so in place of all that.
export function FlowTab() {
  const state = useNetworkAgent()
  const devices = flowDevices(state)
  if (devices.length === 0) return <p style={EMPTY}>{NOTHING}</p>

  return (
    <div>
      <p style={ARRIVES}>{arrivesLine(devices.length, state)}</p>
      <div aria-live="polite">
        <p style={SAVING}>{flowSavingLine(state)}</p>
        <p style={KEPT}>{`Kept: about ${formatIngest(flowIngest(state).keptGb)} a month`}</p>
      </div>
      <div style={CARDS}>
        {devices.map((device) => (
          <DeviceCard key={device.deviceId} device={device} />
        ))}
      </div>
    </div>
  )
}
