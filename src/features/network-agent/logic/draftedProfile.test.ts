import { beforeEach, expect, test } from 'vitest'
import { DRAFT_MODELS } from '../data/profiles'
import type { DraftStage, NetworkAgentState } from '../types'
import { draftedModelOf, draftedProfilePath, draftedProfileView } from './draftedProfile'
import { mergeDraftPr } from './drafts'
import { backLabelFor, backPathFrom, editorPath, saveCustomizedProfile } from './profileEditor'
import { profileRows } from './profiles'
import { setSetupMode } from './setup'
import { customizedOf, discovered } from './testStates'

beforeEach(() => localStorage.clear())

const R = 'ruckus-icx-8200-48pf'
const L = 'linkwave-ax3000'

// The discovered sample with a draft model put at a stage, none of its ticks done and not merged.
const at = (stage: DraftStage, id: string = R): NetworkAgentState => ({
  ...discovered(), drafts: { ...discovered().drafts, [id]: { stage, ticksInStage: 0, merged: false } },
})

test('a draft in use, and one still being walked or drafted', () => {
  expect(draftedProfileView(discovered(), R)).toMatchObject({ title: 'Drafted profile: RUCKUS ICX 8200-48PF',
    from: 'From an SNMP walk of FL-TPA-STR173-SW2 (10.64.21.14)', working: null, moreMetrics: '+ 107 more',
    found: 'Found in the walk: 9 MIBs · 110 metrics · 31 tags', inUse: 'In use now · Local · 48 devices polled with it',
    pullRequest: 'Raised automatically · public profile library · #482 · In review', inUseNow: true })
  expect(draftedProfileView(discovered(), R)!.stages.map((st) => st.done)).toEqual([true, true, true, false])
  expect(draftedProfileView(at('walk'), R)).toMatchObject({ working: 'Pulling the walk…', found: null, inUse: null, inUseNow: false })
  expect(draftedProfileView(at('draft'), R)!.stages.some((st) => st.done)).toBe(false)
})

test('once merged it says which happened', () => {
  expect(draftedProfileView(mergeDraftPr(discovered(), R), R)).toMatchObject({ inUse: 'In use now · Standard · 48 devices polled with it',
    outcome: 'Merged: this profile is Standard now, and its local copy was removed.' })
  const changed = mergeDraftPr(saveCustomizedProfile(discovered(), R, customizedOf(112, 2)), R)
  expect(draftedProfileView(changed, R)!.outcome).toBe('Merged: you had edited this profile, so it stays Local and keeps working.')
})

test('its address carries the way back, which the editor names', () => {
  const path = draftedProfilePath(R, '/network-agent/setup/discover?model=ruckus-icx-8200-48pf')
  expect(path).toBe('/network-agent/profiles/ruckus-icx-8200-48pf/draft?back=%2Fnetwork-agent%2Fsetup%2Fdiscover%3Fmodel%3Druckus-icx-8200-48pf')
  expect([backLabelFor(backPathFrom(path)), backLabelFor('/network-agent/setup/discover?model=x')]).toEqual(['Back to drafted profile', 'Back to Discover'])
  expect(editorPath(R, '/network-agent/profiles')).toBe('/network-agent/profiles/ruckus-icx-8200-48pf/edit?back=%2Fnetwork-agent%2Fprofiles')
})

test('no screen for a profile that is no draft, nor for a model still waiting', () => {
  expect(draftedModelOf('ruckus-icx')).toBeNull()
  expect(draftedModelOf('constructor')).toBeNull()
  expect(draftedModelOf(R)).toBe(R)
  expect(draftedProfileView(discovered(), 'ruckus-icx')).toBeNull()
  expect(draftedProfileView(discovered(), 'constructor')).toBeNull()
  expect(discovered().drafts[L].stage).toBe('waiting')
  expect(draftedProfileView(discovered(), L)).toBeNull()
  expect(draftedProfileView(at('waiting'), R)).toBeNull()
})

test('a draft set to monitoring with no device of its model polled says it is not in use', () => {
  const view = draftedProfileView(at('monitoring', L), L)!
  expect(view).toMatchObject({ title: 'Drafted profile: Linkwave AX3000',
    from: 'From an SNMP walk of LW-AX3000-7F2C (10.10.40.12)',
    found: 'Found in the walk: 3 MIBs · 27 metrics · 13 tags', moreMetrics: '+ 24 more',
    inUse: 'Not in use now · Local · no devices polled with it', inUseNow: true,
    pullRequest: 'Raised automatically · public profile library · #485 · In review' })
  expect(view.metrics).toEqual(DRAFT_MODELS.find(({ id }) => id === L)!.walkMetrics)
})

test('the walk and the draft stage say what is happening and hold back the rest', () => {
  for (const stage of ['walk', 'draft'] as const) {
    expect(draftedProfileView(at(stage), R)).toMatchObject({ found: null, moreMetrics: null, metrics: [], inUse: null,
      inUseNow: false, pullRequest: 'A pull request is raised automatically once the draft is in use.',
      outcome: 'When it merges, this profile becomes Standard.' })
  }
  expect(draftedProfileView(at('draft'), R)!.working).toBe('Drafting the profile from the walk…')
  expect(draftedProfileView(at('monitoring'), R)!.stages.map((st) => st.label))
    .toEqual(['Drafted', 'In use', 'Pull request raised', 'Merged'])
})

// A simple setup is not offered Edit in profile builder, so what happens before the merge names no edit; an
// advanced setup keeps both sentences. What happened once it has merged is the same in both.
test('before the merge a simple setup is told no edit, and an advanced one both outcomes', () => {
  const simple = 'When it merges, this profile becomes Standard.'
  const advanced = `${simple} If you edit it, it stays Local and keeps working either way.`
  expect(discovered().mode).toBe('simple')
  expect(draftedProfileView(discovered(), R)!.outcome).toBe(simple)
  expect(draftedProfileView(setSetupMode(discovered(), 'advanced'), R)!.outcome).toBe(advanced)
  const merged = mergeDraftPr(discovered(), R)
  const edited = mergeDraftPr(saveCustomizedProfile(discovered(), R, customizedOf(112, 2)), R)
  for (const mode of ['simple', 'advanced'] as const) {
    expect(draftedProfileView(setSetupMode(merged, mode), R)!.outcome)
      .toBe('Merged: this profile is Standard now, and its local copy was removed.')
    expect(draftedProfileView(setSetupMode(edited, mode), R)!.outcome)
      .toBe('Merged: you had edited this profile, so it stays Local and keeps working.')
  }
})

test('the pull request dialog and the merged lines name the pull request and its state', () => {
  expect(draftedProfileView(discovered(), R)!.dialog).toEqual({ title: 'Pull request #482', lines: [
    'Public profile library · In review',
    'Adds the profile drafted for RUCKUS ICX 8200-48PF from an SNMP walk.',
    'It holds only the profile, never the walk data or anything that identifies you.',
  ] })
  const merged = draftedProfileView(mergeDraftPr(discovered(), R), R)!
  expect(merged.dialog.lines[0]).toBe('Public profile library · Merged')
  expect(merged.pullRequest).toBe('Raised automatically · public profile library · #482 · Merged')
  expect(merged.stages.map((st) => st.done)).toEqual([true, true, true, true])
})

test('each draft names the device it was walked from and its own pull request', () => {
  const named = (id: string) => draftedProfileView(at('monitoring', id), id)!
  expect(named('northlink-lte-200')).toMatchObject({ from: 'From an SNMP walk of TX-DAL-STR405-LTE1 (10.64.0.5)',
    found: 'Found in the walk: 3 MIBs · 35 metrics · 17 tags', moreMetrics: '+ 32 more', dialog: { title: 'Pull request #483' } })
  expect(named('voltrix-pdu-24')).toMatchObject({ from: 'From an SNMP walk of NJ-SEC-DC02-PDU1 (10.10.17.235)',
    found: 'Found in the walk: 3 MIBs · 28 metrics · 16 tags', moreMetrics: '+ 25 more', dialog: { title: 'Pull request #484' } })
})

test('a change saved after the merge: the line follows the Local copy that has the devices', () => {
  const copy = saveCustomizedProfile(mergeDraftPr(discovered(), R), R, customizedOf(112, 2))
  // The draft turned Standard at the merge, and the copy is a Local profile that extends it, which the
  // Profiles table gives the 48 devices (the Standard row is greyed with none), so the line says Local.
  const rows = profileRows(copy).filter(({ id }) => id === R)
  expect(rows).toMatchObject([{ type: 'local', devices: 48, greyed: false }])
  expect(draftedProfileView(copy, R)).toMatchObject({ inUse: 'In use now · Local · 48 devices polled with it',
    outcome: 'Merged: this profile turned Standard, then you customized it, so it is Local again.' })
})

test('the line says the type of the row that has the devices, Standard until a copy is saved', () => {
  const merged = mergeDraftPr(discovered(), R)
  expect(profileRows(merged).find(({ id }) => id === R)).toMatchObject({ type: 'standard', devices: 48 })
  expect(draftedProfileView(merged, R)!.inUse).toBe('In use now · Standard · 48 devices polled with it')
  // A merged draft that no device uses, with no copy, has no row: it is Standard, and uses none.
  const unused = mergeDraftPr(at('monitoring', L), L)
  expect(draftedProfileView(unused, L)!.inUse).toBe('Not in use now · Standard · no devices polled with it')
})
