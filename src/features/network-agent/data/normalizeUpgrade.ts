import { IMAGE_ARRIVES_TICKS, UPGRADE_IMAGES, UPGRADE_TICKS } from '../logic/upgrade'
import type { UpgradeState } from '../types'
import { booleanOr, isName, isRecord, namesOr, tickCountOr } from './normalizeHelpers'

// The upgrade part of the saved state: whether the new version has been offered, and how far the
// rolling upgrade of the machines has come. The rules every normalizer follows are in normalize.ts.

// A whole number from 0 to UPGRADE_IMAGES, or `fallback` for anything else. A saved -0 comes back as
// 0, as tickCountOr does it.
function imagesFoundOr(saved: unknown, fallback: number): number {
  return typeof saved === 'number' && Number.isInteger(saved) && saved >= 0 && saved <= UPGRADE_IMAGES
    ? saved + 0
    : fallback
}

// The eight fields are repaired on their own, and then made to agree with one another, so what comes
// back is valid and loads again as it is.
//
// Nothing is under way before the offer, so a state that is not offered has nobody waiting or being
// upgraded, and no ticks, whatever the save holds beside it. That is decided after `offered` is
// repaired, so it holds when the offer was damaged as much as when it said false. `done` is a record
// of what is on the new version, and it is kept either way. Nothing is under way before monitoring
// has started either, but that depends on the go-live slice, which this one can't see, so
// normalizeNetworkAgent (normalize.ts) decides it.
//
// A name is in one place only, and the places rank in this order: done, then the machine being
// upgraded, then the queue. A machine that is done is not upgraded or queued again, and the one
// being upgraded is not also waiting. A `current` that is not a name, or is done, is nobody. With
// nobody upgrading there are no ticks, and with somebody the ticks stop at the last one, which is one
// less than UPGRADE_TICKS: at that count the machine is done, and it has left `current`.
//
// The three registry fields stand beside those. `imagesFound` is a whole number from 0 to the upgrade's
// two images, and anything else loads as both found. `imageTicks` is how far the wait for the next
// image has come: a whole number that stops at the last tick, one less than IMAGE_ARRIVES_TICKS, and
// that is 0 once both images are found, as there is no wait then. `pullFailed` is a name or nobody.
// Whether it is the name of a saved machine depends on the machines, which this slice can't see, so
// normalizeNetworkAgent (normalize.ts) decides that. None depends on the offer, so they are kept as
// saved either way.
export function normalizeUpgrade(saved: unknown, initial: UpgradeState): UpgradeState {
  if (!isRecord(saved)) return initial
  const offered = booleanOr(saved.offered, initial.offered)
  const done = namesOr(saved.done, initial.done)
  const imagesFound = imagesFoundOr(saved.imagesFound, initial.imagesFound)
  const imageTicks =
    imagesFound === UPGRADE_IMAGES
      ? 0
      : Math.min(tickCountOr(saved.imageTicks, initial.imageTicks), IMAGE_ARRIVES_TICKS - 1)
  const pullFailed = isName(saved.pullFailed) ? saved.pullFailed : initial.pullFailed
  const kept = { imagesFound, imageTicks, pullFailed }
  if (!offered) return { offered, queue: [], current: null, ticks: 0, done, ...kept }

  const { current: savedCurrent } = saved
  const current = isName(savedCurrent) && !done.includes(savedCurrent) ? savedCurrent : null
  const queue = namesOr(saved.queue, initial.queue).filter(
    (name) => name !== current && !done.includes(name),
  )
  const ticks =
    current === null ? 0 : Math.min(tickCountOr(saved.ticks, initial.ticks), UPGRADE_TICKS - 1)
  return { offered, queue, current, ticks, done, ...kept }
}
