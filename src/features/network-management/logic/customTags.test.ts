import { expect, test } from 'vitest'
import type { CustomTagRule, CustomTagTarget, SourceFilter } from '../types'
import { SAMPLE_DEVICES, SAMPLE_RULES } from '../data/sampleData'
import {
  customTagDevices, describeCustomTag, ipInCidr, parseCidr, targetProblem,
} from './customTags'

// The second sample rule is the custom tag; the guard fails loudly if the samples ever change order.
const [, secondSample] = SAMPLE_RULES
if (secondSample.kind !== 'custom') throw new Error('SAMPLE_RULES[1] should be the custom tag')
const sampleTag: CustomTagRule = secondSample

const range = (cidr: string): CustomTagTarget => ({ kind: 'devices', by: 'range', cidr })
const pick = (...hostnames: string[]): CustomTagTarget => ({ kind: 'devices', by: 'selection', hostnames })
const bySource: CustomTagTarget = { kind: 'devices', by: 'source' }

// Hex reads one octet per pair: 0x0a400000 is 10.64.0.0.
const TEN_64 = { base: 0x0a400000, bits: 16 }

test('parses IPv4 ranges and rejects bad ones', () => {
  expect(parseCidr('10.64.0.0/16')).toEqual(TEN_64)
  expect(parseCidr('10.64.0.0/33')).toBeNull()
  expect(parseCidr('banana')).toBeNull()
  expect(parseCidr('300.1.1.1/8')).toBeNull()
  expect(parseCidr('10.64.0/16')).toBeNull()
})

test('ignores spaces around a range and the host part of its address', () => {
  expect(parseCidr('  10.64.0.0/16 ')).toEqual(TEN_64)
  expect(parseCidr('10.64.12.10/16')).toEqual(TEN_64) // base is the first address of the range
})

test('accepts the shortest and longest prefixes', () => {
  expect(parseCidr('10.1.2.3/0')).toEqual({ base: 0, bits: 0 })
  expect(parseCidr('255.255.255.255/32')).toEqual({ base: 0xffffffff, bits: 32 })
})

test('rejects text that is not a plain IPv4 range', () => {
  const bad = [
    '', '/16', '10.64.0.0', '10.64.0.0/', '10.64.0.0/16/8', '10.64.0.0/-1', '10.64.0.0/1.5',
    '10.64.0.0/999', '10.64.0.0.0/16', '10.64.0.256/16', '10.64.0.0 /16', '10.64.0.0/ 16',
    '0x0a.0.0.0/8', '1e1.0.0.0/8', '+10.64.0.0/16', '2001:db8::/32',
  ]

  for (const text of bad) expect(parseCidr(text), text).toBeNull()
})

test('checks whether an IP is in a range', () => {
  expect(ipInCidr('10.64.12.10', '10.64.0.0/16')).toBe(true)
  expect(ipInCidr('10.10.0.2', '10.64.0.0/16')).toBe(false)
})

test('includes both ends of a range and nothing past them', () => {
  expect(ipInCidr('10.64.0.0', '10.64.0.0/16')).toBe(true)
  expect(ipInCidr('10.64.255.255', '10.64.0.0/16')).toBe(true)
  expect(ipInCidr('10.63.255.255', '10.64.0.0/16')).toBe(false)
  expect(ipInCidr('10.65.0.0', '10.64.0.0/16')).toBe(false)
})

test('handles ranges that hold everything, one address, or the top half of IPv4', () => {
  expect(ipInCidr('255.255.255.255', '0.0.0.0/0')).toBe(true)
  expect(ipInCidr('192.168.1.1', '192.168.1.1/32')).toBe(true)
  expect(ipInCidr('192.168.1.2', '192.168.1.1/32')).toBe(false)
  expect(ipInCidr('200.1.1.1', '128.0.0.0/1')).toBe(true)
  expect(ipInCidr('100.1.1.1', '128.0.0.0/1')).toBe(false)
})

test('ignores spaces around the IP as well as the range', () => {
  expect(ipInCidr(' 10.64.12.10 ', ' 10.64.0.0/16 ')).toBe(true)
})

test('says no for an IP or a range that cannot be read', () => {
  expect(ipInCidr('banana', '10.64.0.0/16')).toBe(false)
  expect(ipInCidr('10.64.0.300', '10.64.0.0/16')).toBe(false)
  expect(ipInCidr('banana', '0.0.0.0/0')).toBe(false)
  expect(ipInCidr('10.64.12.10', 'banana')).toBe(false)
  expect(ipInCidr('', '')).toBe(false)
})

const applies = (source: SourceFilter, target: CustomTagTarget) =>
  customTagDevices({ source, target }, SAMPLE_DEVICES).map((device) => device.hostname)

test('finds the devices a custom tag applies to', () => {
  expect(applies('all', range('10.64.0.0/16'))).toHaveLength(10)
  expect(applies('juniper-mist', range('10.64.0.0/16'))).toEqual([
    'WA-SEA-STR420-AP1', 'CO-DEN-STR377-AP3', 'Mist-AP-guest-12',
  ])
  expect(applies('cisco-meraki', bySource)).toHaveLength(3)
  expect(applies('all', bySource)).toHaveLength(16)
  expect(applies('all', pick('TX-DAL-STR405-SW1', 'lab-switch-old'))).toHaveLength(2)
  expect(applies('all', sampleTag.target)).toHaveLength(0)
})

test('keeps devices in their own order, whatever order they were picked in', () => {
  expect(applies('all', pick('lab-switch-old', 'TX-DAL-STR405-SW1'))).toEqual([
    'TX-DAL-STR405-SW1', 'lab-switch-old',
  ])
})

test('applies the source filter before the picked devices', () => {
  expect(applies('cisco-meraki', pick('FL-MIA-STR207-MX1', 'WA-SEA-STR420-AP1'))).toEqual([
    'FL-MIA-STR207-MX1',
  ])
})

test('finds nothing for a missing pick, an unknown device or an unreadable range', () => {
  expect(applies('all', pick())).toEqual([])
  expect(applies('all', pick('no-such-device'))).toEqual([])
  expect(applies('all', range('banana'))).toEqual([])
  expect(applies('all', range(''))).toEqual([])
})

test('leaves the devices unchanged and returns a new list', () => {
  const devices = JSON.stringify(SAMPLE_DEVICES)
  const result = customTagDevices({ source: 'all', target: bySource }, SAMPLE_DEVICES)

  expect(result).toEqual(SAMPLE_DEVICES)
  expect(result).not.toBe(SAMPLE_DEVICES)
  expect(JSON.stringify(SAMPLE_DEVICES)).toBe(devices)
})

test('explains what is missing from a target', () => {
  expect(targetProblem(pick())).toBe('Pick at least one device.')
  expect(targetProblem(range('banana'))).toBe('Enter an IPv4 range like 10.64.0.0/16.')
  expect(targetProblem(range(''))).toBe('Enter an IPv4 range like 10.64.0.0/16.')
  expect(targetProblem({ kind: 'metrics', metrics: [] })).toBe('Pick at least one metric.')
  expect(targetProblem(range('10.64.0.0/16'))).toBeNull()
})

test('accepts targets that are complete', () => {
  expect(targetProblem(pick('lab-switch-old'))).toBeNull()
  expect(targetProblem(bySource)).toBeNull()
  expect(targetProblem(sampleTag.target)).toBeNull()
})

test('describes the sample custom tag', () => {
  expect(describeCustomTag(sampleTag)).toBe(
    'owner = optics-team · Metrics: Optic receive power, Optic transmit power',
  )
})

test('describes each way of choosing devices', () => {
  const described = (source: SourceFilter, target: CustomTagTarget) =>
    describeCustomTag({ ...sampleTag, source, key: 'owner', value: 'netops', target })

  expect(described('all', pick('TX-DAL-STR405-SW1', 'lab-switch-old'))).toBe(
    'owner = netops · 2 selected devices',
  )
  expect(described('all', pick('lab-switch-old'))).toBe('owner = netops · 1 selected device')
  expect(described('cisco-meraki', bySource)).toBe('owner = netops · All devices from Cisco Meraki')
  expect(described('all', bySource)).toBe('owner = netops · All devices from all sources')
  expect(described('all', range('10.64.0.0/16'))).toBe('owner = netops · Devices in 10.64.0.0/16')
})
