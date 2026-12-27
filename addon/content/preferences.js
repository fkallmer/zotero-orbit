/* global Zotero, window, document */
/**
 * Wires Orbit's settings pane without inline event handlers, which Firefox's
 * baseline chrome CSP blocks and Zotero 11 only leaves switched off for now.
 *
 * Zotero runs this before it inserts the pane's markup, then dispatches a
 * non-bubbling `load` at each top-level element of the pane. A capturing
 * listener on the document sees it on the way down. One on the window would
 * not: the DOM standard stops `load` events at the document.
 */
document.addEventListener(
  'load',
  function onOrbitPaneLoad(event) {
    if (!event.target || event.target.id !== 'zotero-prefpane-__addonRef__-root') return
    document.removeEventListener('load', onOrbitPaneLoad, true)
    Zotero.__addonInstance__.hooks.onPrefsEvent('load', { window })
  },
  true,
)
