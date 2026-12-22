/**
 * `utils/session.js` — what a refused answer says about the session.
 *
 * Two surfaces read this: the axios interceptor of `App.vue`, and the route guard. They used to
 * disagree — the interceptor only read a body carrying `error`, the guard did not exist — and a
 * session the API had dropped went on being displayed. The cases below are the ones the API and the
 * things in front of it actually produce.
 */

import { describe, it, expect } from 'vitest'

import {
  refusalKind,
  sessionToken,
  sessionExpiry,
  sessionIsLive,
  sessionNeedsPassword,
  needsSession,
  signInLocation,
  storedSessionData,
  restoreSession,
  markPasswordChosen,
  rememberedApp,
  rememberApp,
  hasApp,
  SESSION_STORAGE_KEY,
  LAST_APP_STORAGE_KEY,
  SESSION_INACTIVE,
  SESSION_PASSWORD,
  SESSION_REFUSED,
} from '@/utils/session'

describe('refusalKind', () => {
  it('reads the two token refusals as a lost session', () => {
    expect(refusalKind({ error: 'NO_TOKEN' })).toBe(SESSION_REFUSED)
    expect(refusalKind({ error: 'UNKNOWN_TOKEN' })).toBe(SESSION_REFUSED)
  })

  it('separates the disabled account from the lost session', () => {
    // The page that explains the account is the destination, not the sign-in form.
    expect(refusalKind({ error: 'ACCOUNT_INACTIVE' })).toBe(SESSION_INACTIVE)
  })

  it('names a provisional password, whose token is still good', () => {
    expect(refusalKind({ error: 'MUST_CHANGE_PASSWORD' }, 403)).toBe(SESSION_PASSWORD)
  })

  it('leaves a missing privilege alone: the caller is signed in', () => {
    // A toast, not a way out — `NO_PRIVILEGE` never ends a session.
    expect(refusalKind({ error: 'NO_PRIVILEGE' }, 403)).toBeNull()
  })

  it('leaves the guard and an unknown code alone', () => {
    expect(refusalKind({ error: 'TOO_MANY_ATTEMPTS' }, 429)).toBeNull()
    expect(refusalKind({ error: 'SOMETHING_NEW' }, 400)).toBeNull()
  })

  it('treats a 401 without a readable body as a lost session', () => {
    // nginx, a proxy or the page served during a redeploy: HTML, no `error` field at all.
    expect(refusalKind('<html>401 Authorization Required</html>', 401)).toBe(SESSION_REFUSED)
    expect(refusalKind(undefined, 401)).toBe(SESSION_REFUSED)
    expect(refusalKind(null, 401)).toBe(SESSION_REFUSED)
  })

  it('prefers the code when both are present', () => {
    // A 401 that says why must be read for what it says.
    expect(refusalKind({ error: 'ACCOUNT_INACTIVE' }, 401)).toBe(SESSION_INACTIVE)
    expect(refusalKind({ error: 'MUST_CHANGE_PASSWORD' }, 401)).toBe(SESSION_PASSWORD)
  })

  it('says nothing about a successful answer', () => {
    expect(refusalKind({ error: '' }, 200)).toBeNull()
    expect(refusalKind(null, 200)).toBeNull()
  })
})

describe('sessionToken', () => {
  it('reads the token the console holds', () => {
    expect(sessionToken({ creds: { token: 'abc' } })).toBe('abc')
  })

  it('answers null when there is no session, or no store', () => {
    // `logout` leaves `creds` empty, and the guard must not read that as a session.
    expect(sessionToken({ creds: {} })).toBeNull()
    expect(sessionToken({})).toBeNull()
    expect(sessionToken(null)).toBeNull()
    expect(sessionToken(undefined)).toBeNull()
  })
})

describe('sessionExpiry', () => {
  it('reads the API expiry, in seconds, as milliseconds', () => {
    // `cred.expires_at` is epoch seconds, as nyx_rest publishes it.
    expect(sessionExpiry({ creds: { expires_at: 1767225600 } })).toBe(1767225600000)
  })

  it('answers null when the API said nothing', () => {
    // A console signed in before the field existed must keep working as it did.
    expect(sessionExpiry({ creds: { token: 'abc' } })).toBeNull()
    expect(sessionExpiry({ creds: { expires_at: 0 } })).toBeNull()
    expect(sessionExpiry({ creds: { expires_at: 'nonsense' } })).toBeNull()
    expect(sessionExpiry({})).toBeNull()
    expect(sessionExpiry(null)).toBeNull()
  })
})

describe('sessionIsLive', () => {
  const at = (millis) => ({ creds: { token: 'abc', expires_at: millis / 1000 } })

  it('holds while the expiry is ahead', () => {
    expect(sessionIsLive(at(2000), 1000)).toBe(true)
  })

  it('does not hold once the expiry is reached', () => {
    // Redis has dropped the token by then: a page opened with it would fail on every call.
    expect(sessionIsLive(at(1000), 1000)).toBe(false)
    expect(sessionIsLive(at(1000), 2000)).toBe(false)
  })

  it('holds for a session whose expiry is unknown', () => {
    expect(sessionIsLive({ creds: { token: 'abc' } }, 999999999)).toBe(true)
  })

  it('does not hold without a token, whatever the expiry', () => {
    expect(sessionIsLive({ creds: {} }, 1000)).toBe(false)
    expect(sessionIsLive({ creds: { expires_at: 2000 } }, 1000)).toBe(false)
    expect(sessionIsLive(null, 1000)).toBe(false)
  })

  it('reads the browser clock when none is given', () => {
    expect(sessionIsLive(at(Date.now() + 60000))).toBe(true)
    expect(sessionIsLive(at(Date.now() - 60000))).toBe(false)
  })
})

describe('sessionNeedsPassword', () => {
  it('reads the provisional flag the sign-in answer carries', () => {
    expect(sessionNeedsPassword({ creds: { user: { mustResetPassword: true } } })).toBe(true)
  })

  it('answers no for an ordinary session and for a missing one', () => {
    expect(sessionNeedsPassword({ creds: { user: { mustResetPassword: false } } })).toBe(false)
    expect(sessionNeedsPassword({ creds: { user: {} } })).toBe(false)
    expect(sessionNeedsPassword({ creds: {} })).toBe(false)
    expect(sessionNeedsPassword({})).toBe(false)
    expect(sessionNeedsPassword(null)).toBe(false)
  })
})

describe('needsSession', () => {
  it('covers the console and every application page', () => {
    expect(needsSession('/main')).toBe(true)
    expect(needsSession('/main/rec-1')).toBe(true)
  })

  it('leaves the public pages alone', () => {
    // The notice is readable without an account, and the OAuth return page is where a session is
    // being completed: a guard on it would loop.
    for (const path of ['/', '/privacy', '/inactive', '/oauth']) {
      expect(needsSession(path)).toBe(false)
    }
    expect(needsSession(undefined)).toBe(false)
    expect(needsSession('/maintenance')).toBe(false)
  })
})

describe('signInLocation', () => {
  it('remembers the target so the sign-in returns there', () => {
    const state = { redirection: null }

    expect(signInLocation(state, '/main/rec-1')).toBe('/')
    expect(state.redirection).toBe('/main/rec-1')
  })

  it('does not overwrite the remembered page with the sign-in screen itself', () => {
    const state = { redirection: '/main/rec-9' }

    expect(signInLocation(state, '/')).toBe('/')
    expect(state.redirection).toBe('/main/rec-9')
  })

  it('copes with a missing state', () => {
    expect(signInLocation(null, '/main/rec-1')).toBe('/')
  })
})

/** A storage that behaves like localStorage, without needing a browser. */
function fakeStorage(initial = {}) {
  const values = { ...initial };
  return {
    getItem: (key) => (key in values ? values[key] : null),
    setItem: (key, value) => {
      values[key] = String(value);
    },
    removeItem: (key) => {
      delete values[key];
    },
    values,
  };
}

const answer = (overrides = {}) => ({
  data: {
    cred: { token: 'tok-1', ...overrides },
    menus: [],
  },
});

/**
 * The session a previous sign-in left in localStorage.
 *
 * `Login.vue` always stored it; only `Main.vue` read it, behind a guard that refused to mount a
 * screen without a session — so every new tab asked for a password again.
 */
describe('storedSessionData', () => {
  it('reads back the answer of a previous sign-in', () => {
    const storage = fakeStorage({ [SESSION_STORAGE_KEY]: JSON.stringify(answer()) });

    const data = storedSessionData(storage);

    expect(data.cred.token).toBe('tok-1');
  })

  it('refuses what it cannot use, instead of throwing at boot', () => {
    expect(storedSessionData(fakeStorage())).toBeNull(); // nothing stored
    expect(storedSessionData(fakeStorage({ [SESSION_STORAGE_KEY]: '{' }))).toBeNull(); // bad JSON
    expect(storedSessionData(fakeStorage({ [SESSION_STORAGE_KEY]: '{}' }))).toBeNull(); // no data
    expect(
      storedSessionData(fakeStorage({ [SESSION_STORAGE_KEY]: JSON.stringify({ data: { cred: {} } }) }))
    ).toBeNull(); // no token
    expect(storedSessionData(null)).toBeNull(); // storage refused
    const throwing = {
      getItem() {
        throw new Error('refused');
      },
    };
    expect(storedSessionData(throwing)).toBeNull();
  })

  it('drops a token past the expiry the API published', () => {
    const now = 1_800_000_000_000;
    const live = fakeStorage({
      [SESSION_STORAGE_KEY]: JSON.stringify(answer({ expires_at: now / 1000 + 60 })),
    });
    const dead = fakeStorage({
      [SESSION_STORAGE_KEY]: JSON.stringify(answer({ expires_at: now / 1000 - 60 })),
    });

    expect(storedSessionData(live, now)).not.toBeNull();
    expect(storedSessionData(dead, now)).toBeNull();
  })

  it('keeps a session stored before the API published an expiry', () => {
    // `expires_at` arrived with `nyx_rest` 3.23.1: a token stored by an older console has none, and
    // the first refused call is what ends that session.
    const storage = fakeStorage({ [SESSION_STORAGE_KEY]: JSON.stringify(answer()) });

    expect(storedSessionData(storage, Date.now())).not.toBeNull();
  })
})

describe('restoreSession', () => {
  it('commits the sign-in a session needs, so the menus and privileges come back with it', () => {
    const storage = fakeStorage({ [SESSION_STORAGE_KEY]: JSON.stringify(answer()) });
    const commits = [];
    const store = { commit: (type, payload) => commits.push([type, payload]) };

    expect(restoreSession(store, storage)).toBe(true);
    expect(commits).toHaveLength(1);
    expect(commits[0][0]).toBe('login');
    expect(commits[0][1].data.cred.token).toBe('tok-1');
  })

  it('does nothing when there is nothing to restore', () => {
    const commits = [];
    const store = { commit: (type, payload) => commits.push([type, payload]) };

    expect(restoreSession(store, fakeStorage())).toBe(false);
    expect(commits).toHaveLength(0);
  })
})

describe('markPasswordChosen', () => {
  it('clears the provisional flag of the stored answer so a reload does not reopen the panel', () => {
    const stored = JSON.parse(JSON.stringify(answer()))
    stored.data.cred.user = { login: 'alice', mustResetPassword: true }
    const storage = fakeStorage({ [SESSION_STORAGE_KEY]: JSON.stringify(stored) })

    markPasswordChosen(storage)

    const reread = JSON.parse(storage.values[SESSION_STORAGE_KEY])
    expect(reread.data.cred.user.mustResetPassword).toBe(false)
    expect(reread.data.cred.token).toBe('tok-1')
  })

  it('copes with an empty, unreadable or refused storage', () => {
    expect(() => markPasswordChosen(fakeStorage())).not.toThrow()
    expect(() => markPasswordChosen(fakeStorage({ [SESSION_STORAGE_KEY]: '{' }))).not.toThrow()
    expect(() => markPasswordChosen(fakeStorage({ [SESSION_STORAGE_KEY]: '{"data":{}}' }))).not.toThrow()
    expect(() => markPasswordChosen(null)).not.toThrow()
    expect(() =>
      markPasswordChosen({
        getItem() {
          throw new Error('refused')
        },
      })
    ).not.toThrow()
  })
})

describe('rememberedApp', () => {
  it('remembers the screen a session was on', () => {
    const storage = fakeStorage();

    expect(rememberedApp(storage)).toBeNull();
    rememberApp('rec-42', storage);
    expect(rememberedApp(storage)).toBe('rec-42');
    expect(storage.values[LAST_APP_STORAGE_KEY]).toBe('rec-42');
  })

  it('survives a storage that refuses to read or write', () => {
    const storage = {
      getItem() {
        throw new Error('refused');
      },
      setItem() {
        throw new Error('refused');
      },
    };

    expect(rememberedApp(storage)).toBeNull();
    expect(() => rememberApp('rec-1', storage)).not.toThrow();
    expect(() => rememberApp('rec-1', null)).not.toThrow();
  })
})

describe('hasApp', () => {
  const menus = [
    { category: 'apps', submenus: [{ apps: [{ rec_id: 'rec-1' }] }] },
    { category: 'Admin', submenus: [{ apps: [{ rec_id: 'rec-2' }, {}] }] },
  ];

  it('finds an application in the restored menus', () => {
    expect(hasApp(menus, 'rec-1')).toBe(true);
    expect(hasApp(menus, 'rec-2')).toBe(true);
  })

  it('answers no for an id the menus no longer offer', () => {
    expect(hasApp(menus, 'rec-3')).toBe(false);
    expect(hasApp(menus, '')).toBe(false);
    expect(hasApp(null, 'rec-1')).toBe(false);
  })
})
