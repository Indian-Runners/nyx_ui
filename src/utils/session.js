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
