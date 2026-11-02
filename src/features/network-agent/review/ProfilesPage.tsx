import { useNetworkAgent } from '../data/networkAgentStore'
import { AreaEmptyState } from '../overview/AreaEmptyState'
import { BackToSetupLink } from './BackToSetupLink'
import { ProfilesTab } from './ProfilesTab'
import { UnrecognizedList } from './UnrecognizedList'

const EMPTY_MESSAGE = 'Profiles appear here after discovery matches your devices.'

// The Profiles page, from the Network Agent's left nav: the table of the profiles in use that setup
// step 4 has as its Profiles tab, on a page of its own. It is the same table, so the interval set on
// a row, a profile reset and a profile saved from the editor show in step 4 and the other way round.
// Under the table, with a heading of its own, is step 5's list of the device models that had no
// profile, so the list is still there after setup is over. Customize and View draft, in the table
// and in the list, lead to the profile editor and back to this page. Until discovery is done there
// is nothing to show and the page is the empty state, with no list. When discovery found no model
// without a profile, the heading stays and the list says so, so the page answers where the list
// went. After a save the editor sends the customer back with "Saved to your account", which the
// table and the list could both show: the list's is turned off, so it shows once, over the table.
// While setup is still under way, the BackToSetupLink under the h1 leads back to the step setup is
// saved on, as the page has no other way back to it.
export function ProfilesPage() {
  const state = useNetworkAgent()
  if (state.discovery.status !== 'done') {
    return <AreaEmptyState title="Profiles" message={EMPTY_MESSAGE} />
  }

  return (
    <div>
      <h1 style={{ margin: '0 0 16px' }}>Profiles</h1>
      <BackToSetupLink />
      <ProfilesTab />
      <h2 style={{ margin: '32px 0 12px' }}>Unrecognized devices</h2>
      <UnrecognizedList showSavedNotice={false} />
    </div>
  )
}
