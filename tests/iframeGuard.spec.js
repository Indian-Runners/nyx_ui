/**
 * An embedded tool refused by nginx: what the screen reads in the frame and what it does with it.
 *
 * `utils/iframeGuard` recognises nginx's error page inside the same-origin iframe; the mixin asks
 * `/api/v1/status` whether the session behind it is still alive — dead token: the interceptor of
 * `App.vue` signs out, live token: the screen says access is refused and offers a retry.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('axios', () => ({ default: { get: vi.fn() } }))

import axios from 'axios'

import { IFRAME_REFUSAL_STATUSES, nginxRefusalStatus } from '@/utils/iframeGuard'
import mixin from '@/mixins/iframeGuard'

/** What openresty answers in an iframe: `<title>405 Not Allowed</title>` over a signed body. */
function nginxPage(status, signature = 'openresty') {
  return { title: `${status} Not Allowed`, body: { textContent: `${status} Not Allowed\n${signature}` } }
}

describe('nginxRefusalStatus', () => {
  it('reads the status of an openresty error page', () => {
    expect(nginxRefusalStatus(nginxPage(405))).toBe(405)
  })

  it('accepts every status the session guards answer with, and the plain nginx signature', () => {
    for (const status of IFRAME_REFUSAL_STATUSES) {
      expect(nginxRefusalStatus(nginxPage(status, 'nginx'))).toBe(status)
    }
  })

  it('ignores anything that is not an nginx page', () => {
    expect(nginxRefusalStatus(null)).toBe(null)
    expect(nginxRefusalStatus(undefined)).toBe(null)
    expect(nginxRefusalStatus({ title: 'Grafana', body: { textContent: 'Grafana' } })).toBe(null)
    // a title starting with a number, but not a status
    expect(nginxRefusalStatus({ title: '2024 report', body: { textContent: 'Grafana' } })).toBe(null)
  })

  it('ignores a status nginx answers that is not a session refusal', () => {
    expect(nginxRefusalStatus(nginxPage(404))).toBe(null)
    expect(nginxRefusalStatus(nginxPage(500))).toBe(null)
  })

  it('requires the nginx signature: a tool page with a status-like title is not a refusal', () => {
    expect(nginxRefusalStatus({ title: '405 Not Allowed', body: { textContent: 'Grafana' } })).toBe(null)
  })

  it('answers null when the document cannot be read', () => {
    expect(nginxRefusalStatus({ title: '405 Not Allowed' })).toBe(null)
    const hostile = {
      get title() {
        throw new Error('cross-origin')
      },
    }
    expect(nginxRefusalStatus(hostile)).toBe(null)
    expect(nginxRefusalStatus({})).toBe(null)
  })
})

describe('iframeGuard mixin', () => {
  /** The screen methods on a plain object: the only collaborators are the store and `$refs`. */
  function screen({ token = 'tok' } = {}) {
    const self = {
      ...mixin.data(),
      $store: { state: { creds: { token } }, getters: { apiurl: '/api/v1/' } },
      $refs: {},
    }
    self.onIframeLoad = mixin.methods.onIframeLoad.bind(self)
    self.handleIframeDocument = mixin.methods.handleIframeDocument.bind(self)
    self.retryIframe = mixin.methods.retryIframe.bind(self)
    return self
  }

  beforeEach(() => {
    axios.get.mockReset()
  })

  it('asks the API who is right when the frame was refused and the session is alive', async () => {
    axios.get.mockResolvedValue({ status: 200, data: { error: '' } })
    const self = screen()

    await self.handleIframeDocument(nginxPage(405))

    expect(axios.get).toHaveBeenCalledWith('/api/v1/status?token=tok')
    expect(self.iframeRefused).toBe(true)
  })

  it('says nothing over the frame when the API refuses the token: App.vue signs out', async () => {
    axios.get.mockRejectedValue({ response: { status: 401, data: { error: 'UNKNOWN_TOKEN' } } })
    const self = screen()

    await self.handleIframeDocument(nginxPage(406))

    expect(self.iframeRefused).toBe(false)
  })

  it('does not show the refusal on any other error answer', async () => {
    axios.get.mockResolvedValue({ status: 200, data: { error: 'NO_PRIVILEGE' } })
    const self = screen()
    await self.handleIframeDocument(nginxPage(403))

    axios.get.mockResolvedValue({ status: 500, data: null })
    await self.handleIframeDocument(nginxPage(409))

    expect(self.iframeRefused).toBe(false)
  })

  it('leaves a real dashboard alone and clears a previous refusal', async () => {
    axios.get.mockResolvedValue({ status: 200, data: { error: '' } })
    const self = screen()
    self.iframeRefused = true

    await self.handleIframeDocument({ title: 'Grafana', body: { textContent: 'Grafana' } })

    expect(axios.get).not.toHaveBeenCalled()
    expect(self.iframeRefused).toBe(false)
  })

  it('does not call the API without a token', async () => {
    const self = screen({ token: null })

    await self.handleIframeDocument(nginxPage(405))

    expect(axios.get).not.toHaveBeenCalled()
    expect(self.iframeRefused).toBe(false)
  })

  it('reads the document of the frame on load, and survives an unreadable one', () => {
    axios.get.mockResolvedValue({ status: 200, data: { error: '' } })
    const self = screen()
    self.$refs.iframeContent = { contentDocument: nginxPage(405) }

    self.onIframeLoad()
    expect(axios.get).toHaveBeenCalledTimes(1)

    self.$refs = {}
    self.onIframeLoad()

    const hostile = {}
    Object.defineProperty(hostile, 'iframeContent', {
      get() {
        return {
          get contentDocument() {
            throw new Error('cross-origin')
          },
        }
      },
    })
    self.$refs = hostile
    expect(() => self.onIframeLoad()).not.toThrow()
  })

  it('remounts the frame on retry', () => {
    const self = screen()
    self.iframeRefused = true

    self.retryIframe()

    expect(self.iframeRefused).toBe(false)
    expect(self.iframeReloadKey).toBe(1)
  })
})
