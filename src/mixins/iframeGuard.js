/**
 * The screen side of an embedded tool refused by nginx: see `utils/iframeGuard.js`.
 *
 * A refusal of the iframe is not an API call, so the interceptor that ends a dead session never
 * sees it. The mixin reads the frame's document on `load` and, when the server refused it, asks
 * the API whether the session is still alive:
 *
 * - the token is refused: `App.vue`'s response interceptor ends the session and returns to the
 *   sign-in screen, exactly as for any other call;
 * - the token is accepted: the session is fine and the tool's access is not (privilege, or the
 *   guard's cookie) — the screen says so over the frame and offers to retry, instead of leaving
 *   nginx's error page on display.
 *
 * Usage: `mixins: [iframeGuardMixin]`, `@load="onIframeLoad"` and `:key="iframeReloadKey"` on the
 * iframe, whose ref is `iframeContent`.
 */
import axios from "axios";
import { nginxRefusalStatus } from "@/utils/iframeGuard";
import { sessionToken } from "@/utils/session";

export default {
  data: () => ({
    iframeRefused: false,
    // Bumped by the Retry button: a new key remounts the iframe, hence a fresh request.
    iframeReloadKey: 0,
  }),
  methods: {
    onIframeLoad() {
      const iframe = this.$refs.iframeContent;
      let doc = null;
      try {
        doc = (iframe && iframe.contentDocument) || null;
      } catch (e) {
        doc = null;
      }
      this.handleIframeDocument(doc);
    },
    async handleIframeDocument(doc) {
      if (nginxRefusalStatus(doc) === null) {
        this.iframeRefused = false;
        return;
      }
      const token = sessionToken(this.$store.state);
      if (!token) return;
      try {
        const response = await axios.get(this.$store.getters.apiurl + "status?token=" + token);
        if (response && response.status === 200 && response.data && response.data.error === "") {
          // The session is alive: it is the tool's access that is refused, not the session.
          this.iframeRefused = true;
        }
      } catch (error) {
        // A refused token is ended by the response interceptor of `App.vue` (sign-out + `/`).
      }
    },
    retryIframe() {
      this.iframeRefused = false;
      this.iframeReloadKey += 1;
    },
  },
};
