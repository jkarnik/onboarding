// Step 6, "Go live": the plan of collectors that watch the devices, which machine each one runs on,
// and starting them. Only the customer's choices are saved (NetworkAgentState.golive in types.ts):
// whether they pressed "Start monitoring", and how many ticks each started collector has had. The
// plan itself is worked out each time from the devices found, how they are monitored and the
// machines that have joined. More of this file comes with the plan.

// How many ticks a collector is "Starting" after it starts. At this count it is "Running", and it
// stays there, so the ticks of a started collector go from 0 up to this number and no further.
export const STARTING_TICKS = 2
