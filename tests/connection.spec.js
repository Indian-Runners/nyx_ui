/**
 * `utils/connection.js` — "the server is gone" and the retry loop behind the modal.
 *
 * The decision (`isConnectionLoss`), the probe (`probeServer`) and the watcher
 * (`createConnectionWatcher`) are pure, so they are driven here with a fake probe and fake
 * timers: a retry every 5 seconds that is asserted without waiting five seconds.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

import {
  CONNECTION_RETRY_INTERVAL,
  CONNECTION_HEARTBEAT_INTERVAL,
  LOST_STATUSES,
  isConnectionLoss,
  probeServer,
  createConnectionWatcher,
  startHeartbeat,
} from '@/utils/connection'

describe('connection — the decision', () => {
  it('names the gateway statuses and the 5-second delay', () => {
    expect(LOST_STATUSES).toEqual([502, 503, 504])
    expect(CONNECTION_RETRY_INTERVAL).toBe(5000)
    expect(CONNECTION_HEARTBEAT_INTERVAL).toBe(30000)
  })

  it('treats a missing response as a lost connection (network error, timeout)', () => {
    expect(isConnectionLoss({ message: 'Network Error' })).toBe(true)
    expect(isConnectionLoss({ code: 'ECONNABORTED' })).toBe(true)
  })

  it('treats 502, 503 and 504 as a lost connection', () => {
    for (const status of [502, 503, 504]) {
      expect(isConnectionLoss({ response: { status } })).toBe(true)
    }
  })

  it('leaves an answer of the API itself alone (500, 401, 404)', () => {
    for (const status of [500, 401, 404, 200]) {
      expect(isConnectionLoss({ response: { status } })).toBe(false)
    }
    expect(isConnectionLoss(null)).toBe(false)
    expect(isConnectionLoss(undefined)).toBe(false)
  })
})

describe('connection — the probe', () => {
  it('asks /config without a token and resolves true when the API answers', async () => {
    const http = { get: vi.fn().mockResolvedValue({ data: { error: '' } }) }

    await expect(probeServer(http, 'api/v1/')).resolves.toBe(true)
    expect(http.get).toHaveBeenCalledWith('api/v1/config', { timeout: 4000 })
  })

  it('uses the timeout it is given', async () => {
    const http = { get: vi.fn().mockResolvedValue({}) }

    await probeServer(http, 'https://api.test/api/v1/', 1500)

    expect(http.get).toHaveBeenCalledWith('https://api.test/api/v1/config', { timeout: 1500 })
  })

  it('counts an answer below 500 as reachable (401, 404: the API is alive)', async () => {
    const http = { get: vi.fn().mockRejectedValue({ response: { status: 401 } }) }
    await expect(probeServer(http, 'api/v1/')).resolves.toBe(true)
  })

  it('reports unreachable on 502/503/504 and on no response at all', async () => {
    const gateway = { get: vi.fn().mockRejectedValue({ response: { status: 502 } }) }
    await expect(probeServer(gateway, 'api/v1/')).resolves.toBe(false)

    const offline = { get: vi.fn().mockRejectedValue({ message: 'Network Error' }) }
    await expect(probeServer(offline, 'api/v1/')).resolves.toBe(false)

    const blank = { get: vi.fn().mockRejectedValue(undefined) }
    await expect(probeServer(blank, 'api/v1/')).resolves.toBe(false)
  })
})

describe('connection — the watcher', () => {
  let probe
  let onChange
  let state
  let onChangeStates

  beforeEach(() => {
    vi.useFakeTimers()
    probe = vi.fn()
    onChangeStates = []
    state = { lost: false, attempts: 0 }
    onChange = vi.fn((next) => {
      state = { ...next }
      onChangeStates.push({ ...next })
    })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const watcher = (extra = {}) => createConnectionWatcher({ probe, onChange, ...extra })

  it('ignores an API error that is not a connection loss', async () => {
    const w = watcher()

    w.reportFailure({ response: { status: 500 } })
    await vi.advanceTimersByTimeAsync(6000)

    expect(onChange).not.toHaveBeenCalled()
    expect(probe).not.toHaveBeenCalled()
  })

  it('shows on the first loss, then probes every 5 seconds and counts the attempts', async () => {
    probe.mockResolvedValue(false)
    const w = watcher()

    w.reportFailure({ message: 'Network Error' })

    expect(state).toEqual({ lost: true, attempts: 0 })
    expect(probe).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(5000)
    expect(probe).toHaveBeenCalledTimes(1)
    expect(state).toEqual({ lost: true, attempts: 1 })

    await vi.advanceTimersByTimeAsync(5000)
    expect(probe).toHaveBeenCalledTimes(2)
    expect(state).toEqual({ lost: true, attempts: 2 })
  })

  it('redoes nothing while it is already lost', async () => {
    probe.mockResolvedValue(false)
    const w = watcher()

    w.reportFailure({ message: 'Network Error' })
    w.reportFailure({ response: { status: 503 } })

    expect(onChange).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(5000)
    expect(probe).toHaveBeenCalledTimes(1)
  })

  it('hides the modal when the probe succeeds and stops probing', async () => {
    probe.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    const w = watcher()

    w.reportFailure({ message: 'Network Error' })
    await vi.advanceTimersByTimeAsync(5000)
    expect(state).toEqual({ lost: true, attempts: 1 })

    await vi.advanceTimersByTimeAsync(5000)
    expect(state).toEqual({ lost: false, attempts: 0 })

    await vi.advanceTimersByTimeAsync(15000)
    expect(probe).toHaveBeenCalledTimes(2)
  })

  it('hides at once when an answered call proves the server is back', async () => {
    probe.mockResolvedValue(false)
    const w = watcher()

    w.reportFailure({ message: 'Network Error' })
    w.noteSuccess()

    expect(state).toEqual({ lost: false, attempts: 0 })
    await vi.advanceTimersByTimeAsync(15000)
    expect(probe).not.toHaveBeenCalled()
  })

  it('does nothing on a success while the connection was never lost', () => {
    const w = watcher()

    w.noteSuccess()

    expect(onChange).not.toHaveBeenCalled()
  })

  it('counts a probe that rejects as an attempt, then recovers on the next tick', async () => {
    probe.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(true)
    const w = watcher()

    w.reportFailure({ message: 'Network Error' })
    await vi.advanceTimersByTimeAsync(5000)
    expect(state).toEqual({ lost: true, attempts: 1 })

    await vi.advanceTimersByTimeAsync(5000)
    expect(state).toEqual({ lost: false, attempts: 0 })
  })

  it('a manual checkNow while a probe is in flight is ignored', async () => {
    let release
    probe.mockReturnValue(new Promise((resolve) => { release = resolve }))
    const w = watcher()

    w.reportFailure({ message: 'Network Error' })
    const first = w.checkNow()
    const second = w.checkNow()

    await expect(second).resolves.toBeUndefined()
    expect(probe).toHaveBeenCalledTimes(1)

    release(true)
    await first
    expect(state).toEqual({ lost: false, attempts: 0 })
  })

  it('a manual checkNow while the timer is already armed does not arm a second one', async () => {
    probe.mockResolvedValue(false)
    const w = watcher()

    w.reportFailure({ message: 'Network Error' })
    await w.checkNow()
    expect(state).toEqual({ lost: true, attempts: 1 })

    await vi.advanceTimersByTimeAsync(5000)
    expect(probe).toHaveBeenCalledTimes(2)
  })

  it('stop() clears the pending probe, and is harmless without a timer', async () => {
    probe.mockResolvedValue(false)
    const w = watcher()

    w.reportFailure({ message: 'Network Error' })
    w.stop()

    await vi.advanceTimersByTimeAsync(15000)
    expect(probe).not.toHaveBeenCalled()

    // no timer armed: nothing to clear, no error
    w.stop()
  })

  it('uses the global timers and the 5-second interval by default', async () => {
    probe.mockResolvedValue(false)
    // no setTimer/clearTimer/interval injected: the defaults (setTimeout/clearTimeout/5000)
    const w = createConnectionWatcher({ probe, onChange })

    w.reportFailure({ message: 'Network Error' })
    await vi.advanceTimersByTimeAsync(4999)
    expect(probe).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(probe).toHaveBeenCalledTimes(1)
    expect(state).toEqual({ lost: true, attempts: 1 })

    w.stop()
  })
})


describe('connection — the idle heartbeat', () => {
  let probe
  let onUnreachable

  beforeEach(() => {
    vi.useFakeTimers()
    probe = vi.fn()
    onUnreachable = vi.fn()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const heartbeat = (extra = {}) => startHeartbeat({ probe, onUnreachable, ...extra })

  it('probes every 30 seconds by default, silently while the server answers', async () => {
    probe.mockResolvedValue(true)
    const hb = heartbeat()

    await vi.advanceTimersByTimeAsync(29999)
    expect(probe).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(probe).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(30000)
    expect(probe).toHaveBeenCalledTimes(2)
    expect(onUnreachable).not.toHaveBeenCalled()

    hb.stop()
  })

  it('calls onUnreachable when an idle probe fails, and keeps ticking', async () => {
    probe.mockResolvedValue(false)
    const hb = heartbeat({ interval: 1000 })

    await vi.advanceTimersByTimeAsync(1000)
    expect(onUnreachable).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1000)
    expect(onUnreachable).toHaveBeenCalledTimes(2)

    hb.stop()
  })

  it('treats a probe that rejects as unreachable', async () => {
    probe.mockRejectedValue(new Error('boom'))
    const hb = heartbeat({ interval: 1000 })

    await vi.advanceTimersByTimeAsync(1000)
    expect(onUnreachable).toHaveBeenCalledTimes(1)

    hb.stop()
  })

  it('stop() clears the pending probe', async () => {
    probe.mockResolvedValue(true)
    const hb = heartbeat({ interval: 1000 })

    hb.stop()
    await vi.advanceTimersByTimeAsync(60000)

    expect(probe).not.toHaveBeenCalled()
  })

  it('a heartbeat stopped while its probe is in flight does not rearm', async () => {
    let release
    probe.mockReturnValue(new Promise((resolve) => { release = resolve }))
    const hb = heartbeat({ interval: 1000 })

    await vi.advanceTimersByTimeAsync(1000)
    expect(probe).toHaveBeenCalledTimes(1)

    hb.stop() // no timer armed at this moment: only the in-flight probe remains
    release(true)
    await Promise.resolve()
    await Promise.resolve()

    await vi.advanceTimersByTimeAsync(10000)
    expect(probe).toHaveBeenCalledTimes(1)
  })

  it('uses the global timers by default', async () => {
    probe.mockResolvedValue(true)
    const hb = startHeartbeat({ probe, onUnreachable })

    await vi.advanceTimersByTimeAsync(30000)
    expect(probe).toHaveBeenCalledTimes(1)

    hb.stop()
  })
})
