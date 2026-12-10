# Revision 2 additions, phase 16: SNMPv3 credentials in a secret manager — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In an advanced setup each SNMPv3 credential is kept in New Relic or read from the
customer's AWS Secrets Manager, Azure Key Vault or GCP Secret Manager (one per setup), and New Relic
keeps only where the secret is. Every install command then carries the cloud's access settings as
placeholders, step 1's firewall rules add the secret manager, machines installed earlier are listed
to run their command again, and the Overview raises an alert when a machine can't read the secret.

**Architecture:** State in `types.ts` (`MonitorState.secretManager`, two lists in `FleetState`) and a
third `SnmpCredential` variant; pure logic in new `logic/secretManagers.ts` (the setup's secret
manager) and `logic/secretAccess.ts` (machines to run the command again, a machine that can't read
the secret, its alert), with the store applying `settleSecretAccess` beside `recordVersions`;
screens in `setup/` and `overview/`; notes in `notes/`. The phase adds its own state.

**Tech Stack:** React 18, TypeScript, Vitest with Testing Library.

**Spec:** revision 2 (`docs/superpowers/specs/2026-11-04-network-agent-revision-design.md`): the
"Updated 2026-12-09" note, §3 (credentials), §6 step 2 ("Where an SNMPv3 credential is kept"), §4's
row "Step 2 | Kept in your secret manager", §7 (Several setups, credentials), §10 (the fill, "A
machine can't read a secret"), §11 (the calls of 2026-12-09). The additions spec
(`…/2026-11-10-network-agent-r2-gaps-design.md`) §7 (the firewall rule) and §10 (advanced only). New
Relic's docs, `network-performance-monitoring/advanced/advanced-config.mdx`, "Cloud provider secrets".
**Index:** `2026-11-13-network-agent-r2-gaps-00-index.md`. Paths are under `src/features/network-agent/`.
**Branch and lane:** `network-agent-deployment` in this checkout, after phase 10 and before 11;
Tasks 5 and 6 run at once in side worktrees. **Progress:** `2026-11-13-network-agent-r2-gaps.progress.md`
and this checkout's ledger (`.superpowers/sdd/`). **Scratch folder:** `~/.superpowers/scratch/onboarding/network-agent-r2-gaps/`.
**Commands:** a task's tests `npx vitest run --minWorkers=1 --maxWorkers=2 <files> 2>&1 | tail -n 40`;
the full suite the same without files; the build `npm run build 2>&1 | tail -n 40`. Every commit is
`git commit -m "<message>" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`.

## Drift check (the controller's pre-flight, before Task 1)

Written on 2026-12-09 from the code then (revision 2 before 08a's and 09's merges, no additions
built) and the Produces lines of the plans that run first. Check each name against the merged code
and rule on drift in the ledger; a renamed file or function is followed, not recreated.
- 01: `NetworkAgentState.mode`; `Cluster.credentials`, `.ownCredentials`; `Machine.clusters`;
  `allowedCredentials`, `acceptsCredential`, `answeredTo`, `answeredToLabel` (`logic/deviceCredentials.ts`);
  `normalizeCredential` loading clusters' own lists too.
- 02: `InstallCommandOptions`, `installCommand(token, options?)`; `commandOptions(s, clusters?)`,
  which every caller of `installCommand(` passes; `firewallRules` and how it words a 443 rule
  through the proxy; the notes `installMode`, `installFirewall`. 03: `CredentialList`,
  `CredentialEdits`, the editor of the setup's and each cluster's list. 06: `golive/ClusterCommands.tsx`
  using `commandOptions(s, [id])`.
- 07: `credentialAlerts`, `CredentialAlerts` in the Overview's alerts stack (`overview/FleetOverview.tsx`),
  `problems`; the helper `deviceStatus` uses for the machine polling a device (07 T1's tests call its
  inverse `devicesPolledBy`); `live()`. 08: `monitorLines` (`logic/setupSummary.ts`), `recordVersions`.
  09: T3's credential alerts after an edit. 10: `advancedInUse`, `simpleRefusal`, `setSetupMode`, `simpleSetup.test.tsx`.
- Revision 2: `changeSetup` (`data/networkAgentStore.ts`); `snapshotOfStep2`, `credentialParts`,
  `applyLiveMonitor` (`logic/discovery.ts`); `fillSampleMonitor`, `startDiscoveryProblem`;
  `recovery.replaced`; `oncePerState`, `listOf`, `countOf`, `formatCount`, `joinToken`, `monitoredLoads`,
  `AlertRow`, `CopyButton`, `Noted`.

## Values

Exact copy in quotes is used verbatim; the spec's own quotes are marked (spec).

| What | Value |
|---|---|
| The choice, each SNMPv3 row, advanced only | radio group "Where SNMPv3 user <n> is kept": "Kept in New Relic" (preselected) · "In your secret manager" |
| Secret managers (`SECRET_MANAGERS`, in order) | `aws` "AWS Secrets Manager" · `azure` "Azure Key Vault" · `gcp` "GCP Secret Manager"; a new setup's is `aws` |
| Fields of a secret row | "Secret manager" (select) · "Key vault name" (Azure, placeholder `acme-netops`) · "Project ID" (GCP, placeholder `acme-net-prod`) · "Secret name" (placeholder `snmp/acme-retail-v3`) |
| Problems | "Enter the secret's name." (the row) · "Enter the key vault's name." · "Enter the project ID." (field hints, and Start discovery's reason) |
| The line under the choice (spec) | "Every machine's install command now includes this cloud's access settings, to fill in on the machine." |
| With 2+ credentials kept there | "A setup uses one secret manager, so this applies to every credential kept in one." |
| Where it is (row header, spec) | `AWS Secrets Manager · snmp/acme-retail-v3`: the manager's label · the secret's name, trimmed |
| The list's note while one is kept there | "Community strings and credentials kept in New Relic are stored encrypted in your account. For one in your secret manager, New Relic keeps only where it is, and the machines read it from there." |
| Answered to (step 4, alerts) | `SNMPv3 secret snmp/acme-retail-v3`; a cluster's own: `Data center · SNMPv3 secret …` |
| The sample secret (`SAMPLE_SECRET`) | AWS Secrets Manager, `snmp/acme-retail-v3`, holding the SNMPv3 user `nr-poller` |
| AWS lines | `  -e AWS_ACCESS_KEY_ID=$YOUR_AWS_ACCESS_KEY_ID \` · `  -e AWS_SECRET_ACCESS_KEY=$YOUR_AWS_SECRET_ACCESS_KEY \` · `  -e AWS_REGION=$YOUR_AWS_REGION \` |
| Azure lines | `  -e KT_AZURE_KEY_VAULT_NAME=acme-netops \` (`$YOUR_KEY_VAULT_NAME` while blank) · `  -e AZURE_CLIENT_ID=$YOUR_CLIENT_ID \` · `  -e AZURE_CLIENT_SECRET=$YOUR_CLIENT_SECRET \` · `  -e AZURE_TENANT_ID=$YOUR_TENANT_ID \` · `  -e AZURE_SUBSCRIPTION_ID=$YOUR_SUBSCRIPTION_ID \` |
| GCP lines | `  -v $YOUR_LOCAL_SERVICE_ACCOUNT_KEY_FILE_PATH:/gcp_snmp_sa_key.json \` · `  -e GOOGLE_APPLICATION_CREDENTIALS=/gcp_snmp_sa_key.json \` · `  -e GOOGLE_CLOUD_PROJECT=acme-net-prod \` (`$YOUR_PROJECT_ID` while blank) |
| Their place in the command | after the `HTTPS_PROXY` and `NR_CLUSTERS` lines, before the `NR_JOIN_TOKEN` line |
| Firewall rule, after the registry's | `Outbound TCP 443 to secretsmanager.<your AWS region>.amazonaws.com (AWS Secrets Manager)` · `Outbound TCP 443 to acme-netops.vault.azure.net and login.microsoftonline.com (Azure Key Vault)` (`<your key vault>.vault.azure.net` while blank) · `Outbound TCP 443 to secretmanager.googleapis.com and oauth2.googleapis.com (GCP Secret Manager)`; through the proxy as 02's other 443 rules |
| Re-run line, one machine | "Run the install command again on nyc-netagent-01. It was installed before the command had your secret manager's access settings." |
| Re-run line, several | "Run the install command again on 3 machines installed before it had your secret manager's access settings: nyc-netagent-01, nyc-netagent-02, nyc-netagent-03." |
| A cluster's group | "the install command for Data center" in place of "the install command"; its Copy reads "Copy the command" |
| Demo controls (after 07's credential control) | "Run the command again on the listed machines" · "A machine can't read a secret" (spec) |
| The alert, sample | "nyc-netagent-01 can't read snmp/acme-retail-v3 from AWS Secrets Manager." · "710 of its devices answer to none of their other credentials: SNMP polling has stopped for them, and ping still shows whether they're online." · "Check that the machine can reach AWS Secrets Manager and may read the secret, and that the secret still exists." (710 is revision 2's `-01` share; the tests compute it) |
| The alert, devices that switch | "<n> of its devices now answer to <Answered to label>, which polling uses." ("1 of its devices now answers to …"), one line per credential in list order, before the none line |
| Several machines | `listOf` names ("nyc-netagent-01 and nyc-netagent-02 can't read …") and "of their devices" |
| Summary, What to monitor, after the credentials line | `Secret manager: AWS Secrets Manager · snmp/acme-retail-v3` (Azure `Azure Key Vault acme-netops · …`, GCP `GCP Secret Manager, project acme-net-prod · …`; several secrets joined with ", ") |
| Switch-back part (10's rule) | shown as `the secret manager`, after `the company registry`: "Remove the company registry and the secret manager first."; it counts while any credential is kept in a secret manager (the index's "a credential kept in a secret manager" names that condition; the words shown are these, as 10's amended Task 1 has them) |
| Notes | `monitorSecretManager` "Kept in your secret manager" (step 2) · `installRerun` "Machines to run the command again" (step 1) · `liveSecretAccess` "A machine can't read a secret" (Overview) |

## Decisions (mine)

1. **The sample's secret content.** In the mock every secret holds the SNMPv3 user `nr-poller`, the
   sample secret's, whatever its name or cloud, so a device accepts a secret when it accepts
   `nr-poller`. New Relic keeps no user name, so the mock needs fixed content; one rule never breaks
   the demo for a typed name or a cluster's credential moved there.
2. **A third `SnmpCredential` variant**, `{ id; version: 'v3'; secretName }`: the save holds nothing
   New Relic doesn't keep, and the compiler finds every reader. Moving a credential in drops what
   was typed; moving it back starts empty.
3. **One secret manager per setup** (`MonitorState.secretManager`), AWS until changed: each machine
   carries one cloud's settings, and a wrong pick costs nothing and shows in the command at once.
   Every secret row shows the manager's fields, bound to that one value.
4. **In force as step 2 stands.** The commands, the firewall rule, the re-run list and the summary
   line follow step 2 as it is, before and after the first discovery, as devices' answers already
   do (`answeredTo` reads `s.monitor`): a customer preparing machines needs the command once they
   choose. The history records it on step 2's Save, since the fingerprint now covers where each
   credential is kept and, while one is, the manager ("Changed the SNMP credentials").
5. **Placeholders in New Relic's docs' form** (`$YOUR_AWS_ACCESS_KEY_ID`), so the command matches the
   page customers compare it with; the vault name and project ID are filled in from step 2. GCP's
   key path is the absolute `/gcp_snmp_sa_key.json`: the docs' `'./gcp_snmp_sa_key.json'` finds the
   file mounted there only from `/`.
6. **Firewall addresses** from the clients the agent uses (`pkg/kt/aws.go`, `azure.go`, `gcp.go` in
   `newrelic-network-agent`, and their SDKs): AWS `secretsmanager.<region>.amazonaws.com`; Azure the
   vault `<vault>.vault.azure.net` (also in New Relic's docs) and `login.microsoftonline.com`, where
   `azidentity` signs in; GCP `secretmanager.googleapis.com` and `oauth2.googleapis.com`, where a
   service account key gets its token. A machine that can't sign in can't read the secret.
7. **Machines to run the command again.** When the commands' settings change (none to a cloud, or
   another cloud, vault or project), every machine joined before is listed; back to none clears the
   list; a machine joining later, or a replacement, ran the new command. The store applies it after
   every change (`settleSecretAccess`), since many reducers change the settings. A listed machine
   still reads the secret in the mock, so discovery and the demo go on (the note states the need),
   and the new Demo control "Run the command again on the listed machines" clears the list.
8. **A machine that can't read the secret.** The Demo cuts off the first SNMP polling machine, in
   `fleet.roles.snmp`'s order (setup's and clusters' machines alike), polling a device that answers to a secret (`nyc-netagent-01`, whose data center
   devices answer `nr-poller`); it then reads no secret of the setup's manager, and its devices go
   on down their lists. One alert per secret, and one agent-or-machine problem; 07's and 09's
   per-device alerts and problems leave those devices out, so one cause raises one alert. Reset
   clears it, as it does Raise flow volume; a replacement reads the secret again.
9. **Answered to** reads `SNMPv3 secret <name>`: New Relic knows the secret, not the user.
10. **The fill** marks `cred-2` in any advanced setup, the Lab's included, since both fill the
    sample's credentials (§10: "In an advanced setup it also marks…").
11. **The re-run list groups machines by their clusters**, each group with its command's Copy, since
    a cluster's machine runs its cluster's command; step 1 and the Overview show the same list.

## Review Focus

1. A credential in a secret manager: the saved monitor holds no `nr-poller`, `Acme-auth-2026` or
   `Acme-priv-2026`; step 2 shows "AWS Secrets Manager · snmp/acme-retail-v3"; every device that
   answered `nr-poller` still answers (Tasks 2, 4).
2. Every install command carries the cloud's settings, clusters' and the Overview's included,
   through `commandOptions`; a simple setup's never (Task 5).
3. Machines joined before the change are listed, later ones aren't, back to none clears the list,
   and a replacement leaves it (Task 7).
4. A cut-off machine's devices go on down their lists, and one alert names the secret, the manager
   and the machine, with no per-device alert repeating it (Tasks 9–10).
5. A simple setup never shows the choice, and switching back is refused while one is in use (Tasks 6, 12).

## Tasks

Order: 1 → 2 → 3 → 4 → 5 and 6 at once (side worktrees, merged back in that order) → 7 → 8 → 9 →
10 → 11 → 12 → 13. Each task's requirements include the index's Global Constraints, Cross-phase
decisions and Rules for every task.

### Task 1: The setup's secret manager and two machine lists, in the state

**Files:** Create `logic/secretManagers.ts`. Modify `types.ts`, `data/initialState.ts`,
`data/normalizeMonitor.ts`, `data/normalizeFleet.ts` and each whole `MonitorState` or `FleetState`
literal. Test `data/normalizeMonitor.test.ts`, `data/normalizeFleet.test.ts`.

**Interfaces:** Produces (`types.ts`) `type SecretManagerKind = 'aws' | 'azure' | 'gcp'`,
`interface SecretManagerSettings { kind: SecretManagerKind; vaultName: string; projectId: string }`,
`MonitorState.secretManager` (default `{ kind: 'aws', vaultName: '', projectId: '' }`), and
`FleetState.commandRerun: string[]` and `.secretUnreadable: string[]` (machines to run the command
again, machines the Demo cut off; default `[]`; a name that isn't a saved machine is ignored by the
logic, as in `UpgradeState`); (`logic/secretManagers.ts`) `SECRET_MANAGERS` (from a members record,
as `AUTH_PROTOCOLS` is), `SECRET_MANAGER_LABELS`, `isSecretManagerKind(v)`.

- [ ] **Step 1: Write the failing tests:** the defaults, also for a save without them; a saved
  `{ kind: 'azure', vaultName: 'acme-netops', projectId: 7 }` loads with `projectId: ''`, and
  `kind: 'vault'` as `'aws'`; `commandRerun: ['a', 'a', 3, 'b']` loads as `['a', 'b']` (`namesOr`).
- [ ] **Steps 2–4:** run them — FAIL; implement, commenting each field in `types.ts`'s style
  (`fillSampleMonitor` keeps `s.monitor.secretManager` until Task 4); run them, the full suite and
  the build — PASS.
- [ ] **Step 5: Commit** — `feat(network-agent): the setup's secret manager and two machine lists in the state`

### Task 2: An SNMPv3 credential kept in a secret manager

**Files:** Modify `logic/credentials.ts`, `data/normalizeMonitor.ts` (`normalizeCredential`),
`logic/discovery.ts` (`credentialParts`, `snapshotOfStep2`), `logic/deviceCredentials.ts`,
`data/sampleData.ts` (`SAMPLE_SECRET`), and `setup/CredentialsSection.tsx` as far as the build
needs. Test `logic/credentials.test.ts`, `data/normalizeMonitor.test.ts`,
`logic/deviceCredentials.test.ts`, `logic/discovery.test.ts`.

**Interfaces:** Consumes Task 1. Produces the `SnmpCredential` variant `{ id: string; version: 'v3'; secretName: string }`;
`SecretCredential`; `inSecretManager(c): c is SecretCredential`; `type CredentialKeeping =
'new-relic' | 'secret-manager'`; `keptIn(c)`; `keepCredential(c, where)` (a v2c credential, or one
already kept there, comes back as it is; in: `{ id, version: 'v3', secretName: '' }`; back:
`newCredential(id, 'v3')`); `credentialProblem`'s "Enter the secret's name." (trimmed);
`SAMPLE_SECRET = { kind: 'aws', name: 'snmp/acme-retail-v3', user: 'nr-poller' } as const`;
`acceptsCredential` takes a secret as the v3 user `SAMPLE_SECRET.user` (Decision 1);
`answeredToLabel` gives `SNMPv3 secret <name>` after any cluster prefix.

- [ ] **Step 1: Write the failing tests:**

```ts
test('a credential kept in a secret manager keeps only its secret\'s name', () => {
  const kept = keepCredential(SAMPLE_CREDENTIALS[1], 'secret-manager')
  expect(kept).toEqual({ id: 'cred-2', version: 'v3', secretName: '' })
  expect(credentialProblem(kept)).toBe("Enter the secret's name.")
  expect(keepCredential(kept, 'new-relic')).toEqual(newCredential('cred-2', 'v3'))
  expect(keepCredential(SAMPLE_CREDENTIALS[0], 'secret-manager')).toBe(SAMPLE_CREDENTIALS[0])
})
```

  and: with `[SAMPLE_CREDENTIALS[0], { id: 'cred-2', version: 'v3', secretName: 'snmp/acme-retail-v3' }]`,
  `NY-NYC-HQ01-RTR1` answers `{ credentialId: 'cred-2', position: 2, cluster: null }`, labelled
  `SNMPv3 secret snmp/acme-retail-v3`; a saved secret with `user` and `authPassphrase` loads as the
  secret alone; step 2's fingerprint changes when `cred-2` moves in, when its secret is renamed and
  when the manager changes while it's there, and not when the manager changes with nothing there.
- [ ] **Steps 2–4:** run them — FAIL; implement: a secret's `credentialParts` are
  `['v3', id, 'secret', secretName]`, and the manager's fields join the fingerprinted JSON only
  while a complete credential is kept there, so older saves keep their fingerprint;
  `CredentialsSection`'s v3 alias narrows on `user`, and a secret row draws no fields until Task 6;
  any other reader the build lists gets the same treatment and is named in the report. Run them,
  the full suite and the build — PASS.
- [ ] **Step 5: Commit** — `feat(network-agent): an SNMPv3 credential kept in a secret manager`

### Task 3: The setup's secret manager in the logic

**Files:** Modify `logic/secretManagers.ts`, `logic/monitor.ts` (`startDiscoveryProblem`). Test
`logic/secretManagers.test.ts` (create), `logic/monitor.test.ts`.

**Interfaces:** Consumes Tasks 1–2; `MonitorState.clusters` (01). Produces `secretCredentials(s)`
(the setup's list's, then each cluster's own where `credentials === 'own'`, in cluster order);
`commandSecrets(s): SecretManagerSettings | null` (`s.monitor.secretManager` while
`secretCredentials(s)` isn't empty, in either mode); `setSecretManagerKind`, `setSecretVaultName`,
`setSecretProjectId` (as typed, trimmed where used; the same state when nothing changes);
`secretManagerProblem(s)` (null while nothing is kept there, else the vault's or project's problem
of the Values); `secretWhere(c, m)` and `managerWords(m)` (Values; the label alone while the vault
or project is blank). `startDiscoveryProblem` returns `secretManagerProblem(s)` after the credential
check, before the volumes.

- [ ] **Step 1: Write the failing tests:** `commandSecrets` is null for `initialState()` and for a
  secret only in the own list of a cluster that uses the setup's, AWS's settings once `cred-2` is
  kept there, and a cluster's own secret counts; with Azure and no vault, Start discovery says
  "Enter the key vault's name." though the community is complete; `secretWhere` and `managerWords`
  give the Values for each cloud.
- [ ] **Steps 2–4:** run them — FAIL; implement; run them, the full suite and the build — PASS.
- [ ] **Step 5: Commit** — `feat(network-agent): the setup's one secret manager and what the commands carry`

### Task 4: The fill, and a live fixture with the secret

**Files:** Modify `logic/monitor.ts` (`fillSampleMonitor`), `logic/testStates.ts`. Test `logic/monitor.test.ts`.

**Interfaces:** Consumes Tasks 1–3; `live()` (07). Produces: in an advanced setup the fill (Production's
sample and the Lab's) keeps `cred-2` as `{ id: 'cred-2', version: 'v3', secretName: 'snmp/acme-retail-v3' }`
with `secretManager` `{ kind: 'aws', vaultName: '', projectId: '' }`; a simple setup's fill is as
before. `secretLive()`: `live()`'s state with `mode: 'advanced'` set before the fill (an option of
`live()` if that's how it's built), no machine on either list.

- [ ] **Step 1: Write the failing tests:** the advanced fill's credentials and manager;
  `JSON.stringify(filled.monitor)` matches none of `nr-poller`, `Acme-auth-2026`, `Acme-priv-2026`;
  the simple fill is unchanged; each monitored device of `secretLive()` answers to the credential id
  it answers to in `live()`.
- [ ] **Steps 2–4:** run them — FAIL; implement. Earlier phases' tests that fill an advanced setup
  and expect `cred-2`'s user or passphrases, "SNMPv3 user nr-poller" or a whole command now meet the
  secret: update each and list them in the report. Run them, the full suite and the build — PASS.
- [ ] **Step 5: Commit** — `feat(network-agent): the fill keeps Acme's SNMPv3 user in AWS Secrets Manager when advanced`

### Task 5: The command and the firewall rule carry the secret manager (parallel with Task 6)

**Files:** Modify `data/sampleData.ts` (`InstallCommandOptions`, `installCommand`), `logic/install.ts`
(`commandOptions`), `logic/firewall.ts`. Test `data/sampleData.test.ts`, `logic/install.test.ts`, `logic/firewall.test.ts`.

**Interfaces:** Consumes `commandSecrets` (Task 3), `secretLive()` (Task 4), 02 T2's `firewallRules`.
Produces `InstallCommandOptions.secrets?: SecretManagerSettings`; `installCommand` writes the
cloud's lines (Values) in their place; `commandOptions(s, clusters?)` adds `secrets` while
`commandSecrets(s)` isn't null, so step 1's, step 6's, each cluster's, the Overview's and a
replacement's commands all carry them; `firewallRules` adds the rule of the Values right after the
image registry's, worded through the proxy as 02's other 443 rules are (`FirewallRules` shows it as is).

- [ ] **Step 1: Write the failing tests:**

```ts
test('AWS adds its three settings as placeholders, before the token', () => {
  expect(installCommand('t', { secrets: { kind: 'aws', vaultName: '', projectId: '' } }).split('\n').slice(2)).toEqual([
    '  -e AWS_ACCESS_KEY_ID=$YOUR_AWS_ACCESS_KEY_ID \\',
    '  -e AWS_SECRET_ACCESS_KEY=$YOUR_AWS_SECRET_ACCESS_KEY \\',
    '  -e AWS_REGION=$YOUR_AWS_REGION \\',
    '  -e NR_JOIN_TOKEN=t newrelic/network-agent:latest',
  ])
})
test('every command of a setup that keeps a secret carries them, a cluster\'s too', () => {
  expect(installCommand('t', commandOptions(secretLive(), ['data-center']))).toContain('  -e AWS_REGION=$YOUR_AWS_REGION \\')
  expect(installCommand('t', commandOptions(live()))).not.toContain('AWS_')
})
```

  and: Azure's five lines with `KT_AZURE_KEY_VAULT_NAME=acme-netops` (`$YOUR_KEY_VAULT_NAME` with a
  blank vault); GCP's three with the project; with a proxy and `clusters: ['stores-north']`, the
  cloud's lines after `HTTPS_PROXY` and `NR_CLUSTERS`; for EU with `cred-2` kept in AWS, rule 4 is
  the AWS rule and the UDP 161 rule follows; Azure's and GCP's rules; through the proxy
  `http://proxy.acme.com:3128` it reads `Outbound TCP 443 through the proxy (http://proxy.acme.com:3128) to secretsmanager.<your AWS region>.amazonaws.com (AWS Secrets Manager)`;
  no such rule with nothing kept there.
- [ ] **Steps 2–4:** run them — FAIL; implement; run them, the full suite and the build — PASS.
- [ ] **Step 5: Commit** — `feat(network-agent): the install command and firewall rules carry the secret manager`

### Task 6: Step 2's choice for each SNMPv3 credential (parallel with Task 5)

**Files:** Create `setup/SecretFields.tsx`. Modify `setup/CredentialsSection.tsx` (`CredentialList`'s
rows, the list's note). Test `setup/CredentialsSection.test.tsx`.

**Interfaces:** Consumes Tasks 2–3; `CredentialList`, `CredentialEdits` (03 T3). Produces: in an
advanced setup each SNMPv3 row has, under its header, the radio group of the Values (native radios
in a `role="radiogroup"` named by its words), calling `edits.replace(keepCredential(c, where))`; a
secret row shows `SecretFields({ credential, edits })` in place of the user, protocol and
passphrase fields, and its header adds `secretWhere(…)` once named; the list's note is the Values'
while one of its credentials is kept there. `SecretFields`: the manager select and the vault or
project field (Task 3's setters; the problem as the field's quiet hint while blank, as step 2's
volume fields), "Secret name" (`edits.replace`), the line under the choice, and the one-manager line
with 2+ credentials kept there, in the row's two-column grid. A community row never has the choice.

- [ ] **Step 1: Write the failing tests:**

```ts
test('an SNMPv3 user moved to the secret manager keeps only where it is', async () => {
  updateState((s) => addCredential({ ...s, mode: 'advanced' }, 'v3')); render(<CredentialsSection />)
  const group = screen.getByRole('radiogroup', { name: 'Where SNMPv3 user 1 is kept' })
  expect(within(group).getByRole('radio', { name: 'Kept in New Relic' })).toBeChecked()
  await userEvent.click(within(group).getByRole('radio', { name: 'In your secret manager' }))
  expect(screen.queryByLabelText('Auth passphrase')).not.toBeInTheDocument()
  await userEvent.type(screen.getByLabelText('Secret name'), 'snmp/acme-retail-v3')
  expect(screen.getByText('AWS Secrets Manager · snmp/acme-retail-v3')).toBeInTheDocument()
  expect(screen.getByText("Every machine's install command now includes this cloud's access settings, to fill in on the machine.")).toBeInTheDocument()
  expect(getState().monitor.credentials).toEqual([{ id: 'cred-1', version: 'v3', secretName: 'snmp/acme-retail-v3' }])
})
```

  and: "Azure Key Vault" asks for "Key vault name", "GCP Secret Manager" for "Project ID"; a
  community row has no choice; a simple setup shows no radio named "In your secret manager".
- [ ] **Steps 2–4:** run them — FAIL; implement; run them, the full suite and the build — PASS.
- [ ] **Step 5: Commit** — `feat(network-agent): step 2's choice of where an SNMPv3 credential is kept`

### Task 7: Machines that must run their command again, in the logic

**Files:** Create `logic/secretAccess.ts`. Modify `data/networkAgentStore.ts` (`changeSetup`). Test
`logic/secretAccess.test.ts` (create), `data/networkAgentStore.test.ts`.

**Interfaces:** Consumes `commandSecrets` (Task 3); `Machine.clusters` (01); `recovery.replaced`.
Produces `settleSecretAccess(prev, next)`: when `commandSecrets` differs by value between them,
`fleet.commandRerun` becomes `prev.machines`' names in order, or `[]` when `next` carries none; a
name `next.recovery.replaced` adds leaves both lists; else `next` itself. `changeSetup` saves
`recordVersions(view, settleSecretAccess(view, next))`, commented as to why (many reducers change
the settings). `rerunMachines(s)` (saved machines only, join order); `rerunGroups(s)` (by each
machine's `clusters`, none first, then as groups appear); `rerunLine(machines, clusterNames)`
(Values; a cluster group's "the install command for " + `listOf(clusterNames)`); `rerunCommands(s)`
(the Demo: empties the list; the same state when it's empty).

- [ ] **Step 1: Write the failing tests:** with `-01` joined (`connectAgentNow(startSetup({ ...initialState(), mode: 'advanced' }))`),
  `settleSecretAccess(before, fillSampleMonitor(before))` lists `nyc-netagent-01`, whose line is the
  Values' one-machine line; a machine joining afterwards isn't added; `cred-2` back in New Relic
  empties the list; Azure, or a new vault name, lists every machine again, and a renamed secret
  doesn't; a replacement for a listed machine leaves it; `rerunLine(['a', 'b', 'c'], ['Data center'])`
  is "Run the install command for Data center again on 3 machines installed before it had your
  secret manager's access settings: a, b, c."; through `updateState` the store keeps the list.
- [ ] **Steps 2–4:** run them — FAIL; implement; run them, the full suite and the build — PASS.
- [ ] **Step 5: Commit** — `feat(network-agent): machines installed before a secret manager run their command again`

### Task 8: The list on step 1 and the Overview

**Files:** Create `setup/RerunCommands.tsx`. Modify `setup/StepInstall.tsx`, `overview/FleetOverview.tsx`.
Test `setup/RerunCommands.test.tsx` (create).

**Interfaces:** Consumes Task 7; `AlertRow`, `CopyButton`, `installCommand`, `commandOptions`,
`joinToken`, the clusters' names. Produces `RerunCommands` (no props): nothing while
`rerunMachines(s)` is empty, else one `AlertRow` per group, its message `rerunLine(…)`, its action
a `CopyButton` "Copy the command" copying the group's command (`commandOptions(s, group.clusters)`,
the whole token); step 1 shows it under the command's two lines, above the connection panel, and
the Overview in its alerts stack after the credential alerts.

- [ ] **Step 1: Write the failing tests:** step 1 of an advanced setup with `-01` joined, then filled,
  shows the one-machine line and "Copy the command"; the Overview of `secretLive()` with
  `fleet.commandRerun: ['nyc-netagent-01']` shows it; a cluster machine's Copy holds
  `-e NR_CLUSTERS=`; nothing shows with an empty list.
- [ ] **Steps 2–4:** run them — FAIL; implement; run them, the full suite and the build — PASS.
- [ ] **Step 5: Commit** — `feat(network-agent): step 1 and the Overview list the machines to run the command again`

### Task 9: A machine that can't read the secret: its devices, and the Demo's cut

**Files:** Modify `logic/deviceCredentials.ts` (`answeredTo`), `logic/secretAccess.ts`. Test
`logic/secretAccess.test.ts`, `logic/deviceCredentials.test.ts`.

**Interfaces:** Consumes Tasks 2–4; 07 T1's machine for a device; `fleet.roles.snmp`, `isMachineFailed`.
Produces `pollingMachine(device, s): string | null`, the machine polling the device now, after any
takeover (07 T1's helper if it has one; else built beside it from the same shares, memoized with
`oncePerState`, counting the setup's SNMP slot k as the k-th of the setup's own places through 06's
`placesOf(s, role, clusterId | null)`, since clusters' machines share `fleet.roles.snmp`, and taking a
failover machine standing in for a cluster's machine as the one polling, per 07 T3b; it reads no
credential, so `answeredTo` can use it with no cycle); `answeredTo`
skips a credential kept in a secret manager while `pollingMachine(device, s)` is in
`fleet.secretUnreadable`; `cutSecretAccess(s)`: while live, advanced, with `commandSecrets(s)` and
nobody cut off, it cuts off the first machine in `fleet.roles.snmp`'s order (whichever group it
serves), connected and not failed, that polls a device answering to a credential kept there; else
the same state.

- [ ] **Step 1: Write the failing tests:** `cutSecretAccess(secretLive())` cuts off
  `nyc-netagent-01`, and pressing it again is the same state; every device `pollingMachine` gives
  `-01` (from `monitoredLoads`) answers `cred-2` before and none after; with a third credential,
  the SNMPv3 user `dc-poller` kept in New Relic, they answer to it once cut; a device another machine
  polls still answers `cred-2`; nothing is cut in `live()`, before go live, or with nothing kept there.
- [ ] **Steps 2–4:** run them — FAIL; implement; run them, the full suite and the build — PASS.
- [ ] **Step 5: Commit** — `feat(network-agent): a machine that can't read the secret, and its devices`

### Task 10: The alert, one for one cause

**Files:** Modify `logic/secretAccess.ts`, `logic/fleetAlerts.ts` (`problems`), `logic/credentialAlerts.ts`.
Test `logic/secretAccess.test.ts`, `logic/credentialAlerts.test.ts`.

**Interfaces:** Consumes Task 9; `answeredToLabel`, `managerWords`, `listOf`, `formatCount`. Produces
`interface SecretAlert { credentialId: string; machines: string[]; lines: string[] }` and
`secretAlerts(s)`, memoized: one per credential kept there that devices of cut-off machines (not
failed) answered to with access, its lines the headline, one per credential they switched to (list
order), the none line and the check line (Values), a line with a count of 0 left out;
`withSecretAccess(s)` (memoized: `s` with `fleet.secretUnreadable` emptied). `problems(s)` adds an
agent-or-machine problem per alert, its headline. `credentialAlerts` and the per-device problems
are built from `withSecretAccess(s)`, so a device the cut alone changed raises nothing of its own.

- [ ] **Step 1: Write the failing tests:** after `cutSecretAccess(secretLive())`, one alert with the
  sample's three lines, its count the devices `-01` polls that answer `cred-2`; its problem as an
  "Agent or machine issue"; `credentialAlerts` equal to `secretLive()`'s; with `dc-poller` kept in
  New Relic too, a switch line naming "SNMPv3 user dc-poller" and no none line; no alert once the
  cut machine has failed.
- [ ] **Steps 2–4:** run them — FAIL; implement; run them, the full suite and the build — PASS.
- [ ] **Step 5: Commit** — `feat(network-agent): one alert when a machine can't read a secret`

### Task 11: The alert on the Overview, and the Demo controls

**Files:** Create `overview/SecretAlerts.tsx`. Modify `overview/FleetOverview.tsx`,
`NetworkAgentDemoControls.tsx`. Test `overview/SecretAlerts.test.tsx` (create), `NetworkAgentDemoControls.test.tsx`.

**Interfaces:** Consumes `secretAlerts` (Task 10), `rerunCommands` (Task 7), `cutSecretAccess` (Task
9); 07 T4's link to the credentials through the setup summary's edit link. Produces `SecretAlerts`
(no props): one `AlertRow` per alert, its lines as paragraphs and that link as its action, in the
alerts stack right after `CredentialAlerts` and before `RerunCommands`; the two Demo buttons of the
Values after 07's "Change a credential on the devices", each off while its reducer changes nothing.

- [ ] **Step 1: Write the failing tests:** no alert in `secretLive()`; after the cut, its three lines,
  the link, and the headline in Problems; "A machine can't read a secret" is on in `secretLive()`,
  off after a press and off in `live()`; "Run the command again on the listed machines" is on with a
  listed machine and off once it has emptied the list.
- [ ] **Steps 2–4:** run them — FAIL; implement; run them, the full suite and the build — PASS.
- [ ] **Step 5: Commit** — `feat(network-agent): the Overview's secret alert and its Demo controls`

### Task 12: The summary, the history, and switching back to simple

**Files:** Modify `logic/setupSummary.ts` (`monitorLines`), `logic/setup.ts` (`advancedInUse`),
`simpleSetup.test.tsx`. Test `logic/setupSummary.test.ts`, `logic/historyLive.test.ts` (where revision
2 tests step 2's live versions), `logic/setup.test.ts`, `simpleSetup.test.tsx`.

**Interfaces:** Consumes Tasks 2–3 and 5–6; 10 T1 and T3. Produces the summary line of the Values
right after the credentials line while `commandSecrets(s)` isn't null; no new history wording (a
saved move, rename or manager change is "Changed the SNMP credentials", from Task 2's fingerprint);
`advancedInUse` with `'the secret manager'` after `'the company registry'` while
`secretCredentials(s)` isn't empty, which `simpleRefusal`, Switch to simple and step 1's cards use.

- [ ] **Step 1: Write the failing tests:** `secretLive()`'s What to monitor has `Secret manager: AWS Secrets Manager · snmp/acme-retail-v3`
  after the credentials line, Azure's `Secret manager: Azure Key Vault acme-netops · snmp/acme-retail-v3`,
  a simple setup none; in `live()`, keeping `cred-2` in the secret manager and saving step 2
  (`applyLiveMonitor`) adds exactly "Changed the SNMP credentials" (`recordVersions`), and saving a
  change to Azure in `secretLive()` adds it again; an advanced setup with `cred-2` in AWS refuses
  with "Remove the secret manager first." (`setSetupMode(s, 'simple')` is `s`), with the company
  registry too "Remove the company registry and the secret manager first.", and switches once
  `cred-2` is back in New Relic. In 10 T3's `simpleSetup.test.tsx`, add the secret manager to both
  halves: the simple sample shows no "In your secret manager", no "Secret manager:" line, no
  `secretsmanager.` rule and no `$YOUR_` placeholder in any command (step 1's, step 6's, the
  summary's and the Overview's); the advanced fill shows "AWS Secrets Manager · snmp/acme-retail-v3"
  in step 2, `-e AWS_REGION=$YOUR_AWS_REGION` in step 1's command and the AWS rule in "Before you start".
- [ ] **Steps 2–4:** run them — FAIL (the history tests may pass at once from Task 2: keep them);
  implement, fixing any screen the test finds one file at a time (10 T3's rule); run them, the full
  suite and the build — PASS.
- [ ] **Step 5: Commit** — `feat(network-agent): the summary names the secret manager, which keeps a setup advanced`

### Task 13: The notes

**Files:** Modify `notes/setupNotes.ts` (`monitorSecretManager`, `installRerun`; the text of
`installMode`, `installFirewall`, `installCopy` and `installControlPlane`), `notes/liveNotes.ts` (`liveSecretAccess`), and pins in
`setup/CredentialsSection.tsx`, `setup/StepInstall.tsx`, `overview/SecretAlerts.tsx`. Test the two
notes files' tests and the three screens'.

**Interfaces:** Produces three behaviour notes (What happens, Backend), with these texts:
- `monitorSecretManager`, "Kept in your secret manager", on the first SNMPv3 row's choice of the
  setup's list (`CredentialList` takes `choiceNote?: Note`, passed only by `CredentialsSection`, so a
  cluster's list has no second pin). *What happens:* "Advanced only. Each SNMPv3 user is kept in New
  Relic, as before, or read from the customer's AWS Secrets Manager, Azure Key Vault or GCP Secret
  Manager, one per setup, and the list shows only where the secret is. Community strings always stay
  in New Relic: the agent reads only SNMPv3 credentials from a secret manager." *Backend:* "New Relic
  keeps only where the secret is: the manager, the secret's name, and Azure's vault name or GCP's
  project ID. Each machine reads the secret when it loads its config, with the access settings its
  install command carries; discovery and the profile builder's SNMP walk read it the same way.
  Today's agent reads an SNMPv3 credential from one secret like this: aws.sm.<name>,
  azure.kv.<name> or gcp.sm.<name> in its SNMP file."
- `installRerun`, "Machines to run the command again", around step 1's `RerunCommands`. *What
  happens:* "Once a credential is kept in a secret manager, every machine's command carries the
  cloud's access settings as placeholders, filled in on the machine, so New Relic never sees them.
  Machines installed before that are listed here and on the Overview until they've run the new
  command." *Backend:* "The setup must know which machines have the access settings it needs now: a
  machine without them can't read the secret."
- `liveSecretAccess`, "A machine can't read a secret", around the first `SecretAlerts` row. *What
  happens:* "One alert per secret names the secret manager and the machines that can't read it.
  Their devices go on with their other credentials in order; one left with none stops SNMP polling,
  and ping still says whether it's online." *Backend:* "A machine finds out when it loads its config
  (no permission, the secret deleted, the secret manager unreachable), reports which secret, and
  polls each device with the next credential the device accepts."
- `installMode`'s *What happens* becomes "Simple leaves out clusters, the company registry,
  credentials read from your secret manager, customizing profiles and polling per profile. A simple
  setup can switch to advanced at any time."; `installFirewall`'s *Backend* adds ", and the secret
  manager when a credential is kept in one" after "the image registry".
- Step 1's notes that say what the command carries name the cloud's access settings too (02's
  Request, and its planner's of 2026-12-09): `installCopy`'s *Backend* begins "The command carries
  this setup's join token and, once a credential is kept in a secret manager, that cloud's access
  settings as placeholders filled in on the machine." (the rest as it is), and
  `installControlPlane`'s *Must get right* adds "A credential kept in a secret manager comes in that
  config as the secret's place only; the machine reads it with the access settings its command
  carries." The placeholders sit in the box `installControlPlane` is pinned to, so no pin moves.

- [ ] **Step 1: Write the failing tests:** with notes on (`setNotesOn(true)`), each title shows inside
  `NotesLayout` on its screen (step 2 of an advanced filled setup, step 1 with `-01` listed, the
  Overview after the cut); a cluster's list has no second pin; the texts of `installMode`,
  `installFirewall`, `installCopy` and `installControlPlane` name the secret manager; the key lists
  of `notes/setupNotes.test.ts` (`KEYS`) and `notes/liveNotes.test.ts` gain the three new keys.
- [ ] **Steps 2–4:** run them — FAIL; add the texts and the pins (`Noted` around blocks, never
  inside a sentence); run them, the full suite and the build — PASS.
- [ ] **Step 5: Commit** — `feat(network-agent): notes for the secret manager`

## Phase end

- [ ] The full suite and `npm run build`, clean.
- [ ] A walk in the running app (`npm run dev`) at 1280 and 1366 px, notes on and off, screenshots in
  the scratch folder. In an advanced setup: Connect the agent now; step 2's Fill in, where row 2
  reads "AWS Secrets Manager · snmp/acme-retail-v3" with the line about the commands and the note;
  Azure's and GCP's fields, then back to AWS. Step 1: the AWS lines in the command, the AWS rule in
  "Before you start", `nyc-netagent-01` listed with Copy the command. Discovery, Add every machine the
  plan needs, Start monitoring; on the Overview, `-01`'s row, cleared by "Run the command again on
  the listed machines"; "A machine can't read a secret", its alert with the link, and the problem.
  The summary's Secret manager line; Switch to simple refused with "Remove the secret manager
  first."; a simple setup shows none of it. Every table and alert fits with notes on.
- [ ] Update the progress file and the ledger, then commit.

## Requests

- **11 (sample and wrap-up):** keep this phase's mark in `fillSampleMonitor` when adding Acme's
  clusters (Data center's own `dc-poller` stays in New Relic), and expect `cred-2` as the secret in an
  advanced fill's tests. 11 T3's click path takes the secret items' machine and count from the
  running app once the clusters are in: the Demo cuts off whichever SNMP machine first polls a
  device answering `nr-poller`, no longer the data center's `-01` there.
- **Whoever amends 02, 03, 07 or 09 on 2026-12-09:** keep `commandOptions(s, clusters?)` the one way a
  command gets its options, `CredentialList` the editor of every credentials list, and 07 T1's
  machine-for-a-device helper exported: Tasks 5, 6 and 9 rely on them.
- **Revision 2's phase 11 (Demo and notes audits):** include the two Demo controls and three notes.
- **The index:** its "Secret managers" constraint says the access settings join every command "as
  placeholders filled in on the machine", but Azure's vault name and GCP's project ID are filled in
  from step 2 (§6 step 2); and its Names line for 16 calls the switch-back part "a credential kept
  in a secret manager", which is the condition: the words shown are "the secret manager" (Values,
  as 10's amended Task 1). Reword both when the index is next edited.

## Self-check against the spec

- Revision 2 §3 (New Relic keeps only where the secret is): Tasks 2 and 4. §6 step 2: the choice,
  advanced only, Kept in New Relic preselected (6); the list's line (6); community strings (2, 6);
  each cloud's settings, the vault and project filled in (5); the line under the choice (6);
  machines that run their command again, on step 1 and the Overview (7, 8); one secret manager per
  setup (1, 3); the firewall rule (5); read at config load, by discovery and the SNMP walk (the
  notes, 13); the alert (9–11). §4's row (13). §7, each setup's own list: the state is per setup
  (1). §10: the fill (4) and the control (9, 11). §11's calls of 2026-12-09: all of the above, the
  sample secret in 4.
- Additions §7 (the rule, its addresses from each cloud's client): 5. §10 (advanced only; simple
  keeps every credential in New Relic): 6 and 12.
- The coordinator's requests of 2026-12-09: step 1's notes on what the command carries (13), the
  secret manager in `simpleSetup.test.tsx` (12), one wording for the switch-back part (Values).
