import { JSDOM } from 'jsdom'

// The repo has no type definitions for Node, so its modules are loaded without types.
const node = (name: string): Promise<any> => import(/* @vite-ignore */ name)
const { readFileSync } = await node('node:fs')
const { dirname, resolve } = await node('node:path')
const { fileURLToPath } = await node('node:url')

// The repo root, four folders above this file.
const ROOT: string = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
const EDITOR_FILE: string = resolve(ROOT, 'public/profile-editor/editor.html')
const DATA_DIR: string = resolve(ROOT, 'public/profile-editor/oid-data')

// Where the page pretends to be served from, so its origin is http://localhost.
const EDITOR_URL = 'http://localhost/profile-editor/editor.html'

export interface Device {
  name: string
  detail: string
}
export interface Section {
  mib: string
  group: string
  oids: Array<Record<string, unknown>>
  [key: string]: unknown
}
export interface EditorMessage {
  source: string
  type: string
  [key: string]: unknown
}

// The Ruckus switch the editor was built from, named as the app names it.
export const RUCKUS: { dataFile: string; device: Device } = {
  dataFile: 'ruckus-icx-8200-48pf.json',
  device: { name: 'RUCKUS ICX 8200-48PF', detail: 'sysObjectID: 1.3.6.1.4.1.1991.1.3.68.2.3' },
}

// An OID data file, parsed fresh so no test shares data with another.
export const readOidData = (dataFile: string): Section[] =>
  JSON.parse(readFileSync(resolve(DATA_DIR, dataFile), 'utf8'))

// The message the app sends to open the editor.
export const openMessage = (
  options: { oidData: Section[]; device: Device; selection?: unknown; shippedMetrics?: number },
) => ({
  source: 'network-agent',
  type: 'open',
  device: options.device,
  oidData: options.oidData,
  selection: options.selection ?? null,
  ...(options.shippedMetrics === undefined ? {} : { shippedMetrics: options.shippedMetrics }),
})

export interface Editor {
  window: Window & typeof globalThis
  document: Document
  // What the editor itself posted to the app, oldest first: its `ready`, later its `save`.
  messages: EditorMessage[]
  // Uncaught errors from the editor's script.
  errors: string[]
  // Delivers a message as a browser would, from a sender at `origin` (this page's own by default).
  // It dispatches the event itself: jsdom's window.postMessage leaves the event's origin empty, so
  // the editor could not tell the app from a stranger. The page has booted when this returns.
  send(message: unknown, origin?: string): void
}

const loaded: Editor[] = []

// Closes every editor a test loaded.
export const closeEditors = (): void => {
  loaded.splice(0).forEach((editor) => editor.window.close())
}

// Lets the messages the page has posted arrive (jsdom delivers them on a timer).
export const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 10))

// Waits for something the page does on its own timer.
async function waitFor(done: () => boolean, what: string, ms = 2000): Promise<void> {
  const end = Date.now() + ms
  while (!done()) {
    if (Date.now() > end) throw new Error(`The editor never ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

// Loads the editor page by itself and waits until it says it is ready.
export async function loadEditor(): Promise<Editor> {
  const { window } = new JSDOM(readFileSync(EDITOR_FILE, 'utf8'), {
    runScripts: 'dangerously',
    url: EDITOR_URL,
  })
  const messages: EditorMessage[] = []
  const errors: string[] = []

  // With no frame around it the page's parent is the page, so its own posts arrive here. Only posts
  // the page made count (isTrusted); the messages the test sends are synthetic events.
  window.addEventListener('message', (event) => {
    if (event.isTrusted && event.data?.source === 'snmp-profile-editor') messages.push(event.data)
  })
  window.addEventListener('error', (event) => {
    errors.push(event.message)
  })

  const editor: Editor = {
    window,
    document: window.document,
    messages,
    errors,
    send: (message, origin = window.location.origin) => {
      window.dispatchEvent(new window.MessageEvent('message', { data: message, origin }))
    },
  }
  loaded.push(editor)
  await waitFor(() => messages.some((message) => message.type === 'ready'), 'said it was ready')
  return editor
}

// Loads the editor and opens it with a data file, as the app does once the editor is ready.
export async function openEditor(options: {
  dataFile: string
  device: Device
  selection?: unknown
  shippedMetrics?: number
}): Promise<Editor> {
  const editor = await loadEditor()
  const oidData = readOidData(options.dataFile)
  editor.send(openMessage({
    oidData, device: options.device, selection: options.selection, shippedMetrics: options.shippedMetrics,
  }))
  if (editor.errors.length > 0) throw new Error(`The editor failed to open: ${editor.errors.join('; ')}`)
  return editor
}
