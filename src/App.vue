<template>
  <el-config-provider :locale="elementLocale(currentLocale)">
    <div id="app" class="nyxapp">    
      <router-view/>
      <connection-lost :visible="connectionLost" :attempts="connectionAttempts" />
    </div>
  </el-config-provider>
</template>

<script>
/* eslint-disable */
import axios from "axios";
import _ from "lodash";
import { elementLocale, getLocale } from "./i18n-setup";
import { exportNotificationBody } from "./utils/exportNotification";
import ConnectionLost from "./components/ConnectionLost.vue";
import { createConnectionWatcher, probeServer, startHeartbeat } from "./utils/connection";
import {
  refusalKind,
  sessionExpiry,
  sessionToken,
  SESSION_INACTIVE,
  SESSION_PASSWORD,
  SESSION_REFUSED
} from "./utils/session";
/* The console answers a refused call in one place, and that registration is kept once for the whole
 * application. Installed per instance, it answered the same 401 once per mount — a reload in
 * development, every mounted test — and each copy signed out and showed its own toast. The instance
 * that reports is the one currently mounted. */
let apiErrorReporter = null
let responseInterceptorInstalled = false

function installResponseInterceptor() {
    if (responseInterceptorInstalled) return
    responseInterceptorInstalled = true
    axios.interceptors.response.use((response) => {
        // console.log('response interceptor success')
        // An answered call also proves the server is back: the connection modal closes on
        // the next tick instead of waiting for the 5-second probe.
        if (apiErrorReporter) apiErrorReporter.reportApiSuccess()
        if (apiErrorReporter) apiErrorReporter.reportApiError(response.data, response.status)
        return response
    }, (error) => {
        /* Since nyx_rest 3.22.23 token refusals no longer answer 200: NO_TOKEN and
         * UNKNOWN_TOKEN are 401s, NO_PRIVILEGE and MUST_CHANGE_PASSWORD 403s. Without this
         * branch, `axios` rejects the promise and no `.then()` runs: the screen stayed frozen
         * instead of logging out. The body keeps its shape, so the handling is the same as
         * for an error answered with a 200 — and the status is passed on, because the refusal
         * does not always come from the API: a proxy, or the page served during a redeploy,
         * answers 401 with no `error` field at all. */
        const payload = error.response && error.response.data
        const status = error.response && error.response.status
        // No response, or a 502/503/504 from the proxy: the server is unreachable, whatever the
        // call was trying to do. The modal explains it and retries every 5 seconds.
        if (apiErrorReporter) apiErrorReporter.reportConnectionError(error)
        if (apiErrorReporter) apiErrorReporter.reportApiError(payload, status)
        if (!(payload && payload.error)) {
          console.warn('response interceptor error')
          console.log(error)
        }
        return Promise.reject(error)
    })
}

export default {
  name: "App",
  components: { ConnectionLost },
  // Element Plus used to be installed once and for all with the language read at startup
  // (`app.use(ElementPlus, { locale })`): the date picker therefore kept the boot language,
  // while the console labels followed the account from login on. A user whose browser
  // remembered Greek saw a French console and a Greek calendar.
  // `el-config-provider` makes the Element Plus component language reactive.
  computed: {
    // The locale is a ref in vue-i18n 11: reading it here makes the whole template, and the
    // watcher below, reactive to a language change (`setLocale()` from the components).
    currentLocale() {
      return getLocale();
    },
    /* The token held by the store. Watched below, it re-arms the announcements of `reportApiError`
     * and the sign-out scheduled from `cred.expires_at`. */
    heldToken() {
      return sessionToken(this.$store.state);
    },
  },
  watch: {
    currentLocale(locale) {
      this.rememberLanguage(locale);
    },
    heldToken(token) {
      if (token) this.sessionEnding = false;
      // A new session (a sign-in) carries its own expiry: the previous timer is not it.
      this.scheduleSessionEnd();
    },
  },
  data: () => ({
    axiosInterceptor: null,
    // Set while a refused token is being turned into a sign-out: the calls already in flight land
    // on the sign-in screen and used to add one red toast each.
    sessionEnding: false,
    // The timer armed from `cred.expires_at`: see `scheduleSessionEnd`.
    sessionTimer: null,
    // The connection modal: `connectionLost` drives its visibility, `connectionAttempts` the
    // retry counter. The watcher and the idle heartbeat start with the console (`created`);
    // the last two fields hold the window listeners so `beforeUnmount` can remove them.
    connectionLost: false,
    connectionAttempts: 0,
    connectionWatcher: null,
    connectionHeartbeat: null,
    browserOfflineHandler: null,
    browserOnlineHandler: null,
    wsInterval:null
  }),
  methods: {
    // The Element Plus language, for `el-config-provider`: reactive, it follows `currentLocale`.
    elementLocale: elementLocale,
    // A chosen language must also be remembered and announced to the document, otherwise the next
    // start begins from another one, and the browser reports the wrong language to screen readers.
    rememberLanguage(locale) {
      if (!locale) return;
      document.documentElement.lang = locale;
      try {
        localStorage.nyx_language = locale;
      } catch (e) {
        /* storage refused: the choice lives for this session only */
      }
    },
    enableInterceptor() {
        // The instance the shared interceptor reports through: a mount replaces the previous one
        // without installing a second copy of the handler.
        apiErrorReporter = this
        if (this.axiosInterceptor != null) return
        console.log('enable interceptors axios')

        this.axiosInterceptor = axios.interceptors.request.use((config) => {
            // console.log('request interceptor success')
            return config
        }, (error) => {
            // console.log('request interceptor error')
            return Promise.reject(error)
        })

        installResponseInterceptor()
    },

    /* Connection supervision starts with the console, not with the first failed call: a
     * heartbeat probes `/config` every 30 seconds, so a server or a network that dies while the
     * user is reading a screen (no call in flight) is still noticed, and the browser's own
     * `offline` event catches a dropped Wi-Fi at once. Both feed the watcher of
     * `utils/connection.js`: the modal (ConnectionLost.vue) opens and its 5-second retry loop
     * takes over from the heartbeat until the server answers. */
    startConnectionWatch() {
        if (this.connectionWatcher != null) return this.connectionWatcher
        this.connectionWatcher = createConnectionWatcher({
            probe: () => probeServer(axios, this.$store.state.apiurl),
            onChange: (state) => {
                this.connectionLost = state.lost
                this.connectionAttempts = state.attempts
            },
        })
        this.connectionHeartbeat = startHeartbeat({
            probe: () => probeServer(axios, this.$store.state.apiurl),
            onUnreachable: () => this.connectionWatcher.reportFailure(new Error('heartbeat: server unreachable')),
        })
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
            this.browserOfflineHandler = () => this.connectionWatcher.reportFailure(new Error('browser offline'))
            this.browserOnlineHandler = () => this.connectionWatcher.checkNow()
            window.addEventListener('offline', this.browserOfflineHandler)
            window.addEventListener('online', this.browserOnlineHandler)
            // Opened while the browser already knows there is no network: say it without waiting.
            if (typeof navigator !== 'undefined' && navigator.onLine === false) this.browserOfflineHandler()
        }
        return this.connectionWatcher
    },

    reportConnectionError(error) {
        this.startConnectionWatch().reportFailure(error)
    },

    reportApiSuccess() {
        if (this.connectionWatcher != null) this.connectionWatcher.noteSuccess()
    },

    /* An authentication refusal ends the session, any other API error is reported. A 401 on the
     * sign-in screen is not a lost session: it stays silent (a wrong password is answered on the
     * form itself, and `Login.vue` reads the code). */
    reportApiError(data, status) {
        const kind = refusalKind(data, status)

        if (kind == SESSION_INACTIVE) {
            /* Two moments carry this code. A refused sign-in: the login route already sends the
             * account to /inactive, so this stays silent — the page says what happened and who to
             * ask. A session cut because an administrator disabled the account while it was open:
             * the store has to be cleared and the route changed here, with the same page instead of
             * the generic "lost session" toast, which would suggest trying again. */
            console.warn('ACCOUNT_INACTIVE')
            if (this.$route.path != '/') {
                this.endInactiveSession()
            }
            return
        }
        if (kind == SESSION_REFUSED) {
            console.warn('session refused:', (data && data.error) || status)
            // One sign-out, one message: the other calls refused at the same moment land here after
            // the route has changed, and each used to add its own toast on the sign-in screen.
            if (this.sessionEnding) return
            if (this.$route.path != '/') {
                this.logoutDebounce(true)
            }
            return
        }
        if (kind == SESSION_PASSWORD) {
            this.endThrottledSession()
            return
        }
        if (data == null || data.error == null || data.error == '') {
            return
        }
        this.$notify({
            title: "Error",
            message: data.error,
            type: "error",
            position: "bottom-right"
        });
    },

    /* The password is provisional — an administrator has just reset it, or the account was created
     * with one. The token is still good: the API only lets it reach the change route and the logout,
     * so the session is not ended but interrupted, and the console has to open the panel that
     * completes it. It used to answer nothing but a red toast carrying `MUST_CHANGE_PASSWORD`, on a
     * screen whose every call was being refused. */
    endThrottledSession() {
      if (this.$route.path == '/') return
      console.warn('MUST_CHANGE_PASSWORD')
      // Kept for the return trip: `Login.vue` pushes it back once the new password is stored.
      this.$store.state.redirection = this.$route.fullPath
      // Read by `Login.vue` on `created`: the token is in the store, the panel posts with it.
      this.$store.state.forcePasswordChange = true
      this.$router.push('/')
    },

    endInactiveSession() {
      /* The account was disabled under the session: nothing is left to keep, and the page that
       * explains why is the only useful destination. */
      this.$store.commit({
        type: "logout",
        data: {}
      });
      if (this.$route.path != '/inactive') {
        this.$router.push('/inactive');
      }
    },

    /* Arms the sign-out for the moment the API says the session ends (`cred.expires_at`, epoch
     * seconds, published by `nyx_rest` 3.23.1 with the token).
     *
     * Until now the console learned the expiry from the first call that was refused: the user
     * clicked, the table stayed empty, and the sign-in screen arrived with the session already
     * lost. A session that is over can be told from a timer, so it is — with the same message and
     * the same route as a refused token.
     *
     * A console signed in before that field existed has no expiry: nothing is armed, and the
     * refusal path keeps doing the work. `setTimeout` is capped near 24.8 days; a delay is never
     * that long here, but the cap is honoured rather than left to fire immediately. */
    scheduleSessionEnd() {
      if (this.sessionTimer != null) {
        clearTimeout(this.sessionTimer)
        this.sessionTimer = null
      }
      const expiry = sessionExpiry(this.$store.state)
      if (expiry == null) return
      const delay = Math.min(expiry - Date.now(), 2147483647)
      if (delay <= 0) {
        // Already over when the console starts (a restored session whose time has run out).
        this.reportExpiredSession()
        return
      }
      this.sessionTimer = setTimeout(() => {
        this.sessionTimer = null
        this.reportExpiredSession()
      }, delay)
    },

    /* The session ran out while the console was open: the same ending as a refused token, said
     * the same way, so the user is not left guessing which of the two happened. */
    reportExpiredSession() {
      if (this.$route.path == '/') return
      this.logoutDebounce(true)
    },

    disableInterceptor() {
        axios.interceptors.request.eject(this.axiosInterceptor)
    },  

    logoutDebounce: _.debounce(function(badToken=true)  {
      console.log('LOGOUT')
      const from = this.$route.fullPath
      if (this.$route.path != '/') {
        // Where the user was, for the sign-in that is about to replace this session. `Login.vue`
        // reads it and clears it, so the navigation comes back here rather than to the first
        // application of the menu.
        this.$store.state.redirection = from
      }
      // From here on, the calls still in flight are answered by the sign-in screen: their refusal
      // adds nothing to a session that is already over.
      this.sessionEnding = true
      this.$store.commit({
        type: "logout",
        data: {}
      });
      
      if(this.$route.path != '/') {
        this.$router.push("/");
      }

      if(badToken) {
        this.$notify({
          title: this.$t("ui.bad_token"),
          message: "Logout",
          type: "error",
          position: "bottom-right"
        });
      }

    }, 200),
    async loadConfig() {
      try {
        const response = await axios.get(
          this.$store.getters.apiurl + "config",
          {}
        );

        if (response.data.error == "") {
          this.initialized = true;
          this.config = response.data;

          if(response.data.elastic_version != null) {
            this.$store.commit({
              type: "elasticVersion",
              data: response.data.elastic_version
            });
          }

          if(response.data.version != null) {
            this.$store.commit({
              type: "version",
              data: response.data.version
            });
          }

        }
      } catch (error) {
        console.warn('Backend API not available:', error.message);
        // App can still run without backend config
      }
    },

  },
  /* The interceptor is installed here rather than in `mounted`, and it matters: Vue mounts the
   * children first, so the calls a screen makes on a cold start — `Main.vue`'s `status`, the first
   * tables — were issued before the interceptor existed. A token the API had already dropped was
   * answered into the `catch` of each caller, and the console stayed on screen with empty tables
   * instead of going back to the sign-in form. `created` runs once the methods are set up and before
   * any child exists. */
  created: function() {
    this.enableInterceptor()
    // Started here for the same reason as the interceptor: the heartbeat and the offline
    // listener must exist before any screen mounts, not on the first failed call.
    this.startConnectionWatch()
    // A session restored from `localStorage` may already be over, and one that is not already has
    // an end: armed here, before the first screen asks anything of the API.
    this.scheduleSessionEnd()
  },
  mounted: function() {
    console.log('mounted')
    if( this.wsInterval==null)
    {
      this.wsInterval = setInterval(() => {
            this.$store.dispatch('check_websocket')
        }, 3000)
    }

    this.loadConfig();

    // Listen for websocket messages globally
    this.$globalbus.$on("messagereceived", payLoad => {
      console.log("GLOBALBUS/APP/MESSAGERECEIVED", payLoad);
      console.log("payLoad stringified:", JSON.stringify(payLoad));
      
      // Handle nested data structure from websocket
      const data = payLoad.data || payLoad;
      
      if(data.notif_type == "global") {
        // An export finishes long after its request: the worker announces the file it wrote, and
        // the notification has to carry the link, otherwise the only way to the file is the mail.
        const exported = exportNotificationBody(data);
        try {
          this.$notify({
            title: data.notif_title || 'Notification',
            message: exported ? exported.message : (data.notif_message || ''),
            dangerouslyUseHTMLString: Boolean(exported),
            type: data.notif_message_type || 'info',
            position: 'bottom-right',
            duration: exported ? 20000 : 4500,
            showClose: true
          });
        } catch (err) {
          console.error("APP: Error showing notification:", err);
        }
      }
    });
  },
  beforeUnmount () {
    if( this.wsInterval!=null)
      clearInterval(this.wsInterval)

    if (this.sessionTimer != null) {
      clearTimeout(this.sessionTimer)
      this.sessionTimer = null
    }

    if (this.connectionHeartbeat != null) {
      this.connectionHeartbeat.stop()
      this.connectionHeartbeat = null
    }

    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      if (this.browserOfflineHandler) window.removeEventListener('offline', this.browserOfflineHandler)
      if (this.browserOnlineHandler) window.removeEventListener('online', this.browserOnlineHandler)
    }
    this.browserOfflineHandler = null
    this.browserOnlineHandler = null

    if (this.connectionWatcher != null) {
      this.connectionWatcher.stop()
      this.connectionWatcher = null
    }

    // Clean up listener
    this.$globalbus.$off("messagereceived");
  }
};
</script>
<style>
/* The browser's default `body` margin (8 px) was never reset, and every full-page view sizes
   itself against the window: the sign-in return page (`height: 100vh`), the inactive-account page
   and the privacy notice (`min-height: 100vh`). Each was therefore inset by 8 px and stopped short
   of the window on three sides, letting the page canvas show through — white in the light theme,
   the sunken surface (#161a23, from `html.dark body`) in the dark one, which is what one sees as a
   black or white border above and to the right of the page. The sign-in screen itself escaped it
   only because its container is an absolutely positioned layer covering the viewport. */
html,
body {
  margin: 0;
  padding: 0;
}

#app {
  font-family: 'Avenir', Helvetica, Arial, sans-serif;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  text-align: center;
  /* `#2c3e50` was the light theme's grey, set on the application root: any text without a
     colour of its own inherited it, so it stayed dark on a dark background (1.7:1 on
     `--nyx-surface`). Element Plus switches that variable with the theme (#303133 in light,
     #e5eaf3 in dark). The `#nav` rules, inherited from the Vue CLI skeleton and with no
     matching element, go with it (one of them painted an `aqua` background). */
  color: var(--el-text-color-primary);
}
/* 
.nyxapp
{

} 
*/
</style>
