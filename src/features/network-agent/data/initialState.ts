import { defaultSetupName, setupId } from '../logic/setupNames'
import type { DraftProgress, NetworkAgentAccount, NetworkAgentState } from '../types'
import { ACCOUNTS } from './sampleData'

// A model whose pipeline has not started. A fresh object each time, so no state shares one.
const waiting = (): DraftProgress => ({ stage: 'waiting', ticksInStage: 0, merged: false })

// One setup before the customer has done anything: what the store starts from, and what a saved
// field that is not valid falls back to (normalize.ts). It has a file of its own so the logic that
// adds a setup can build a fresh one without importing the store. networkAgentStore.ts exports it
// too, so the code and the tests that take it from the store keep working.
export function initialState(): NetworkAgentState {
  return {
    // The first setup, which is the one a customer starts with.
    id: setupId(1),
    name: defaultSetupName(1),
    status: 'empty',
    // A new setup is simple. Only a save from before there were modes loads as advanced (normalize.ts).
    mode: 'simple',
    currentStep: 'install',
    machines: [],
    install: {
      waitTicks: 0,
      preflight: {
        docker: 'pending',
        permissions: 'pending',
        outbound: 'pending',
        ports: 'pending',
        resources: 'pending',
        clock: 'pending',
        registry: 'pending',
      },
      clockRechecked: false,
      // The command has not been copied, so the agent is not being waited for yet. Step 1 offers the
      // first account, and no region: the customer picks one.
      copied: false,
      account: ACCOUNTS[0],
      region: null,
      // No proxy, and the images come from New Relic's registry.
      proxy: '',
      registry: { source: 'new-relic', address: '' },
    },
    monitor: {
      targetsText: '',
      neverScanText: '',
      credentials: [],
      nextCredentialSeq: 1,
      flow: false,
      syslog: false,
      flowRate: '',
      syslogRate: '',
      // No cluster yet, and the first one will be number 1.
      clusters: [],
      nextClusterSeq: 1,
      // The devices have not been said to send traps. Credentials are kept in AWS's secret manager,
      // with no vault name or project ID, until another is picked.
      traps: false,
      secretManager: { kind: 'aws', vaultName: '', projectId: '' },
    },
    discovery: { status: 'idle', ticks: 0, snapshot: null, extraScan: null },
    // No rule takes any device out. The first rule is `rule-1`. The customer has excluded no device
    // and made no exception to a rule, and no flow interface is dropped yet.
    review: {
      rules: [], nextRuleSeq: 1, excluded: [], included: [], droppedInterfaces: [], pingOnly: [],
    },
    // Every model with no profile waits for discovery to find it: the first three for the first
    // discovery, and the Linkwave for a scheduled one. Listing the models here, as a record keyed by
    // the type, means a model added to DraftModelId must be added here too.
    drafts: {
      'ruckus-icx-8200-48pf': waiting(),
      'northlink-lte-200': waiting(),
      'voltrix-pdu-24': waiting(),
      'linkwave-ax3000': waiting(),
    },
    // Every profile is as it ships until the customer saves a change to it in the profile editor.
    profiles: { customized: {} },
    // Ping and SNMP are both on, every 60 seconds, which keeps the sizing base of "about 1,000 devices
    // at 60-second polling". No profile does otherwise until the customer sets an override for it. A
    // device is offline after 3 missed pings in a row.
    polling: {
      defaults: { ping: { on: true, seconds: 60 }, snmp: { on: true, seconds: 60 } },
      overrides: {},
      offlineAfter: 3,
    },
    // Monitoring has not been started, so no collector has either, and there is no baseline.
    golive: { started: false, baseline: null },
    // No upgrade has been offered, so nobody is waiting for one, being upgraded or done. Both of its
    // images are found, none is awaited, and no machine has failed to pull one.
    upgrade: {
      offered: false, queue: [], current: null, ticks: 0, done: [], imagesFound: 1, imageTicks: 0,
      pullFailed: null,
    },
    // Discovery runs every 24 hours on its own once monitoring has started. The last one was the
    // discovery of setup, at 02:14 in the sample, so the next is tomorrow at 02:14. Its one event has
    // not happened yet, so it has found no devices and there is nothing to decide, and no run the
    // customer started is in progress.
    scheduled: {
      found: false,
      decisions: {},
      lastRun: { kind: 'setup', time: '02:14', found: 0 },
      running: null,
    },
    // No machine has failed, so none is being replaced, none has been replaced, no setup has been
    // restored and no work has been taken over. New Relic Support cannot read the saved setup until
    // the customer turns sharing on.
    recovery: {
      failed: [], replacing: null, shareWithSupport: false, restored: null, replaced: [], takeovers: [],
    },
    // No change has been saved yet, so the setup history has no versions.
    history: { versions: [] },
    // No machine holds a role yet, none is joining, the Demo's flow volume is not raised, no cluster
    // has been grown, put in another network or removed, and with monitoring not started no container
    // has either. No machine has run a command made with other settings, so none has to run it again,
    // and none is cut off from its secret.
    fleet: {
      roles: { snmp: [], ping: [], flow: [], syslog: [], failover: [] },
      joining: 0,
      flowRaised: false,
      containers: {},
      grownClusters: [],
      otherNetwork: [],
      commandRerun: {},
      secretUnreadable: [],
      removedClusters: {},
      heldKinds: {},
    },
    // The Demo has not made anything happen to a device: none is offline, none has stopped answering
    // SNMP or ping, no credential was changed, none refuses the failover, and no trap has come in.
    devices: {
      offline: [],
      snmpStopped: [],
      pingBlocked: [],
      credentialChanged: {},
      refuseFailover: [],
      traps: { today: 0, unknownSenders: [] },
    },
  }
}

// The account before the customer has done anything: the one fresh setup, which is the one picked,
// and no profile of theirs yet. setup-1 is taken, so the next setup added is the second.
export function initialAccount(): NetworkAgentAccount {
  const setup = initialState()
  return { setups: [setup], pickedId: setup.id, nextSetupSeq: 2, localProfiles: {} }
}
