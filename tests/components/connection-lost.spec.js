// @vitest-environment jsdom
/**
 * `ConnectionLost.vue` — the modal shown while the server cannot be reached.
 *
 * It must be impossible to dismiss by hand — no close button, backdrop and Escape disabled —
 * and it must show the retry state: "Reconnecting…" before the first failed probe, then the
 * attempt number the watcher reports.
 */

import { describe, it, expect, afterEach } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { ElDialog } from 'element-plus'

import { mountView, resetStore } from '../helpers/mount-view'

import ConnectionLost from '@/components/ConnectionLost.vue'

const mounted = []
afterEach(() => {
  while (mounted.length) mounted.pop().unmount()
  document.body.innerHTML = ''
})

async function mountDialog(props, options = {}) {
  resetStore()
  const { wrapper } = await mountView(ConnectionLost, {
    attachTo: document.body,
    props,
    ...options,
  })
  mounted.push(wrapper)
  await flushPromises()
  return wrapper
}

describe('ConnectionLost — the modal', () => {
  it('shows the lost-connection message while reconnecting', async () => {
    const wrapper = await mountDialog({ visible: true, attempts: 0 })

    const text = document.querySelector('.el-dialog')?.textContent || ''
    expect(text).toContain('Connection lost')
    expect(text).toContain('cannot be reached')
    expect(text).toContain('Reconnecting…')
    expect(text).not.toContain('Attempt')
    expect(wrapper.findComponent(ElDialog).props('modelValue')).toBe(true)
  })

  it('cannot be closed by the user', async () => {
    const wrapper = await mountDialog({ visible: true, attempts: 0 })

    const dialog = wrapper.findComponent(ElDialog)
    expect(dialog.props('showClose')).toBe(false)
    expect(dialog.props('closeOnClickModal')).toBe(false)
    expect(dialog.props('closeOnPressEscape')).toBe(false)
    // no "×" button rendered in the header
    expect(document.querySelector('.el-dialog__headerbtn')).toBeNull()
  })

  it('shows the attempt number once a retry has failed', async () => {
    await mountDialog({ visible: true, attempts: 3 })

    const text = document.querySelector('.el-dialog')?.textContent || ''
    expect(text).toContain('Attempt 3')
    expect(text).not.toContain('Reconnecting…')
  })

  it('follows the attempts prop as the watcher reports new values', async () => {
    const wrapper = await mountDialog({ visible: true, attempts: 1 })
    expect(document.querySelector('.el-dialog')?.textContent).toContain('Attempt 1')

    await wrapper.setProps({ attempts: 2 })
    await flushPromises()
    expect(document.querySelector('.el-dialog')?.textContent).toContain('Attempt 2')
  })

  it('renders nothing while the connection is fine', async () => {
    const wrapper = await mountDialog({ visible: false, attempts: 0 })

    expect(wrapper.findComponent(ElDialog).props('modelValue')).toBe(false)
    expect(document.querySelector('.el-dialog')).toBeNull()
  })

  it('speaks the console language', async () => {
    await mountDialog({ visible: true, attempts: 2 }, { locale: 'fr' })

    const text = document.querySelector('.el-dialog')?.textContent || ''
    expect(text).toContain('Connexion perdue')
    expect(text).toContain('Tentative 2')
  })
})
