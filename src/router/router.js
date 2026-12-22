import { defineAsyncComponent } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'

import { flushRegistrations } from '@/utils/vue3shim'
import {
  needsSession,
  sessionIsLive,
  sessionNeedsPassword,
  signInLocation,
  rememberedApp,
  rememberApp,
  hasApp,
} from '@/utils/session'
import store from '@/store/store'

/**
 * A route component, with what its module registers.
 *
 * The views register the components they use (`Main.vue` calls `registerComponent('Apps', apps)` and
 * thirty others) at import time, through `@/utils/vue3shim`. While everything was imported at
 * startup, the queue was flushed once before mount — with the routes loaded on demand, those
 * registrations arrive *after* that flush, and `<apps>` / `<logout>` rendered as unknown elements:
 * the app button and the avatar disappeared from the header.
 *
 * So the flush happens per module, before the component is handed to the router.
 */
function route(loader) {
  return defineAsyncComponent(async () => {
    const module = await loader()
    flushRegistrations()
    return module
  })
}

// Each route is loaded when it is visited: before, the four views *and* the generic component
// (which drags the tables, Kibana, Grafana and the editors behind it) were imported at startup, so
// the login screen downloaded the whole console.
const Login = route(() => import('../views/Login.vue'))
const Main = route(() => import('../views/Main.vue'))
const Privacy = route(() => import('../views/Privacy.vue'))
const OAuth = route(() => import('../views/OAuth.vue'))
const Inactive = route(() => import('../views/Inactive.vue'))
const GenericComponent = route(() => import('../components/GenericComponent.vue'))
// import User from '../components/User.vue'
// import Config from '../components/Config.vue'
// import Loading from "@/components/Loading";


/**
 * GitHub returns to `/oauth?code=…`: an OAuth `redirect_uri` cannot carry a fragment, so the
 * return lands on a path, while this router is in hash mode. Without this forward, the
 * console would start on `/`, mount the login screen, and the session would never be
 * completed. The query travels in the fragment, which stays in the browser.
 */
export function normalizeOAuthLocation(win) {
  const w = win || (typeof window !== 'undefined' ? window : null)
  if (!w || !w.location) return
  const path = w.location.pathname.replace(/\/+$/, '')
  if (path !== '/oauth' || w.location.hash) return
  w.history.replaceState(null, '', '/#/oauth' + w.location.search)
}

normalizeOAuthLocation()

const router = createRouter({
  // Vue Router 3 used hash mode by default; it is kept so that the existing URLs (/  #/main)
  // keep working.
  history: createWebHashHistory(process.env.BASE_URL),
  routes: [
    {
      path: '/',
      name: 'Login',
      component: Login
    },
    {
      // Public page: the notice must be readable before having an account.
      path: '/privacy',
      name: 'Privacy',
      component: Privacy
    },
    {
      // Where an inactive account lands: the account exists and its password is right, it is the
      // account that is disabled — the sign-in form cannot help it.
      path: '/inactive',
      name: 'Inactive',
      component: Inactive
    },
    {
      // Landing page of the GitHub sign-in (`?code=…&state=…`). A sibling of `/main`, never a
      // child: a child would inherit the authenticated shell and render the menu of a session
      // that does not exist yet. The path is the `GITHUB_REDIRECT_URI` configured on the API.
      path: '/oauth',
      name: 'OAuth',
      component: OAuth
    },
    {
      path: '/main',
      name: 'Main',
      component: Main,
      children: [
        // {
        //   path: ':category/:subcategory',
        //   name: 'GenericComponent',
        //   component: GenericComponent          
        // },
        {
          path: ':recid',
          name: 'GenericComponent',
          component: GenericComponent          
        },
      ]
    }
  ]
})

/**
 * A screen that needs a session is not mounted without one.
 *
 * Until now the only check was the `status` call made by `Main.vue` once it was created: the frame,
 * the header and the menu had already been rendered, so a token the API had dropped — 24 h in Redis,
 * or revoked when an administrator cut the session — produced a console that looked signed in and
 * tables that failed one after the other. A guard runs before anything is rendered, and it is the
 * answer to the reload: the URL of a screen kept in the browser no longer opens it.
 *
 * The target is remembered in `state.redirection`, which `Login.vue` reads and clears after a
 * successful sign-in: the user comes back to the page they were on instead of the first application
 * of the menu.
 *
 * A token past its `expires_at` — the moment `nyx_rest` drops it in Redis — counts as no session:
 * the API would refuse every call of the page, so the page is not mounted.
 */
/**
 * The screen the guard sends an already signed-in caller to: the one left last time, as long as the
 * restored menus still offer it.
 */
function landingScreen(state) {
  const recId = rememberedApp();
  return recId && hasApp(state.menus, recId) ? '/main/' + recId : null;
}

/**
 * A provisional password keeps the sign-in screen as its destination.
 *
 * The token is alive — `sessionIsLive` says so — but the API refuses everything except the password
 * change. Sending `/` to the remembered application mounted a frame whose every call answered
 * `MUST_CHANGE_PASSWORD`, the interceptor pushed `/` again, and the guard sent it back to the
 * application: a round trip that never rendered the change panel, only a blank console. A reload
 * in the middle of the forced change landed there every time.
 */
router.beforeEach((to) => {
  const throttled = sessionNeedsPassword(store.state);
  if (!needsSession(to.path)) {
    // The sign-in screen, opened while the browser holds a live session: that session came from
    // another tab or from a previous window, and the answer is the console — not a second form.
    if (to.path === '/' && sessionIsLive(store.state) && !throttled) {
      return landingScreen(store.state) || true;
    }
    return true;
  }
  if (sessionIsLive(store.state)) {
    if (throttled) {
      // The change panel of `Login.vue` opens on `forcePasswordChange`; the screen the caller
      // asked for is kept in `redirection` so the panel returns to it once the password is stored.
      store.state.forcePasswordChange = true;
      return signInLocation(store.state, to.fullPath);
    }
    return true;
  }
  return signInLocation(store.state, to.fullPath);
});

/** Remembers the application of each screen opened, so the next tab can land on it. */
router.afterEach((to) => {
  const target = String(to.path || '');
  if (target.indexOf('/main/') === 0) rememberApp(target.slice('/main/'.length));
});

export default router
