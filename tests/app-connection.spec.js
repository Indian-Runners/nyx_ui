// @vitest-environment jsdom
/**
 * `App.vue` — wiring of the connection modal.
 *
 * The interceptor hands every axios error to `reportConnectionError` and every answered call to
 * `reportApiSuccess`; the watcher of `utils/connection.js` is created lazily on the first loss
 * and its `onChange` drives `connectionLost` / `connectionAttempts`, the props of the modal.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/utils/connection', () => ({
  createConnectionWatcher: vi.fn(),
  probeServer: vi.fn(),
}))

import { createConnectionWatcher, probeServer } from '@/utils/connection'
import App from '@/App.vue'

function appSelf() {
  const self = {
    connectionLost: false,
    connectionAttempts: 0,
    connectionWatcher: null,
    $store: { state: { apiurl: 'api/v1/' } },
  }
  self.ensureConnectionWatcher = App.methods.ensureConnectionWatcher.bind(self)
  self.reportConnectionError = App.methods.reportConnectionError.bind(self)
  self.reportApiSuccess = App.methods.reportApiSuccess.bind(self)
  return self
}

describe('App — connection modal wiring', () => {
  let watcher

  beforeEach(() => {
    createConnectionWatcher.mockReset()
    probeServer.mockReset()
    watcher = { reportFailure: vi.fn(), noteSuccess: vi.fn(), stop: vi.fn() }
    createConnectionWatcher.mockReturnValue(watcher)
  })

  it('creates the watcher once, on the first loss, with the api url as probe target', () => {
    const self = appSelf()

    const first = self.ensureConnectionWatcher()
    const second = self.ensureConnectionWatcher()

    expect(first).toBe(watcher)
    expect(second).toBe(watcher)
    expect(createConnectionWatcher).toHaveBeenCalledTimes(1)

    const [{ probe, onChange }] = createConnectionWatcher.mock.calls[0]

    probe()
    expect(probeServer).toHaveBeenCalledWith(expect.anything(), 'api/v1/')

    onChange({ lost: true, attempts: 2 })
    expect(self.connectionLost).toBe(true)
    expect(self.connectionAttempts).toBe(2)

    onChange({ lost: false, attempts: 0 })
    expect(self.connectionLost).toBe(false)
    expect(self.connectionAttempts).toBe(0)
  })

  it('hands the axios error to the watcher when the connection drops', () => {
    const self = appSelf()
    const error = { message: 'Network Error' }

    self.reportConnectionError(error)

    expect(watcher.reportFailure).toHaveBeenCalledWith(error)
  })

  it('reports a successful call only when a watcher exists', () => {
    const self = appSelf()

    self.reportApiSuccess() // never lost: nothing to tell
    expect(watcher.noteSuccess).not.toHaveBeenCalled()

    self.reportConnectionError({ message: 'Network Error' })
    self.reportApiSuccess()
    expect(watcher.noteSuccess).toHaveBeenCalledTimes(1)
  })

  it('stops the watcher when the application unmounts', () => {
    const stop = vi.fn()
    const off = vi.fn()
    const self = {
      wsInterval: null,
      sessionTimer: null,
      connectionWatcher: { stop },
      $globalbus: { $off: off },
    }

    App.beforeUnmount.call(self)

    expect(stop).toHaveBeenCalled()
    expect(self.connectionWatcher).toBeNull()
    expect(off).toHaveBeenCalledWith('messagereceived')
  })
})
