import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// The browser asks for /favicon.ico when a page names no icon, and the dev server answers 404, which
// the console logs as an error on every load of the demo. A page that names an icon is not asked.
describe('index.html', () => {
  it('names an icon, so the browser does not ask for /favicon.ico', () => {
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8')
    expect(html).toMatch(/<link[^>]+rel="icon"/)
  })
})
