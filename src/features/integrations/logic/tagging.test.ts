import { expect, test } from 'vitest'
import { compileRegex } from './tagging'

test('compileRegex returns null on invalid pattern', () => {
  expect(compileRegex('(')).toBeNull()
  expect(compileRegex('sdwan_.*')).toBeInstanceOf(RegExp)
})
