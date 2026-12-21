/**
 * "The server is gone" — one decision, one retry loop for the whole console.
 *
 * A call that never reaches the API (network down, DNS, timeout) and the 502/503/504 of the
 * nginx in front of a stopped container both mean the same thing to the user: the console
 * cannot talk to the server. The axios interceptor of `App.vue` reports them here; the
 * watcher shows the modal through `onChange` and probes `/config` (unauthenticated, no cluster
 * call) every 5 seconds until it answers, then hides it. Any later successful call also counts
 * as the connection being back — the user does not have to wait for the next tick.
 */

/** Delay between two probes once the connection is considered lost. */
export const CONNECTION_RETRY_INTERVAL = 5000

/** Delay between two idle probes while the connection is fine (no API call in flight). */
export const CONNECTION_HEARTBEAT_INTERVAL = 30000

/** The gateway statuses: the proxy is up, the API container behind it is not. */
export const LOST_STATUSES = [502, 503, 504]

/**
 * Whether an axios error means the server is unreachable.
 *
 * No `response` at all is a network error or a timeout. A 500 answered by the API itself is
 * not: the connection works and the caller shows the error it carries.
 */
export function isConnectionLoss(error) {
  if (!error) return false
  const response = error.response
  if (!response) return true
  return LOST_STATUSES.includes(response.status)
}

/**
 * One probe of the server: does `GET <apiurl>config` get an answer?
 *
 * Resolves `true` for any status below 500 — a 401 or a 404 still proves the API is up —
 * and `false` when nothing answers or the proxy reports the upstream down.
 */
export function probeServer(http, apiurl, timeout = 4000) {
  return http
    .get(apiurl + 'config', { timeout })
    .then(() => true)
    .catch((error) => {
      const response = error && error.response
      return Boolean(response && response.status < 500)
    })
}

/**
 * The state machine behind the modal.
 *
 * `reportFailure(error)` arms it on the first connection loss (a repeated failure while it is
 * already lost does nothing). Every `interval` ms `probe` is called: `true` recovers and
 * announces `{lost: false, attempts: 0}`, `false` increments `attempts` and announces. The
 * timers are injected so the tests drive them with fake timers and no real 5-second wait.
 */
export function createConnectionWatcher({
  probe,
  onChange,
  interval = CONNECTION_RETRY_INTERVAL,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let lost = false
  let attempts = 0
  let timer = null
  let inFlight = false

  const announce = () => onChange({ lost, attempts })

  const disarm = () => {
    if (timer != null) {
      clearTimer(timer)
      timer = null
    }
  }

  const arm = () => {
    if (timer != null) return
    timer = setTimer(() => {
      timer = null
      check()
    }, interval)
  }

  const recover = () => {
    disarm()
    lost = false
    attempts = 0
    announce()
  }

  const check = () => {
    if (inFlight) return Promise.resolve()
    inFlight = true
    return Promise.resolve()
      .then(() => probe())
      .then((reachable) => {
        inFlight = false
        if (reachable) {
          recover()
        } else {
          attempts += 1
          announce()
          arm()
        }
      })
      .catch(() => {
        inFlight = false
        attempts += 1
        announce()
        arm()
      })
  }

  return {
    /** Called with every failed axios call; only a connection loss arms the watcher. */
    reportFailure(error) {
      if (lost || !isConnectionLoss(error)) return
      lost = true
      attempts = 0
      announce()
      arm()
    },
    /** Called on every successful response: an answered call proves the server is back. */
    noteSuccess() {
      if (lost) recover()
    },
    /** Exposed for the tests and a manual check; the timer calls it too. */
    checkNow: check,
    /** Clears the pending timer (unmount). */
    stop() {
      disarm()
    },
  }
}

/**
 * The idle heartbeat: a probe every `interval` ms even when the user makes no API call.
 *
 * A dropped Wi-Fi is caught at once by the browser's `offline` event (wired in `App.vue`),
 * but a network that goes away without the browser noticing — a dead router uplink, a server
 * that stopped — produces no event and no failed call when nobody is clicking. The heartbeat
 * answers that: `onUnreachable()` is called when a probe fails, and `App.vue` reports the loss
 * to `createConnectionWatcher`, whose 5-second retry loop then owns the probes.
 */
export function startHeartbeat({
  probe,
  onUnreachable,
  interval = CONNECTION_HEARTBEAT_INTERVAL,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let timer = null
  let stopped = false

  const schedule = () => {
    if (stopped) return
    timer = setTimer(tick, interval)
  }

  const tick = () => {
    timer = null
    Promise.resolve()
      .then(() => probe())
      .then((reachable) => {
        if (!reachable) onUnreachable()
        schedule()
      })
      .catch(() => {
        onUnreachable()
        schedule()
      })
  }

  schedule()

  return {
    /** Clears the pending probe; a probe in flight does not rearm after it. */
    stop() {
      stopped = true
      if (timer != null) {
        clearTimer(timer)
        timer = null
      }
    },
  }
}
