// @vitest-environment jsdom
/**
 * Routing table.
 *
 * Three routes and one child route: fairly little code, but an entry lost here makes a screen
 * unreachable (the privacy notice in particular, which must stay public and available without an
 * account). The test checks what the router really resolves, not the shape of the file.
 */

import { describe, it, expect } from 'vitest'
import router from '@/router/router'
import store from '@/store/store.js'
import Login from '@/views/Login.vue'
import Privacy from '@/views/Privacy.vue'
import Main from '@/views/Main.vue'
import GenericComponent from '@/components/GenericComponent.vue'
import { LAST_APP_STORAGE_KEY, restoreSession } from '@/utils/session'

/**
 * The screen a route mounts, resolved through its async wrapper.
 *
 * Routes are declared with `defineAsyncComponent` (the views, and the generic component behind them,
 * used to be in the initial bundle), so `components.default` is no longer the component itself but
 * the wrapper that loads it. Resolving the loader keeps the test on what matters: this path mounts
 * that screen.
 */
async function screenOf(record) {
  const component = record.components.default
  if (!component.__asyncLoader) return component
  const module = await component.__asyncLoader()
  return module && module.default ? module.default : module
}

describe('router', () => {
  it('ouvre l\'ecran de connexion sur la racine', async () => {
    const resolved = router.resolve('/')

    expect(resolved.name).toBe('Login')
    expect(await screenOf(resolved.matched[0])).toBe(Login)
  })

  it('rend la notice de confidentialite joignable sans compte', async () => {
    const resolved = router.resolve('/privacy')

    expect(resolved.name).toBe('Privacy')
    expect(await screenOf(resolved.matched[0])).toBe(Privacy)
  })

  it('monte le cadre principal sur /main', async () => {
    const resolved = router.resolve('/main')

    expect(resolved.name).toBe('Main')
    expect(await screenOf(resolved.matched[0])).toBe(Main)
  })

  it('ouvre l\'application demandee comme enfant de /main', async () => {
    // This is the path `Login.vue` pushes after authentication (`/main/<rec_id>`).
    const resolved = router.resolve('/main/rec-1')

    expect(resolved.name).toBe('GenericComponent')
    expect(resolved.params.recid).toBe('rec-1')
    expect(resolved.matched).toHaveLength(2)
    expect(await screenOf(resolved.matched[1])).toBe(GenericComponent)
  })

  it('conserve le mode hash des URL existantes', () => {
    // Vue Router 3 used the hash; links already handed out (`/#/main/...`) must work.
    expect(router.options.history.base).toBeDefined()
    expect(router.options.history.createHref('/main/rec-1')).toContain('#/main/rec-1')
  })
})

/**
 * The session guard.
 *
 * A screen of the console is not mounted without a token: the frame, the header and the menu used to
 * be rendered first, and a token the API had dropped produced a console that looked signed in with
 * one failing table after another. The guard runs before anything is rendered.
 */
describe('router — session guard', () => {
  /** Puts the singleton back in a known state: these tests navigate the real router. */
  function session(token, redirection = null) {
    store.state.creds = token ? { token } : {}
    store.state.redirection = redirection
  }

  it('sends to the sign-in screen without a token, remembering the target', async () => {
    session(null)

    await router.push('/main/rec-1')

    expect(router.currentRoute.value.path).toBe('/')
    // Read by `Login.vue` after a successful sign-in: the user comes back to this page.
    expect(store.state.redirection).toBe('/main/rec-1')
  })

  it('opens the application when a token is held', async () => {
    session('tok-1')

    await router.push('/main/rec-1')

    expect(router.currentRoute.value.path).toBe('/main/rec-1')
    expect(router.currentRoute.value.params.recid).toBe('rec-1')
  })

  it('leaves the public pages reachable without a session', async () => {
    session(null)

    await router.push('/privacy')
    expect(router.currentRoute.value.path).toBe('/privacy')

    await router.push('/')
    expect(router.currentRoute.value.path).toBe('/')
  })

  it('does not touch the remembered page when the sign-in screen itself is opened', async () => {
    session(null, '/main/rec-9')

    await router.push('/')

    expect(router.currentRoute.value.path).toBe('/')
    expect(store.state.redirection).toBe('/main/rec-9')
  })

  it('refuses an application whose token is past its expiry', async () => {
    // `nyx_rest` publishes `cred.expires_at`: the moment Redis drops the token. Opening a page with
    // it would render a frame whose every call is refused.
    store.state.creds = { token: 'tok-old', expires_at: Math.floor(Date.now() / 1000) - 60 }
    store.state.redirection = null

    await router.push('/main/rec-1')

    expect(router.currentRoute.value.path).toBe('/')
    expect(store.state.redirection).toBe('/main/rec-1')
  })

  it('accepts an application whose token still has time', async () => {
    store.state.creds = { token: 'tok-new', expires_at: Math.floor(Date.now() / 1000) + 3600 }

    await router.push('/main/rec-1')

    expect(router.currentRoute.value.path).toBe('/main/rec-1')
  })

  /**
   * A second tab, a restored window or a bookmark: the token is still alive in Redis but the store
   * is empty, so the sign-in form used to come back on every one of them.
   */
  it('opens the remembered screen instead of the sign-in form when a session is live', async () => {
    store.state.creds = { token: 'tok-new', expires_at: Math.floor(Date.now() / 1000) + 3600 }
    store.state.menus = [{ category: 'Admin', submenus: [{ apps: [{ rec_id: 'rec-7' }] }] }]
    window.localStorage.setItem(LAST_APP_STORAGE_KEY, 'rec-7')

    await router.push('/')

    expect(router.currentRoute.value.path).toBe('/main/rec-7')
  })

  it('stays on the sign-in form when the remembered screen is not in the menus', async () => {
    store.state.creds = { token: 'tok-new', expires_at: Math.floor(Date.now() / 1000) + 3600 }
    store.state.menus = [{ category: 'Admin', submenus: [{ apps: [{ rec_id: 'rec-7' }] }] }]
    window.localStorage.setItem(LAST_APP_STORAGE_KEY, 'rec-gone')

    await router.push('/')

    expect(router.currentRoute.value.path).toBe('/')
    window.localStorage.removeItem(LAST_APP_STORAGE_KEY)
  })

  it('remembers the screen it opens, for the next tab', async () => {
    store.state.creds = { token: 'tok-new', expires_at: Math.floor(Date.now() / 1000) + 3600 }
    window.localStorage.removeItem(LAST_APP_STORAGE_KEY)

    await router.push('/main/rec-3')

    expect(window.localStorage.getItem(LAST_APP_STORAGE_KEY)).toBe('rec-3')
    window.localStorage.removeItem(LAST_APP_STORAGE_KEY)
  })

  it('ne renvoie pas une session a mot de passe provisoire vers son application', async () => {
    // Interrupted forced change, reloaded: the token is alive but the API refuses everything but
    // the password change. Opening the remembered application mounted a frame whose every call
    // answered MUST_CHANGE_PASSWORD, the interceptor pushed '/', and the guard sent it back.
    store.state.creds = {
      token: 'tok-new',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { mustResetPassword: true },
    }
    store.state.menus = [{ category: 'Admin', submenus: [{ apps: [{ rec_id: 'rec-7' }] }] }]
    window.localStorage.setItem(LAST_APP_STORAGE_KEY, 'rec-7')

    await router.push('/')

    expect(router.currentRoute.value.path).toBe('/')
    window.localStorage.removeItem(LAST_APP_STORAGE_KEY)
  })

  it('ramene a la connexion une application demandee avec un mot de passe provisoire', async () => {
    store.state.creds = {
      token: 'tok-new',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { mustResetPassword: true },
    }
    store.state.redirection = null
    store.state.forcePasswordChange = false

    await router.push('/main/rec-1')

    expect(router.currentRoute.value.path).toBe('/')
    expect(store.state.redirection).toBe('/main/rec-1')
    expect(store.state.forcePasswordChange).toBe(true)
  })

  it('garde la connexion sur un rechargement au milieu du changement obligatoire', async () => {
    // The whole reload path: the stored sign-in answer still carries the provisional flag, main.js
    // restores it, then the router resolves '/'. Before the fix the guard sent the caller to
    // nyxLastApp, whose /status answered MUST_CHANGE_PASSWORD, and the console bounced back.
    store.state.creds = { hasPrivilege: () => false }
    store.state.menus = []
    store.state.filteredmenus = []
    window.localStorage.setItem(
      'authResponse',
      JSON.stringify({
        data: {
          cred: {
            token: 'tok-prov',
            expires_at: Math.floor(Date.now() / 1000) + 3600,
            user: { login: 'alice', mustResetPassword: true, privileges: ['user'] },
          },
          menus: [{ category: 'Admin', submenus: [{ title: 'Users', apps: [{ rec_id: 'rec-7' }] }] }],
        },
      })
    )
    window.localStorage.setItem(LAST_APP_STORAGE_KEY, 'rec-7')
    expect(restoreSession(store, window.localStorage)).toBe(true)

    await router.push('/privacy')
    await router.push('/')

    expect(router.currentRoute.value.path).toBe('/')
    expect(store.state.creds.user.mustResetPassword).toBe(true)
    window.localStorage.clear()
  })
})
