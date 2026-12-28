/**
 * Zotero 11 can have several main windows, each with its own library view, so
 * `Zotero.getActiveZoteroPane()` names the window the reader last used, not
 * the one they just clicked in. These resolve the window a click came from.
 */

type Pane = NonNullable<ReturnType<typeof Zotero.getActiveZoteroPane>>

/** The window that owns an event's target, or null when it has none. */
export function windowOf(event: Event | null | undefined): Window | null {
  const target = event?.target as Node | null | undefined
  return target?.ownerDocument?.defaultView ?? null
}

/**
 * The ZoteroPane of the main window a node lives in, falling back to the
 * active one for a node outside any main window.
 */
export function paneOf(node: Node | null | undefined): Pane | null {
  const win = node?.ownerDocument?.defaultView
  return (win?.ZoteroPane as Pane | undefined) ?? Zotero.getActiveZoteroPane() ?? null
}

/** The ZoteroPane of the window an event came from. */
export function paneOfEvent(event: Event | null | undefined): Pane | null {
  return paneOf(event?.target as Node | null | undefined)
}
