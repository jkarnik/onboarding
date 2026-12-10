import { expect, test } from 'vitest'
import { listOf, machineSizeText } from './planText'

test('a machine size is said in vCPU and GB', () => {
  expect(machineSizeText({ vcpu: 1, memoryGb: 1 })).toBe('1 vCPU / 1 GB')
  expect(machineSizeText({ vcpu: 8, memoryGb: 16 })).toBe('8 vCPU / 16 GB')
})

test('names in a sentence', () => {
  expect(listOf([])).toBe('')
  expect(listOf(['A'])).toBe('A')
  expect(listOf(['A', 'B'])).toBe('A and B')
  expect(listOf(['A', 'B', 'C'])).toBe('A, B and C')
})
