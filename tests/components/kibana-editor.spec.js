// @vitest-environment jsdom
/**
 * `KibanaEditor` — l'écran de configuration d'une application Kibana.
 *
 * La console n'utilise plus que la short URL : l'interrupteur « Use Short Url », la requête
 * cachée, la colonne de filtre, la barre de recherche, le filtre de requête et le téléchargement
 * (qui vivaient tous dans l'URL longue `_a=(query:…)`) ont été retirés de l'éditeur. Restent le
 * tableau de bord, l'ouverture dans Kibana, la période, le sélecteur de temps, le
 * rafraîchissement et le masquage de la barre de filtres.
 */

import { describe, it, expect, afterEach, vi } from 'vitest'

vi.mock('axios', () => ({ default: { get: vi.fn(() => Promise.reject(new Error('offline'))), post: vi.fn() } }))

import { reactive } from 'vue'
import { flushPromises } from '@vue/test-utils'

import { mountView, resetStore } from '../helpers/mount-view'

import KibanaEditor from '@/components/appConfigEditor/KibanaEditor.vue'

const mounted = []
afterEach(() => {
  while (mounted.length) mounted.pop().unmount()
})

function config(overrides = {}) {
  return reactive({
    rec_id: 'app-kibana',
    type: 'kibana',
    config: {
      kibanaId: null,
      kibanaTime: null,
      shorturl: '',
      headercolumns: [],
    },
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

describe('KibanaEditor — short URL seule', () => {
  it('n\'offre plus les options de l\'URL longue', async () => {
    const { wrapper } = await mountEditor()

    expect(wrapper.vm.currentConfig.config).not.toHaveProperty('useShortUrl')
    expect(wrapper.find('.kibana-query-bar-preview').exists()).toBe(false)
    const text = wrapper.text()
    expect(text).not.toContain('Use Short Url')
    expect(text).not.toContain('Hidden Query')
    expect(text).not.toContain('Filter Column')
    expect(text).not.toContain('Query Bar')
    expect(text).not.toContain('Query Filter')
    expect(text).not.toContain('Download')
  })

  it('ecrit la short URL du tableau de bord choisi, sans `_a`', async () => {
    const { wrapper } = await mountEditor()
    const dash = {
      id: 'dash-1',
      space: 'energy',
      attributes: { title: 'Deliveries' },
    }
    wrapper.vm.dashboards = [dash]
    wrapper.vm.currentConfig.config.kibanaId = 'dash-1'

    wrapper.vm.kibanaDashboardSelected()

    expect(wrapper.vm.currentConfig.config.shorturl).toBe(
      './kibananyx/s/energy/app/dashboards#/view/dash-1?embed=true&_g=' +
        '(refreshInterval:(pause:!t,value:0),time:(from:now-7d,mode:quick,to:now))'
    )
    expect(wrapper.vm.currentConfig.config.url).toBeUndefined()
  })

  it('recalcule la short URL quand la periode change', async () => {
    const { wrapper } = await mountEditor()
    wrapper.vm.selectedDash = { id: 'dash-1', space: 'default', attributes: {} }
    wrapper.vm.currentConfig.config.kibanaTime = 'from:now-30d,mode:quick,to:now'

    wrapper.vm.kibanaTimeChange()

    expect(wrapper.vm.currentConfig.config.shorturl).toContain(
      'time:(from:now-30d,mode:quick,to:now)'
    )
  })

  it('ouvre Kibana sur la short URL sans `embed=true`', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => {})
    const { wrapper } = await mountEditor()
    wrapper.vm.currentConfig.config.shorturl =
      './kibananyx/s/energy/app/dashboards#/view/dash-1?embed=true&_g=(time:(from:now-7d))'

    wrapper.vm.openInKibana()

    expect(open).toHaveBeenCalledWith(
      './kibana/s/energy/app/dashboards#/view/dash-1?_g=(time:(from:now-7d))'
    )
    open.mockRestore()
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
    const html = wrapper.find('#kibana-editor').html()
    expect(html).not.toMatch(/el-form-item__content[^>]*>\s*<div class="el-row/)
  })

  it('rend les deux sélecteurs (type de time selector, intervalle) en pleine largeur', async () => {
    const { wrapper } = await mountEditor()

    expect(wrapper.findAll('.kibana-option-stack .kibana-option-select').length).toBe(2)
  })
})
