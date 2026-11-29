/**
 * The link carried by an export notification.
 *
 * A large export is written by the helper into the folder nginx serves, and the worker announces
 * it on the UI topic (`notif_code: "export_ready"`, `downloads: [{url, name, extension}]`). The
 * console used to show the title only, so the file had to be found in the mail.
 *
 * The URL comes from our own worker, but it still travels through the broker and ends up inside
 * an HTML string: only http(s) is accepted, and every value is escaped before it is placed there.
 */

const HTTP_URL = /^https?:\/\//i

function firstDownload(data) {
  if (!data || !Array.isArray(data.downloads)) return null
  const first = data.downloads[0]
  return first && typeof first === 'object' ? first : null
}

export function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

export function escapeAttribute(value) {
  return escapeHtml(value).replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

/** The download URL of the notification, or an empty string when there is nothing safe to open. */
export function exportDownloadUrl(data) {
  const download = firstDownload(data)
  if (!download || typeof download.url !== 'string' || !HTTP_URL.test(download.url.trim())) {
    return ''
  }
  return download.url.trim()
}

/** The label of the link: the file name the worker sent, else the last segment of the URL. */
export function exportDownloadName(data, url) {
  const download = firstDownload(data) || {}
  if (typeof download.name === 'string' && download.name.trim()) {
    return download.name.trim()
  }
  const segment = String(url || '').split('?')[0].split('/').pop()
  return segment || 'download'
}

/**
 * An Element Plus notification body holding the link, or `null` when this message carries no file.
 * Returns HTML: `message` must be passed with `dangerouslyUseHTMLString`.
 */
export function exportNotificationBody(data) {
  const url = exportDownloadUrl(data)
  if (!url) return null
  const name = exportDownloadName(data, url)
  const text = data && data.notif_message ? escapeHtml(data.notif_message) : ''
  const link = '<a class="nyx-export-link" href="' + escapeAttribute(url) +
    '" target="_blank" rel="noopener noreferrer">' + escapeHtml(name) + '</a>'
  return { message: text ? text + '<br>' + link : link, url: url, name: name }
}
