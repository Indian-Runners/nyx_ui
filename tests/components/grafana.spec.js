// @vitest-environment jsdom
/**
 * `Grafana` — l'écran qui affiche un tableau de bord Grafana dans une iframe.
 *
 * Le garde nginx de `/grafananyx/` refuse la navigation de l'iframe quand la session n'est plus
 * connue de Redis ; l'ecran remplace alors la page d'erreur par un message et un bouton Reessayer
 * (`mixins/iframeGuard.js`).
 */

import { describe, it, expect, afterEach, vi } from 'vitest'

vi.mock('axios', () => ({ default: { post: vi.fn(), get: vi.fn() } }))

import { flushPromises } from '@vue/test-utils'

import { mountView, resetStore } from '../helpers/mount-view'

import Grafana from '@/components/Grafana.vue'

const mounted = []
afterEach(() => {
  while (mounted.length) mounted.pop().unmount()
})

const CONFIG = {
  rec_id: 'app-grafana',
  config: {
    url: '/grafana/d/abc123/energy',
    grafanaUid: 'abc123',
    extraParameters: '',
  },
  timeSelectorChecked: false,
}

async function mountGrafana() {
  resetStore({
    creds: { token: 'tok', hasPrivilege: () => true, user: { id: 'u-1', login: 'alice' } },
    currentSubCategory: { apps: [{}], loc_title: 'Grafana' },
    containerSize: { width: 1200, height: 800 },
    menuOpen: true,
    timeRange: [new Date('2026-01-01T00:00:00Z'), new Date('2026-01-02T00:00:00Z')],
  })

  const result = await mountView(Grafana, { props: { config: CONFIG } })
  mounted.push(result.wrapper)
  await flushPromises()
  return result
}

describe('Grafana — iframe refusee par nginx', () => {
  it("charge le tableau de bord depuis /grafananyx/", async () => {
    const { wrapper } = await mountGrafana()

    expect(wrapper.find('iframe').attributes('src')).toContain('./grafananyx/d/abc123/energy')
  })

  it("couvre la page d'erreur par le message de refus et un bouton Reessayer", async () => {
    const { wrapper } = await mountGrafana()
    expect(wrapper.find('.iframe-refused').exists()).toBe(false)

    wrapper.vm.iframeRefused = true
    await flushPromises()

    expect(wrapper.find('.iframe-refused').exists()).toBe(true)
    expect(wrapper.find('.iframe-refused').text()).toContain('Access refused')

    await wrapper.find('.iframe-refused button').trigger('click')
    expect(wrapper.vm.iframeRefused).toBe(false)
    expect(wrapper.vm.iframeReloadKey).toBe(1)
  })
})
