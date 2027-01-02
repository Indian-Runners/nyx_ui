// @vitest-environment jsdom
/**
 * K8sMonitor — the Kubernetes monitor laid out as one column per node, pods grouped by stack.
 *
 * What is asserted here is what the screen decides from the `k8s_status` documents:
 *
 * - the grouping rules (namespace first, then pod-name patterns, `other` as the catch-all) and
 *   their order inside a node column;
 * - the pod state computed from `status`, `ready` and `restarts` (ok / warn / danger);
 * - the display name: a Deployment's ReplicaSet hash and random suffix are stripped, a
 *   StatefulSet's ordinal stays;
 * - the filter, the `problems only` switch and the counters;
 * - the refresh timer and its removal on unmount;
 * - the error paths (index never fed, access refused, network failure).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import axios from 'axios'

import K8sMonitor from '@/components/K8sMonitor.vue'
import { resetStore, mountView } from '../helpers/mount-view'

vi.mock('axios')

const config = (payload = {}) => ({
  rec_id: 'rec-k8s',
  type: 'internal',
  config: { index: 'k8s_status', ...payload },
})

const hit = (src) => ({
  _id: `${src.namespace || 'nyx'}-${src.name}`.toLowerCase(),
  _index: 'k8s_status',
  _source: src,
})

const pods = [
  { name: 'patroni-0', namespace: 'nyx', node: 'demo3', status: 'Running', ready: '1/1', restarts: 0, image: 'snuids/patroni:1' },
  { name: 'etcd-0', namespace: 'nyx', node: 'demo1', status: 'Running', ready: '1/1', restarts: 0, image: 'snuids/etcd:1' },
  { name: 'es-data-0', namespace: 'nyx', node: 'demo2', status: 'Running', ready: '1/1', restarts: 0, image: 'elasticsearch:9.5.1' },
  { name: 'artemis-slave-5b9bcd84bc-d7kg7', namespace: 'nyx', node: 'demo2', status: 'Running', ready: '0/1', restarts: 0, image: 'snuids/artemis:1' },
  { name: 'monitor-k8s-86bb474888-t7wx8', namespace: 'nyx', node: 'demo1', status: 'Running', ready: '1/1', restarts: 11, image: 'snuids/nyxmonitork8s:v1.0.0' },
  { name: 'nyx-airport-ui-6c88cb5fb9-59vcr', namespace: 'nyx', node: 'demo1', status: 'Running', ready: '1/1', restarts: 0, image: 'snuids/nyx_airport_ui:1' },
  { name: 'kibana-c6fd579df-pfmbp', namespace: 'nyx', node: 'demo1', status: 'Running', ready: '1/1', restarts: 0, image: 'kibana:9.5.1' },
  { name: 'longhorn-manager-pbl7n', namespace: 'longhorn-system', node: 'demo1', status: 'Running', ready: '2/2', restarts: 1, image: 'longhornio/longhorn-manager:v1' },
  { name: 'coredns-665756785-jr8vh', namespace: 'kube-system', node: 'demo3', status: 'Running', ready: '1/1', restarts: 0, image: 'rancher/coredns:1' },
  { name: 'kaoto-85cc48bc69-gp69w', namespace: 'nyx', node: 'demo3', status: 'Running', ready: '1/1', restarts: 0, image: 'snuids/kaoto:1' },
  { name: 'mystery-7f9c9d8b7-x2x2x', namespace: 'nyx', node: 'demo3', status: 'Pending', ready: '0/1', restarts: 0, image: 'x' },
]

const searchResponse = (records = pods.map(hit)) => ({
  status: 200,
  data: { error: '', took: 0.01, total: records.length, records, aggs: {} },
})

async function mountMonitor(payload = {}) {
  const message = { error: vi.fn(), success: vi.fn() }
  const mounted = await mountView(K8sMonitor, {
    at: '/main/rec-k8s',
    props: { config: config(payload) },
    mocks: { $message: message, $notify: vi.fn() },
  })
  await flushPromises()
  return { ...mounted, message }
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

describe('K8sMonitor — requete envoyee', () => {
  it('lit k8s_status en entier, avec le jeton', async () => {
    axios.post.mockResolvedValue(searchResponse())
    await mountMonitor()

    const [url, body] = axios.post.mock.calls[0]
    expect(url).toContain('generic_search/k8s_status')
    expect(url).toContain('token=tok')
    expect(body.query).toEqual({ match_all: {} })
    expect(body.size).toBe(1000)
  })

  it('accepte l index et la periode de la configuration de l application', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountMonitor({ index: 'k8s_status_test', refresh_seconds: 30 })

    expect(axios.post.mock.calls[0][0]).toContain('generic_search/k8s_status_test')
    expect(wrapper.vm.refreshSeconds).toBe(30)
  })

  it('ne tire rien sans jeton', async () => {
    resetStore({ apiurl: 'api/v1/', creds: {} })
    await mountMonitor()
    expect(axios.post).not.toHaveBeenCalled()
  })
})

describe('K8sMonitor — etat des pods', () => {
  it('classe chaque pod en ok, warn ou danger', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountMonitor()

    const byName = Object.fromEntries(wrapper.vm.rows.map(pod => [pod.name, pod]))
    expect(byName['patroni-0'].state).toBe('ok')
    // ready mais redemarre : avertissement, pas panne
    expect(byName['monitor-k8s-86bb474888-t7wx8'].state).toBe('warn')
    // 0/1 : pas pret
    expect(byName['artemis-slave-5b9bcd84bc-d7kg7'].state).toBe('danger')
    // phase Pending
    expect(byName['mystery-7f9c9d8b7-x2x2x'].state).toBe('danger')
  })

  it('refuse de dire ok sans un ready complet', () => {
    axios.post.mockResolvedValue(searchResponse())
    return mountMonitor().then(({ wrapper }) => {
      expect(wrapper.vm.podState('Running', '1/1', 0)).toBe('ok')
      expect(wrapper.vm.podState('Running', '2/2', 0)).toBe('ok')
      expect(wrapper.vm.podState('Running', '1/2', 0)).toBe('danger')
      expect(wrapper.vm.podState('Running', '', 0)).toBe('danger')
      expect(wrapper.vm.podState('Pending', '1/1', 0)).toBe('danger')
      expect(wrapper.vm.podState('Running', '1/1', 2)).toBe('warn')
    })
  })

  it('retire le suffixe ReplicaSet du nom affiche, garde l ordinal d un StatefulSet', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountMonitor()

    const byName = Object.fromEntries(wrapper.vm.rows.map(pod => [pod.name, pod]))
    expect(byName['nyx-airport-ui-6c88cb5fb9-59vcr'].display).toBe('nyx-airport-ui')
    expect(byName['artemis-slave-5b9bcd84bc-d7kg7'].display).toBe('artemis-slave')
    expect(byName['patroni-0'].display).toBe('patroni-0')
    expect(byName['es-data-0'].display).toBe('es-data-0')
    expect(wrapper.vm.shortPodName('csi-attacher-cf886474-sjwn4')).toBe('csi-attacher')
    // un nom court sans suffixe reste tel quel
    expect(wrapper.vm.shortPodName('etcd-0')).toBe('etcd-0')
    expect(wrapper.vm.shortPodName('')).toBe('')
  })

  it('decrit le pod dans son infobulle', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountMonitor()

    const pod = wrapper.vm.rows.find(row => row.name === 'patroni-0')
    const tooltip = wrapper.vm.podTooltip(pod)
    expect(tooltip).toContain('namespace: nyx')
    expect(tooltip).toContain('status: Running 1/1')
    expect(tooltip).toContain('restarts: 0')
    expect(tooltip).toContain('snuids/patroni:1')
  })
})

describe('K8sMonitor — groupes', () => {
  it('range les pods par pile : SQL, NoSQL, broker, observabilite, aeroport, outils', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountMonitor()

    const groupOf = name => wrapper.vm.rows.find(row => row.name === name).group
    // postgres + patroni + etcd : la base SQL
    expect(groupOf('patroni-0')).toBe('sql')
    expect(groupOf('etcd-0')).toBe('sql')
    // elasticsearch : la base NoSQL
    expect(groupOf('es-data-0')).toBe('nosql')
    expect(groupOf('artemis-slave-5b9bcd84bc-d7kg7')).toBe('broker')
    expect(groupOf('monitor-k8s-86bb474888-t7wx8')).toBe('observability')
    expect(groupOf('kibana-c6fd579df-pfmbp')).toBe('observability')
    expect(groupOf('nyx-airport-ui-6c88cb5fb9-59vcr')).toBe('airport')
    expect(groupOf('kaoto-85cc48bc69-gp69w')).toBe('tools')
  })

  it('classe les namespaces systeme avant les motifs de nom', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountMonitor()

    const byName = Object.fromEntries(wrapper.vm.rows.map(pod => [pod.name, pod]))
    expect(byName['longhorn-manager-pbl7n'].group).toBe('longhorn')
    expect(byName['coredns-665756785-jr8vh'].group).toBe('system')
  })

  it('envoie l inconnu dans other', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountMonitor()

    const unknown = wrapper.vm.rows.find(row => row.name === 'mystery-7f9c9d8b7-x2x2x')
    expect(unknown.group).toBe('other')
    expect(unknown.groupLabel).toBe('Other')
  })

  it('accepte des groupes personnalises, avec other en filet', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountMonitor({
      groups: [
        { key: 'db', label: 'Databases', color: '#123456', match: ['^patroni', '^es-'] },
        { key: 'bad', label: 'Broken', match: ['[unclosed'] },
      ],
    })

    const groupOf = name => wrapper.vm.rows.find(row => row.name === name).group
    expect(groupOf('patroni-0')).toBe('db')
    expect(groupOf('es-data-0')).toBe('db')
    // un motif qui ne compile pas ne casse pas l ecran, il ne matche simplement rien
    expect(groupOf('kaoto-85cc48bc69-gp69w')).toBe('other')
    const db = wrapper.vm.groups.find(group => group.key === 'db')
    expect(db.label).toBe('Databases')
    expect(db.color).toBe('#123456')
  })
})

describe('K8sMonitor — colonnes par noeud', () => {
  it('rend une colonne par noeud, triees, avec leurs seuls groupes', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountMonitor()

    expect(wrapper.vm.nodes.map(node => node.name)).toEqual(['demo1', 'demo2', 'demo3'])
    const demo1 = wrapper.vm.nodes[0]
    expect(demo1.count).toBe(5)
    // ordre de declaration des groupes : longhorn, sql, observability, airport
    expect(demo1.groups.map(group => group.key)).toEqual(['longhorn', 'sql', 'observability', 'airport'])
    const observability = demo1.groups.find(group => group.key === 'observability')
    expect(observability.pods.map(pod => pod.display)).toEqual(['kibana', 'monitor-k8s'])
    expect(observability.color).toBe('#00838f')
  })

  it('compte les incidents du noeud', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountMonitor()

    const demo2 = wrapper.vm.nodes.find(node => node.name === 'demo2')
    expect(demo2.issues).toBe(1)
    const demo3 = wrapper.vm.nodes.find(node => node.name === 'demo3')
    expect(demo3.issues).toBe(1)
    const demo1 = wrapper.vm.nodes.find(node => node.name === 'demo1')
    // monitor-k8s (redemarrage) et longhorn-manager (redemarrage) comptent comme incidents
    expect(demo1.issues).toBe(2)
  })

  it('trie les pods d un groupe par nom affiche', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountMonitor()

    const demo3 = wrapper.vm.nodes.find(node => node.name === 'demo3')
    const sql = demo3.groups.find(group => group.key === 'sql')
    expect(sql.pods.map(pod => pod.display)).toEqual(['patroni-0'])
  })

  it('montre un groupe hors liste plutot que de perdre le pod', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountMonitor()

    wrapper.vm.rows = [
      { id: 'a', name: 'x', display: 'x', namespace: 'nyx', node: 'demo1', status: 'Running', ready: '1/1', restarts: 0, state: 'ok', group: 'legacy', groupLabel: 'legacy' },
    ]
    const groups = wrapper.vm.nodes[0].groups
    expect(groups.map(group => group.key)).toEqual(['legacy'])
    expect(groups[0].pods.length).toBe(1)
  })

  it('affiche un message quand aucun pod n est remonte', async () => {
    axios.post.mockResolvedValue(searchResponse([]))
    const { wrapper } = await mountMonitor()

    expect(wrapper.vm.nodes).toEqual([])
    expect(wrapper.text()).toContain('No pod reported')
  })
})

describe('K8sMonitor — filtre et compteurs', () => {
  it('filtre sur le pod, le groupe, le namespace ou le noeud', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountMonitor()

    wrapper.vm.filter = 'patroni'
    expect(wrapper.vm.filteredPods.map(pod => pod.name)).toEqual(['patroni-0'])
    expect(wrapper.vm.nodes.map(node => node.name)).toEqual(['demo3'])

    wrapper.vm.filter = 'longhorn'
    expect(wrapper.vm.filteredPods.map(pod => pod.name)).toEqual(['longhorn-manager-pbl7n'])

    wrapper.vm.filter = 'demo2'
    expect(wrapper.vm.filteredPods.map(pod => pod.name).sort()).toEqual([
      'artemis-slave-5b9bcd84bc-d7kg7',
      'es-data-0',
    ])

    wrapper.vm.filter = ''
    expect(wrapper.vm.filteredPods.length).toBe(11)
  })

  it('le commutateur problemes seulement masque les pods sains', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountMonitor()

    wrapper.vm.onlyProblems = true
    const states = wrapper.vm.filteredPods.map(pod => pod.state)
    expect(states).not.toContain('ok')
    expect(states.filter(state => state === 'danger').length).toBe(2)
    expect(states.filter(state => state === 'warn').length).toBe(2)
  })

  it('compte les noeuds, pods, sains et incidents', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountMonitor()

    const kpis = Object.fromEntries(wrapper.vm.kpis.map(kpi => [kpi.key, kpi]))
    expect(kpis.nodes.value).toBe(3)
    expect(kpis.pods.value).toBe(11)
    expect(kpis.healthy.value).toBe(7)
    expect(kpis.issues.value).toBe(4)
    expect(kpis.issues.sub).toBe('2 down · 2 restarted')
  })

  it('peint les compteurs avec la semantique, sans vert sur un ecran vide', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountMonitor()

    const kpis = Object.fromEntries(wrapper.vm.kpis.map(kpi => [kpi.key, kpi]))
    expect(kpis.nodes.color).toBe('var(--el-text-color-primary, #303133)')
    expect(kpis.healthy.color).toBe('#e6a23c')
    expect(kpis.issues.color).toBe('#f56c6c')

    axios.post.mockResolvedValue(searchResponse([]))
    const { wrapper: empty } = await mountMonitor()
    const emptyKpis = Object.fromEntries(empty.vm.kpis.map(kpi => [kpi.key, kpi]))
    expect(emptyKpis.healthy.color).toBe('var(--el-text-color-primary, #303133)')
    expect(emptyKpis.issues.color).toBe('var(--el-text-color-primary, #303133)')
  })

  it('rend les colonnes, les groupes et les pods dans le DOM', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountMonitor()
    await wrapper.vm.$nextTick()

    const text = wrapper.text()
    expect(text).toContain('demo1')
    expect(text).toContain('SQL database')
    expect(text).toContain('patroni-0')
    expect(text).toContain('NoSQL database')
    expect(text).toContain('nyx-airport-ui')
    expect(wrapper.findAll('.node-col').length).toBe(3)
    // artemis-slave (0/1) et mystery (Pending) sont marques en danger
    expect(wrapper.findAll('.pod-danger').length).toBe(2)
    expect(wrapper.findAll('.pod-warn').length).toBe(2)
  })
})

describe('K8sMonitor — erreurs et rafraichissement', () => {
  it('explique un index jamais alimente', async () => {
    axios.post.mockResolvedValue({ status: 200, data: { error: 'index_not_found_exception' } })
    const { wrapper } = await mountMonitor()

    expect(wrapper.vm.rows).toEqual([])
    expect(wrapper.vm.error).toBe('index_not_found_exception')
    expect(wrapper.vm.errorHint).toContain('Nothing has ever been indexed')
  })

  it('distingue un refus d acces d une panne', async () => {
    axios.post.mockRejectedValue({ response: { status: 403 }, message: 'Forbidden' })
    const { wrapper: forbidden } = await mountMonitor()
    expect(forbidden.vm.error).toContain('admin privilege')

    axios.post.mockRejectedValue(new Error('Network Error'))
    const { wrapper: broken } = await mountMonitor()
    expect(broken.vm.error).toBe('Unable to load the pod status')
    expect(broken.vm.errorHint).toBe('Network Error')
  })

  it('efface l erreur quand une requete suivante aboutit', async () => {
    axios.post.mockResolvedValue({ status: 200, data: { error: 'boom' } })
    const { wrapper } = await mountMonitor()
    expect(wrapper.vm.error).toBe('boom')

    axios.post.mockResolvedValue(searchResponse())
    await wrapper.vm.load()
    await flushPromises()
    expect(wrapper.vm.error).toBe('')
    expect(wrapper.vm.rows.length).toBe(11)
  })

  it('rafraichit toutes les 15 s et s arrete au demontage', async () => {
    axios.post.mockResolvedValue(searchResponse())
    const { wrapper } = await mountMonitor()
    expect(axios.post).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(15000)
    expect(axios.post).toHaveBeenCalledTimes(2)

    wrapper.vm.autoRefresh = false
    wrapper.vm.applyAutoRefresh()
    await vi.advanceTimersByTimeAsync(60000)
    expect(axios.post).toHaveBeenCalledTimes(2)

    wrapper.vm.autoRefresh = true
    wrapper.vm.applyAutoRefresh()
    wrapper.unmount()
    await vi.advanceTimersByTimeAsync(60000)
    expect(axios.post).toHaveBeenCalledTimes(2)
  })
})
