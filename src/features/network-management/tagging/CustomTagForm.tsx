import { useState } from 'react'
import type { CSSProperties } from 'react'
import { Button } from '../../../components/ui/Button'
import { Checkbox } from '../../../components/ui/Checkbox'
import { Select } from '../../../components/ui/Select'
import { TextField } from '../../../components/ui/TextField'
import { METRIC_GROUPS, SAMPLE_DEVICES, SOURCE_FILTER_OPTIONS } from '../data/sampleData'
import { customTagDevices, targetProblem } from '../logic/customTags'
import { devicesForSource } from '../logic/regexRules'
import type { CustomTagRule, CustomTagTarget, NewRule, SourceFilter } from '../types'

type Scope = CustomTagTarget['kind']
type PickBy = Extract<CustomTagTarget, { kind: 'devices' }>['by']

const PICK_OPTIONS: Array<{ value: PickBy; label: string }> = [
  { value: 'selection', label: 'Pick devices' },
  { value: 'source', label: 'All devices in these sources' },
  { value: 'range', label: 'IP range' },
]

// Every metric the picker lists, group by group.
const ALL_METRICS = Object.values(METRIC_GROUPS).flat()

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`

// The picked hostnames that belong to a device in the source, in the order of the device list. A
// device from another source, or one the list doesn't have, is left out.
function devicesPickedIn(source: SourceFilter, hostnames: string[]): string[] {
  return devicesForSource(source, SAMPLE_DEVICES)
    .map((device) => device.hostname)
    .filter((hostname) => hostnames.includes(hostname))
}

// The picked metrics the picker lists, in the order of the picker.
const metricsPicked = (metrics: string[]): string[] =>
  ALL_METRICS.filter((metric) => metrics.includes(metric))

// What the form has picked. Devices and metrics each keep their own picks, so switching between
// them doesn't lose the other side.
interface Picks {
  scope: Scope
  by: PickBy
  hostnames: string[]
  cidr: string
  metrics: string[]
}

// The rule's target from the picks: only the kind that is showing counts.
function targetFrom({ scope, by, hostnames, cidr, metrics }: Picks): CustomTagTarget {
  if (scope === 'metrics') return { kind: 'metrics', metrics }
  switch (by) {
    case 'selection':
      return { kind: 'devices', by, hostnames }
    case 'source':
      return { kind: 'devices', by }
    case 'range':
      return { kind: 'devices', by, cidr: cidr.trim() }
  }
}

const mutedStyle: CSSProperties = { color: 'var(--muted)', fontSize: 13 }
const twoColumnsStyle: CSSProperties = {
  display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12,
}
const checkGridStyle: CSSProperties = {
  display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8,
}

// Stays in view at the bottom of the modal's scrolling area, like the regex form's. The side margins
// reach over the modal's 16px padding, and the shadow fills the padding below the bar.
const actionsStyle: CSSProperties = {
  position: 'sticky',
  bottom: 0,
  margin: '16px -16px 0',
  padding: 16,
  background: 'var(--panel)',
  borderTop: '1px solid var(--border)',
  boxShadow: '0 16px 0 var(--panel)',
  display: 'flex',
  justifyContent: 'flex-end',
  gap: 8,
}

// One of the two things a tag can go on.
function ScopeRadio({
  label, checked, onSelect,
}: { label: string; checked: boolean; onSelect: () => void }) {
  return (
    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      <input type="radio" name="custom-tag-scope" checked={checked} onChange={onSelect} />
      <span>{label}</span>
    </label>
  )
}

// A checkbox for each device in the source.
function DevicePicker({
  source, picked, onChange,
}: { source: SourceFilter; picked: string[]; onChange: (hostnames: string[]) => void }) {
  const toggle = (hostname: string, checked: boolean) =>
    onChange(checked ? [...picked, hostname] : picked.filter((other) => other !== hostname))
  return (
    <div style={{ ...checkGridStyle, marginBottom: 12 }}>
      {devicesForSource(source, SAMPLE_DEVICES).map((device) => (
        <Checkbox
          key={device.hostname}
          label={device.hostname}
          checked={picked.includes(device.hostname)}
          onChange={(checked) => toggle(device.hostname, checked)}
        />
      ))}
    </div>
  )
}

// A checkbox for each metric, under one for its group. The group's is checked when every metric in
// it is picked, and partly checked when only some are.
function MetricPicker({
  picked, onChange,
}: { picked: string[]; onChange: (metrics: string[]) => void }) {
  const toggleMetric = (metric: string, checked: boolean) =>
    onChange(checked ? [...picked, metric] : picked.filter((other) => other !== metric))
  const toggleGroup = (group: string[], checked: boolean) =>
    onChange(
      checked
        ? [...picked, ...group.filter((metric) => !picked.includes(metric))]
        : picked.filter((metric) => !group.includes(metric)),
    )

  return (
    <div style={{ display: 'grid', gap: 12, marginBottom: 12 }}>
      {Object.entries(METRIC_GROUPS).map(([group, metrics]) => {
        const count = metrics.filter((metric) => picked.includes(metric)).length
        return (
          <div key={group}>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>
              <Checkbox
                label={group}
                checked={metrics.length > 0 && count === metrics.length}
                indeterminate={count > 0 && count < metrics.length}
                onChange={(checked) => toggleGroup(metrics, checked)}
              />
            </div>
            <div style={{ ...checkGridStyle, marginLeft: 26 }}>
              {metrics.map((metric) => (
                <Checkbox
                  key={metric}
                  label={metric}
                  checked={picked.includes(metric)}
                  onChange={(checked) => toggleMetric(metric, checked)}
                />
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// A tag (key and value) for devices — picked, all in a source, or in an IP range — or for metrics.
// `initial` prefills the form to edit a rule. Save hands over a new rule without an id.
export function CustomTagForm({
  initial, onSave, onCancel,
}: { initial?: CustomTagRule; onSave: (rule: NewRule) => void; onCancel: () => void }) {
  const startSource = initial?.source ?? 'all'
  const start = initial?.target
  const [name, setName] = useState(initial?.name ?? '')
  const [source, setSource] = useState<SourceFilter>(startSource)
  const [tagKey, setTagKey] = useState(initial?.key ?? '')
  const [tagValue, setTagValue] = useState(initial?.value ?? '')
  const [scope, setScope] = useState<Scope>(start?.kind ?? 'devices')
  const [by, setBy] = useState<PickBy>(start?.kind === 'devices' ? start.by : 'selection')
  // Picks that the form can't show, like a device outside the rule's source, start out dropped.
  const [hostnames, setHostnames] = useState<string[]>(() =>
    start?.kind === 'devices' && start.by === 'selection'
      ? devicesPickedIn(startSource, start.hostnames)
      : [],
  )
  const [cidr, setCidr] = useState(start?.kind === 'devices' && start.by === 'range' ? start.cidr : '')
  const [metrics, setMetrics] = useState<string[]>(() =>
    start?.kind === 'metrics' ? metricsPicked(start.metrics) : [],
  )

  const target = targetFrom({ scope, by, hostnames, cidr, metrics })
  const problem = targetProblem(target)
  const canSave =
    name.trim() !== '' && tagKey.trim() !== '' && tagValue.trim() !== '' && problem === null
  const summary =
    target.kind === 'metrics'
      ? `Applies to ${plural(target.metrics.length, 'metric')}`
      : `Applies to ${plural(customTagDevices({ source, target }, SAMPLE_DEVICES).length, 'device')}`
  // The range field shows its own message, once something is typed in it.
  const hint = scope === 'devices' && by === 'range' ? null : problem

  // Picked devices that the new source doesn't have are dropped, so the count here and the card's
  // "N selected devices" always agree.
  const chooseSource = (id: string) => {
    const option = SOURCE_FILTER_OPTIONS.find((candidate) => candidate.value === id)
    if (!option) return
    setSource(option.value)
    setHostnames((picked) => devicesPickedIn(option.value, picked))
  }

  const chooseBy = (id: string) => {
    const option = PICK_OPTIONS.find((candidate) => candidate.value === id)
    if (option) setBy(option.value)
  }

  // Builds a new rule from the picks; the rule the form was given is never changed.
  const save = () => {
    if (!canSave) return
    onSave({
      kind: 'custom',
      name: name.trim(),
      source,
      key: tagKey.trim(),
      value: tagValue.trim(),
      target,
    })
  }

  return (
    <div>
      <div style={twoColumnsStyle}>
        <TextField
          label="Rule name"
          value={name}
          onChange={setName}
          placeholder="e.g. Optics team owns optic metrics"
        />
        <Select label="Apply to devices from" value={source} onChange={chooseSource} options={SOURCE_FILTER_OPTIONS} />
      </div>
      <div style={twoColumnsStyle}>
        <TextField label="Tag key" value={tagKey} onChange={setTagKey} placeholder="owner" />
        <TextField label="Tag value" value={tagValue} onChange={setTagValue} placeholder="optics-team" />
      </div>
      <fieldset style={{ border: 'none', padding: 0, margin: '0 0 12px', minWidth: 0 }}>
        <legend style={{ ...mutedStyle, padding: 0, marginBottom: 4 }}>Add the tag to</legend>
        <div style={{ display: 'flex', gap: 20 }}>
          <ScopeRadio label="Devices" checked={scope === 'devices'} onSelect={() => setScope('devices')} />
          <ScopeRadio label="Metrics" checked={scope === 'metrics'} onSelect={() => setScope('metrics')} />
        </div>
      </fieldset>
      {scope === 'metrics' ? (
        <MetricPicker picked={metrics} onChange={(next) => setMetrics(metricsPicked(next))} />
      ) : (
        <>
          <Select label="Choose devices" value={by} onChange={chooseBy} options={PICK_OPTIONS} />
          {by === 'selection' && (
            <DevicePicker
              source={source}
              picked={hostnames}
              onChange={(next) => setHostnames(devicesPickedIn(source, next))}
            />
          )}
          {by === 'source' && (
            <p style={{ ...mutedStyle, margin: '0 0 12px' }}>
              The tag goes on every device in the source chosen above.
            </p>
          )}
          {by === 'range' && (
            <TextField
              label="IP range"
              value={cidr}
              onChange={setCidr}
              placeholder="10.64.0.0/16"
              error={cidr.trim() === '' ? undefined : (problem ?? undefined)}
            />
          )}
        </>
      )}
      <div style={{ fontWeight: 600 }}>{summary}</div>
      {hint && <div style={{ ...mutedStyle, marginTop: 4 }}>{hint}</div>}
      <div style={actionsStyle}>
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button onClick={save} disabled={!canSave}>Save tag</Button>
      </div>
    </div>
  )
}
