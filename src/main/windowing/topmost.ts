import type { BrowserWindow } from 'electron'
import { getMainOverlay, overlays } from './state'

/** Windows that gave up always-on-top, bottom to top. */
const yielded = new Set<BrowserWindow>()
/** The overlay holding the OS focus. */
let holder: BrowserWindow | null = null
let nativeDialogOpen = false

/** Fork fix for Corsair iCUE: clicking an overlay makes Scalpel the foreground
 *  app, and iCUE then stops switching profiles for every program. The likely
 *  trigger is a focused window that is also always-on-top over the borderless
 *  game, so overlays are ordinary windows for as long as one holds the focus.
 *  Windows only: iCUE doesn't run on Linux, and macOS overlays are panels. */
export function dropTopmostWhileFocused(win: BrowserWindow): void {
  if (process.platform !== 'win32') return
  win.on('focus', () => {
    if (win.isDestroyed()) return
    holder = win
    // An ordinary window can't sit above a topmost one, so every overlay steps
    // down. Each lands above the last: the focused one goes at the end, and the
    // main overlay stays above persistent layers such as the whiteboard.
    const others = [...[...overlays.values()].map((state) => state.win), getMainOverlay()]
    for (const other of others) {
      if (other && other !== win && !other.isDestroyed() && other.isAlwaysOnTop()) yieldTopmost(other)
    }
    yieldTopmost(win)
    // If it had already stepped down, clearing the flag again doesn't raise it.
    win.moveTop()
  })
  const release = (): void => {
    // Focus may already have moved to another overlay.
    if (holder !== win) return
    holder = null
    restoreTopmost()
  }
  win.on('blur', release)
  win.on('closed', release)
}

/** Told by aroundNativeDialog when the first dialog opens and the last closes.
 *  A dialog blurs the overlay it was opened from and must stay above it. */
export function setNativeDialogOpen(open: boolean): void {
  nativeDialogOpen = open
  if (!open) restoreTopmost()
}

function yieldTopmost(win: BrowserWindow): void {
  // Re-adding moves it to the top of the order.
  yielded.delete(win)
  yielded.add(win)
  win.setAlwaysOnTop(false)
}

function restoreTopmost(): void {
  if (holder || nativeDialogOpen) return
  for (const win of yielded) {
    if (win.isDestroyed()) continue
    win.setAlwaysOnTop(true, 'screen-saver')
    // The flag alone doesn't raise a window the game was clicked in front of.
    win.moveTop()
  }
  yielded.clear()
}
