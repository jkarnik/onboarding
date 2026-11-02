// Builds the OID data for the three device models that have no standard profile, in the shape of the
// Ruckus switch's data, for the SNMP profile editor:
//
//   public/profile-editor/oid-data/northlink-lte-200.json  Northlink LTE-200, an LTE backup router
//   public/profile-editor/oid-data/voltrix-pdu-24.json     Voltrix PDU-24, a rack power distribution unit
//   public/profile-editor/oid-data/linkwave-ax3000.json    Linkwave AX3000, a consumer Wi-Fi router
//
// All three models and their MIBs are made up. Their OIDs sit under the private enterprise numbers
// 65001 (Northlink), 65002 (Voltrix) and 65003 (Linkwave), the ones the sysObjectIDs in data/profiles.ts
// use. Each model's OIDs are written below as compact rows. The script expands them into the Ruckus
// data's fields, adds the Ruckus data's applied system and IF-MIB base profiles (copied), stops if the
// counts do not match what the app shows for the model, and writes the file.
//
// Usage: node scripts/build-synthetic-oid-data.mjs [--out <folder>]
// It reads the Ruckus data that scripts/split-selector.mjs writes, and writes the three files beside
// it, or into <folder> with --out (the tests build into a folder of their own and compare the result
// with the tracked files). A file is written only when its content changes, so a re-run leaves all
// three files byte for byte as they were.
//
// A row is [name, type, role, flags, units?, extra?]:
//   role   't' = suggested as a tag (metric_tag), 'm' = suggested as a metric
//   flags  letters: c = the walk answered it (confirmed), p = the agent picked it (auto_selected),
//          u = left unlocked, so the person may convert it between tag and metric
//   units  the unit of the value, when it has one
//   extra  { enum: 'label:n label:n' } for a type of named numbers, { hint: 'd-1' } for a value
//          the device keeps in tenths ('d-2' hundredths, 'd-6' millionths)

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DATA_DIR = resolve(ROOT, 'public/profile-editor/oid-data')
const RUCKUS = resolve(DATA_DIR, 'ruckus-icx-8200-48pf.json')

// The Ruckus data's applied base profiles that every model here applies as well.
const BASE_PROFILES = ['_general/system-mib.yml', '_general/if-mib.yml']

// A type of named numbers as the data holds it: { label: number }, in label order like the Ruckus data.
function enumOf(text) {
  const pairs = text.split(' ').map((pair) => pair.split(':'))
  pairs.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return Object.fromEntries(pairs.map(([label, number]) => [label, Number(number)]))
}

// One row as an OID record, with the Ruckus data's fields in the Ruckus data's order.
function record([name, type, role, flags, units = null, extra = {}], oid) {
  if (!/^[cpu]*$/.test(flags) || (flags.includes('p') && !flags.includes('c'))) {
    throw new Error(`${name}: the flags "${flags}" are not letters of c, p, u, and a pick must be confirmed`)
  }
  return {
    name,
    oid,
    type,
    enum: extra.enum ? enumOf(extra.enum) : null,
    confirmed: flags.includes('c'),
    deprecated: false,
    base_gap: false,
    desc: null,
    units,
    display_hint: extra.hint ?? null,
    syntax_range: null,
    status: null,
    confidence: null,
    walk_octets: null,
    index_col: false,
    suggested_role: role === 't' ? 'metric_tag' : 'metric',
    locked: !flags.includes('u'),
    auto_selected: flags.includes('p'),
  }
}

// A group of rows as a section of the data: a group of scalars (`base`.<n>.0), or the columns of a
// table (`table`.1.<n>, the entry being .1).
function section(mib, { group, base, table, rows }) {
  const oidOf = table ? (n) => `${table}.1.${n}` : (n) => `${base}.${n}.0`
  return { mib, group, table: table ?? null, oids: rows.map((row, index) => record(row, oidOf(index + 1))) }
}

// ---- Northlink LTE-200: NORTHLINK-LTE-MIB, 1.3.6.1.4.1.65001.2 (enterprise 65001, sysObjectID .1.200) ----
const LTE_MIB = 'NORTHLINK-LTE-MIB'
const LTE_ARC = '1.3.6.1.4.1.65001.2'

const LTE_SYSTEM = {
  group: 'nlSystem',
  base: `${LTE_ARC}.1`,
  rows: [
    ['nlSysModel', 'DisplayString', 't', 'c'],
    ['nlSysSerialNumber', 'DisplayString', 't', 'c'],
    ['nlSysFirmwareVersion', 'DisplayString', 't', 'c'],
    ['nlSysCpuLoad', 'Gauge32', 'm', 'cp', '%'],
    ['nlSysMemoryUsed', 'Gauge32', 'm', 'cp', '%'],
    ['nlSysTemperature', 'Integer32', 'm', 'cp', '°C'],
    ['nlSysInputVoltage', 'Gauge32', 'm', 'c', 'V', { hint: 'd-1' }],
    ['nlSysUptime', 'TimeTicks', 'm', 'c'],
    ['nlSysRebootCount', 'Counter32', 'm', 'c'],
    ['nlSysConfigVersion', 'DisplayString', 't', ''],
  ],
}

// The signal the modem measures on the serving cell. The 5G readings are for models with a 5G modem.
const LTE_SIGNAL = {
  group: 'nlModemSignal',
  base: `${LTE_ARC}.2`,
  rows: [
    ['nlModemRsrp', 'Integer32', 'm', 'cp', 'dBm'],
    ['nlModemRsrq', 'Integer32', 'm', 'cp', 'dB'],
    ['nlModemSinr', 'Integer32', 'm', 'cp', 'dB'],
    ['nlModemRssi', 'Integer32', 'm', 'cp', 'dBm'],
    ['nlModemSignalQuality', 'Gauge32', 'm', 'c', '%'],
    ['nlModemTxPower', 'Integer32', 'm', '', 'dBm'],
    ['nlModemCqi', 'Gauge32', 'm', ''],
    ['nlModemSignalBars', 'Integer32', 'm', 'c'],
    ['nlModemNrRsrp', 'Integer32', 'm', '', 'dBm'],
    ['nlModemNrSinr', 'Integer32', 'm', '', 'dB'],
  ],
}

// The cell the modem is attached to. The operator, band and cell id are tags the agent picked and left
// unlocked, so the person may keep them as tags or convert them to metrics.
const LTE_NETWORK = {
  group: 'nlModemNetwork',
  base: `${LTE_ARC}.3`,
  rows: [
    ['nlModemOperator', 'DisplayString', 't', 'cup'],
    ['nlModemBand', 'DisplayString', 't', 'cup'],
    ['nlModemCellId', 'Unsigned32', 't', 'cup'],
    ['nlModemAccessTech', 'INTEGER', 't', 'cp', null, { enum: 'none:0 gsm:1 umts:2 lte:3 nr5gNsa:4 nr5gSa:5' }],
    ['nlModemRegistration', 'INTEGER', 'm', 'cp', null, { enum: 'notRegistered:0 registered:1 searching:2 denied:3 roaming:5' }],
    ['nlModemRoaming', 'TruthValue', 'm', 'c'],
    ['nlModemMcc', 'DisplayString', 't', 'c'],
    ['nlModemMnc', 'DisplayString', 't', 'c'],
    ['nlModemTac', 'Unsigned32', 't', 'c'],
    ['nlModemPci', 'Unsigned32', 't', 'c'],
    ['nlModemEarfcn', 'Unsigned32', 't', 'c'],
    ['nlModemApn', 'DisplayString', 't', 'c'],
    ['nlModemConnectionUptime', 'TimeTicks', 'm', 'c'],
    ['nlModemCarrierAggregation', 'INTEGER', 'm', '', null, { enum: 'active:1 inactive:0' }],
  ],
}

// One row for each SIM slot.
const LTE_SIM = {
  group: 'nlSimTable',
  table: `${LTE_ARC}.4`,
  rows: [
    ['nlSimState', 'INTEGER', 'm', 'cp', null, { enum: 'absent:0 ready:1 pinRequired:2 pukRequired:3 error:4' }],
    ['nlSimIccid', 'DisplayString', 't', 'cp'],
    ['nlSimImsi', 'DisplayString', 't', ''],
    ['nlSimCarrier', 'DisplayString', 't', 'c'],
    ['nlSimActive', 'TruthValue', 'm', 'c'],
    ['nlSimDataUsed', 'Counter64', 'm', 'c', 'bytes'],
    ['nlSimSwitchCount', 'Counter32', 'm', ''],
    ['nlSimPinRetries', 'Gauge32', 'm', ''],
  ],
}

// One row for each WAN link: the LTE modem and the wired port it backs up.
const LTE_WAN = {
  group: 'nlWanTable',
  table: `${LTE_ARC}.5`,
  rows: [
    ['nlWanName', 'DisplayString', 't', 'cp'],
    ['nlWanType', 'INTEGER', 't', 'c', null, { enum: 'cellular:1 ethernet:2 wifi:3' }],
    ['nlWanState', 'INTEGER', 'm', 'cp', null, { enum: 'down:1 standby:3 testing:4 up:2' }],
    ['nlWanIpAddress', 'IpAddress', 't', 'c'],
    ['nlWanGateway', 'IpAddress', 't', 'c'],
    ['nlWanRxBytes', 'Counter64', 'm', 'cp', 'bytes'],
    ['nlWanTxBytes', 'Counter64', 'm', 'cp', 'bytes'],
    ['nlWanRxPackets', 'Counter64', 'm', 'cp', 'packets'],
    ['nlWanTxPackets', 'Counter64', 'm', 'cp', 'packets'],
    ['nlWanRxErrors', 'Counter32', 'm', 'cp', 'packets'],
    ['nlWanTxErrors', 'Counter32', 'm', 'cp', 'packets'],
    ['nlWanRxDrops', 'Counter32', 'm', 'c', 'packets'],
    ['nlWanTxDrops', 'Counter32', 'm', 'c', 'packets'],
    ['nlWanLatency', 'Gauge32', 'm', 'cp', 'ms'],
    ['nlWanJitter', 'Gauge32', 'm', '', 'ms'],
    ['nlWanPacketLoss', 'Gauge32', 'm', 'cp', '%'],
    ['nlWanUptime', 'TimeTicks', 'm', 'c'],
    ['nlWanMtu', 'Integer32', 'm', 'c', 'bytes'],
  ],
}

// What the router does when the primary link fails and it moves to the LTE link.
const LTE_FAILOVER = {
  group: 'nlFailover',
  base: `${LTE_ARC}.6`,
  rows: [
    ['nlFailoverEnabled', 'TruthValue', 'm', 'c'],
    ['nlFailoverActiveWan', 'DisplayString', 't', 'c'],
    ['nlFailoverCount', 'Counter32', 'm', 'cp'],
    ['nlFailoverLastReason', 'INTEGER', 't', 'c', null, { enum: 'linkDown:1 manual:3 none:0 probeLoss:2' }],
    ['nlFailoverLastChange', 'TimeTicks', 'm', 'c'],
    ['nlFailoverProbeTarget', 'DisplayString', 't', 'c'],
    ['nlFailoverProbeInterval', 'Integer32', 'm', 'c', 's'],
    ['nlFailoverProbeLoss', 'Gauge32', 'm', 'c', '%'],
  ],
}

// The month's data on the SIM against its plan.
const LTE_DATA = {
  group: 'nlDataUsage',
  base: `${LTE_ARC}.7`,
  rows: [
    ['nlDataMonthRx', 'Counter64', 'm', 'c', 'bytes'],
    ['nlDataMonthTx', 'Counter64', 'm', 'c', 'bytes'],
    ['nlDataMonthTotal', 'Counter64', 'm', 'cp', 'bytes'],
    ['nlDataQuota', 'Gauge32', 'm', '', 'MB'],
    ['nlDataQuotaUsed', 'Gauge32', 'm', 'cp', '%'],
    ['nlDataResetDay', 'Integer32', 'm', ''],
  ],
}

// The GPS receiver is an option this router does not have fitted, so the walk gets no answer.
const LTE_GPS = {
  group: 'nlGps',
  base: `${LTE_ARC}.8`,
  rows: [
    ['nlGpsFixStatus', 'INTEGER', 't', '', null, { enum: 'fix2d:1 fix3d:2 noFix:0' }],
    ['nlGpsLatitude', 'Integer32', 'm', '', 'deg', { hint: 'd-6' }],
    ['nlGpsLongitude', 'Integer32', 'm', '', 'deg', { hint: 'd-6' }],
    ['nlGpsAltitude', 'Integer32', 'm', '', 'm'],
    ['nlGpsSatellites', 'Gauge32', 'm', ''],
    ['nlGpsHdop', 'Gauge32', 'm', '', null, { hint: 'd-1' }],
  ],
}

const LTE = {
  file: 'northlink-lte-200.json',
  mib: LTE_MIB,
  groups: [LTE_SYSTEM, LTE_SIGNAL, LTE_NETWORK, LTE_SIM, LTE_WAN, LTE_FAILOVER, LTE_DATA, LTE_GPS],
  // The counts the app shows for the model (oidsAnswered and oidsPicked in DRAFT_MODELS), and the
  // few OIDs left unlocked.
  want: { oids: 80, confirmed: 62, picked: 27, unlocked: 3 },
}

// ---- Voltrix PDU-24: VOLTRIX-PDU-MIB, 1.3.6.1.4.1.65002.1 (enterprise 65002, sysObjectID .2.24) ----
// Readings the unit keeps in tenths or hundredths carry a hint (d-1, d-2). The agent locked every OID.
const PDU_MIB = 'VOLTRIX-PDU-MIB'
const PDU_ARC = '1.3.6.1.4.1.65002.1'

const PDU_IDENTITY = {
  group: 'vtPduIdentity',
  base: `${PDU_ARC}.1`,
  rows: [
    ['vtPduModel', 'DisplayString', 't', 'cp'],
    ['vtPduSerialNumber', 'DisplayString', 't', 'c'],
    ['vtPduFirmwareVersion', 'DisplayString', 't', 'c'],
    ['vtPduName', 'DisplayString', 't', 'cp'],
    ['vtPduOutletCount', 'Unsigned32', 'm', 'c'],
    ['vtPduPhaseCount', 'Unsigned32', 'm', 'c'],
  ],
}

// The feed into the PDU. It is a single-phase unit, so the other phases get no answer.
const PDU_INPUT = {
  group: 'vtPduInput',
  base: `${PDU_ARC}.2`,
  rows: [
    ['vtInputVoltage', 'Gauge32', 'm', 'cp', 'V', { hint: 'd-1' }],
    ['vtInputCurrent', 'Gauge32', 'm', 'cp', 'A', { hint: 'd-1' }],
    ['vtInputFrequency', 'Gauge32', 'm', 'c', 'Hz', { hint: 'd-1' }],
    ['vtInputActivePower', 'Gauge32', 'm', 'cp', 'W'],
    ['vtInputApparentPower', 'Gauge32', 'm', 'c', 'VA'],
    ['vtInputPowerFactor', 'Gauge32', 'm', 'c', null, { hint: 'd-2' }],
    ['vtInputEnergy', 'Counter32', 'm', 'cp', 'kWh'],
    ['vtInputPeakCurrent', 'Gauge32', 'm', 'c', 'A', { hint: 'd-1' }],
    ['vtInputPhase2Voltage', 'Gauge32', 'm', '', 'V', { hint: 'd-1' }],
    ['vtInputPhase2Current', 'Gauge32', 'm', '', 'A', { hint: 'd-1' }],
    ['vtInputPhase3Voltage', 'Gauge32', 'm', '', 'V', { hint: 'd-1' }],
    ['vtInputPhase3Current', 'Gauge32', 'm', '', 'A', { hint: 'd-1' }],
  ],
}

// One row for each of the 24 outlets.
const PDU_OUTLET = {
  group: 'vtOutletTable',
  table: `${PDU_ARC}.3`,
  rows: [
    ['vtOutletName', 'DisplayString', 't', 'cp'],
    ['vtOutletState', 'INTEGER', 'm', 'cp', null, { enum: 'off:0 on:1 rebooting:2' }],
    ['vtOutletCurrent', 'Gauge32', 'm', 'cp', 'A', { hint: 'd-2' }],
    ['vtOutletPower', 'Gauge32', 'm', 'cp', 'W'],
    ['vtOutletApparentPower', 'Gauge32', 'm', 'c', 'VA'],
    ['vtOutletEnergy', 'Counter32', 'm', 'c', 'kWh'],
    ['vtOutletVoltage', 'Gauge32', 'm', 'c', 'V', { hint: 'd-1' }],
    ['vtOutletPowerFactor', 'Gauge32', 'm', 'c', null, { hint: 'd-2' }],
    ['vtOutletControl', 'INTEGER', 'm', 'c', null, { enum: 'none:0 off:1 on:2 reboot:3' }],
    ['vtOutletRebootDelay', 'Integer32', 'm', '', 's'],
    ['vtOutletCurrentLimit', 'Gauge32', 'm', '', 'A', { hint: 'd-1' }],
  ],
}

// One row for each branch circuit, the breaker that feeds a bank of outlets.
const PDU_BRANCH = {
  group: 'vtBranchTable',
  table: `${PDU_ARC}.4`,
  rows: [
    ['vtBranchName', 'DisplayString', 't', 'cp'],
    ['vtBranchCurrent', 'Gauge32', 'm', 'cp', 'A', { hint: 'd-2' }],
    ['vtBranchLoadState', 'INTEGER', 'm', 'cp', null, { enum: 'lowLoad:1 nearOverload:3 normal:2 overload:4' }],
    ['vtBranchPower', 'Gauge32', 'm', 'c', 'W'],
    ['vtBranchBreakerState', 'INTEGER', 'm', 'c', null, { enum: 'closed:1 open:2 tripped:3' }],
    ['vtBranchCurrentLimit', 'Gauge32', 'm', '', 'A', { hint: 'd-1' }],
  ],
}

// One row for each probe: temperature and humidity at the rack.
const PDU_ENVIRONMENT = {
  group: 'vtEnvSensorTable',
  table: `${PDU_ARC}.5`,
  rows: [
    ['vtEnvSensorName', 'DisplayString', 't', 'cp'],
    ['vtEnvSensorType', 'INTEGER', 't', 'c', null, { enum: 'humidity:2 temperature:1 temperatureHumidity:3' }],
    ['vtEnvTemperature', 'Integer32', 'm', 'cp', '°C', { hint: 'd-1' }],
    ['vtEnvHumidity', 'Gauge32', 'm', 'cp', '%RH'],
    ['vtEnvTemperatureHigh', 'Integer32', 'm', 'c', '°C', { hint: 'd-1' }],
    ['vtEnvHumidityHigh', 'Gauge32', 'm', 'c', '%RH'],
    ['vtEnvSensorStatus', 'INTEGER', 'm', 'cp', null, { enum: 'critical:3 disconnected:0 normal:1 warning:2' }],
    ['vtEnvDewPoint', 'Integer32', 'm', '', '°C', { hint: 'd-1' }],
  ],
}

// How the unit itself is doing. Its event log, clock sync, board temperature and link speed are not answered.
const PDU_STATUS = {
  group: 'vtPduHealth',
  base: `${PDU_ARC}.6`,
  rows: [
    ['vtPduStatus', 'INTEGER', 'm', 'cp', null, { enum: 'alarm:3 normal:1 warning:2' }],
    ['vtPduAlarmCount', 'Gauge32', 'm', 'cp'],
    ['vtPduUptime', 'TimeTicks', 'm', 'c'],
    ['vtPduLastEvent', 'DisplayString', 't', ''],
    ['vtPduNtpSynced', 'TruthValue', 'm', ''],
    ['vtPduBoardTemperature', 'Integer32', 'm', '', '°C'],
    ['vtPduLinkSpeed', 'Gauge32', 'm', '', 'Mbit/s'],
  ],
}

const PDU = {
  file: 'voltrix-pdu-24.json',
  mib: PDU_MIB,
  groups: [PDU_IDENTITY, PDU_INPUT, PDU_OUTLET, PDU_BRANCH, PDU_ENVIRONMENT, PDU_STATUS],
  want: { oids: 50, confirmed: 38, picked: 19, unlocked: 0 },
}

// ---- Linkwave AX3000: LINKWAVE-AX-MIB, 1.3.6.1.4.1.65003.2 (enterprise 65003, sysObjectID .1.3000) ----
// A consumer-grade Wi-Fi router with two radios. Only scheduled discovery finds it, in a range the
// first discovery did not scan. The agent locked every OID.
const LW_MIB = 'LINKWAVE-AX-MIB'
const LW_ARC = '1.3.6.1.4.1.65003.2'

// The router itself. It has no fan, so the walk gets no answer for the fan speed.
const LW_SYSTEM = {
  group: 'lwSystem',
  base: `${LW_ARC}.1`,
  rows: [
    ['lwSysModel', 'DisplayString', 't', 'c'],
    ['lwSysSerialNumber', 'DisplayString', 't', 'c'],
    ['lwSysFirmwareVersion', 'DisplayString', 't', 'c'],
    ['lwSysCpuLoad', 'Gauge32', 'm', 'cp', '%'],
    ['lwSysMemoryUsed', 'Gauge32', 'm', 'cp', '%'],
    ['lwSysTemperature', 'Integer32', 'm', 'cp', '°C'],
    ['lwSysUptime', 'TimeTicks', 'm', 'c'],
    ['lwSysRebootCount', 'Counter32', 'm', 'c'],
    ['lwSysFanSpeed', 'Gauge32', 'm', '', 'rpm'],
  ],
}

// One row for each radio: the 2.4 GHz one and the 5 GHz one. The band is a tag, so the readings of the
// two radios stay apart. The router does not report the retry rate or a limit on clients.
const LW_RADIO = {
  group: 'lwRadioTable',
  table: `${LW_ARC}.2`,
  rows: [
    ['lwRadioBand', 'INTEGER', 't', 'cp', null, { enum: 'band2g4:1 band5g:2' }],
    ['lwRadioState', 'INTEGER', 'm', 'cp', null, { enum: 'down:2 radarWait:3 up:1' }],
    ['lwRadioChannel', 'Unsigned32', 'm', 'c'],
    ['lwRadioChannelWidth', 'Unsigned32', 'm', 'c', 'MHz'],
    ['lwRadioTxPower', 'Integer32', 'm', 'cp', 'dBm', { hint: 'd-1' }],
    ['lwRadioUtilization', 'Gauge32', 'm', 'cp', '%'],
    ['lwRadioNoiseFloor', 'Integer32', 'm', 'cp', 'dBm'],
    ['lwRadioClientCount', 'Gauge32', 'm', 'cp'],
    ['lwRadioRetryRate', 'Gauge32', 'm', '', '%'],
    ['lwRadioMaxClients', 'Gauge32', 'm', ''],
  ],
}

// One row for each network name (SSID) the router broadcasts. The name is a tag. The router does not
// say whether a network is the guest one.
const LW_SSID = {
  group: 'lwSsidTable',
  table: `${LW_ARC}.3`,
  rows: [
    ['lwSsidName', 'DisplayString', 't', 'cp'],
    ['lwSsidSecurity', 'INTEGER', 't', 'c', null, { enum: 'open:0 wpa2Psk:1 wpa2Wpa3:3 wpa3Sae:2' }],
    ['lwSsidEnabled', 'TruthValue', 'm', 'c'],
    ['lwSsidClientCount', 'Gauge32', 'm', 'cp'],
    ['lwSsidRxBytes', 'Counter64', 'm', 'c', 'bytes'],
    ['lwSsidTxBytes', 'Counter64', 'm', 'c', 'bytes'],
    ['lwSsidGuestNetwork', 'TruthValue', 't', ''],
  ],
}

// One row for each device on the router's Wi-Fi. The agent picked nothing from this table. Clients come
// and go, so a tag for each (the address) would start a new series for every one, and a reading with no
// tag would not say which client it belongs to. The client counts of the radios and SSIDs cover them.
// The host name is not answered.
const LW_CLIENT = {
  group: 'lwClientTable',
  table: `${LW_ARC}.4`,
  rows: [
    ['lwClientMac', 'MacAddress', 't', 'c'],
    ['lwClientIpAddress', 'IpAddress', 't', 'c'],
    ['lwClientRssi', 'Integer32', 'm', 'c', 'dBm'],
    ['lwClientTxRate', 'Gauge32', 'm', 'c', 'Mbit/s'],
    ['lwClientRxRate', 'Gauge32', 'm', 'c', 'Mbit/s'],
    ['lwClientHostname', 'DisplayString', 't', ''],
  ],
}

// The WAN port, the one link to the internet provider. The router does not say which DNS server it uses.
const LW_WAN = {
  group: 'lwWan',
  base: `${LW_ARC}.5`,
  rows: [
    ['lwWanState', 'INTEGER', 'm', 'cp', null, { enum: 'connecting:3 down:2 up:1' }],
    ['lwWanIpAddress', 'IpAddress', 't', 'c'],
    ['lwWanGateway', 'IpAddress', 't', 'c'],
    ['lwWanRxBytes', 'Counter64', 'm', 'cp', 'bytes'],
    ['lwWanTxBytes', 'Counter64', 'm', 'cp', 'bytes'],
    ['lwWanLinkSpeed', 'Gauge32', 'm', 'cp', 'Mbit/s'],
    ['lwWanUptime', 'TimeTicks', 'm', 'c'],
    ['lwWanDnsServer', 'IpAddress', 't', ''],
  ],
}

const LINKWAVE = {
  file: 'linkwave-ax3000.json',
  mib: LW_MIB,
  groups: [LW_SYSTEM, LW_RADIO, LW_SSID, LW_CLIENT, LW_WAN],
  want: { oids: 40, confirmed: 34, picked: 15, unlocked: 0 },
}

// ---- Building ----

// The folder the files are written to: beside the Ruckus data, or the one `--out` names.
function outDirOf(args) {
  if (args.length === 0) return DATA_DIR
  if (args.length === 2 && args[0] === '--out' && !args[1].startsWith('--')) return resolve(args[1])
  throw new Error('usage: node scripts/build-synthetic-oid-data.mjs [--out <folder>]')
}

// A path as the report shows it: from the repo root when it is inside the repo, else in full.
const shown = (path) => (relative(ROOT, path).startsWith('..') ? path : relative(ROOT, path))

// Writes the file unless it already holds exactly this text. Returns whether it wrote.
function writeIfChanged(path, text) {
  if (existsSync(path) && readFileSync(path, 'utf8') === text) return false
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
  return true
}

// Stops the build when a model's rows do not add up to what the app shows for the model.
// Returns the counts it found.
function check(model, sections) {
  const oids = sections.flatMap((one) => one.oids)
  const found = {
    oids: oids.length,
    confirmed: oids.filter((oid) => oid.confirmed).length,
    picked: oids.filter((oid) => oid.auto_selected).length,
    unlocked: oids.filter((oid) => !oid.locked).length,
  }
  for (const [what, want] of Object.entries(model.want)) {
    if (found[what] !== want) throw new Error(`${model.file} has ${found[what]} ${what}, not ${want}`)
  }
  for (const field of ['name', 'oid']) {
    const values = oids.map((oid) => oid[field])
    const twice = values.find((value, index) => values.indexOf(value) !== index)
    if (twice !== undefined) throw new Error(`${model.file} has the ${field} ${twice} twice`)
  }
  const wrongRole = oids.find((oid) => !oid.locked && oid.suggested_role !== 'metric_tag')
  if (wrongRole) throw new Error(`${model.file}: ${wrongRole.name} is unlocked and not a tag`)
  return found
}

function main() {
  const outDir = outDirOf(process.argv.slice(2))
  if (!existsSync(RUCKUS)) throw new Error(`${relative(ROOT, RUCKUS)} is missing: run scripts/split-selector.mjs first`)
  const ruckus = JSON.parse(readFileSync(RUCKUS, 'utf8'))
  const base = BASE_PROFILES.map((mib) => {
    const applied = ruckus.find((one) => one.mib === mib && one.oids.length > 0 && one.oids.every((oid) => oid.origin === 'extends'))
    if (!applied) throw new Error(`the Ruckus data has no applied ${mib} section`)
    return applied
  })
  const baseOids = base.reduce((total, one) => total + one.oids.length, 0)

  for (const model of [LTE, PDU, LINKWAVE]) {
    const device = model.groups.map((group) => section(model.mib, group))
    const found = check(model, device)
    const path = resolve(outDir, model.file)
    const state = writeIfChanged(path, `${JSON.stringify([...device, ...base], null, 2)}\n`) ? 'written' : 'unchanged'
    console.log(
      `${shown(path)}: ${found.oids} device OIDs (${found.confirmed} confirmed, ${found.picked} picked, ` +
        `${found.unlocked} unlocked) and ${baseOids} from ${base.length} base profiles (${state})`,
    )
  }
}

try {
  main()
} catch (error) {
  console.error(`build-synthetic-oid-data: ${error.message}`)
  process.exitCode = 1
}
