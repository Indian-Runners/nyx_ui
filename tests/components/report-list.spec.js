// @vitest-environment jsdom
/**
 * `ReportList` — la liste des définitions de rapports.
 *
 * La description tenait sur plusieurs lignes dans la colonne « Report » et étirait chaque ligne
 * du tableau. Elle est maintenant sur une seule ligne avec une ellipse, et son texte complet
 * s'affiche dans une infobulle au survol ; les largeurs des colonnes sont fixées explicitement.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushPromises } from '@vue/test-utils'

import ReportList from '@/components/ReportList.vue'
import { mountView, resetStore } from '../helpers/mount-view'

vi.mock('axios')

const LONG_DESCRIPTION =
  "Rapport quotidien des livraisons : detail par client, quantites, heures d'arrivee pour Bruxelles et Anvers."

const creds = {
  token: 'token-42',
  user: { login: 'alice', id: 'alice@example.com', language: 'fr', privileges: ['reporteditor'] },
}
creds.hasPrivilege = (privilege) => privilege === 'reporteditor'

const RECORDS = [
  {
    _id: 'id_1',
    _index: 'nyx_reportdef',
    _source: {
      title: 'Rapport des livraisons',
      description: LONG_DESCRIPTION,
      icon: 'regular/clipboard',
      output: ['docx', 'pdf'],
      privileges: ['admin'],
      parameters: [{ name: 'p1', title: 'Periode', type: 'interval' }],
    },
  },
  {
    _id: 'id_2',
    _index: 'nyx_reportdef',
    _source: {
      title: 'Inventaire',
      description: '',
      icon: 'regular/clipboard',
      output: ['xlsx'],
      privileges: [],
      parameters: [],
    },
  },
]

const mounted = []
afterEach(() => {
  while (mounted.length) mounted.pop().unmount()
})

async function mountList() {
  resetStore({ creds, apiurl: 'https://api.test/api/v1/' })
  const axios = (await import('axios')).default
  axios.post.mockResolvedValue({ data: { error: '', records: RECORDS } })
  const result = await mountView(ReportList, {
    stubs: { ReportEditor: true, ReportGenerator: true },
  })
  mounted.push(result.wrapper)
  await flushPromises()
  return result
}

describe('ReportList — description tronquée avec infobulle', () => {
  it('affiche la description sur une ligne ellipsée et son texte complet dans l\'infobulle', async () => {
    const { wrapper } = await mountList()

    const descriptions = wrapper.findAll('.report-description')
    expect(descriptions.length).toBe(1)
    expect(descriptions[0].text()).toBe(LONG_DESCRIPTION)

    const tooltips = wrapper.findAllComponents({ name: 'ElTooltip' })
    const descriptionTip = tooltips.find((t) => t.props('content') === LONG_DESCRIPTION)
    expect(descriptionTip, 'infobulle portant la description complète').toBeTruthy()
    expect(descriptionTip.props('popperStyle')).toEqual({ maxWidth: '420px', whiteSpace: 'normal' })
  })

  it('n\'ouvre pas d\'infobulle sans description', async () => {
    const { wrapper } = await mountList()

    // la ligne sans description n'a pas de .report-description ni d'infobulle de description
    const rows = wrapper.findAll('.el-table__row')
    expect(rows[1].findAll('.report-description').length).toBe(0)
  })

  it('porte l\'ellipse en CSS et des largeurs de colonnes explicites', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/components/ReportList.vue'), 'utf8')

    expect(source).toMatch(/\.report-description\s*\{[^}]*text-overflow:\s*ellipsis/)
    expect(source).toMatch(/\.report-description\s*\{[^}]*white-space:\s*nowrap/)
    expect(source).toContain('min-width="420"')
    expect(source).toContain('width="130"')
    expect(source).toContain('width="90"')
    expect(source).toContain('width="100"')
    expect(source).toContain('width="300"')
  })
})
