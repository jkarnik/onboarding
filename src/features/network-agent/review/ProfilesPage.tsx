import type { CSSProperties } from 'react'
import { NotesLayout } from '../../../components/notes/NotesLayout'
import { NotesSwitch } from '../../../components/notes/NotesSwitch'
import { useNetworkAgent } from '../data/networkAgentStore'
import { AreaEmptyState } from '../overview/AreaEmptyState'
import { BackToSetupLink } from './BackToSetupLink'
import { PollingDefaults } from './PollingDefaults'
import { ProfilesTable } from './ProfilesTable'

const EMPTY_MESSAGE = 'Profiles appear here after discovery matches your devices.'

// The page's own address, where the profile editor leads back to.
const PROFILES_PATH = '/network-agent/profiles'

// The title row: the heading, and the Notes switch at its right. Like the setup's title row it wraps,
// so on a narrow window the switch goes under the heading and not off the page.
const TITLE_ROW: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12,
  margin: '0 0 16px',
}

// The Profiles page, from the Network Agent's left nav: setup step 5's screen on a page of its own. It
// is the same panel of defaults and the same table, so a default, an override, a reset and a profile
// saved from the editor show in step 5 and the other way round. The drafts of the models that had no
// profile are rows of the table like any other, and the editor, opened from a row, leads back here,
// where the table shows its "Saved to your account" once. Until discovery is done there is nothing to
// show and the page is the empty state. While setup is still under way, the BackToSetupLink under the
// title row leads back to the step setup is saved on, as the page has no other way back to it.
// The title row and that link are above the notes layout and keep the whole width, so the switch stays
// where it is. The panel and the table are in the layout, which puts their notes in a rail beside them
// and numbers them from the panel down. The panel's title is an h2, right under the page's h1.
export function ProfilesPage() {
  const state = useNetworkAgent()
  if (state.discovery.status !== 'done') {
    return <AreaEmptyState title="Profiles" message={EMPTY_MESSAGE} />
  }

  return (
    <div>
      <div style={TITLE_ROW}>
        <h1 style={{ margin: 0 }}>Profiles</h1>
        <NotesSwitch />
      </div>
      <BackToSetupLink />
      <NotesLayout>
        <PollingDefaults level={2} />
        <ProfilesTable backTo={PROFILES_PATH} />
      </NotesLayout>
    </div>
  )
}
