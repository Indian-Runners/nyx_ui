/**
 * When the server refuses an embedded tool's iframe.
 *
 * Grafana and Kibana are framed from `/grafananyx/` and `/kibananyx/`, both guarded by nginx
 * against a Redis session key. When the token is gone — expired, revoked from another tab, or a
 * key Redis dropped — nginx answers the *iframe navigation* with its own error page (406 without
 * the cookie, 405 unknown session, 409 Redis error) and the console never hears about it: no
 * `axios` call is in the path, so the response interceptor of `App.vue` does not fire and the page
 * stays on screen with nginx's "405 Not Allowed" inside the frame.
 *
 * The iframe is same-origin, so its document is readable: this module tells an nginx refusal page
 * from a real dashboard, which is what lets the screen ask the API whether its session is alive.
 */

/** The statuses the nginx session guards answer with (the `access_by_lua_block` blocks). */
export const IFRAME_REFUSAL_STATUSES = [401, 403, 405, 406, 409];

/**
 * The HTTP status of an nginx error page, or `null` when the document is not one.
 *
 * An nginx (openresty) error page carries the status as its title — `<title>405 Not Allowed</title>`
 * — and signs its body (`openresty`, or `nginx` on another build). A tool's own page can also have
 * a title starting with a number, so both markers are required. A document we cannot read
 * (cross-origin, nothing loaded yet) answers `null` rather than throwing.
 */
export function nginxRefusalStatus(doc) {
  if (!doc) return null;
  let title = "";
  let text = "";
  try {
    title = String(doc.title || "");
    text = (doc.body && doc.body.textContent) || "";
  } catch (e) {
    return null;
  }
  const match = /^\s*(\d{3})\b/.exec(title);
  if (!match) return null;
  const status = Number(match[1]);
  if (IFRAME_REFUSAL_STATUSES.indexOf(status) < 0) return null;
  return /openresty|nginx/i.test(text) ? status : null;
}
