// @vitest-environment jsdom
/**
 * `App.reportApiError` — what the console says about a refused call.
 *
 * Every API answer carrying an `error` goes through here from the axios interceptor. Two codes are
 * handled apart: a lost token logs out, and `ACCOUNT_INACTIVE` stays silent because the sign-in route
 * already sent the user to the page that explains it — a red toast with the raw code on top of that
 * page is noise, not information.
 */

import { describe, it, expect, vi } from 'vitest'

import App from '@/App.vue'

/** The methods taken on their own: the component only needs `$route`, `$notify` and `$store`. */
function reporting(at = '/main/x') {
  const notify = vi.fn()
  const commit = vi.fn()
  const push = vi.fn()
  const self = {
    $notify: notify,
    $route: { path: at, fullPath: at },
    $store: { commit, state: {} },
    $router: { push },
    logoutDebounce: vi.fn(),
  }
  // bound after the object exists: `self` inside the literal would be read before its own init
  self.endInactiveSession = App.methods.endInactiveSession.bind(self)
  self.endThrottledSession = App.methods.endThrottledSession.bind(self)
  const report = App.methods.reportApiError.bind(self)
  return { report, notify, commit, push, self }
}

describe('reportApiError', () => {
  it('says nothing about an empty error', () => {
    const { report, notify } = reporting()

    report({ error: '' })
    report(null)

    expect(notify).not.toHaveBeenCalled()
  })

  it('stays silent on the sign-in screen: the login route already left for /inactive', () => {
    const { report, notify, push } = reporting('/')

    report({ error: 'ACCOUNT_INACTIVE' })

    expect(notify).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
  })

  it('ends a live session instead of showing the raw code', () => {
    // an administrator disabled the account while it was open: the store goes, the page explains
    const { report, notify, commit, push } = reporting('/main/rec-users')

    report({ error: 'ACCOUNT_INACTIVE' })

    expect(notify).not.toHaveBeenCalled()
    expect(commit).toHaveBeenCalledWith({ type: 'logout', data: {} })
    expect(push).toHaveBeenCalledWith('/inactive')
  })

  it('does not push twice when the console is already on the page', () => {
    const { report, commit, push } = reporting('/inactive')

    report({ error: 'ACCOUNT_INACTIVE' })

    expect(commit).toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
  })

  it('logs out on a lost token instead of shouting', () => {
    for (const error of ['UNKNOWN_TOKEN', 'NO_TOKEN']) {
      const { report, notify, self } = reporting()
      report({ error })
      expect(notify).not.toHaveBeenCalled()
      expect(self.logoutDebounce).toHaveBeenCalledWith(true)
    }
  })

  it('logs out on a 401 that carries no readable code', () => {
    // nginx, a proxy or the page served during a redeploy answer 401 with HTML: the console must
    // not stay on a screen whose every call is refused just because `error` is missing.
    for (const payload of [undefined, null, '', '<html>401 Authorization Required</html>']) {
      const { report, self } = reporting()
      report(payload, 401)
      expect(self.logoutDebounce).toHaveBeenCalledWith(true)
    }
  })

  it('says nothing when the API is unreachable', () => {
    // no response at all: a network failure is not a session refusal, and no code is invented
    const { report, notify, self } = reporting()
    report(undefined, undefined)
    expect(self.logoutDebounce).not.toHaveBeenCalled()
    expect(notify).not.toHaveBeenCalled()
  })

  it('stays quiet once the sign-out is under way', () => {
    // The burst of refusals that follows a lost session lands while the debounced sign-out is still
    // pending, and then after the route has changed: one sign-out, one message, not one per table.
    const { report, notify, self } = reporting('/main/x')
    self.sessionEnding = true

    report({ error: 'UNKNOWN_TOKEN' }, 401)

    expect(self.logoutDebounce).not.toHaveBeenCalled()
    expect(notify).not.toHaveBeenCalled()
  })

  it('opens the change panel on a provisional password instead of a raw code', () => {
    // The token is still good: the session is interrupted, not ended.
    const { report, notify, push, commit, self } = reporting('/main/rec-1')

    report({ error: 'MUST_CHANGE_PASSWORD' }, 403)

    expect(notify).not.toHaveBeenCalled()
    expect(commit).not.toHaveBeenCalled()
    expect(push).toHaveBeenCalledWith('/')
    expect(self.$store.state.forcePasswordChange).toBe(true)
    // remember where the session was interrupted, for the trip back
    expect(self.$store.state.redirection).toBe('/main/rec-1')
    expect(self.logoutDebounce).not.toHaveBeenCalled()
  })

  it('does not reopen the panel when the console is already on the sign-in screen', () => {
    const { report, push } = reporting('/')

    report({ error: 'MUST_CHANGE_PASSWORD' }, 403)

    expect(push).not.toHaveBeenCalled()
  })

  it('reports any other refusal', () => {
    const { report, notify } = reporting()

    report({ error: 'NO_PRIVILEGE' })

    expect(notify).toHaveBeenCalledTimes(1)
    expect(notify.mock.calls[0][0]).toMatchObject({ type: 'error', message: 'NO_PRIVILEGE' })
  })
})
