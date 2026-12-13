// @vitest-environment jsdom
/**
 * `CamelRoutes` — the Camel route monitor.
 *
 * The screen reads `nyx_route_info-*`, an index a Node-RED flow fills from the broker's
 * `ROUTE_STATUS` topic. What is asserted here is what the screen decides:
 *
 * - the aggregation it sends (one bucket per `RouteId`, newest document first, bounded window);
 * - the row it derives from a bucket, in particular the age computed from the aggregation's
 *   `reported` value — the field a stale pipeline moves, and the reason the column exists;
 * - the signals: a route that left `Started`, an empty table (never green), a failed search;
 * - the refresh timer, and its removal on unmount.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import axios from 'axios'

import CamelRoutes from '@/components/CamelRoutes.vue'
import { resetStore, mountView } from '../helpers/mount-view'

vi.mock('axios')

const config = (payload = {}) => ({
  rec_id: 'rec-camel',
  type: 'internal',
  config: { index: 'nyx_route_info-*', ...payload },
})

/** A `generic_search` answer shaped like the real one (terms + top_hits + max). */
const searchResponse = (buckets = null) => ({
  status: 200,
  data: {
    took: 3,
    error: '',
    aggs: {
      routes: {
        buckets:
          buckets ||
          [
            {
              key: 'PLCLOG1',
              doc_count: 1,
              reported: { value: Date.now() - 3000 },
              latest: {
                hits: {
                  hits: [
                    {
                      _source: {
                        RouteId: 'PLCLOG1',
                        State: 'Started',
                        EndpointUri: 'jms://queue:PLCLOG1',
                        Uptime: '5m10s',
                        workflow: 'CamelWorker1',
                        ExchangesTotal: 12,
                        ExchangesCompleted: 12,
                        ExchangesFailed: 0,
                        ExchangesInflight: 0,
                        MeanProcessingTime: 2,
                        LastExchangeCompletedTimestamp: Date.now() - 5000,
                      },
                    },
                  ],
                },
              },
            },
            {
              key: 'ModuleInfo',
              doc_count: 1,
              reported: { value: Date.now() - 4000 },
              latest: {
                hits: {
                  hits: [
                    {
                      _source: {
                        RouteId: 'ModuleInfo',
                        State: 'Started',
                        EndpointUri: 'timer://lifesign?period=5000',
                        Uptime: '5m10s',
                        workflow: 'CamelWorker1',
                        ExchangesTotal: 42,
                        ExchangesFailed: 0,
                        ExchangesInflight: 0,
                        MeanProcessingTime: 1,
                      },
                    },
                  ],
                },
              },
            },
            {
              key: 'ConvertNyxModuleInfo',
              doc_count: 1,
              reported: { value: Date.now() - 90000 },
              latest: {
                hits: {
                  hits: [
                    {
                      _source: {
                        RouteId: 'ConvertNyxModuleInfo',
                        State: 'Stopped',
                        EndpointUri: 'jms://topic:RPN_MODULE_INFO',
                        Uptime: '5m10s',
                        workflow: 'CamelWorker1',
                        ExchangesTotal: 3,
                        ExchangesFailed: 2,
                        ExchangesInflight: 1,
                        MeanProcessingTime: -1,
                      },
                    },
                  ],
                },
              },
            },
          ],
      },
    },
  },
})

async function mountRoutes(payload = {}) {
  const message = { error: vi.fn(), success: vi.fn() }
  const notify = vi.fn()
  const mounted = await mountView(CamelRoutes, {
    at: '/main/rec-camel',
    props: { config: config(payload) },
    mocks: { $message: message, $notify: notify },
  })
  await flushPromises()
  return { ...mounted, message, notify }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  resetStore({
    apiurl: 'api/v1/',
    creds: { token: 'tok', user: { language: 'en', privileges: ['admin'], id: 'u-1', login: 'alice' } },
  })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('CamelRoutes — requete envoyee', () => {
  it('agrege une route par RouteId, avec le document le plus recent', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountRoutes()

    const [url, body] = axios.post.mock.calls[0]
    expect(url).toContain('generic_search/nyx_route_info-*')
    expect(url).toContain('token=tok')

    const routes = body.aggs.routes
    expect(routes.terms.field).toBe('RouteId.keyword')
    expect(routes.aggs.reported.max.field).toBe('@timestamp')
    const top = routes.aggs.latest.top_hits
    expect(top.size).toBe(1)
    expect(top.sort[0]['@timestamp'].order).toBe('desc')
    expect(top._source).toContain('State')
    expect(body.size).toBe(0)
  })

  it('borne la fenetre pour ne pas afficher des routes mortes depuis des mois', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountRoutes()

    const range = axios.post.mock.calls[0][1].query.bool.filter[0].range['@timestamp']
    expect(range.gte).toBe('now-60m')
    expect(range.lte).toBe('now')

    wrapper.vm.windowMinutes = 15
    expect(wrapper.vm.buildQuery().query.bool.filter[0].range['@timestamp'].gte).toBe('now-15m')
  })

  it('accepte l index et la periode de la configuration de l application', async () => {
    axios.post.mockResolvedValue(searchResponse())
    await mountRoutes({ index: 'nyx_route_info-2026.12', window_minutes: 5, refresh_seconds: 30 })

    const [url, body] = axios.post.mock.calls[0]
    expect(url).toContain('generic_search/nyx_route_info-2026.12')
    expect(body.query.bool.filter[0].range['@timestamp'].gte).toBe('now-5m')
  })

  it('ne tire rien sans jeton', async () => {
    resetStore({ apiurl: 'api/v1/', creds: {} })
    await mountRoutes()
    expect(axios.post).not.toHaveBeenCalled()
  })
})

describe('CamelRoutes — lignes', () => {
  it('mappe chaque bucket en ligne lisible', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountRoutes()

    expect(wrapper.vm.rows.length).toBe(3)
    const [plc, , convert] = wrapper.vm.rows
    expect(plc).toMatchObject({
      routeId: 'PLCLOG1',
      workflow: 'CamelWorker1',
      state: 'Started',
      endpoint: 'jms://queue:PLCLOG1',
      uptime: '5m10s',
      exchanges: 12,
      failed: 0,
      inflight: 0,
    })
    expect(plc.ageSeconds).toBeLessThan(10)
    expect(convert.failed).toBe(2)
  })

  it('calcule l age depuis la valeur agregee, pas depuis _source', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountRoutes()

    // 90 s entre le dernier document et maintenant
    const convert = wrapper.vm.rows.find(r => r.routeId === 'ConvertNyxModuleInfo')
    expect(convert.ageSeconds).toBeGreaterThanOrEqual(89)
    expect(convert.ageSeconds).toBeLessThanOrEqual(91)
  })

  it('supporte un agregat vide ou un bucket sans hit', async () => {
    axios.post.mockResolvedValue(searchResponse([{ key: 'Test', reported: { value: null } }]))
    const { wrapper } = await mountRoutes()

    expect(wrapper.vm.rows.length).toBe(1)
    expect(wrapper.vm.rows[0]).toMatchObject({ routeId: 'Test', state: 'Unknown', exchanges: 0 })
    expect(wrapper.vm.rows[0].ageSeconds).toBeNull()
  })

  it('filtre sur la route, l endpoint, le worker ou l etat', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountRoutes()

    wrapper.vm.filter = 'plclog'
    expect(wrapper.vm.filteredRows.map(r => r.routeId)).toEqual(['PLCLOG1'])

    wrapper.vm.filter = 'rpn_module'
    expect(wrapper.vm.filteredRows.map(r => r.routeId)).toEqual(['ConvertNyxModuleInfo'])

    wrapper.vm.filter = 'camelworker'
    expect(wrapper.vm.filteredRows.length).toBe(3)

    wrapper.vm.filter = 'stopped'
    expect(wrapper.vm.filteredRows.map(r => r.routeId)).toEqual(['ConvertNyxModuleInfo'])

    wrapper.vm.filter = ''
    expect(wrapper.vm.filteredRows.length).toBe(3)
  })
})

describe('CamelRoutes — signaux', () => {
  it('compte les routes demarrees, arretees et les echanges', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountRoutes()

    expect(wrapper.vm.rows.length).toBe(3)
    expect(wrapper.vm.startedCount).toBe(2)
    expect(wrapper.vm.stoppedRows.map(r => r.routeId)).toEqual(['ConvertNyxModuleInfo'])
    expect(wrapper.vm.totalExchanges).toBe(57)
    expect(wrapper.vm.totalFailed).toBe(2)
    expect(wrapper.vm.workflows).toEqual(['CamelWorker1'])
  })

  it('peint les compteurs avec les variables de theme et la semantique', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountRoutes()

    const byKey = Object.fromEntries(wrapper.vm.kpis.map(k => [k.key, k]))
    // inline colour: a literal would be unreadable in dark mode
    expect(byKey.routes.color).toBe('var(--el-text-color-primary, #303133)')
    expect(byKey.exchanges.color).toBe('#f56c6c') // failures present
    expect(byKey.stopped.color).toBe('#f56c6c') // one route not started
    expect(byKey.started.color).toBe('#e6a23c') // 2 of 3
  })

  it('n affiche pas de vert quand aucune route ne remonte', async () => {
    axios.post.mockResolvedValue(searchResponse([]))
    const { wrapper } = await mountRoutes()

    const byKey = Object.fromEntries(wrapper.vm.kpis.map(k => [k.key, k]))
    expect(byKey.routes.value).toBe(0)
    expect(byKey.started.color).toBe('var(--el-text-color-primary, #303133)')
  })

  it('marque la ligne quand une route n est plus demarree ou n est plus remontee', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountRoutes()

    const plc = wrapper.vm.rows.find(r => r.routeId === 'PLCLOG1')
    const convert = wrapper.vm.rows.find(r => r.routeId === 'ConvertNyxModuleInfo')
    expect(wrapper.vm.rowClass({ row: plc })).toBe('')
    expect(wrapper.vm.rowClass({ row: convert })).toBe('route-ko')

    wrapper.vm.staleSeconds = 1
    expect(wrapper.vm.rowClass({ row: plc })).toBe('route-stale')
  })

  it('traduit l etat en type de tag', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountRoutes()

    expect(wrapper.vm.stateTag('Started')).toBe('success')
    expect(wrapper.vm.stateTag('Stopped')).toBe('warning')
    expect(wrapper.vm.stateTag('Suspended')).toBe('warning')
    expect(wrapper.vm.stateTag('Starting')).toBe('danger')
  })
})

describe('CamelRoutes — affichage', () => {
  it('rend une duree, une date et un age lisibles', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountRoutes()

    expect(wrapper.vm.ageText(null)).toBe('-')
    expect(wrapper.vm.ageText(4)).toBe('4 s')
    expect(wrapper.vm.ageText(120)).toBe('2 min')
    expect(wrapper.vm.ageText(7200)).toBe('2 h')
    expect(wrapper.vm.ms(-1)).toBe('-')
    expect(wrapper.vm.ms(undefined)).toBe('-')
    expect(wrapper.vm.ms(7)).toBe(7)
    expect(wrapper.vm.formatTs(null)).toBe('-')
    expect(wrapper.vm.formatTs('not a date')).toBe('-')
    expect(wrapper.vm.formatTs(Date.now())).toMatch(/^\d{2}:\d{2}:\d{2}$/)
    // an older exchange carries its date
    expect(wrapper.vm.formatTs(Date.now() - 40 * 24 * 3600 * 1000)).toMatch(/^\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  })

  it('affiche les lignes dans le tableau', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountRoutes()
    await wrapper.vm.$nextTick()

    const text = wrapper.text()
    expect(text).toContain('PLCLOG1')
    expect(text).toContain('jms://queue:PLCLOG1')
    expect(text).toContain('jms://topic:RPN_MODULE_INFO')
  })
})

describe('CamelRoutes — source de la route', () => {
  it('lit le schema du endpoint, et rien quand il n y en a pas', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountRoutes()

    expect(wrapper.vm.sourceScheme('jms://queue:PLCLOG1')).toBe('jms')
    expect(wrapper.vm.sourceScheme('timer://lifesign?period=5000')).toBe('timer')
    expect(wrapper.vm.sourceScheme('file:/data/in?noop=true')).toBe('file')
    expect(wrapper.vm.sourceScheme('https://host/api')).toBe('https')
    expect(wrapper.vm.sourceScheme('direct:start')).toBe('direct')
    expect(wrapper.vm.sourceScheme('')).toBe('')
    expect(wrapper.vm.sourceScheme(null)).toBe('')
    // no colon: a bare name, not a scheme
    expect(wrapper.vm.sourceScheme('route1')).toBe('')
    // a path before the colon is not a scheme
    expect(wrapper.vm.sourceScheme('/data/in:file')).toBe('')
  })

  it('donne une couleur par famille, et la meme pour la meme famille', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountRoutes()

    const broker = wrapper.vm.sourceColour('jms')
    expect(wrapper.vm.sourceColour('amqp')).toBe(broker) // same family
    expect(wrapper.vm.sourceColour('timer')).not.toBe(broker)
    expect(wrapper.vm.sourceColour('file')).not.toBe(broker)
    expect(wrapper.vm.sourceColour('timer')).toBe(wrapper.vm.sourceColour('quartz'))
    // unknown scheme: one neutral colour, not a random one
    expect(wrapper.vm.sourceColour('controlbus')).toBe('#606266')
    expect(wrapper.vm.sourceColour('')).toBe('#606266')
  })

  it('porte la source sur la ligne et la rend en pastille coloree', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountRoutes()
    await wrapper.vm.$nextTick()

    expect(wrapper.vm.rows.map(r => r.source)).toEqual(['jms', 'timer', 'jms'])
    const badges = wrapper.findAll('.src')
    expect(badges.length).toBe(3)
    expect(badges[0].text()).toBe('jms')
    expect(badges[1].text()).toBe('timer')
    // the background is the family colour, on the element itself
    expect(badges[1].attributes('style')).toContain('rgb(46, 158, 91)')
  })

  it('trouve une route par sa source', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountRoutes()

    wrapper.vm.filter = 'timer'
    expect(wrapper.vm.filteredRows.map(r => r.routeId)).toEqual(['ModuleInfo'])
  })
})

describe('CamelRoutes — erreurs', () => {
  it('explique un index jamais alimente', async () => {
    axios.post.mockResolvedValue({ status: 200, data: { error: 'index_not_found_exception' } })
    const { wrapper } = await mountRoutes()

    expect(wrapper.vm.rows).toEqual([])
    expect(wrapper.vm.error).toBe('index_not_found_exception')
    expect(wrapper.vm.errorHint).toContain('Nothing has ever been indexed')
  })

  it('distingue un refus d acces d une panne', async () => {
    axios.post.mockRejectedValue({ response: { status: 403 }, message: 'Forbidden' })
    const { wrapper: forbidden } = await mountRoutes()
    expect(forbidden.vm.error).toContain('camel privilege')

    axios.post.mockRejectedValue(new Error('Network Error'))
    const { wrapper: broken } = await mountRoutes()
    expect(broken.vm.error).toBe('Unable to load the route status')
    expect(broken.vm.errorHint).toBe('Network Error')
  })

  it('efface l erreur quand une requete suivante aboutit', async () => {
    axios.post.mockResolvedValue({ status: 200, data: { error: 'boom' } })
    const { wrapper } = await mountRoutes()
    expect(wrapper.vm.error).toBe('boom')

    axios.post.mockResolvedValue(searchResponse())
    await wrapper.vm.load()
    await flushPromises()
    expect(wrapper.vm.error).toBe('')
    expect(wrapper.vm.rows.length).toBe(3)
  })
})

describe('CamelRoutes — rafraichissement', () => {
  it('rafraichit toutes les 5 s et s arrete au demontage', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountRoutes()
    expect(axios.post).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(5000)
    expect(axios.post).toHaveBeenCalledTimes(2)

    wrapper.vm.autoRefresh = false
    wrapper.vm.applyAutoRefresh()
    await vi.advanceTimersByTimeAsync(15000)
    expect(axios.post).toHaveBeenCalledTimes(2)

    wrapper.vm.autoRefresh = true
    wrapper.vm.applyAutoRefresh()
    wrapper.unmount()
    // `beforeUnmount` cleared the interval: 15 s of timers change nothing
    await vi.advanceTimersByTimeAsync(15000)
    expect(axios.post).toHaveBeenCalledTimes(2)
  })
})

describe('CamelRoutes — controle des routes', () => {
  /** L'ordre part sur /sendmessage, la recherche sur generic_search : deux reponses differentes. */
  const routed = (payload = {}) =>
    axios.post.mockImplementation((url) =>
      String(url).indexOf('sendmessage') >= 0
        ? Promise.resolve({ status: 200, data: { error: '' } })
        : Promise.resolve(searchResponse(payload.buckets))
    )

  it('arrete une route demarree, demarre une route arretee', async () => {
    routed()
    const { wrapper } = await mountRoutes()

    const started = wrapper.vm.rows.find(r => r.routeId === 'PLCLOG1')
    const stopped = wrapper.vm.rows.find(r => r.routeId === 'ConvertNyxModuleInfo')
    expect(wrapper.vm.controlAction(started)).toBe('stop')
    expect(wrapper.vm.controlAction(stopped)).toBe('start')
  })

  it('poste la consigne sur ROUTE_CONTROL avec le workflow de la ligne', async () => {
    routed()
    const { wrapper } = await mountRoutes()

    const row = wrapper.vm.rows.find(r => r.routeId === 'ConvertNyxModuleInfo')
    wrapper.vm.sendControl(row)
    await flushPromises()

    const call = axios.post.mock.calls.find(c => String(c[0]).indexOf('sendmessage') >= 0)
    expect(call).toBeTruthy()
    expect(call[0]).toContain('sendmessage?token=tok')
    expect(call[1].destination).toBe('/queue/ROUTE_CONTROL')
    expect(JSON.parse(call[1].headers)).toEqual({ workflow: 'CamelWorker1' })
    expect(JSON.parse(call[1].body)).toEqual({ routeId: 'ConvertNyxModuleInfo', action: 'start' })
  })

  it('ne poste rien pour une ligne sans workflow', async () => {
    routed()
    const { wrapper } = await mountRoutes()

    wrapper.vm.sendControl({ routeId: 'Orpheline', workflow: '', state: 'Started' })
    await flushPromises()
    expect(axios.post.mock.calls.filter(c => String(c[0]).indexOf('sendmessage') >= 0)).toHaveLength(0)
  })

  it('signale un refus du rest sans casser l ecran', async () => {
    axios.post.mockImplementation((url) =>
      String(url).indexOf('sendmessage') >= 0
        ? Promise.resolve({ status: 403, data: { error: 'destination not allowed' } })
        : Promise.resolve(searchResponse())
    )
    const { wrapper, notify } = await mountRoutes()

    const row = wrapper.vm.rows.find(r => r.routeId === 'PLCLOG1')
    wrapper.vm.sendControl(row)
    await flushPromises()

    expect(notify).toHaveBeenCalled()
    expect(notify.mock.calls[0][0].type).toBe('error')
    expect(wrapper.vm.rows.length).toBe(3)
  })

  it('cache le bouton aux comptes non administrateurs', async () => {
    resetStore({
      apiurl: 'api/v1/',
      creds: { token: 'tok', user: { language: 'en', privileges: ['camel'], id: 'u-2', login: 'bob' } },
    })
    routed()
    const { wrapper } = await mountRoutes()

    expect(wrapper.vm.canControl).toBe(false)
    expect(wrapper.find('.el-button--danger').exists()).toBe(false)
  })

  it('n offre pas de bouton pour la route de controle du runner', async () => {
    routed({
      buckets: [
        {
          key: 'RouteControl',
          reported: { value: Date.now() - 1000 },
          latest: {
            hits: {
              hits: [
                {
                  _source: {
                    RouteId: 'RouteControl',
                    State: 'Started',
                    EndpointUri: 'jms://queue:ROUTE_CONTROL',
                    workflow: 'CamelWorker1',
                  },
                },
              ],
            },
          },
        },
      ],
    })
    const { wrapper } = await mountRoutes()

    expect(wrapper.vm.isControlRoute(wrapper.vm.rows[0])).toBe(true)
    expect(wrapper.find('.el-button--danger').exists()).toBe(false)
  })

  it('n envoie pas deux fois la meme consigne pendant l attente', async () => {
    routed()
    const { wrapper } = await mountRoutes()

    const row = wrapper.vm.rows.find(r => r.routeId === 'PLCLOG1')
    wrapper.vm.pending[row.routeId] = true
    wrapper.vm.sendControl(row)
    await flushPromises()
    expect(axios.post.mock.calls.filter(c => String(c[0]).indexOf('sendmessage') >= 0)).toHaveLength(0)
  })
})

describe('CamelRoutes — lien Kaoto', () => {
  /** Le designer ouvre desormais le worker et le fichier par la query string. */
  it('ouvre le fichier de routes du worker dans Kaoto', async () => {
    axios.post.mockResolvedValue({ status: 200, data: searchResponse() })
    const opened = vi.spyOn(window, 'open').mockImplementation(() => null)
    const { wrapper } = await mountRoutes()

    wrapper.vm.openKaoto({ routeId: 'PLCLOG1', workflow: 'CamelWorker1' })

    expect(opened).toHaveBeenCalledTimes(1)
    expect(opened.mock.calls[0][0]).toBe('/kaoto/files/?worker=CamelWorker1&file=CamelWorker1.camel.yaml')
    opened.mockRestore()
  })

  it('n ouvre rien pour une ligne sans workflow', async () => {
    axios.post.mockResolvedValue({ status: 200, data: searchResponse() })
    const opened = vi.spyOn(window, 'open').mockImplementation(() => null)
    const { wrapper } = await mountRoutes()

    wrapper.vm.openKaoto({ routeId: 'Orpheline', workflow: '' })
    wrapper.vm.openKaoto(null)

    expect(opened).not.toHaveBeenCalled()
    opened.mockRestore()
  })

  it('cache le lien aux comptes sans le privilege kaoto', async () => {
    resetStore({
      apiurl: 'api/v1/',
      creds: { token: 'tok', hasPrivilege: () => false, user: { language: 'en', id: 'u-3', login: 'carol' } },
    })
    axios.post.mockResolvedValue({ status: 200, data: searchResponse() })
    const { wrapper } = await mountRoutes()

    expect(wrapper.vm.canKaoto).toBe(false)
    expect(wrapper.find('.col-kaoto').exists()).toBe(false)
  })

  it('montre le lien a un compte qui porte le privilege kaoto', async () => {
    resetStore({
      apiurl: 'api/v1/',
      creds: { token: 'tok', hasPrivilege: (p) => p === 'kaoto', user: { language: 'en', id: 'u-4', login: 'dave' } },
    })
    axios.post.mockResolvedValue({ status: 200, data: searchResponse() })
    const { wrapper } = await mountRoutes()

    expect(wrapper.vm.canKaoto).toBe(true)
    expect(wrapper.find('.col-kaoto').exists()).toBe(true)
  })
})
