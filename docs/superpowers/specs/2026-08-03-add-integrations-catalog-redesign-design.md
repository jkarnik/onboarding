# Add Integrations Catalog Redesign — Design

**Date:** 2026-08-03
**Status:** Approved (design)

## Problem

The "Add an integration" popup (`CatalogModal`) shows a flat 2-column grid of
6 catalog entries with no grouping. The vendor list needs to grow (new
network vendors, agent-based collectors, and cloud flow-log sources) and
needs to communicate three distinct integration *kinds* rather than one
undifferentiated list. Tiles currently render a colored initials badge
instead of a real vendor logo.

## Goal

Redesign the catalog popup into three labeled panels — **Direct Vendor
Integrations**, **Agent Based Integrations**, and **CloudFlow Logs** — each
showing a row of tiles for its category, with real vendor logos where a
reliable asset exists. Update the catalog data to the 11 tiles specified
below, replacing the current 6.

## Non-goals

- No new setup wizards. Only Juniper Mist and Cisco Meraki keep their
  existing multi-step wizard (connect → scope → tagging → review). Building
  real connection flows for SNMP Metrics, NetFlow Logs, Syslogs, or the three
  CloudFlow Logs tiles is a separate future project.
- No change to the wizard itself, to `IntegrationList`, or to how existing
  connected integrations are stored/displayed.
- No full-page redesign — "Add integration" stays a popup dialog, just wider.

## Catalog data

Add a `panel` field to `CatalogEntry` and replace `CATALOG` in
`src/features/integrations/data/fixtures.ts` with:

| Panel | Type | Name | Available |
|---|---|---|---|
| vendor | `juniper-mist` | Juniper Mist | ✅ |
| vendor | `cisco-meraki` | Cisco Meraki | ✅ |
| vendor | `fortinet` | Fortinet | 🔜 Coming soon |
| vendor | `arista` | Arista | 🔜 Coming soon |
| vendor | `aruba` | Aruba | 🔜 Coming soon |
| vendor | `palo-alto` | Palo Alto | 🔜 Coming soon |
| agent | `snmp-metrics` | SNMP Metrics | ✅ |
| agent | `netflow-logs` | NetFlow Logs | ✅ |
| agent | `syslogs` | Syslogs | ✅ |
| cloudflow | `aws-vpc-flow-logs` | AWS VPC Flow Logs | ✅ |
| cloudflow | `gcp-vpc-flow-logs` | GCP VPC Flow Logs | ✅ |
| cloudflow | `azure-vnet-flow-logs` | Azure VNET Flow Logs | ✅ |

The old `aws-cloudwatch` and `datadog` entries are removed — nothing in the
app references those types outside `fixtures.ts` and `VendorIcon.tsx`, and no
stored integration record depends on them.

Palo Alto moves from available to coming-soon. Its existing wizard code and
`TREES` entry in `fixtures.ts` are left in place but become unreachable from
the catalog; they are not deleted since the wizard machinery is shared with
Juniper Mist/Cisco Meraki.

## Layout

`CatalogModal` keeps its current popup/dialog shell (`Modal` component,
closes on backdrop click or ✕) but widens (e.g. `min(920px, 92vw)` instead of
`720px`). Inside, render three stacked sections in fixed order — vendor,
agent, cloudflow — each with:

- A section heading (panel display name).
- A tile row using `flex-wrap` (not a fixed 2-column grid), so each panel's
  tile count can grow independently without relayout of the others.

The modal's existing internal scroll (`overflow: auto` on the body) handles
overflow if all three panels don't fit the viewport height.

## Tile click behavior

- **Juniper Mist / Cisco Meraki** — unchanged: `onSelect(type)` opens the
  existing `SetupWizard`.
- **Fortinet / Arista / Aruba / Palo Alto** — unchanged pattern: tile is
  disabled, shows "Coming soon", not clickable.
- **SNMP Metrics, NetFlow Logs, Syslogs, AWS/GCP/Azure Flow Logs** — tile is
  enabled (not "Coming soon"), but `onSelect` for these types opens a new,
  lightweight one-screen placeholder dialog ("Setup for *{name}* is coming
  soon") with a single Close button, instead of the multi-step wizard. This
  keeps the tile honestly "available to explore" without shipping a
  half-built multi-step flow.

`IntegrationsPage` routes `onSelect` based on whether the selected type has a
real wizard (`juniper-mist` | `cisco-meraki`) or falls through to the
placeholder view.

## Logos

`VendorIcon` is extended to render a real logo image when one is bundled for
a given `type`, falling back to today's colored-initials badge otherwise.
Logo assets are sourced and stored locally (e.g.
`src/features/integrations/assets/`) at implementation time:

- **Real logo confirmed available:** Juniper Mist, Cisco Meraki, Fortinet,
  Palo Alto, AWS, Google Cloud, Azure.
- **Fallback to initials badge if a clean asset can't be sourced:** Arista,
  Aruba.
- **Not a vendor brand — use a neutral protocol icon, not a logo:** SNMP
  Metrics, NetFlow Logs, Syslogs.

## Testing

- Update `CatalogModal.test.tsx` for the new 3-panel structure and the 11-tile
  catalog (panel headings present, correct tiles per panel, coming-soon tiles
  disabled).
- Add a test that selecting a placeholder-only type (e.g. `snmp-metrics`)
  shows the placeholder dialog rather than the multi-step wizard, and that
  Juniper Mist/Cisco Meraki still open the real wizard.
- No changes needed to wizard step tests (`StepConnect`, `StepScope`, etc.) —
  wizard internals are untouched.
