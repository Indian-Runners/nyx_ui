/**
 * The short URL of a Kibana dashboard (`utils/kibanaUrl.js`).
 *
 * Kibana 9 loads the dashboard from its saved object and the console only uses the short URL:
 * it carries the period and the refresh (`_g`), no panel list and no `_a` query.
 */

import { describe, it, expect } from 'vitest'

import { DEFAULT_KIBANA_TIME, kibanaAppUrl, kibanaDashboardPath } from '@/utils/kibanaUrl.js'

const dash = (attributes = {}, overrides = {}) => ({
  id: 'dash-1',
  space: 'default',
  attributes: {
    description: 'Deliveries over time',
    panelsJSON: '[]',
    ...attributes,
  },
  ...overrides,
})

describe('kibanaDashboardPath — periode et rafraichissement', () => {
  it('prend la periode par defaut quand le formulaire n\'en a pas', () => {
    const { path, kibanaTime } = kibanaDashboardPath({ dash: dash() })

    expect(kibanaTime).toBe(DEFAULT_KIBANA_TIME)
    expect(path).toContain('_g=(refreshInterval:(pause:!t,value:0),time:(from:now-7d,mode:quick,to:now))')
  })

  it('garde la periode choisie', () => {
    const { kibanaTime } = kibanaDashboardPath({
      dash: dash(),
      kibanaTime: 'from:now-1y,mode:quick,to:now',
    })

    expect(kibanaTime).toBe('from:now-1y,mode:quick,to:now')
  })

  it('ecrit le rafraichissement quand la case est cochee et qu\'une duree est choisie', () => {
    const { path } = kibanaDashboardPath({
      dash: dash(),
      timeRefresh: true,
      timeRefreshValue: '30000',
    })

    expect(path).toContain('refreshInterval:(pause:!f,value:30000)')
  })

  it('n\'ecrit pas de rafraichissement quand la duree manque', () => {
    const { path } = kibanaDashboardPath({ dash: dash(), timeRefresh: true, timeRefreshValue: null })

    expect(path).toContain('refreshInterval:(pause:!t,value:0)')
  })
})

describe('kibanaDashboardPath — chemin et etat', () => {
  it('pointe sur /view/<id> et ne porte plus les panneaux', () => {
    const { path } = kibanaDashboardPath({
      dash: dash({
        panelsJSON: JSON.stringify([
          { panelIndex: '1', id: 'p1', type: 'visualization' },
          { panelIndex: '2', id: 'p&2', type: 'search' },
        ]),
        optionsJSON: '{"hidePanelTitles":true,"useMargins":false}',
      }),
    })

    expect(path.startsWith('/view/dash-1?embed=true&_g=')).toBe(true)
    expect(path).not.toContain('panels')
    expect(path).not.toContain('options')
    expect(path).not.toContain('description')
    expect(path).not.toContain('title:Test')
  })

  it('ne porte plus de requete `_a` : la short URL s\'arrete a `_g`', () => {
    const { path } = kibanaDashboardPath({
      dash: dash({
        kibanaSavedObjectMeta: {
          searchSourceJSON: JSON.stringify({ query: { language: 'lucene', query: 'status:open' } }),
        },
      }),
    })

    expect(path).not.toContain('&_a=')
    expect(path).not.toContain('status:open')
    expect(path).toMatch(/\)$/)
  })
})

describe('kibanaAppUrl', () => {
  it('remplace kibana par kibananyx dans l\'URL de base', () => {
    expect(kibanaAppUrl({ dash: dash(), baseUrl: '/kibana/', dashboardPath: '/view/x' })).toBe(
      './kibananyx//app/dashboards#/view/x'
    )
  })

  it('ajoute l\'espace quand il n\'est pas celui par defaut', () => {
    expect(
      kibanaAppUrl({
        dash: dash({}, { space: 'ops' }),
        baseUrl: '/kibana/',
        dashboardPath: '/view/x',
      })
    ).toBe('./kibananyx/s/ops/app/dashboards#/view/x')
  })

  it('n\'ajoute rien pour l\'espace par defaut', () => {
    expect(
      kibanaAppUrl({ dash: dash({}, { space: 'default' }), baseUrl: '/kibana/', dashboardPath: 'x' })
    ).toBe('./kibananyx//app/dashboards#x')
  })
})
