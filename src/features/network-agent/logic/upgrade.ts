import type { NetworkAgentState, UpgradeState } from '../types'
import { isConnected } from './containers'
import { isMachineFailed } from './machines'
import { roleOf, waitingWork } from './roles'

// The rolling upgrade (step 7): the Network Agent on the machines moves to a newer version, one
// machine at a time. Only how far it has come is saved (NetworkAgentState.upgrade in types.ts); the
// version a machine runs and whether it is upgrading are worked out from that. Every function here
// is pure. A reducer takes the whole Network Agent state and gives back the next one, and when
// nothing would change it gives back the very state it was handed, so the store can skip the save.
// This file must not import the store or the normalizers: the normalizer of the upgrade state
// imports UPGRADE_TICKS from here. It reads which machines have stopped responding (step 8) from
// machines.ts, which in turn must not import this file, and which machine holds which role from
// roles.ts.
//
// The roll starts with the failover machine and goes on in the order the machines joined. While a
// machine upgrades, the failover machine stands in for it (standsInFor), so its work goes on. With
// no failover machine that can, the work of the machine being upgraded pauses for its own upgrade.
// The failover machine's own turn needs no stand-in, as it has no work. Who stands in is worked out
// from the roles and the machine being upgraded, and not saved. failover.ts asks it too, to leave a
// failover machine that stands in out of a takeover, so this file must not import failover.ts.
//
// The roll passes over a machine that has stopped responding: it can't be upgraded, so it leaves
// the queue, or ends its turn if it was being upgraded, and it is not counted as done. Its
// replacement joins on the new version with New Relic's registry, and on the version the machines run
// with the company's (joinReplacement, recovery.ts; joinsOnNewVersion). And the roll waits while a
// failure is not covered, which is when the failed machine's work waits in its slot because no
// failover machine has taken it: taking another machine down would stop more work. A turn that has
// started finishes, and the next one starts once the failure is covered, when a failover machine
// holds the work or the machine is replaced. A failover machine that stood in for the turn that has
// just ended is free at once and takes the work (failover.ts), so the roll holds for a tick.
//
// With the company's registry, the roll also waits for the new version's images to be in it
// (waitingForImages): the Demo's release (releaseMissingVersion) offers a version with none there, and
// an image arrives every IMAGE_ARRIVES_TICKS ticks until both are. Those ticks have a count of their
// own (UpgradeState.imageTicks): nobody is queued or being upgraded during the wait, and `ticks` is 0
// then. "Upgrade all" does nothing while an image is missing.
//
// A machine can also fail to get an image from the company's registry (failImagePull): it is named in
// UpgradeState.pullFailed and stays on its version, and the roll waits at it, without starting any
// machine behind it, until the customer tries again (retryImagePull). The alert says it
// (imagePullAlert).

// The version every machine runs until it is upgraded.
export const AGENT_VERSION = '2.4.0'

// The version the Demo's "Offer an upgrade" makes available, and that a machine runs once it has
// been upgraded.
export const UPGRADE_VERSION = '2.4.1'

// How many ticks one machine takes to upgrade: 10 ticks of 500 ms, which is 5 seconds. It is
// upgrading for this many ticks and then runs UPGRADE_VERSION, so the ticks of the machine being
// upgraded go from 0 up to one less than this, and at this count the next machine in the queue
// starts. The failover machine that stands in runs the work under the container's own key, so no
// container moves or starts over while its machine upgrades.
export const UPGRADE_TICKS = 10

// How many images a version has: Network Agent's and kTranslate's, which a company copies into its
// registry (imageList, install.ts).
export const UPGRADE_IMAGES = 2

// How many ticks the wait for each image takes with the company's registry: 10 ticks of 500 ms, which
// is 5 seconds. It is the demo's call, as no setup knows when a company's copy will finish.
export const IMAGE_ARRIVES_TICKS = 10

// The names of the machines that have joined, in the order they joined.
function joinedNames(s: NetworkAgentState): string[] {
  return s.machines.map(({ name }) => name)
}

// The version a machine runs: the new one once it is done, which is when it has been upgraded, or
// when it joined on the new version (joinsOnNewVersion: after the offer with New Relic's registry,
// once the upgrade has finished with the company's), and the one it came with until then. It is
// worked out from the machines that are done, so it says nothing about whether the new version has
// been offered.
export function machineVersion(s: NetworkAgentState, name: string): string {
  return s.upgrade.done.includes(name) ? UPGRADE_VERSION : AGENT_VERSION
}

// Whether the upgrade has finished: there are machines, and every one of them is on the new version.
export function upgradeFinished(s: NetworkAgentState): boolean {
  const done = new Set(s.upgrade.done)
  return s.machines.length > 0 && s.machines.every(({ name }) => done.has(name))
}

// Where a machine is in the upgrade, which is what the fleet view shows beside it. `current`: it
// runs the newest version there is, because it has been upgraded, because it joined after the new
// version was offered, or because no new version has been offered. `upgrading`: it is being
// upgraded now. `queued`: it waits for its turn. `available`: a new version is offered, and the
// machine has not been upgraded, is not being upgraded and is not waiting, so it can be queued.
export type MachineUpgradeStatus = 'current' | 'upgrading' | 'queued' | 'available'

// The status of a machine, by the lists of the saved upgrade. A machine that is done comes first,
// as in the normalizer, so the version and the status of a machine always agree.
export function machineUpgradeStatus(s: NetworkAgentState, name: string): MachineUpgradeStatus {
  const { offered, queue, current, done } = s.upgrade
  if (done.includes(name)) return 'current'
  if (current === name) return 'upgrading'
  if (queue.includes(name)) return 'queued'
  return offered ? 'available' : 'current'
}

// The Demo's "Offer an upgrade": the new version (UPGRADE_VERSION) becomes available to the
// machines. It works once monitoring has started, which is when the customer has pressed "Start
// monitoring" in step 6 (`golive.started`; the status says only that setup is over), and only once,
// so the state comes back as it is before then and after the offer. No machine is queued by it: the
// customer presses "Upgrade all".
export function offerUpgrade(s: NetworkAgentState): NetworkAgentState {
  if (!s.golive.started || s.upgrade.offered) return s
  return { ...s, upgrade: { ...s.upgrade, offered: true } }
}

// Whether the upgrade waits for images: a version is on offer, the setup pulls from the company's
// registry, and not both of its images are in it yet. With New Relic's registry they always are.
export function waitingForImages(s: NetworkAgentState): boolean {
  const { offered, imagesFound } = s.upgrade
  return offered && s.install.registry.source === 'company' && imagesFound < UPGRADE_IMAGES
}

// The Demo's "Release a version that isn't in the company's registry yet": the new version is on offer
// with none of its images in the registry, and they arrive one after the other (advanceUpgrade). Like
// the offer it works once monitoring has started and only once, and it needs the company's registry,
// as New Relic's always has the images: otherwise the state comes back as it is. No machine is
// queued by it.
export function releaseMissingVersion(s: NetworkAgentState): NetworkAgentState {
  if (!s.golive.started || s.upgrade.offered || s.install.registry.source !== 'company') return s
  return { ...s, upgrade: { ...s.upgrade, offered: true, imagesFound: 0, imageTicks: 0 } }
}

// Whether a machine that joins now runs the new version. The install command pulls the latest with
// New Relic's registry, so it does; the company's registry pins the version the machines run now
// (installVersion, install.ts), which is the old one until the upgrade has finished, so it joins on
// that and is upgraded like the others. upgradeOnJoin (machines.ts) takes this as its answer.
export function joinsOnNewVersion(s: NetworkAgentState): boolean {
  return s.install.registry.source !== 'company' || upgradeFinished(s)
}

// Whether a machine can have a turn: it has joined, and it has not stopped responding.
function takesATurn(s: NetworkAgentState, name: string): boolean {
  return joinedNames(s).includes(name) && !isMachineFailed(s, name)
}

// The machine that can't get an image, or null when none can: the one `pullFailed` names, while it
// still has an upgrade to wait for. That is while it can take a turn and is not done, and the setup
// pulls from the company's registry, which is what the machine can't sign in to.
function failedPull(s: NetworkAgentState): string | null {
  const { pullFailed, done } = s.upgrade
  if (pullFailed === null || s.install.registry.source !== 'company') return null
  return takesATurn(s, pullFailed) && !done.includes(pullFailed) ? pullFailed : null
}

// The failover machine that stands in for the others: the first in the failover list that has
// joined, is connected and has not stopped responding, or null when none can. A failed machine that
// was taken over by the failover machine waits offline in the list, so it is passed over; a cluster's
// machine that was taken over waits in no role, so it is not in the list.
function standInMachine(s: NetworkAgentState): string | null {
  const stands = s.fleet.roles.failover.find((name) => !isMachineFailed(s, name) && isConnected(s, name))
  return stands ?? null
}

// Who stands in while a machine upgrades: `for` is the machine being upgraded and `by` the failover
// machine that runs its work meanwhile. It is null when nobody is being upgraded, when the machine
// being upgraded has stopped responding (it takes no turn) or holds no work (the failover machine's
// own turn needs no stand-in), and when no failover machine can stand in, in which case the work of
// the machine being upgraded pauses for its own upgrade.
export function standsInFor(s: NetworkAgentState): { by: string; for: string } | null {
  const { offered, current } = s.upgrade
  if (!offered || current === null || !takesATurn(s, current)) return null
  const held = roleOf(s, current)
  if (held === null || held.role === 'failover') return null
  const by = standInMachine(s)
  return by === null ? null : { by, for: current }
}

// Whether a failure is not covered: a machine that has stopped responding still holds the slot of
// SNMP polling, ping only, flow or syslog, so its work waits. A failure is covered once a failover
// machine holds the work, when the failed machine sits in the failover list (takeWaitingWork,
// failover.ts), or once its replacement has joined. One that held no slot, the failover machine
// itself or a machine whose slot the plan dropped, has no work to wait. This does not depend on the
// upgrade.
function failureIsUncovered(s: NetworkAgentState): boolean {
  return waitingWork(s).length > 0
}

// The upgrade once the next machine of the queue has started, if nobody is being upgraded. The
// first name in the queue that is a machine that has joined and is responding leaves it and is
// upgraded from no ticks. The names before it that are not such machines are skipped when their
// turn comes, and leave the queue without being upgraded, and the names after it keep their places.
// If no name in the queue is such a machine, they are all skipped. While somebody is being
// upgraded, or nobody waits, or a failure is not covered (failureIsUncovered), the same upgrade
// comes back: the roll waits, and the machines stay in the queue. It waits too when the machine
// that is next can't get an image (failedPull), and none behind it is taken in its place.
function startNext(s: NetworkAgentState, upgrade: UpgradeState): UpgradeState {
  if (upgrade.current !== null || upgrade.queue.length === 0) return upgrade
  const at = upgrade.queue.findIndex((name) => takesATurn(s, name))
  if (at === -1) return { ...upgrade, queue: [] }
  if (failureIsUncovered(s) || upgrade.queue[at] === failedPull(s)) return upgrade
  return { ...upgrade, queue: upgrade.queue.slice(at + 1), current: upgrade.queue[at], ticks: 0 }
}

// Puts these machines at the end of the queue, in the order given, and starts the first of the
// queue if nobody is being upgraded and no failure is uncovered. Nothing is queued or started
// before the new version is offered. When nothing is added and nothing starts, the same state
// comes back.
function queueUp(s: NetworkAgentState, names: ReadonlyArray<string>): NetworkAgentState {
  const before = s.upgrade
  if (!before.offered) return s
  const queued = names.length === 0 ? before : { ...before, queue: [...before.queue, ...names] }
  const upgrade = startNext(s, queued)
  return upgrade === before ? s : { ...s, upgrade }
}

// Whether a machine can be queued: it has joined, it is responding, a new version is on offer for
// it, and it is not done, being upgraded or waiting.
function canBeQueued(s: NetworkAgentState, name: string): boolean {
  return takesATurn(s, name) && machineUpgradeStatus(s, name) === 'available'
}

// The machines "Upgrade all" would queue, in the order the roll takes them: the failover machine
// first, and the rest in the order they joined.
function rollOrder(s: NetworkAgentState): string[] {
  const failover = s.fleet.roles.failover
  const first = failover.filter((name) => canBeQueued(s, name))
  const rest = joinedNames(s).filter((name) => !failover.includes(name) && canBeQueued(s, name))
  return [...first, ...rest]
}

// "Upgrade all": every machine that has joined and can be upgraded joins the queue, after the ones
// that are waiting already: the failover machine first, which then stands in for the others on the
// new version, and the rest in the order they joined. A machine that is done, being upgraded or
// waiting is left as it is, so nothing is upgraded twice, and neither is a machine that joined
// after the new version was offered, which is on it already, or one that has stopped responding,
// which can't be upgraded (a failover machine that is down is passed over, and the rest go in the
// order they joined). The first of the queue starts if nobody is being upgraded and no failure is
// uncovered (failureIsUncovered), and the others follow one at a time: this is the rolling upgrade.
// The state comes back as it is when there is nothing to queue or start, and while the upgrade waits
// for images (waitingForImages). The Demo's offer (offerUpgrade) queues nobody: the customer presses
// this.
export function upgradeAll(s: NetworkAgentState): NetworkAgentState {
  if (waitingForImages(s)) return s
  return queueUp(s, rollOrder(s))
}

// The next machine the roll would take: the first in the queue that can take a turn or, with nobody
// queued, the first "Upgrade all" would queue. Null when there is none, such as when the last machine
// is being upgraded.
function nextToPull(s: NetworkAgentState): string | null {
  const queued = s.upgrade.queue.find((name) => takesATurn(s, name))
  return queued ?? rollOrder(s)[0] ?? null
}

// The Demo's "Make a machine fail to get an image": the next machine the roll would take can't get the
// version's images from the company's registry (`pullFailed`). It stays on its version and the roll
// waits at it, taking no machine behind it, until retryImagePull. It needs the company's registry, a
// version on offer with its images in it (a machine pulls nothing before then), and no machine that
// can't get an image already; otherwise, or with no machine left to take, the state comes back as it
// is.
export function failImagePull(s: NetworkAgentState): NetworkAgentState {
  if (s.install.registry.source !== 'company' || !s.upgrade.offered) return s
  if (waitingForImages(s) || failedPull(s) !== null) return s
  const name = nextToPull(s)
  return name === null ? s : { ...s, upgrade: { ...s.upgrade, pullFailed: name } }
}

// "Try again" on the alert: the machine that couldn't get an image gets it, and the alert goes. If
// "Upgrade all" has been pressed, the roll goes on at once, from that machine, as that press would
// start it. Before the press nobody is queued, so Try again only clears the alert and the press
// starts the roll. With no machine failed, the state comes back as it is.
export function retryImagePull(s: NetworkAgentState): NetworkAgentState {
  if (s.upgrade.pullFailed === null) return s
  return queueUp({ ...s, upgrade: { ...s.upgrade, pullFailed: null } }, [])
}

// One tick of the upgrade. The machine being upgraded has one more tick. At UPGRADE_TICKS it is
// done: it joins the machines on the new version, and the next machine of the queue starts from no
// ticks, so the machines are upgraded one after the other. With nobody being upgraded and nobody
// waiting, or before the new version is offered, the same state comes back, so the store skips the
// write.
//
// A machine that has stopped responding is passed over. At every tick it leaves the queue, and if
// it is the machine being upgraded its turn ends at once, without it being done: it was not
// upgraded, and its replacement joins on the version joinsOnNewVersion gives. When a turn ends, or
// nobody is being upgraded, the next machine does not start while a failure is not covered
// (failureIsUncovered): the roll waits, with the machines in the queue, and goes on at the first
// tick that finds it covered.
//
// The save is only repaired when it loads, so this keeps the rules itself. A name is in one place:
// the machine that starts leaves the queue, and the one that is done leaves `current`. The ticks go
// back to 0 when a machine starts or nobody is being upgraded. A queue that is saved with nobody
// being upgraded starts at its head on the next tick, and a name that is not a machine that has
// joined is skipped when its turn comes: in the queue, and as the machine being upgraded too, which
// is dropped and not counted as done.
function advanceRoll(s: NetworkAgentState): NetworkAgentState {
  const { offered, queue, current, ticks, done } = s.upgrade
  if (!offered) return s
  const upgrading = current !== null && takesATurn(s, current)

  // The machines that have stopped responding leave the queue, whoever is being upgraded.
  const waiting = queue.filter((name) => !isMachineFailed(s, name))
  const upgrade: UpgradeState =
    waiting.length === queue.length ? s.upgrade : { ...s.upgrade, queue: waiting }
  if (upgrading && ticks + 1 < UPGRADE_TICKS) {
    return { ...s, upgrade: { ...upgrade, ticks: ticks + 1 } }
  }

  // Nobody is being upgraded now, or the turn of the machine that was has just ended.
  const over: UpgradeState =
    current === null
      ? upgrade
      : {
          ...upgrade,
          current: null,
          ticks: 0,
          done: upgrading ? [...done, current] : done,
        }
  const next = startNext(s, over)
  return next === s.upgrade ? s : { ...s, upgrade: next }
}

// One tick of the wait for images: while the upgrade waits for them (waitingForImages), the wait has
// one more tick, and at IMAGE_ARRIVES_TICKS the next image is in the registry and the count starts
// over for the one after. Otherwise the same state comes back.
function advanceImages(s: NetworkAgentState): NetworkAgentState {
  if (!waitingForImages(s)) return s
  const imageTicks = s.upgrade.imageTicks + 1
  const upgrade: UpgradeState =
    imageTicks < IMAGE_ARRIVES_TICKS
      ? { ...s.upgrade, imageTicks }
      : { ...s.upgrade, imageTicks: 0, imagesFound: s.upgrade.imagesFound + 1 }
  return { ...s, upgrade }
}

// A machine that can't get an image stops being so when it has nothing left to wait for: it has
// stopped responding, it has been upgraded or replaced, or the setup no longer pulls from the
// company's registry. Its name leaves `pullFailed`, so the alert goes and another pull can fail.
function dropStalePull(s: NetworkAgentState): NetworkAgentState {
  if (s.upgrade.pullFailed === null || failedPull(s) !== null) return s
  return { ...s, upgrade: { ...s.upgrade, pullFailed: null } }
}

// One tick of the upgrade: the wait for images (advanceImages), the roll of the machines
// (advanceRoll, which the comments above describe) and the end of a failed pull that has nothing left
// to wait for (dropStalePull). Each is no more than a tick of its own, and when none has anything to
// do the same state comes back, so the store skips the write.
export function advanceUpgrade(s: NetworkAgentState): NetworkAgentState {
  return advanceRoll(advanceImages(dropStalePull(s)))
}

// What the Overview's banner for a new version says (step 7). `rolling`: some machine that has
// joined is being upgraded or waits for its turn, however the roll was started, and the banner has
// no button then. `text` is the banner's own words, "Upgrading to 2.4.1…" while it rolls and
// "Network Agent 2.4.1 is available" while a machine can still be upgraded. `standIn` says what
// happens to a machine's work while it upgrades: "nyc-netagent-23 stands in for each machine while
// it upgrades.", or "Each machine's work pauses while it upgrades." when no failover machine can
// stand in. It names the failover machine whoever is being upgraded, so it reads the same through
// the whole roll. With the company's registry, and nothing rolling, `text` tells the company to copy the
// version's images into its registry, "Version 2.4.1 is available. Copy its 2 images into
// artifactory.acme.com/netops-mirror, then start the upgrade.", for as long as the offer stands, and
// `imagesToCopy` is true: the banner has "Copy the list" for them. While not both are there yet
// (waitingForImages), `waiting` says how many are found, "Waiting for the images in your registry (1 of
// 2 found)", and the banner's button stays off; it is null otherwise. With New Relic's registry the
// banner has no images to name.
export interface UpgradeBannerContent {
  rolling: boolean
  text: string
  standIn: string
  waiting: string | null
  imagesToCopy: boolean
}

// The banner, or null when there is none: before the version is offered, while no machine has
// joined, and once every machine that responds runs the new version. A machine that has stopped
// responding can't be upgraded, so it does not keep the banner up.
export function upgradeBanner(s: NetworkAgentState): UpgradeBannerContent | null {
  const names = joinedNames(s)
  const rolling = names.some((name) => {
    const status = machineUpgradeStatus(s, name)
    return status === 'upgrading' || status === 'queued'
  })
  if (!rolling && !names.some((name) => canBeQueued(s, name))) return null
  const by = standInMachine(s)
  const awaiting = !rolling && waitingForImages(s)
  const imagesToCopy = !rolling && s.install.registry.source === 'company'
  // A registry the setup has no address for yet can't be named, so the sentence says "your registry".
  const address = s.install.registry.address.trim() || 'your registry'
  const text = rolling
    ? `Upgrading to ${UPGRADE_VERSION}…`
    : imagesToCopy
      ? `Version ${UPGRADE_VERSION} is available. Copy its ${UPGRADE_IMAGES} images into ${address}, ` +
        'then start the upgrade.'
      : `Network Agent ${UPGRADE_VERSION} is available`
  return {
    rolling,
    text,
    imagesToCopy,
    waiting: awaiting
      ? `Waiting for the images in your registry (${s.upgrade.imagesFound} of ${UPGRADE_IMAGES} found)`
      : null,
    standIn:
      by === null
        ? "Each machine's work pauses while it upgrades."
        : `${by} stands in for each machine while it upgrades.`,
  }
}

// The Overview's alert for a machine that can't get an image (step 7), or null when none can: the
// machine, which the alert's "Try again" is about, and the words. It names the image as step 1's image
// list does ("kTranslate"), and what to check.
export interface ImagePullAlertContent {
  machine: string
  text: string
}

export function imagePullAlert(s: NetworkAgentState): ImagePullAlertContent | null {
  const machine = failedPull(s)
  if (machine === null) return null
  return {
    machine,
    text:
      `${machine} can't get kTranslate ${UPGRADE_VERSION} from your registry. Check that the image ` +
      'is there and that this machine can sign in to the registry.',
  }
}
