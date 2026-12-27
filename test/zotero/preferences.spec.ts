/**
 * Opens the real settings window. The pane is wired by a pane script that
 * waits for Zotero's synthetic `load`; when that never arrives the pane still
 * draws, and every button in it is dead. Only Zotero itself can show that.
 *
 * Dependency-free throws, like the other specs here.
 */

import { config } from '../../package.json'

declare const Zotero: any
declare function describe(title: string, fn: (this: { timeout: (ms: number) => void }) => void): void
declare function it(title: string, fn: () => void | Promise<void>): void
declare function after(fn: () => void | Promise<void>): void

function ok(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

const prefix = `zotero-prefpane-${config.addonRef}`
const orderPref = `${config.prefsPrefix}.databaseOrder`

async function until<T>(what: string, probe: () => T | null | undefined | false): Promise<T> {
  for (let i = 0; i < 100; i++) {
    const value = probe()
    if (value) return value
    await Zotero.Promise.delay(100)
  }
  throw new Error(`timed out waiting for ${what}`)
}

describe('Orbit settings pane', function () {
  this.timeout(30000)

  const savedOrder: unknown = Zotero.Prefs.get(orderPref, true)
  let win: any = null

  const byId = (id: string): any => win.document.getElementById(`${prefix}-${id}`)

  after(() => {
    win?.close()
    if (savedOrder === undefined) Zotero.Prefs.clear(orderPref, true)
    else Zotero.Prefs.set(orderPref, savedOrder, true)
  })

  it('is wired once Zotero has loaded it', async () => {
    const pane = Zotero.PreferencePanes.pluginPanes.find((p: any) => p.pluginID === config.addonID)
    ok(pane, 'the pane is not registered')
    win = Zotero.Utilities.Internal.openPreferences(pane.id)
    ok(win, 'the settings window did not open')
    await until('the pane markup', () => byId('validate-databases'))
    // Filled in by the load handler, never by the markup.
    await until('the load handler', () => byId('openAlexContact-status-text')?.hasAttribute('data-l10n-id'))
  })

  it('validates and saves the citation sources from the button', () => {
    byId('databaseOrderExposed').value = 'openalex, crossref'
    byId('validate-databases').doCommand()
    ok(byId('database-status').hasAttribute('data-l10n-id'), 'the button showed no result')
    const saved = Zotero.Prefs.get(orderPref, true)
    ok(saved === 'openalex,crossref', `saved ${String(saved)}`)
  })

  it('rejects an unknown source and keeps the saved order', () => {
    byId('databaseOrderExposed').value = 'nonsense'
    byId('validate-databases').doCommand()
    ok(Zotero.Prefs.get(orderPref, true) === 'openalex,crossref', 'an invalid order was saved')
  })
})
