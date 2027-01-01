// @vitest-environment jsdom
/**
 * `Kibana` — l'écran qui affiche un tableau de bord Kibana dans une iframe.
 *
 * La console n'utilise plus que la short URL (`config.shorturl`) : la barre de recherche, les
 * filtres et la requête cachée passaient par `_a=(query:…)` de l'URL longue, ils ont disparu.
 * Il reste le remplacement de la période choisie dans `_g` et le masquage de la barre de
 * filtres de Kibana.
 */

import { describe, it, expect, afterEach, vi } from 'vitest'

vi.mock('axios', () => ({ default: { post: vi.fn(), get: vi.fn() } }))

import { flushPromises } from '@vue/test-utils'

import { mountView, resetStore } from '../helpers/mount-view'

import Kibana from '@/components/Kibana.vue'

const mounted = []
afterEach(() => {
  while (mounted.length) mounted.pop().unmount()
})

const SHORTURL =
  './kibananyx/s/energy/app/dashboards#/view/dash-1?embed=true&_g=' +
  '(refreshInterval:(pause:!t,value:0),time:(from:now-7d,mode:quick,to:now))'

const CONFIG = {
  rec_id: 'app-kibana',
  config: { shorturl: SHORTURL, index: 'logs' },
  timeSelectorChecked: false,
  timeSelectorType: 'classic',
}

async function mountKibana(overrides = {}) {
  resetStore({
    creds: { token: 'tok', hasPrivilege: () => true, user: { id: 'u-1', login: 'alice' } },
    currentSubCategory: { apps: [{}], loc_title: 'Kibana' },
    timeRange: [new Date('2026-01-01T00:00:00Z'), new Date('2026-01-02T00:00:00Z')],
  })

  const result = await mountView(Kibana, {
    props: { config: { ...CONFIG, ...overrides } },
  })
  mounted.push(result.wrapper)
  await flushPromises()
  return result
}

describe('Kibana — short URL du tableau de bord', () => {
  it('charge la short URL configuree', async () => {
    const { wrapper } = await mountKibana()

    expect(wrapper.vm.computedurl).toBe(SHORTURL)
  })

  it('ne fait rien sans short URL', async () => {
    const { wrapper } = await mountKibana({ config: { index: 'logs' } })

    expect(wrapper.vm.computedurl).toBe('')
  })

  it('n\'a plus de barre de recherche ni de filtre de requete', async () => {
    const { wrapper } = await mountKibana()

    expect(wrapper.find('.query-bar').exists()).toBe(false)
    expect(wrapper.find('.query-filter').exists()).toBe(false)
    expect(wrapper.vm.updateQuery).toBeUndefined()
    expect(wrapper.vm.handleCommand).toBeUndefined()
  })

  it('remplace la periode dans `_g` quand le selecteur de temps est coche', async () => {
    const { wrapper } = await mountKibana({
      timeSelectorChecked: true,
      timeSelectorType: 'classic',
    })

    wrapper.vm.createUrl()

    expect(wrapper.vm.computedurl).toContain("mode:absolute,to:'2026-01-02T00:00:00.000Z'")
    expect(wrapper.vm.computedurl).toContain('dash-1')
  })

  it("couvre l'erreur nginx de l'iframe par le message de refus et un bouton Reessayer", async () => {
    const { wrapper } = await mountKibana()

    wrapper.vm.iframeRefused = true
    await flushPromises()

    expect(wrapper.find('.iframe-refused').exists()).toBe(true)
    expect(wrapper.find('.iframe-refused').text()).toContain('Access refused')
    expect(wrapper.find('iframe').exists()).toBe(true)

    await wrapper.find('.iframe-refused button').trigger('click')
    expect(wrapper.vm.iframeRefused).toBe(false)
    expect(wrapper.vm.iframeReloadKey).toBe(1)
  })
})
