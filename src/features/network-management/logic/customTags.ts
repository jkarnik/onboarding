import { SOURCES } from '../data/sampleData'
import type { CustomTagRule, CustomTagTarget, SampleDevice } from '../types'
import { devicesForSource } from './regexRules'

// How many addresses a range holds: 65,536 for a /16, one for a /32, all of IPv4 for a /0.
const rangeSize = (bits: number): number => 2 ** (32 - bits)

// An IPv4 address as a number from 0 to 4,294,967,295, or null unless it is four whole numbers from
// 0 to 255 joined by dots. Plain arithmetic, not bit operations: those turn every address from
// 128.0.0.0 up into a negative number.
function parseIpv4(ip: string): number | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip)
  if (!match) return null
  const octets = match.slice(1).map(Number)
  if (octets.some((octet) => octet > 255)) return null
  return octets.reduce((total, octet) => total * 256 + octet, 0)
}

// Reads an IPv4 range like 10.64.0.0/16. `base` is the first address in the range (the typed address
// with its host part cleared) and `bits` is the prefix length. Null for anything else: IPv6, a range
// with no prefix, a prefix over 32, or an octet over 255. Spaces around the whole range are ignored.
export function parseCidr(cidr: string): { base: number; bits: number } | null {
  const parts = cidr.trim().split('/')
  if (parts.length !== 2 || !/^\d{1,2}$/.test(parts[1])) return null
  const address = parseIpv4(parts[0])
  const bits = Number(parts[1])
  if (address === null || bits > 32) return null
  return { base: address - (address % rangeSize(bits)), bits }
}

// Whether the IP falls inside the range. False when either one can't be read.
export function ipInCidr(ip: string, cidr: string): boolean {
  const range = parseCidr(cidr)
  const address = parseIpv4(ip.trim())
  if (!range || address === null) return false
  return address >= range.base && address < range.base + rangeSize(range.bits)
}

// The devices a custom tag lands on, in their original order. The rule's source filter applies
// first, so a picked device outside the source is left out. Metric targets tag no devices.
export function customTagDevices(
  rule: Pick<CustomTagRule, 'source' | 'target'>,
  devices: SampleDevice[],
): SampleDevice[] {
  const { target } = rule
  if (target.kind === 'metrics') return []

  const inSource = devicesForSource(rule.source, devices)
  switch (target.by) {
    case 'source':
      return inSource
    case 'selection':
      return inSource.filter((device) => target.hostnames.includes(device.hostname))
    case 'range':
      return inSource.filter((device) => ipInCidr(device.ip, target.cidr))
  }
}

// What the person needs to fix before the tag can be saved, or null when the target is ready.
export function targetProblem(target: CustomTagTarget): string | null {
  if (target.kind === 'metrics') {
    return target.metrics.length === 0 ? 'Pick at least one metric.' : null
  }
  switch (target.by) {
    case 'selection':
      return target.hostnames.length === 0 ? 'Pick at least one device.' : null
    case 'range':
      return parseCidr(target.cidr) === null ? 'Enter an IPv4 range like 10.64.0.0/16.' : null
    case 'source':
      return null // uses the rule's source filter, which always has a value
  }
}

// The part of the one-line summary after the middle dot: what the tag goes on.
function describeTarget({ source, target }: Pick<CustomTagRule, 'source' | 'target'>): string {
  if (target.kind === 'metrics') return `Metrics: ${target.metrics.join(', ')}`
  switch (target.by) {
    case 'selection': {
      const count = target.hostnames.length
      return `${count} selected ${count === 1 ? 'device' : 'devices'}`
    }
    case 'range':
      return `Devices in ${target.cidr}`
    case 'source':
      return `All devices from ${source === 'all' ? 'all sources' : SOURCES[source]}`
  }
}

// One line for the rule card, like "owner = optics-team · Metrics: Optic receive power".
export function describeCustomTag(rule: CustomTagRule): string {
  return `${rule.key} = ${rule.value} · ${describeTarget(rule)}`
}
