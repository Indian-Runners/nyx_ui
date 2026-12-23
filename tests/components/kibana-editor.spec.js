// @vitest-environment jsdom
/**
 * `KibanaEditor` — l'écran de configuration d'une application Kibana.
 *
 * Les options (Query Bar, Download, Query Filter, Time Selector, Hide Filter, Time Refresh) étaient
 * posées dans des `el-row` à l'intérieur d'un `el-form-item__content` : Element Plus rend ce
 * conteneur flex, donc les `el-row` s'alignaient horizontalement au lieu de s'empiler, et le
 * `:gutter="24"` décalait la rangée de 12 px par rapport aux champs au-dessus.
 *
 * Pour un Kibana hors short URL, la barre de recherche (`QueryBar`) est affichée en aperçu à la
 * place de la rangée d'interrupteurs isolés.
 */

import { describe, it, expect, afterEach, vi } from 'vitest'

vi.mock('axios', () => ({ default: { get: vi.fn(() => Promise.reject(new Error('offline'))), post: vi.fn() } }))

import { reactive } from 'vue'
import { flushPromises } from '@vue/test-utils'

import { mountView, resetStore } from '../helpers/mount-view'

import KibanaEditor from '@/components/appConfigEditor/KibanaEditor.vue'
import QueryBar from '@/components/QueryBar.vue'

const mounted = []
afterEach(() => {
  while (mounted.length) mounted.pop().unmount()
})

function config(overrides = {}) {
  return reactive({
    rec_id: 'app-kibana',
    type: 'kibana',
    config: {
      useShortUrl: false,
      hiddenQuery: '',
      filtercolumn: '',
      kibanaId: null,
      kibanaTime: 'now-15m',
      url: '',
      headercolumns: [],
    },
    queryBarChecked: true,
    queryFilterChecked: false,
    downloadChecked: true,
    timeSelectorChecked: true,
    timeSelectorType: 'day',
    hideFilter: false,
    timeRefresh: false,
    timeRefreshValue: null,
    ...overrides,
  })
}

async function mountEditor(overrides = {}) {
  resetStore()
  const result = await mountView(KibanaEditor, { props: { currentConfig: config(overrides) } })
  mounted.push(result.wrapper)
  await flushPromises()
  return result
}

describe('KibanaEditor — barre de recherche en aperçu', () => {
  it('affiche l\'aperçu QueryBar pour un Kibana hors short URL', async () => {
    const { wrapper } = await mountEditor()

    expect(wrapper.find('.kibana-query-bar-preview').exists()).toBe(true)
    expect(wrapper.findComponent(QueryBar).exists()).toBe(true)
  })

  it('masque l\'aperçu quand le short URL est utilisé', async () => {
    const { wrapper } = await mountEditor({ config: { ...config().config, useShortUrl: true } })

    expect(wrapper.find('.kibana-query-bar-preview').exists()).toBe(false)
  })

  it('suit l\'interrupteur Query Bar : pas d\'aperçu tant qu\'il n\'est pas coché', async () => {
    const { wrapper } = await mountEditor({ queryBarChecked: false })

    expect(wrapper.find('.kibana-query-bar-preview').exists()).toBe(false)

    wrapper.vm.currentConfig.queryBarChecked = true
    await wrapper.vm.$nextTick()

    expect(wrapper.find('.kibana-query-bar-preview').exists()).toBe(true)
  })

  it('laisse l\'interrupteur Query Bar coché possible hors short URL', async () => {
    const { wrapper } = await mountEditor()
    const queryBarSwitch = wrapper
      .findAll('.kibana-option-stack .el-switch')
      .find((s) => s.text().includes('Query Bar'))

    expect(queryBarSwitch.classes()).not.toContain('is-disabled')
    await queryBarSwitch.trigger('click')
    await flushPromises()

    expect(wrapper.vm.currentConfig.queryBarChecked).toBe(false)
  })

  it('cocher Query Bar décoche Query Filter (et inversement) sans lever d\'erreur', async () => {
    const { wrapper } = await mountEditor({ queryFilterChecked: true })

    wrapper.vm.currentConfig.queryBarChecked = true
    wrapper.vm.query_bar_changed()
    expect(wrapper.vm.currentConfig.queryFilterChecked).toBe(false)

    wrapper.vm.currentConfig.queryFilterChecked = true
    wrapper.vm.query_filter_changed()
    expect(wrapper.vm.currentConfig.queryBarChecked).toBe(false)
  })

  it('un type ou un intervalle choisi coche son interrupteur', async () => {
    const { wrapper } = await mountEditor({ timeSelectorChecked: false, timeRefresh: false })

    wrapper.vm.timeSelectorTypeChange()
    expect(wrapper.vm.currentConfig.timeSelectorChecked).toBe(true)

    wrapper.vm.currentConfig.timeRefreshValue = '30000'
    wrapper.vm.timeRefreshSelectChange()
    expect(wrapper.vm.currentConfig.timeRefresh).toBe(true)
  })

  it('empile les interrupteurs dans une colonne et ne met plus de el-row dans le contenu d\'un form-item', async () => {
    const { wrapper } = await mountEditor()

    expect(wrapper.findAll('.kibana-option-stack').length).toBe(3)
    // la source de la rangée d'options : un el-row à l'intérieur d'un el-form-item__content
    const html = wrapper.find('#kibana-editor').html()
    expect(html).not.toMatch(/el-form-item__content[^>]*>\s*<div class="el-row/)
  })

  it('rend les deux sélecteurs (type de time selector, intervalle) en pleine largeur', async () => {
    const { wrapper } = await mountEditor()

    expect(wrapper.findAll('.kibana-option-stack .kibana-option-select').length).toBe(2)
  })
})
