// Single-flight: while a load for `key` is running, every other caller asking for the same key
// gets the SAME promise instead of starting another load. Stops a stampede: 500 requests that miss
// at the same moment cause 1 database query, not 500. (Per process: 3 instances = at most 3 loads.)
// The result is shared between callers, so treat it as read-only.
export function singleFlight() {
  const inFlight = new Map();
  return (key, load) => {
    if (!inFlight.has(key)) {
      inFlight.set(key, load().finally(() => inFlight.delete(key)));
    }
    return inFlight.get(key);
  };
}
