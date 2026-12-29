import { type BrowserWindow, screen } from 'electron'

/** Fork fix for Corsair iCUE, which stopped switching profiles once an overlay
 *  had been clicked. On every foreground change iCUE looks at the previous
 *  foreground window first, and ignores the change if that window is
 *  always-on-top and its rectangle equals a screen's. An overlay over a
 *  borderless game is both, so once clicked it blocked every later change.
 *
 *  One pixel taller breaks the match at any moment. Taller, not shorter: it still
 *  covers the screen, so Windows has no reason to bring up the taskbar. Wraps
 *  setBounds because electron-overlay-window resizes the main overlay itself. */
export function avoidExactScreenSize(win: BrowserWindow): void {
  const setBounds = win.setBounds
  win.setBounds = (bounds, animate) => {
    const matches = screen
      .getAllDisplays()
      .some(
        ({ bounds: d }) =>
          bounds.x === d.x && bounds.y === d.y && bounds.width === d.width && bounds.height === d.height,
      )
    setBounds.call(win, matches ? { ...bounds, height: (bounds.height ?? 0) + 1 } : bounds, animate)
  }
}
