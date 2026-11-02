// The data behind scheduled discovery: the one event the mocks simulate, in which a scheduled
// discovery finds 14 new devices once monitoring has started. The data is fixed: no randomness and
// no dates.

// The number of devices the event finds, and the number of the first one. The inventory of the first
// discovery has 9,870 devices, `dev-1` to `dev-9870`, so the event's devices are numbered from the
// next one, and none of them has the id of a device the first discovery finds.
const EVENT_DEVICE_COUNT = 14
const FIRST_EVENT_DEVICE_NUMBER = 9871

// The ids of the event's 14 devices, `dev-9871` to `dev-9884`, in the order the event finds them.
// The saved state keeps what the customer decided about each device under its id, and tells a
// decision about one of them from any other key by this list. Shared by every consumer, so typed
// read-only.
export const SCHEDULED_DEVICE_IDS: readonly string[] = Array.from(
  { length: EVENT_DEVICE_COUNT },
  (_, i) => `dev-${FIRST_EVENT_DEVICE_NUMBER + i}`,
)
