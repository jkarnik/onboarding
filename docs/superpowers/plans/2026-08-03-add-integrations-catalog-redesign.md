# Add Integrations Catalog Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign the "Add an integration" popup into 3 labeled panels (Direct Vendor Integrations, Agent Based Integrations, CloudFlow Logs) with 11 tiles total, real vendor/cloud logos on 9 of them, and a lightweight coming-soon placeholder for tiles that don't have a real setup wizard yet.

**Architecture:** Extend the existing `CatalogEntry` data model with a `panel` and optional `logo` field, replace the flat 6-entry `CATALOG` with 11 entries, and group them into 3 `<section>`s inside a widened `Modal`. Real vendor/cloud logos render on a white chip (for contrast on the dark theme); the 3 protocol-only agent tiles render a small hand-drawn glyph instead. Selecting a tile without a real wizard opens a one-screen `SetupComingSoon` dialog instead of `SetupWizard`.

**Tech Stack:** React + TypeScript, Vite, Vitest + React Testing Library. No new dependencies.

## Global Constraints

- Only Juniper Mist and Cisco Meraki keep the existing multi-step `SetupWizard`; no new setup wizards are built in this plan.
- `CatalogModal` stays a popup dialog (not a full page), just wider.
- The catalog has exactly these 11 entries (type / name / panel / available):
  - vendor: `juniper-mist` "Juniper Mist" true, `cisco-meraki` "Cisco Meraki" true, `fortinet` "Fortinet" false, `arista` "Arista" false, `aruba` "Aruba" false, `palo-alto` "Palo Alto" false
  - agent: `snmp-metrics` "SNMP Metrics" true, `netflow-logs` "NetFlow Logs" true, `syslogs` "Syslogs" true
  - cloudflow: `aws-vpc-flow-logs` "AWS VPC Flow Logs" true, `gcp-vpc-flow-logs` "GCP VPC Flow Logs" true, `azure-vnet-flow-logs` "Azure VNET Flow Logs" true
- The old `aws-cloudwatch` and `datadog` catalog entries are removed.
- Real logos are used for all 9 vendor/cloudflow tiles; SNMP Metrics/NetFlow Logs/Syslogs use a generic icon, not a logo.
- No changes to `SetupWizard`, its steps, or `IntegrationList`/`IntegrationRow` (and therefore no changes to the existing `VendorIcon` component, which `IntegrationRow` depends on).

---

### Task 1: Fetch vendor/cloud logo assets

**Files:**
- Create: `src/features/integrations/catalog/logos/juniper-mist.svg`
- Create: `src/features/integrations/catalog/logos/cisco-meraki.svg`
- Create: `src/features/integrations/catalog/logos/fortinet.svg`
- Create: `src/features/integrations/catalog/logos/arista.svg`
- Create: `src/features/integrations/catalog/logos/aruba.svg`
- Create: `src/features/integrations/catalog/logos/palo-alto.svg`
- Create: `src/features/integrations/catalog/logos/aws-vpc-flow-logs.svg`
- Create: `src/features/integrations/catalog/logos/gcp-vpc-flow-logs.svg`
- Create: `src/features/integrations/catalog/logos/azure-vnet-flow-logs.svg`

**Interfaces:**
- Produces: 9 static SVG files that Task 2 imports as default (string URL) exports.

These are real vendor/cloud logos from two stable, license-clean sources: Simple Icons (CDN, CC0) for square brand marks, and Wikimedia Commons (permanent `upload.wikimedia.org` URLs) for the vendors Simple Icons doesn't carry (Meraki specifically, AWS, Azure, Arista, Aruba).

- [ ] **Step 1: Create the logos directory and download all 9 files**

```bash
mkdir -p src/features/integrations/catalog/logos

curl -sL "https://cdn.simpleicons.org/junipernetworks" \
  -o src/features/integrations/catalog/logos/juniper-mist.svg

curl -sL -A "onboarding-integrations-catalog/1.0 (local dev build)" \
  "https://upload.wikimedia.org/wikipedia/commons/7/72/Meraki_Logo_2016_transparent.svg" \
  -o src/features/integrations/catalog/logos/cisco-meraki.svg

curl -sL "https://cdn.simpleicons.org/fortinet" \
  -o src/features/integrations/catalog/logos/fortinet.svg

curl -sL -A "onboarding-integrations-catalog/1.0 (local dev build)" \
  "https://upload.wikimedia.org/wikipedia/commons/9/99/Arista-networks-logo.svg" \
  -o src/features/integrations/catalog/logos/arista.svg

curl -sL -A "onboarding-integrations-catalog/1.0 (local dev build)" \
  "https://upload.wikimedia.org/wikipedia/commons/e/e1/Aruba_Networks_logo.svg" \
  -o src/features/integrations/catalog/logos/aruba.svg

curl -sL "https://cdn.simpleicons.org/paloaltonetworks" \
  -o src/features/integrations/catalog/logos/palo-alto.svg

curl -sL -A "onboarding-integrations-catalog/1.0 (local dev build)" \
  "https://upload.wikimedia.org/wikipedia/commons/9/93/Amazon_Web_Services_Logo.svg" \
  -o src/features/integrations/catalog/logos/aws-vpc-flow-logs.svg

curl -sL "https://cdn.simpleicons.org/googlecloud" \
  -o src/features/integrations/catalog/logos/gcp-vpc-flow-logs.svg

curl -sL -A "onboarding-integrations-catalog/1.0 (local dev build)" \
  "https://upload.wikimedia.org/wikipedia/commons/f/fa/Microsoft_Azure.svg" \
  -o src/features/integrations/catalog/logos/azure-vnet-flow-logs.svg
```

- [ ] **Step 2: Verify every file downloaded correctly**

Run: `for f in src/features/integrations/catalog/logos/*.svg; do echo "$f: $(wc -c < "$f") bytes"; head -c 40 "$f"; echo; done`

Expected: all 9 files print a non-zero byte count and their first line starts with `<?xml` or `<svg`. If any file is 0 bytes or starts with `<html` / `<!DOCTYPE`, the download failed — re-run that one file's `curl` command.

- [ ] **Step 3: Commit**

```bash
git add src/features/integrations/catalog/logos
git commit -m "assets: add vendor and cloud provider logos for integrations catalog"
```

---

### Task 2: Extend `CatalogEntry` and rewrite the catalog data

**Files:**
- Modify: `src/features/integrations/types.ts:33-38`
- Modify: `src/features/integrations/data/fixtures.ts:1-7`
- Test: `src/features/integrations/data/fixtures.test.ts`

**Interfaces:**
- Consumes: the 9 logo files from Task 1, at `src/features/integrations/catalog/logos/*.svg`.
- Produces: `CatalogEntry` gains `panel: 'vendor' | 'agent' | 'cloudflow'` and `logo?: string`. `fixtures.ts` exports `CATALOG: CatalogEntry[]` (11 entries), `PANEL_LABELS: Record<CatalogEntry['panel'], string>`, and `WIZARD_SUPPORTED_TYPES: Set<string>` — later tasks (5, 7, 9) rely on all three exports.

- [ ] **Step 1: Write the failing test**

Create `src/features/integrations/data/fixtures.test.ts`:

```ts
import { expect, test } from 'vitest'
import { CATALOG, PANEL_LABELS, WIZARD_SUPPORTED_TYPES } from './fixtures'

test('catalog has 11 entries across the 3 panels', () => {
  expect(CATALOG).toHaveLength(11)
  const panels = new Set(CATALOG.map((c) => c.panel))
  expect(panels).toEqual(new Set(['vendor', 'agent', 'cloudflow']))
})

test('only Juniper Mist and Cisco Meraki are available in the vendor panel', () => {
  const vendorAvailable = CATALOG.filter((c) => c.panel === 'vendor' && c.available).map((c) => c.type)
  expect(vendorAvailable.sort()).toEqual(['cisco-meraki', 'juniper-mist'])
})

test('every agent and cloudflow entry is available', () => {
  const rest = CATALOG.filter((c) => c.panel !== 'vendor')
  expect(rest.every((c) => c.available)).toBe(true)
})

test('panel labels cover every panel used in the catalog', () => {
  for (const entry of CATALOG) {
    expect(PANEL_LABELS[entry.panel]).toBeTruthy()
  }
})

test('wizard-supported types are exactly Juniper Mist and Cisco Meraki', () => {
  expect(WIZARD_SUPPORTED_TYPES).toEqual(new Set(['juniper-mist', 'cisco-meraki']))
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/features/integrations/data/fixtures.test.ts`
Expected: FAIL — `PANEL_LABELS`/`WIZARD_SUPPORTED_TYPES` are not exported yet (or `CATALOG` still has 6 entries).

- [ ] **Step 3: Update `types.ts`**

Replace the `CatalogEntry` interface (currently lines 33-38):

```ts
export type CatalogPanel = 'vendor' | 'agent' | 'cloudflow'

export interface CatalogEntry {
  type: string
  name: string
  description: string
  available: boolean
  panel: CatalogPanel
  logo?: string
}
```

- [ ] **Step 4: Replace the top of `fixtures.ts`**

Replace lines 1-7 (the import and old `CATALOG` array) with:

```ts
import type { CatalogEntry, OrgNode } from '../types'
import juniperMistLogo from '../catalog/logos/juniper-mist.svg'
import ciscoMerakiLogo from '../catalog/logos/cisco-meraki.svg'
import fortinetLogo from '../catalog/logos/fortinet.svg'
import aristaLogo from '../catalog/logos/arista.svg'
import arubaLogo from '../catalog/logos/aruba.svg'
import paloAltoLogo from '../catalog/logos/palo-alto.svg'
import awsLogo from '../catalog/logos/aws-vpc-flow-logs.svg'
import gcpLogo from '../catalog/logos/gcp-vpc-flow-logs.svg'
import azureLogo from '../catalog/logos/azure-vnet-flow-logs.svg'

// Logos are bundled locally from Simple Icons (CC0) and Wikimedia Commons —
// see docs/superpowers/specs/2026-08-03-add-integrations-catalog-redesign-design.md
export const CATALOG: CatalogEntry[] = [
  { type: 'juniper-mist', name: 'Juniper Mist', description: 'Wireless, wired, and WAN assurance.', available: true, panel: 'vendor', logo: juniperMistLogo },
  { type: 'cisco-meraki', name: 'Cisco Meraki', description: 'Cloud-managed networking.', available: true, panel: 'vendor', logo: ciscoMerakiLogo },
  { type: 'fortinet', name: 'Fortinet', description: 'FortiGate security fabric.', available: false, panel: 'vendor', logo: fortinetLogo },
  { type: 'arista', name: 'Arista', description: 'Cloud networking for the data center.', available: false, panel: 'vendor', logo: aristaLogo },
  { type: 'aruba', name: 'Aruba', description: 'Wired, wireless, and SD-WAN access.', available: false, panel: 'vendor', logo: arubaLogo },
  { type: 'palo-alto', name: 'Palo Alto', description: 'Next-gen firewall telemetry.', available: false, panel: 'vendor', logo: paloAltoLogo },
  { type: 'snmp-metrics', name: 'SNMP Metrics', description: 'Poll device metrics via SNMP.', available: true, panel: 'agent' },
  { type: 'netflow-logs', name: 'NetFlow Logs', description: 'Ingest NetFlow/IPFIX flow records.', available: true, panel: 'agent' },
  { type: 'syslogs', name: 'Syslogs', description: 'Collect syslog messages from devices.', available: true, panel: 'agent' },
  { type: 'aws-vpc-flow-logs', name: 'AWS VPC Flow Logs', description: 'Ingest VPC flow logs from AWS.', available: true, panel: 'cloudflow', logo: awsLogo },
  { type: 'gcp-vpc-flow-logs', name: 'GCP VPC Flow Logs', description: 'Ingest VPC flow logs from Google Cloud.', available: true, panel: 'cloudflow', logo: gcpLogo },
  { type: 'azure-vnet-flow-logs', name: 'Azure VNET Flow Logs', description: 'Ingest flow logs from Azure VNETs.', available: true, panel: 'cloudflow', logo: azureLogo },
]

export const PANEL_LABELS: Record<CatalogEntry['panel'], string> = {
  vendor: 'Direct Vendor Integrations',
  agent: 'Agent Based Integrations',
  cloudflow: 'CloudFlow Logs',
}

export const WIZARD_SUPPORTED_TYPES = new Set(['juniper-mist', 'cisco-meraki'])
```

Leave the rest of the file (`TREES` and `getAvailableTree`) exactly as-is — do not delete the `palo-alto` entry in `TREES`, it's harmless and shared wizard machinery.

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run src/features/integrations/data/fixtures.test.ts`
Expected: PASS (all 5 tests)

- [ ] **Step 6: Type-check the whole project**

Run: `npx tsc -b`
Expected: no errors. (This will fail here if `*.svg` imports aren't typed yet — that's expected and fixed in Task 3. If it fails on the `.svg` imports specifically, note that and continue; Task 3 adds the missing module declaration.)

- [ ] **Step 7: Commit**

```bash
git add src/features/integrations/types.ts src/features/integrations/data/fixtures.ts src/features/integrations/data/fixtures.test.ts
git commit -m "feat: expand integrations catalog to 3 panels with 11 tiles"
```

---

### Task 3: SVG module typing + `CatalogVendorLogo` component

**Files:**
- Create: `src/vite-env.d.ts`
- Create: `src/features/integrations/catalog/CatalogVendorLogo.tsx`
- Test: `src/features/integrations/catalog/CatalogVendorLogo.test.tsx`

**Interfaces:**
- Consumes: nothing from earlier tasks (props are passed in directly).
- Produces: `CatalogVendorLogo({ src, name }: { src: string; name: string })` — a white rounded chip containing an `<img>`. Task 5 renders this for any catalog entry with a `logo`.

The project's `tsconfig.json` doesn't currently include Vite's ambient types, so TypeScript has no declaration for importing `.svg` files (used in Task 2's `fixtures.ts` and needed by this task's test). This step adds a minimal local declaration instead of widening `tsconfig.json`.

- [ ] **Step 1: Write the failing test**

Create `src/features/integrations/catalog/CatalogVendorLogo.test.tsx`:

```tsx
import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { CatalogVendorLogo } from './CatalogVendorLogo'

test('renders an image with the vendor name as alt text', () => {
  render(<CatalogVendorLogo src="/logos/juniper-mist.svg" name="Juniper Mist" />)
  const img = screen.getByRole('img', { name: 'Juniper Mist' })
  expect(img).toHaveAttribute('src', '/logos/juniper-mist.svg')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/features/integrations/catalog/CatalogVendorLogo.test.tsx`
Expected: FAIL — cannot find module `./CatalogVendorLogo`.

- [ ] **Step 3: Create the SVG module declaration**

Create `src/vite-env.d.ts`:

```ts
declare module '*.svg' {
  const src: string
  export default src
}
```

- [ ] **Step 4: Create the component**

Create `src/features/integrations/catalog/CatalogVendorLogo.tsx`:

```tsx
export function CatalogVendorLogo({ src, name }: { src: string; name: string }) {
  return (
    <span
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        height: 32, padding: '4px 10px', borderRadius: 8,
        background: '#ffffff', flexShrink: 0,
      }}
    >
      <img src={src} alt={name} style={{ height: 20, width: 'auto', display: 'block' }} />
    </span>
  )
}
```

The white background chip is deliberate, not decorative: several official logos (e.g. AWS, Arista) use dark navy/near-black paths meant for a light background, which would be nearly invisible directly on this app's dark theme (`--panel-2: #161b27`). The chip guarantees contrast for every vendor without per-logo color tuning.

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run src/features/integrations/catalog/CatalogVendorLogo.test.tsx`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/vite-env.d.ts src/features/integrations/catalog/CatalogVendorLogo.tsx src/features/integrations/catalog/CatalogVendorLogo.test.tsx
git commit -m "feat: add CatalogVendorLogo chip component"
```

---

### Task 4: `ProtocolIcon` component for the 3 agent-panel tiles

**Files:**
- Create: `src/features/integrations/catalog/ProtocolIcon.tsx`
- Test: `src/features/integrations/catalog/ProtocolIcon.test.tsx`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `ProtocolIcon({ type, size }: { type: string; size?: number })` — renders a small `<svg>` glyph for `'snmp-metrics' | 'netflow-logs' | 'syslogs'`, or `null` for any other type. Task 5 renders this for any catalog entry without a `logo`.

SNMP Metrics, NetFlow Logs, and Syslogs aren't company brands, so they get a neutral hand-drawn glyph (matching the app's existing icon language) instead of a vendor logo.

- [ ] **Step 1: Write the failing test**

Create `src/features/integrations/catalog/ProtocolIcon.test.tsx`:

```tsx
import { render } from '@testing-library/react'
import { expect, test } from 'vitest'
import { ProtocolIcon } from './ProtocolIcon'

test('renders an svg for each known protocol type', () => {
  for (const type of ['snmp-metrics', 'netflow-logs', 'syslogs']) {
    const { container } = render(<ProtocolIcon type={type} />)
    expect(container.querySelector('svg')).toBeInTheDocument()
  }
})

test('renders nothing for an unknown type', () => {
  const { container } = render(<ProtocolIcon type="unknown" />)
  expect(container.querySelector('svg')).not.toBeInTheDocument()
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/features/integrations/catalog/ProtocolIcon.test.tsx`
Expected: FAIL — cannot find module `./ProtocolIcon`.

- [ ] **Step 3: Create the component**

Create `src/features/integrations/catalog/ProtocolIcon.tsx`:

```tsx
import type { ReactNode } from 'react'

const PATHS: Record<string, ReactNode> = {
  'snmp-metrics': (
    <>
      <path d="M3 3v18h18" />
      <path d="M7 16l4-6 3 4 5-8" />
    </>
  ),
  'netflow-logs': (
    <>
      <path d="M4 7h11a4 4 0 0 1 4 4v0a4 4 0 0 1-4 4H9" />
      <polyline points="12 4 4 7 12 10" />
      <polyline points="12 18 20 15 12 12" />
    </>
  ),
  syslogs: (
    <>
      <line x1="4" y1="6" x2="20" y2="6" />
      <line x1="4" y1="12" x2="20" y2="12" />
      <line x1="4" y1="18" x2="14" y2="18" />
    </>
  ),
}

export function ProtocolIcon({ type, size = 28 }: { type: string; size?: number }) {
  const body = PATHS[type]
  if (!body) return null
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"
      aria-hidden style={{ color: 'var(--muted)', flexShrink: 0 }}
    >
      {body}
    </svg>
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/features/integrations/catalog/ProtocolIcon.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/features/integrations/catalog/ProtocolIcon.tsx src/features/integrations/catalog/ProtocolIcon.test.tsx
git commit -m "feat: add ProtocolIcon glyphs for agent-based integration tiles"
```

---

### Task 5: Render a logo or protocol icon on each catalog tile

**Files:**
- Modify: `src/features/integrations/catalog/CatalogCard.tsx`
- Test: `src/features/integrations/catalog/CatalogCard.test.tsx`

**Interfaces:**
- Consumes: `CatalogEntry` (with `panel`/`logo` from Task 2), `CatalogVendorLogo` (Task 3), `ProtocolIcon` (Task 4).
- Produces: same `CatalogCard({ entry, onSelect })` signature as before — Task 7 continues to render one per catalog entry.

- [ ] **Step 1: Write the failing test**

Create `src/features/integrations/catalog/CatalogCard.test.tsx`:

```tsx
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { CatalogCard } from './CatalogCard'
import type { CatalogEntry } from '../types'

const vendorEntry: CatalogEntry = {
  type: 'juniper-mist', name: 'Juniper Mist', description: 'Wireless, wired, and WAN assurance.',
  available: true, panel: 'vendor', logo: '/logos/juniper-mist.svg',
}

const agentEntry: CatalogEntry = {
  type: 'syslogs', name: 'Syslogs', description: 'Collect syslog messages from devices.',
  available: true, panel: 'agent',
}

test('renders a vendor logo image when the entry has a logo', () => {
  render(<CatalogCard entry={vendorEntry} onSelect={() => {}} />)
  expect(screen.getByRole('img', { name: 'Juniper Mist' })).toBeInTheDocument()
})

test('renders a protocol icon (no img) when the entry has no logo', () => {
  render(<CatalogCard entry={agentEntry} onSelect={() => {}} />)
  expect(screen.queryByRole('img')).not.toBeInTheDocument()
})

test('clicking an available card calls onSelect with its type', async () => {
  const onSelect = vi.fn()
  render(<CatalogCard entry={vendorEntry} onSelect={onSelect} />)
  await userEvent.click(screen.getByRole('button', { name: /juniper mist/i }))
  expect(onSelect).toHaveBeenCalledWith('juniper-mist')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/features/integrations/catalog/CatalogCard.test.tsx`
Expected: FAIL — `getByRole('img', { name: 'Juniper Mist' })` finds nothing (current `CatalogCard` renders no icon at all).

- [ ] **Step 3: Update the component**

Replace the full contents of `src/features/integrations/catalog/CatalogCard.tsx`:

```tsx
import type { CatalogEntry } from '../types'
import { CatalogVendorLogo } from './CatalogVendorLogo'
import { ProtocolIcon } from './ProtocolIcon'

export function CatalogCard({ entry, onSelect }: { entry: CatalogEntry; onSelect: (type: string) => void }) {
  return (
    <button
      onClick={() => entry.available && onSelect(entry.type)}
      disabled={!entry.available}
      style={{
        textAlign: 'left', background: 'var(--panel-2)',
        border: '1px solid var(--border)', borderRadius: 'var(--radius)',
        padding: 16, opacity: entry.available ? 1 : 0.55,
        color: 'var(--text)', width: 200,
      }}
    >
      <div style={{ marginBottom: 10 }}>
        {entry.logo
          ? <CatalogVendorLogo src={entry.logo} name={entry.name} />
          : <ProtocolIcon type={entry.type} />}
      </div>
      <div style={{ fontWeight: 600 }}>{entry.name}</div>
      <div style={{ fontSize: 13, color: 'var(--muted)', margin: '6px 0' }}>{entry.description}</div>
      {!entry.available && <span style={{ fontSize: 12, color: 'var(--amber)' }}>Coming soon</span>}
    </button>
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/features/integrations/catalog/CatalogCard.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/features/integrations/catalog/CatalogCard.tsx src/features/integrations/catalog/CatalogCard.test.tsx
git commit -m "feat: show vendor logos and protocol icons on catalog tiles"
```

---

### Task 6: Add an optional `width` prop to the shared `Modal`

**Files:**
- Modify: `src/components/ui/Modal.tsx`
- Test: `src/components/ui/Modal.test.tsx`

**Interfaces:**
- Consumes: nothing new.
- Produces: `Modal` gains an optional `width?: string` prop, defaulting to today's `'min(720px, 92vw)'` so every existing caller (`SetupWizard`, `DeleteDialog`, `CatalogModal` pre-Task-7) is unaffected. Task 7 passes `width="min(920px, 92vw)"`.

- [ ] **Step 1: Write the failing test**

Create `src/components/ui/Modal.test.tsx`:

```tsx
import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { Modal } from './Modal'

test('does not render when closed', () => {
  render(<Modal open={false} title="Hidden" onClose={() => {}}>content</Modal>)
  expect(screen.queryByText('content')).not.toBeInTheDocument()
})

test('renders title, children, and footer when open', () => {
  render(
    <Modal open title="Example" onClose={() => {}} footer={<button>Done</button>}>
      body text
    </Modal>,
  )
  expect(screen.getByText('Example')).toBeInTheDocument()
  expect(screen.getByText('body text')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument()
})

test('applies a custom width when provided', () => {
  const { container } = render(
    <Modal open title="Wide" onClose={() => {}} width="min(920px, 92vw)">content</Modal>,
  )
  const dialogBox = container.querySelector('[role="dialog"] > div')
  expect(dialogBox).toHaveStyle({ width: 'min(920px, 92vw)' })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/ui/Modal.test.tsx`
Expected: FAIL — the `width` prop doesn't exist yet, so the third test's style assertion fails (the first two should already pass against current behavior).

- [ ] **Step 3: Update the component**

In `src/components/ui/Modal.tsx`, change the function signature and the inner `div`'s `width` style:

```tsx
import type { ReactNode } from 'react'

export function Modal({
  open, title, onClose, children, footer, width = 'min(720px, 92vw)',
}: {
  open: boolean; title: string; onClose: () => void; children: ReactNode
  footer?: ReactNode; width?: string
}) {
  if (!open) return null
  return (
    <div
      role="dialog"
      aria-label={title}
      style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)',
        display: 'grid', placeItems: 'center', zIndex: 50,
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'var(--panel)', border: '1px solid var(--border)',
          borderRadius: 'var(--radius)', width,
          maxHeight: '88vh', display: 'flex', flexDirection: 'column',
        }}
      >
        <header style={{ padding: 16, borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between' }}>
          <strong>{title}</strong>
          <button aria-label="Close" onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--muted)' }}>✕</button>
        </header>
        <div style={{ padding: 16, overflow: 'auto' }}>{children}</div>
        {footer && <footer style={{ padding: 16, borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>{footer}</footer>}
      </div>
    </div>
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/components/ui/Modal.test.tsx`
Expected: PASS (all 3 tests)

- [ ] **Step 5: Run the full test suite to check for regressions**

Run: `npx vitest run`
Expected: PASS — `SetupWizard`, `DeleteDialog`, and the old `CatalogModal` usages don't pass `width`, so they keep the default and render unchanged.

- [ ] **Step 6: Commit**

```bash
git add src/components/ui/Modal.tsx src/components/ui/Modal.test.tsx
git commit -m "feat: allow Modal callers to override dialog width"
```

---

### Task 7: Group `CatalogModal` into 3 panels

**Files:**
- Modify: `src/features/integrations/catalog/CatalogModal.tsx`
- Test: `src/features/integrations/catalog/CatalogModal.test.tsx`

**Interfaces:**
- Consumes: `CATALOG`/`PANEL_LABELS` (Task 2), `CatalogCard` (Task 5), `Modal`'s `width` prop (Task 6).
- Produces: same `CatalogModal({ open, onClose, onSelect })` signature — `IntegrationsPage` (Task 9) doesn't need any changes to how it renders `CatalogModal` itself.

- [ ] **Step 1: Replace the test file**

The existing test references the removed `datadog` entry — replace the full contents of `src/features/integrations/catalog/CatalogModal.test.tsx`:

```tsx
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { CatalogModal } from './CatalogModal'

test('renders all 3 panel headings', () => {
  render(<CatalogModal open onClose={() => {}} onSelect={() => {}} />)
  expect(screen.getByText('Direct Vendor Integrations')).toBeInTheDocument()
  expect(screen.getByText('Agent Based Integrations')).toBeInTheDocument()
  expect(screen.getByText('CloudFlow Logs')).toBeInTheDocument()
})

test('selecting a real integration fires onSelect with its type', async () => {
  const onSelect = vi.fn()
  render(<CatalogModal open onClose={() => {}} onSelect={onSelect} />)
  await userEvent.click(screen.getByRole('button', { name: /juniper mist/i }))
  expect(onSelect).toHaveBeenCalledWith('juniper-mist')
})

test('coming-soon vendor tiles are disabled', () => {
  render(<CatalogModal open onClose={() => {}} onSelect={() => {}} />)
  expect(screen.getByRole('button', { name: /fortinet/i })).toBeDisabled()
  expect(screen.getByRole('button', { name: /^arista/i })).toBeDisabled()
  expect(screen.getByRole('button', { name: /^aruba/i })).toBeDisabled()
  expect(screen.getByRole('button', { name: /palo alto/i })).toBeDisabled()
  expect(screen.getAllByText(/coming soon/i)).toHaveLength(4)
})

test('agent and cloudflow tiles are available', () => {
  render(<CatalogModal open onClose={() => {}} onSelect={() => {}} />)
  expect(screen.getByRole('button', { name: /snmp metrics/i })).toBeEnabled()
  expect(screen.getByRole('button', { name: /netflow logs/i })).toBeEnabled()
  expect(screen.getByRole('button', { name: /^syslogs/i })).toBeEnabled()
  expect(screen.getByRole('button', { name: /aws vpc flow logs/i })).toBeEnabled()
  expect(screen.getByRole('button', { name: /gcp vpc flow logs/i })).toBeEnabled()
  expect(screen.getByRole('button', { name: /azure vnet flow logs/i })).toBeEnabled()
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/features/integrations/catalog/CatalogModal.test.tsx`
Expected: FAIL — no panel headings exist yet (current `CatalogModal` renders a flat 2-column grid with no section titles).

- [ ] **Step 3: Update the component**

Replace the full contents of `src/features/integrations/catalog/CatalogModal.tsx`:

```tsx
import { CATALOG, PANEL_LABELS } from '../data/fixtures'
import type { CatalogEntry } from '../types'
import { CatalogCard } from './CatalogCard'
import { Modal } from '../../../components/ui/Modal'

const PANEL_ORDER: CatalogEntry['panel'][] = ['vendor', 'agent', 'cloudflow']

export function CatalogModal({
  open, onClose, onSelect,
}: { open: boolean; onClose: () => void; onSelect: (type: string) => void }) {
  return (
    <Modal open={open} title="Add an integration" onClose={onClose} width="min(920px, 92vw)">
      {PANEL_ORDER.map((panel) => {
        const entries = CATALOG.filter((entry) => entry.panel === panel)
        return (
          <section key={panel} style={{ marginBottom: 24 }}>
            <h3 style={{ margin: '0 0 12px', fontSize: 14, color: 'var(--muted)' }}>
              {PANEL_LABELS[panel]}
            </h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
              {entries.map((entry) => (
                <CatalogCard key={entry.type} entry={entry} onSelect={onSelect} />
              ))}
            </div>
          </section>
        )
      })}
    </Modal>
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/features/integrations/catalog/CatalogModal.test.tsx`
Expected: PASS (all 4 tests)

- [ ] **Step 5: Commit**

```bash
git add src/features/integrations/catalog/CatalogModal.tsx src/features/integrations/catalog/CatalogModal.test.tsx
git commit -m "feat: group the add-integration catalog into 3 panels"
```

---

### Task 8: `SetupComingSoon` placeholder dialog

**Files:**
- Create: `src/features/integrations/catalog/SetupComingSoon.tsx`
- Test: `src/features/integrations/catalog/SetupComingSoon.test.tsx`

**Interfaces:**
- Consumes: `Modal`, `Button` (both unchanged, pre-existing components).
- Produces: `SetupComingSoon({ name, onClose }: { name: string; onClose: () => void })`. Task 9 renders this when a selected catalog type isn't in `WIZARD_SUPPORTED_TYPES`.

- [ ] **Step 1: Write the failing test**

Create `src/features/integrations/catalog/SetupComingSoon.test.tsx`:

```tsx
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { SetupComingSoon } from './SetupComingSoon'

test('shows the integration name in the message', () => {
  render(<SetupComingSoon name="SNMP Metrics" onClose={() => {}} />)
  expect(screen.getByText(/setup for snmp metrics is coming soon/i)).toBeInTheDocument()
})

test('clicking Close calls onClose', async () => {
  const onClose = vi.fn()
  render(<SetupComingSoon name="SNMP Metrics" onClose={onClose} />)
  await userEvent.click(screen.getByRole('button', { name: /close/i }))
  expect(onClose).toHaveBeenCalled()
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/features/integrations/catalog/SetupComingSoon.test.tsx`
Expected: FAIL — cannot find module `./SetupComingSoon`.

- [ ] **Step 3: Create the component**

Create `src/features/integrations/catalog/SetupComingSoon.tsx`:

```tsx
import { Modal } from '../../../components/ui/Modal'
import { Button } from '../../../components/ui/Button'

export function SetupComingSoon({ name, onClose }: { name: string; onClose: () => void }) {
  return (
    <Modal
      open
      title="Coming soon"
      onClose={onClose}
      footer={<Button onClick={onClose}>Close</Button>}
    >
      <p>Setup for {name} is coming soon.</p>
    </Modal>
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/features/integrations/catalog/SetupComingSoon.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/features/integrations/catalog/SetupComingSoon.tsx src/features/integrations/catalog/SetupComingSoon.test.tsx
git commit -m "feat: add coming-soon placeholder for wizard-less integration types"
```

---

### Task 9: Route catalog selection to the real wizard or the placeholder

**Files:**
- Modify: `src/features/integrations/IntegrationsPage.tsx`
- Test: `src/features/integrations/IntegrationsPage.test.tsx`

**Interfaces:**
- Consumes: `WIZARD_SUPPORTED_TYPES`, `CATALOG` (Task 2), `SetupComingSoon` (Task 8).
- Produces: n/a (top-level page; nothing else depends on this).

- [ ] **Step 1: Write the failing tests**

Append to the end of `src/features/integrations/IntegrationsPage.test.tsx` (after the existing last test):

```tsx
test('selecting an available integration without a wizard shows the coming-soon placeholder', async () => {
  renderPage()
  await userEvent.click(screen.getByRole('button', { name: /add integration/i }))
  await userEvent.click(screen.getByRole('button', { name: /snmp metrics/i }))
  expect(screen.getByText(/setup for snmp metrics is coming soon/i)).toBeInTheDocument()
})

test('selecting Cisco Meraki still opens the real setup wizard', async () => {
  renderPage()
  await userEvent.click(screen.getByRole('button', { name: /add integration/i }))
  await userEvent.click(screen.getByRole('button', { name: /cisco meraki/i }))
  expect(screen.getByText('Set up integration')).toBeInTheDocument()
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/features/integrations/IntegrationsPage.test.tsx`
Expected: FAIL on the new "coming-soon placeholder" test — selecting `snmp-metrics` currently opens `SetupWizard` (which has no `getAvailableTree` data for that type), not a coming-soon message. The Cisco Meraki test should already pass.

- [ ] **Step 3: Update the component**

In `src/features/integrations/IntegrationsPage.tsx`:

Add two imports:

```tsx
import { CATALOG, WIZARD_SUPPORTED_TYPES } from './data/fixtures'
import { SetupComingSoon } from './catalog/SetupComingSoon'
```

Add a `placeholder` variant to the `View` type:

```tsx
type View =
  | { mode: 'list' }
  | { mode: 'catalog' }
  | { mode: 'wizard'; type: string; editing?: Integration }
  | { mode: 'placeholder'; type: string }
```

Change the `CatalogModal`'s `onSelect` to route based on `WIZARD_SUPPORTED_TYPES`:

```tsx
<CatalogModal
  open={view.mode === 'catalog'}
  onClose={() => setView({ mode: 'list' })}
  onSelect={(type) => setView(
    WIZARD_SUPPORTED_TYPES.has(type) ? { mode: 'wizard', type } : { mode: 'placeholder', type },
  )}
/>
```

Add a render branch for the placeholder, right after the existing `{view.mode === 'wizard' && (...)}` block:

```tsx
{view.mode === 'placeholder' && (
  <SetupComingSoon
    name={CATALOG.find((c) => c.type === view.type)?.name ?? view.type}
    onClose={() => setView({ mode: 'list' })}
  />
)}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/features/integrations/IntegrationsPage.test.tsx`
Expected: PASS (all 7 tests — 5 existing + 2 new)

- [ ] **Step 5: Run the full test suite and type-check**

Run: `npx vitest run && npx tsc -b`
Expected: both PASS with no errors.

- [ ] **Step 6: Commit**

```bash
git add src/features/integrations/IntegrationsPage.tsx src/features/integrations/IntegrationsPage.test.tsx
git commit -m "feat: route new catalog tiles to a coming-soon placeholder"
```

---

## Self-Review

**Spec coverage:** All 4 approved design sections are covered — catalog data/panels (Task 2), layout/widened popup (Tasks 6-7), click behavior/wizard vs. placeholder (Tasks 8-9), and logos (Tasks 1, 3-5). The spec's "no changes to `IntegrationList`/wizard internals" non-goal is respected — `VendorIcon`, `IntegrationRow`, and `SetupWizard`'s steps are never touched.

**Placeholder scan:** No TBD/TODO markers; every step has literal, runnable code or commands.

**Type consistency:** `CatalogEntry.panel`/`logo` (Task 2) match how `CatalogCard` (Task 5), `CatalogModal` (Task 7), and the fixtures test (Task 2) use them. `WIZARD_SUPPORTED_TYPES` and `CATALOG` (Task 2) are used with the same names/shapes in `IntegrationsPage` (Task 9). `CatalogVendorLogo`'s `{ src, name }` props (Task 3) match how `CatalogCard` calls it (Task 5). `ProtocolIcon`'s `{ type, size? }` props (Task 4) match its call site (Task 5). `Modal`'s new `width?` prop (Task 6) matches how `CatalogModal` passes it (Task 7).

