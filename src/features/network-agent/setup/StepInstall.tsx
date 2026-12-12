import { useState } from 'react'
import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { Noted } from '../../../components/notes/Noted'
import { Select } from '../../../components/ui/Select'
import { TextField } from '../../../components/ui/TextField'
import { updateState, useNetworkAgent, useNetworkAgentAccount } from '../data/networkAgentStore'
import { ACCOUNTS, DATA_REGIONS, PROXY_EXAMPLE, TOKEN_EXPIRY } from '../data/sampleData'
import {
  REGION_FIRST, REGISTRY_ADDRESS_FIRST, isAgentConnected, machineSummary, markCopied, preflightDone,
  regionLocked, registryAddressMissing, setInstallAccount, setInstallProxy, setInstallRegion,
} from '../logic/install'
import { rerunMachines } from '../logic/secretAccess'
import { SETUP_SUMMARY_PATH } from '../logic/setup'
import { renameSetup, setupNameProblem } from '../logic/setups'
import { SETUP_NOTES } from '../notes/setupNotes'
import type { Machine } from '../types'
import { FirewallRules } from './FirewallRules'
import { InstallCommand, REGION_NEEDED, REGISTRY_NEEDED } from './InstallCommand'
import { InstallField } from './InstallField'
import { PreflightList } from './PreflightList'
import { RegistrySection } from './RegistrySection'
import { RerunCommands } from './RerunCommands'
import { SetupModeChoice } from './SetupModeChoice'
import type { StepProps } from './SetupPage'
import { StepFooter } from './StepFooter'

// What "Before you start" asks for besides the firewall rules, which are the exact network lines for the
// chosen region (FirewallRules).
const DOCKER_NEEDED = 'A machine that runs Docker'

// What the step says while the command has been copied and the agent has not connected yet. It is the text of
// the one status region at the top of the connection panel, empty the rest of the time.
const WAITING = 'Waiting for the agent to connect…'
// The region takes no room while it is empty: with no words in it, it has no margin either.
const WAITING_EMPTY: CSSProperties = { margin: 0 }

// What the step says once every check has its result, depending on whether the clock still warns.
const ALL_PASSED = 'All checks passed.'
const ONE_WARNING = '1 warning. You can continue, but fix it before you rely on flow data.'

// What Continue says beside it while it is off, once the name is fine (a name that will not do has its
// own words, from setupNameProblem). The first is not the panel's "Waiting for the agent to
// connect…": that would repeat it, and this is there before the panel is.
const NOT_CONNECTED = "The agent hasn't connected yet."
const CHECKS_RUNNING = 'The checks are still running.'

// What the command's place says until a region is picked (InstallCommand's), and what the page says under
// the region list once it can no longer change. Continue says REGION_FIRST beside it meanwhile, not the
// first words again. REGISTRY_NEEDED is what it says instead while the company's registry has no address,
// and Continue says REGISTRY_ADDRESS_FIRST beside it then.
export { REGION_NEEDED, REGISTRY_NEEDED }
export const REGION_LOCKED =
  "The region can't change once a machine has connected, since machines send their data there."

const PANEL: CSSProperties = {
  margin: '0 0 20px', padding: '12px 16px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const SUBHEADING: CSSProperties = { margin: '0 0 8px', fontSize: 15 }

const NOTE: CSSProperties = { margin: '12px 0 0', color: 'var(--muted)', fontSize: 13 }
// The link inside a note takes the app's link colour, and not the browser's, which the dark theme does not suit.
const NOTE_LINK: CSSProperties = { color: 'var(--blue)' }

// The name of a live setup, as text in the place of the field: the label in the field's look, the name
// under it, and the line that says where to change it.
const NAME_LABEL: CSSProperties = { display: 'block', fontSize: 13, color: 'var(--muted)', marginBottom: 4 }
const NAME_TEXT: CSSProperties = { margin: 0 }

// The Selects take { value, label } pairs, and for these lists the two are the same text.
const toOptions = (values: readonly string[]) => values.map((value) => ({ value, label: value }))

// The machine that has connected, on one line, with a green dot.
function MachineCard({ machine }: { machine: Machine }) {
  return (
    <div style={{ ...PANEL, margin: '20px 0 0', display: 'flex', alignItems: 'center', gap: 10 }}>
      <span
        aria-hidden="true"
        style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--green)' }}
      />
      <span>{machineSummary(machine)}</span>
    </div>
  )
}

// Step 1: the simple or advanced choice, the setup's name, what the machine needs, where the data goes,
// and the one command that installs the agent. The choice comes first (SetupModeChoice), since it decides
// what the rest of the step offers: a simple setup has no choice of image registry. The command is tied
// to the data region, so until one is picked there is no command and no Copy, the footer says to choose
// one, and no machine joins. The region can be changed until a machine has connected, then it is locked,
// with the reason under it. The proxy, if the machines need one to reach New Relic, is typed after the
// region and goes into the command as it is typed; it stays open to change, since only the command, the
// firewall rules and the outbound check use it. An advanced setup also chooses where the machines get the
// agent's images, after the proxy (RegistrySection); with the company's registry the command waits for
// its address and the checks gain one for the images. The agent is waited for from the press of Copy, and
// the connection panel is there from then, or from the moment a machine has connected if that comes first
// (the Demo can connect one at once). Once the agent connects, the preflight checks run under its machine
// card, and Continue unlocks when they have all run. Until then it says what it is waiting for: a region
// first, then the company registry's address if it has none, then a name that will not do, then the
// connection and then the checks. The mode, the name, the account and the region are saved as they are
// chosen. Once the setup is live the name is text and no field, with a link to the setup summary, where
// it is changed: a name saved at each key would make a version of the history for each letter. The proxy
// and the registry's address stay fields once live, and for the same reason they save when the field is
// left or Enter is pressed and not at each key (InstallField). Under the command's two lines, above the
// connection panel, the step lists the machines that ran the command before it carried the secret
// manager's access settings, each group with its own command to copy (RerunCommands), while there are
// any; with none it takes no room. The step's notes are pinned in page order:
// the choice, the firewall rules, the region, the proxy, the registry choice (two notes, advanced only),
// the command's box, the Copy button and the connection panel. The command's box keeps its note, which is
// about where every machine's config comes from, before a region is picked too. The panel is one box, from
// the waiting line through the machine card to the checks, so its note stays on it as the waiting line
// gives way to the card. Before there is a panel the box is not rendered, and its note is not on the page,
// and the Copy note waits for the button.
export function StepInstall({ onBack, onContinue }: StepProps) {
  const state = useNetworkAgent()
  const agentAccount = useNetworkAgentAccount()
  // What the customer has typed in the name field, and the setup it was typed for, so that a different
  // setup shows its own name. Until something is typed the field shows the saved name.
  const [typed, setTyped] = useState<{ id: string; text: string } | null>(null)
  const name = typed !== null && typed.id === state.id ? typed.text : state.name
  // Once the setup is live its name is no field here, and so has no problem to wait for.
  const live = state.golive.started
  const nameProblem = live ? null : setupNameProblem(agentAccount, state.id, name)
  // The name is saved as typed, spaces and all, once the setup may have it. A name with a problem is
  // left in the field with the problem under it and is not saved: a save of it would load back as
  // another name, so the setup keeps the last good one until the field is put right.
  const changeName = (text: string) => {
    setTyped({ id: state.id, text })
    if (setupNameProblem(agentAccount, state.id, text) === null) updateState((s) => renameSetup(s, text))
  }
  const connected = isAgentConnected(state)
  // Until a region is picked there is no command to copy and nothing is waited for, so a Copy that is
  // remembered from before shows no panel yet.
  const regionPicked = state.install.region !== null
  const showPanel = (state.install.copied && regionPicked) || connected
  // The agent is waited for from the press of Copy until it connects.
  const waiting = showPanel && !connected
  // The checks are done when the agent has connected and every check has finished. A warning does not
  // hold Continue back.
  const checksDone = connected && preflightDone(state)
  const reason = !regionPicked
    ? REGION_FIRST
    : registryAddressMissing(state)
      ? REGISTRY_ADDRESS_FIRST
      : nameProblem ?? (checksDone ? null : connected ? CHECKS_RUNNING : NOT_CONNECTED)
  const hasWarning = Object.values(state.install.preflight).includes('warn')

  return (
    <section style={{ maxWidth: 640 }}>
      <h2 style={{ margin: '0 0 16px' }}>Install the agent</h2>
      {/* The simple or advanced choice is the first thing in the step, above the name. */}
      <SetupModeChoice />
      {live ? (
        <div style={{ marginBottom: 12 }}>
          <span style={NAME_LABEL}>Setup name</span>
          <p style={NAME_TEXT}>{state.name}</p>
          <p style={{ ...NOTE, margin: '4px 0 0' }}>
            Change the name in the <Link to={SETUP_SUMMARY_PATH} style={NOTE_LINK}>setup summary</Link>.
          </p>
        </div>
      ) : (
        <TextField
          label="Setup name"
          value={name}
          onChange={changeName}
          error={nameProblem ?? undefined}
        />
      )}
      <div style={PANEL}>
        <h3 style={SUBHEADING}>Before you start</h3>
        <ul style={{ margin: 0, paddingLeft: 20, color: 'var(--muted)' }}>
          <li style={{ padding: '2px 0' }}>{DOCKER_NEEDED}</li>
        </ul>
        <FirewallRules />
      </div>
      <Select
        label="Account"
        value={state.install.account}
        onChange={(account) => updateState((s) => setInstallAccount(s, account))}
        options={toOptions(ACCOUNTS)}
      />
      <Noted note={SETUP_NOTES.installRegion}>
        <Select
          label="Data region"
          value={state.install.region ?? ''}
          onChange={(region) => {
            // The placeholder is not a region: only one of the four is saved.
            const picked = DATA_REGIONS.find((r) => r === region)
            if (picked) updateState((s) => setInstallRegion(s, picked))
          }}
          options={[{ value: '', label: 'Choose a region' }, ...toOptions(DATA_REGIONS)]}
          disabled={regionLocked(state)}
        />
        {regionLocked(state) && <p style={{ ...NOTE, margin: '-4px 0 12px' }}>{REGION_LOCKED}</p>}
      </Noted>
      <Noted note={SETUP_NOTES.installProxy}>
        <InstallField
          label="Send data through a proxy (optional)"
          value={state.install.proxy}
          onSave={(text) => updateState((s) => setInstallProxy(s, text))}
          placeholder={PROXY_EXAMPLE}
          saveOnLeave={state.golive.started}
        />
      </Noted>
      {/* An advanced setup's choice of where the machines get the images; a simple one has none. */}
      <RegistrySection />
      <h3 style={{ ...SUBHEADING, margin: '20px 0 8px' }}>Run this command on the machine</h3>
      <InstallCommand
        onCopy={() => updateState(markCopied)}
        note={SETUP_NOTES.installCopy}
        commandNote={SETUP_NOTES.installControlPlane}
      />
      <p style={NOTE}>
        {`Registration token expires in ${TOKEN_EXPIRY}. Use the same command for every machine you add.`}
      </p>
      <p style={{ ...NOTE, margin: '4px 0 0' }}>
        That's the only command. Everything after it happens here, with no config files.
      </p>
      {/* The machines that ran the command before it carried the secret manager's access settings. */}
      {rerunMachines(state).length > 0 && (
        <div style={{ margin: '16px 0 0' }}>
          <Noted note={SETUP_NOTES.installRerun}><RerunCommands /></Noted>
        </div>
      )}
      {/* The connection panel is on the page from the start, and its note comes with the press of Copy. The
          waiting line is a status region, and a screen reader announces a region's change only if the region
          was there before the words came: it is empty until Copy, and again once the agent has connected. */}
      <Noted note={SETUP_NOTES.installConnect} withNote={showPanel}>
        <p role="status" style={waiting ? { ...NOTE, margin: '20px 0 0' } : WAITING_EMPTY}>
          {waiting ? WAITING : null}
        </p>
        {connected && <MachineCard machine={state.machines[0]} />}
        <PreflightList />
        {checksDone && (
          <p style={{ margin: '12px 0 0', color: hasWarning ? 'var(--amber)' : 'var(--green)' }}>
            {hasWarning ? ONE_WARNING : ALL_PASSED}
          </p>
        )}
      </Noted>
      <StepFooter onBack={onBack} onContinue={onContinue} reason={reason} />
    </section>
  )
}
