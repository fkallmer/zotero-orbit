import { config } from '../../package.json'

/**
 * Menu icons, shipped with Orbit rather than borrowed from Zotero's skin: a
 * skin file can go away between versions, and the entry is then drawn blank.
 * Every entry needs one: the menu manager only adds `menuitem-iconic`, the
 * class Zotero's context menus are laid out for, when an icon is given.
 * All are 16px and take their colour from the menu through `context-fill`.
 */
const base = `chrome://${config.addonRef}/content/icons`

/** Also the graph tab's own icon. */
export const GRAPH_ICON = `${base}/pane16.svg`
export const TALLIES_ICON = `${base}/menu-tallies.svg`
export const IMPACT_ICON = `${base}/menu-impact.svg`
