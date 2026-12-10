import type { CSSProperties } from 'react'
import { NotesLayout } from '../../../components/notes/NotesLayout'
import { NotesSwitch } from '../../../components/notes/NotesSwitch'
import { useNetworkAgent } from '../data/networkAgentStore'
import { AreaEmptyState } from '../overview/AreaEmptyState'
import { SetupPicker } from '../SetupPicker'
import { BackToSetupLink } from './BackToSetupLink'
import { PollingDefaults } from './PollingDefaults'
import { ProfilesTable } from './ProfilesTable'

const EMPTY_MESSAGE = 'Profiles appear here after discovery matches your devices.'

// The page's own address, where the profile editor leads back to.
const PROFILES_PATH = '/network-agent/profiles'

// The title row: the heading at the start, and at the far end the setup picker, while the account has
// several setups, and the Notes switch, in one group that never wraps, as on the Overview. The row
// wraps, so on a narrow window or with the notes beside the page the group goes under the heading as
// one line and not off the page, and the name in the picker's list is what gives way (SetupPicker).
const TITLE_ROW: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12,
  margin: '0 0 16px',
}
const CONTROLS: CSSProperties = {
  display: 'flex', flexWrap: 'nowrap', alignItems: 'center', gap: 12, minWidth: 0,
}

// The Profiles page, from the Network Agent's left nav: setup step 5's screen on a page of its own. It
// is the same panel of defaults and the same table, so a default, an override, a reset and a profile
// saved from the editor show in step 5 and the other way round. The drafts of the models that had no
// profile are rows of the table like any other, and the editor, opened from a row, leads back here,
// where the table shows its "Saved to your account" once. Until discovery is done there is nothing to
// show and the page is the empty state. While setup is still under way, the BackToSetupLink under the
// title row leads back to the step setup is saved on, as the page has no other way back to it.
// The page shows the picked setup, and with several setups the title row holds the picker that
// changes it. The picker's note is in the title row, so the title row, the link, the panel and the
// table are all in the notes layout, which puts their notes in a rail beside them and numbers them
// from the top of the page down: the picker's is 1 and the panel's follow. The panel's title is an h2,
// right under the page's h1.
export function ProfilesPage() {
  const state = useNetworkAgent()
  if (state.discovery.status !== 'done') {
    return <AreaEmptyState title="Profiles" message={EMPTY_MESSAGE} />
  }

  return (
    <NotesLayout>
      <div style={TITLE_ROW}>
        <h1 style={{ margin: 0 }}>Profiles</h1>
        <div style={CONTROLS}>
          <SetupPicker />
          <NotesSwitch />
        </div>
      </div>
      <BackToSetupLink />
      <PollingDefaults level={2} />
      <ProfilesTable backTo={PROFILES_PATH} />
    </NotesLayout>
  )
}
