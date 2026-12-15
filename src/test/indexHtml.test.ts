import { describe, expect, it } from 'vitest'
import html from '../../index.html?raw'

// The browser asks for /favicon.ico when a page names no icon, and the dev server answers 404, which
// the console logs as an error on every load of the demo. A page that names an icon is not asked.
describe('index.html', () => {
  it('names an icon, so the browser does not ask for /favicon.ico', () => {
    expect(html).toMatch(/<link[^>]+rel="icon"/)
  })
})
