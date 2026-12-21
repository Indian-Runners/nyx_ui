// @vitest-environment jsdom
/**
 * `App.vue` — wiring of the connection supervision.
 *
 * The console starts, in `created`, a watcher (the modal + its 5-second retry loop), an idle
 * heartbeat probe every 30 seconds — so a network that dies while the user makes no API call is
 * noticed — and the browser's `offline`/`online` listeners. The interceptor keeps feeding the
 * watcher: every axios error to `reportConnectionError`, every answered call to
 * `reportApiSuccess`. `beforeUnmount` stops the timers and removes the listeners.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/utils/connection', () => ({
  createConnectionWatcher: vi.fn(),
  probeServer: vi.fn(),
  startHeartbeat: vi.fn(),
}))

import { createConnectionWatcher, probeServer, startHeartbeat } from '@/utils/connection'
import App from '@/App.vue'

function appSelf() {
  const self = {
    connectionLost: false,
    connectionAttempts: 0,
    connectionWatcher: null,
    connectionHeartbeat: null,
    browserOfflineHandler: null,
    browserOnlineHandler: null,
    $store: { state: { apiurl: 'api/v1/' } },
  }
  self.startConnectionWatch = App.methods.startConnectionWatch.bind(self)
  self.reportConnectionError = App.methods.reportConnectionError.bind(self)
  self.reportApiSuccess = App.methods.reportApiSuccess.bind(self)
  return self
}

describe('App — connection supervision wiring', () => {
  let watcher
  let heartbeat

  beforeEach(() => {
    createConnectionWatcher.mockReset()
    probeServer.mockReset()
    startHeartbeat.mockReset()
    watcher = { reportFailure: vi.fn(), noteSuccess: vi.fn(), checkNow: vi.fn(), stop: vi.fn() }
    heartbeat = { stop: vi.fn() }
    createConnectionWatcher.mockReturnValue(watcher)
    startHeartbeat.mockReturnValue(heartbeat)
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
  })

  afterEach(() => {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
  })

  it('starts the watcher, the heartbeat and the browser listeners exactly once', () => {
    const self = appSelf()

    const first = self.startConnectionWatch()
    const second = self.startConnectionWatch()

    expect(first).toBe(watcher)
    expect(second).toBe(watcher)
    expect(createConnectionWatcher).toHaveBeenCalledTimes(1)
    expect(startHeartbeat).toHaveBeenCalledTimes(1)
    expect(self.connectionHeartbeat).toBe(heartbeat)

    const [{ probe, onChange }] = createConnectionWatcher.mock.calls[0]
    probe()
    expect(probeServer).toHaveBeenCalledWith(expect.anything(), 'api/v1/')
    onChange({ lost: true, attempts: 2 })
    expect(self.connectionLost).toBe(true)
    expect(self.connectionAttempts).toBe(2)

    const [{ probe: beatProbe, onUnreachable }] = startHeartbeat.mock.calls[0]
    beatProbe()
    expect(probeServer).toHaveBeenCalledTimes(2)
    onUnreachable()
    expect(watcher.reportFailure).toHaveBeenCalledWith(expect.any(Error))

    window.removeEventListener('offline', self.browserOfflineHandler)
    window.removeEventListener('online', self.browserOnlineHandler)
  })

  it('shows the modal at once on the browser offline event and probes again when online returns', () => {
    const self = appSelf()
    self.startConnectionWatch()

    window.dispatchEvent(new Event('offline'))
    expect(watcher.reportFailure).toHaveBeenCalledTimes(1)
    expect(watcher.reportFailure.mock.calls[0][0]).toBeInstanceOf(Error)

    window.dispatchEvent(new Event('online'))
    expect(watcher.checkNow).toHaveBeenCalledTimes(1)

    window.removeEventListener('offline', self.browserOfflineHandler)
    window.removeEventListener('online', self.browserOnlineHandler)
  })

  it('reports the loss immediately when the console opens with no network', () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    const self = appSelf()

    self.startConnectionWatch()

    expect(watcher.reportFailure).toHaveBeenCalledTimes(1)
    window.removeEventListener('offline', self.browserOfflineHandler)
    window.removeEventListener('online', self.browserOnlineHandler)
  })

  it('hands the axios error to the watcher when the connection drops', () => {
    const self = appSelf()
    const error = { message: 'Network Error' }

    self.reportConnectionError(error)

    expect(createConnectionWatcher).toHaveBeenCalledTimes(1)
    expect(watcher.reportFailure).toHaveBeenCalledWith(error)
    window.removeEventListener('offline', self.browserOfflineHandler)
    window.removeEventListener('online', self.browserOnlineHandler)
  })

  it('reports a successful call only when a watcher exists', () => {
    const self = appSelf()

    self.reportApiSuccess() // never started: nothing to tell
    expect(watcher.noteSuccess).not.toHaveBeenCalled()

    self.startConnectionWatch()
    self.reportApiSuccess()
    expect(watcher.noteSuccess).toHaveBeenCalledTimes(1)
    window.removeEventListener('offline', self.browserOfflineHandler)
    window.removeEventListener('online', self.browserOnlineHandler)
  })

  it('stops the timers and removes the listeners when the application unmounts', () => {
    const stopWatcher = vi.fn()
    const stopHeartbeat = vi.fn()
    const off = vi.fn()
    const offlineHandler = vi.fn()
    const onlineHandler = vi.fn()
    const remove = vi.spyOn(window, 'removeEventListener')
    const self = {
      wsInterval: null,
      sessionTimer: null,
      connectionWatcher: { stop: stopWatcher },
      connectionHeartbeat: { stop: stopHeartbeat },
      browserOfflineHandler: offlineHandler,
      browserOnlineHandler: onlineHandler,
      $globalbus: { $off: off },
    }

    App.beforeUnmount.call(self)

    expect(stopHeartbeat).toHaveBeenCalled()
    expect(stopWatcher).toHaveBeenCalled()
    expect(self.connectionWatcher).toBeNull()
    expect(self.connectionHeartbeat).toBeNull()
    expect(remove).toHaveBeenCalledWith('offline', offlineHandler)
    expect(remove).toHaveBeenCalledWith('online', onlineHandler)
    expect(self.browserOfflineHandler).toBeNull()
    expect(self.browserOnlineHandler).toBeNull()
    expect(off).toHaveBeenCalledWith('messagereceived')
    remove.mockRestore()
  })

  it('beforeUnmount is harmless when nothing was started', () => {
    const self = { wsInterval: null, sessionTimer: null, $globalbus: { $off: vi.fn() } }

    expect(() => App.beforeUnmount.call(self)).not.toThrow()
  })
})
