import { expect, test, vi } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { NetworkAgentState } from '../types'
import { oncePerState } from './memo'
import { startSetup } from './setup'

// A function of a state that counts its runs and gives back a new object each time, so an answer
// that was kept can be told from one worked out again.
const counted = () => vi.fn((s: NetworkAgentState) => ({ status: s.status }))

test('works a state out once', () => {
  const compute = counted()
  const memo = oncePerState(compute)
  const s = initialState()

  const first = memo(s)
  expect(first).toEqual({ status: 'empty' })
  expect(memo(s)).toBe(first)
  expect(memo(s)).toBe(first)
  expect(compute).toHaveBeenCalledTimes(1)
  expect(compute.mock.calls[0][0]).toBe(s) // the state itself, not a copy of it
})

test('works a new state out again, and still has the old one', () => {
  const compute = counted()
  const memo = oncePerState(compute)
  const a = initialState()
  const b = startSetup(a) // the next state, which is another object

  const ofA = memo(a)
  const ofB = memo(b)
  expect(b).not.toBe(a)
  expect(ofB).not.toBe(ofA)
  expect(ofB).toEqual({ status: 'setup' })
  expect(compute).toHaveBeenCalledTimes(2)

  expect(memo(a)).toBe(ofA) // going back to the first state costs nothing
  expect(memo(b)).toBe(ofB)
  expect(compute).toHaveBeenCalledTimes(2)
})

test('goes by the state object and not by what is in it', () => {
  const compute = counted()
  const memo = oncePerState(compute)
  const s = initialState()
  const copy = { ...s } // equal to s, but not the same object

  expect(memo(copy)).not.toBe(memo(s))
  expect(compute).toHaveBeenCalledTimes(2)
})

test('gives each memo a memory of its own', () => {
  const computeA = counted()
  const computeB = counted()
  const memoA = oncePerState(computeA)
  const memoB = oncePerState(computeB)
  const s = initialState()

  expect(memoA(s)).not.toBe(memoB(s))
  memoA(s)
  expect(computeA).toHaveBeenCalledTimes(1)
  expect(computeB).toHaveBeenCalledTimes(1)
})

test.each<[what: string, result: unknown]>([
  ['undefined', undefined], ['null', null], ['0', 0], ['false', false], ['empty text', ''],
])('remembers a result of %s too', (_what, result) => {
  const compute = vi.fn((_s: NetworkAgentState) => result)
  const memo = oncePerState(compute)
  const s = initialState()

  expect(memo(s)).toBe(result)
  expect(memo(s)).toBe(result)
  expect(compute).toHaveBeenCalledTimes(1)
})

test('remembers nothing when the computation fails', () => {
  const compute = counted().mockImplementationOnce(() => {
    throw new Error('not this time')
  })
  const memo = oncePerState(compute)
  const s = initialState()

  expect(() => memo(s)).toThrow('not this time')
  const answer = memo(s)
  expect(answer).toEqual({ status: 'empty' })
  expect(memo(s)).toBe(answer)
  expect(compute).toHaveBeenCalledTimes(2)
})
