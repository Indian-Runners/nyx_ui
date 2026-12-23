// @vitest-environment jsdom
/**
 * `GrafanaEditor` — choisir un tableau de bord dans l'éditeur d'application.
 *
 * `grafanaDashboardSelected` écrivait dans `this.curConfig`, que le composant ne déclare pas
 * (la prop est `currentConfig`) : la sélection levait `Cannot read properties of undefined
 * (reading 'config')` et l'URL n'était jamais enregistrée.
 */

import { describe, it, expect, afterEach, vi } from 'vitest'

vi.mock('axios', () => ({ default: { get: vi.fn(() => Promise.reject(new Error('offline'))), post: vi.fn() } }))

import { reactive } from 'vue'
import { flushPromises } from '@vue/test-utils'

import { mountView, resetStore } from '../helpers/mount-view'

import GrafanaEditor from '@/components/appConfigEditor/GrafanaEditor.vue'

const mounted = []
afterEach(() => {
  while (mounted.length) mounted.pop().unmount()
})

async function mountEditor() {
  resetStore()
  const currentConfig = reactive({
    rec_id: 'app-grafana',
    type: 'grafana',
    config: { url: '', grafanaUid: '' },
    timeRefresh: false,
    timeRefreshValue: null,
  })
  const result = await mountView(GrafanaEditor, { props: { currentConfig } })
  mounted.push(result.wrapper)
  await flushPromises()
  return result
}

describe('GrafanaEditor — sélection du tableau de bord', () => {
  it('enregistre l\'URL et l\'uid du tableau de bord choisi', async () => {
    const { wrapper } = await mountEditor()
    wrapper.vm.dashboards = [{ url: 'd/abc123/deliveries', uid: 'abc123', title: 'Deliveries' }]

    wrapper.vm.grafanaDashboardSelected('d/abc123/deliveries')

    expect(wrapper.vm.currentConfig.config.url).toBe('./d/abc123/deliveries')
    expect(wrapper.vm.currentConfig.config.grafanaUid).toBe('abc123')
  })
})
