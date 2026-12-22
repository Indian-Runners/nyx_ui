/**
 * What a refused answer says about the session — the one place that decides it.
 *
 * Two surfaces need the same answer and used to disagree: the axios interceptor of `App.vue`, which
 * reads the refusals that land, and the router, which mounts a screen before any call is made. The
 * interceptor only ever looked at the body of an answer carrying an `error` field, so a session the
 * API had already dropped went on being displayed: the frame rendered, each table failed on its own,
 * and nothing took the user back to the sign-in screen.
 */

/** The session is gone: the token is unknown or was never sent. Sign in again. */
export const SESSION_REFUSED = 'session';

/** The account was disabled: the page that explains it, not the sign-in form. */
export const SESSION_INACTIVE = 'inactive';

/** The password is provisional (`MUST_CHANGE_PASSWORD`): everything but the change route is refused. */
export const SESSION_PASSWORD = 'password';

/**
 * The codes `nyx_rest` answers with, and what they mean for the console.
 *
 * Since 3.22.23 they travel with an HTTP status as well (401 for the two token refusals and for the
 * disabled account, 403 for `MUST_CHANGE_PASSWORD` and `NO_PRIVILEGE`), but the body keeps its shape
 * so that a client reading it — like this one — keeps working.
 */
const REFUSAL_KINDS = {
  NO_TOKEN: SESSION_REFUSED,
  UNKNOWN_TOKEN: SESSION_REFUSED,
  ACCOUNT_INACTIVE: SESSION_INACTIVE,
  MUST_CHANGE_PASSWORD: SESSION_PASSWORD,
};

/**
 * What a refused answer says about the session, or `null` when it says nothing about it.
 *
 * The status is read as well as the body, because the refusal does not always come from the API:
 * nginx, a proxy in front of it or the page served during a redeploy answer 401 with HTML, and
 * `error` is then undefined. A 401 always means the token was not accepted — whatever it carries,
 * the console must not stay on a screen whose every call will be refused.
 *
 * `NO_PRIVILEGE` (403) is deliberately *not* a session refusal: the caller is signed in, the screen
 * or the action is not open to them, and that is a message, not a way out.
 */
export function refusalKind(data, status) {
  const code = (data && data.error) || '';
  if (REFUSAL_KINDS[code]) return REFUSAL_KINDS[code];
  if (status === 401) return SESSION_REFUSED;
  return null;
}

/** The token the console holds, or `null`. `logout` leaves `creds` empty, not missing. */
export function sessionToken(state) {
  return (state && state.creds && state.creds.token) || null;
}

/**
 * When the session ends, in epoch milliseconds, or `null` when the API did not say.
 *
 * `nyx_rest` 3.23.1 publishes `cred.expires_at` (epoch seconds) with the token: the moment Redis
 * drops it. A console signed in before that field existed has none, and must keep working exactly
 * as it did — the refusal of the first call still ends its session.
 */
export function sessionExpiry(state) {
  const seconds = state && state.creds && state.creds.expires_at;
  if (!seconds) return null;
  const millis = Number(seconds) * 1000;
  return isFinite(millis) ? millis : null;
}

/**
 * Whether the console holds a session it may render a screen with.
 *
 * The expiry is the API's, not the browser clock's opinion: a token past its `expires_at` is one
 * Redis has already dropped, so a page opened with it would render a frame whose every call is
 * refused. Checked by the route guard before anything mounts, and by the timer `App.vue` arms.
 */
export function sessionIsLive(state, now) {
  if (!sessionToken(state)) return false;
  const expiry = sessionExpiry(state);
  if (expiry === null) return true;
  return expiry > (now === undefined ? Date.now() : now);
}

/**
 * Whether the password is still provisional (`MUST_CHANGE_PASSWORD`).
 *
 * The flag travels on the user document of the sign-in answer (`cred.user.mustResetPassword`),
 * and therefore survives a reload through `localStorage.authResponse`. While it is set, the token
 * only opens the password change and the logout: the console must show the change panel, and the
 * route guard must not send `/#/` to a screen that answers `MUST_CHANGE_PASSWORD` to every call.
 */
export function sessionNeedsPassword(state) {
  const user = state && state.creds && state.creds.user;
  return !!(user && user.mustResetPassword === true);
}

/** The screens that cannot be rendered — nor even framed — without a session. */
export function needsSession(path) {
  const target = String(path || '');
  return target === '/main' || target.indexOf('/main/') === 0;
}

/**
 * Where to send a caller that needs a session and has none: the sign-in screen, the target being
 * remembered in `state.redirection` for `Login.vue` to read once the sign-in succeeds.
 */
export function signInLocation(state, fullPath) {
  if (state && fullPath && fullPath !== '/') {
    state.redirection = fullPath;
  }
  return '/';
}

/** Where `Login.vue` writes the answer of a successful sign-in. Shared by every tab of the origin. */
export const SESSION_STORAGE_KEY = 'authResponse';

/** The screen a session was last on, so a new tab can land there instead of on the sign-in form. */
export const LAST_APP_STORAGE_KEY = 'nyxLastApp';

/** `window.localStorage`, or `null` where it is refused (private mode, blocked cookies). */
function storageOf(storage) {
  if (storage) return storage;
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch (e) {
    return null;
  }
}

/**
 * The `data` of the answer a previous sign-in left in localStorage, or `null`.
 *
 * `Login.vue` has always written that answer to localStorage, but only `Main.vue` read it — on a
 * screen the route guard refuses to mount without a session. So a second tab, a bookmark or a
 * window reopened on `/#/main/…` all landed on the sign-in form while the token was still alive in
 * Redis, and the user signed in again for nothing. The guard now asks this before mounting.
 *
 * `null` when there is nothing usable: no storage, no key, unreadable JSON, no token, or a token
 * past the `expires_at` the API published with it. A token **without** `expires_at` is restored —
 * it comes from a session opened before `nyx_rest` sent that field, and the first refused call
 * still ends it.
 */
export function storedSessionData(storage, now) {
  const store = storageOf(storage);
  if (!store) return null;
  let raw = null;
  try {
    raw = store.getItem(SESSION_STORAGE_KEY);
  } catch (e) {
    return null;
  }
  if (!raw) return null;
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return null;
  }
  const data = parsed && parsed.data;
  if (!data || !data.cred || !data.cred.token) return null;
  const seconds = data.cred.expires_at;
  if (seconds) {
    const expiry = Number(seconds) * 1000;
    const moment = now === undefined ? Date.now() : now;
    if (isFinite(expiry) && expiry <= moment) return null;
  }
  return data;
}

/**
 * Puts a stored session back into the store, before the router mounts.
 *
 * Commits the same `login` mutation a sign-in uses, so the menus, the privileges, the theme and
 * `hasPrivilege` come from one code path. Returns whether a session was restored; `main.js` calls
 * it once at boot. Nothing is validated here: `Main.vue` asks the API for `/status` and a refused
 * token ends the session through the interceptor, exactly as it does today.
 */
export function restoreSession(store, storage, now) {
  const data = storedSessionData(storage, now);
  if (!data) return false;
  store.commit('login', { data });
  return true;
}

/**
 * The password was chosen: the stored sign-in answer stops saying it was provisional.
 *
 * `restoreSession` rebuilds the store from `localStorage.authResponse` at boot, so a flag left
 * there reopened the change panel on every reload after a change that had in fact been stored —
 * and the guard would have refused `/main/*` on a token the API no longer throttles.
 */
export function markPasswordChosen(storage) {
  const store = storageOf(storage);
  if (!store) return;
  try {
    const raw = store.getItem(SESSION_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    const user = parsed && parsed.data && parsed.data.cred && parsed.data.cred.user;
    if (!user) return;
    user.mustResetPassword = false;
    store.setItem(SESSION_STORAGE_KEY, JSON.stringify(parsed));
  } catch (e) {
    /* unreadable or refused storage: the in-memory flag is what the guard reads */
  }
}

/** The application a session was last on, or `null`. */
export function rememberedApp(storage) {
  const store = storageOf(storage);
  if (!store) return null;
  try {
    const value = store.getItem(LAST_APP_STORAGE_KEY);
    return value ? String(value) : null;
  } catch (e) {
    return null;
  }
}

/** Remembers the application of the current screen, for the next tab or the next window. */
export function rememberApp(recId, storage) {
  const store = storageOf(storage);
  if (!store || !recId) return;
  try {
    store.setItem(LAST_APP_STORAGE_KEY, String(recId));
  } catch (e) {
    /* a storage that refuses the write must not break the navigation */
  }
}

/**
 * Whether the restored menus still offer that application.
 *
 * The remembered id survives a privilege change: opening it blindly would mount a screen the API
 * refuses on every call, so the guard falls back to the sign-in screen instead.
 */
export function hasApp(menus, recId) {
  if (!recId || !Array.isArray(menus)) return false;
  for (const menu of menus) {
    const submenus = (menu && menu.submenus) || [];
    for (const submenu of submenus) {
      const apps = (submenu && submenu.apps) || [];
      for (const app of apps) {
        if (app && app.rec_id === recId) return true;
      }
    }
  }
  return false;
}
