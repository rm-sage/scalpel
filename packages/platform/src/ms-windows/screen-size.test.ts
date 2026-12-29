import type { BrowserWindow, Rectangle } from 'electron'
import { expect, it, vi } from 'vitest'

const primary = { x: 0, y: 0, width: 3440, height: 1440 }
const above = { x: 0, y: -1440, width: 3440, height: 1440 }
vi.mock('electron', () => ({ screen: { getAllDisplays: () => [{ bounds: primary }, { bounds: above }] } }))

import { avoidExactScreenSize } from './screen-size'

/** Wrap a window, set its bounds, and return what Electron was asked for. */
function applied(bounds: Partial<Rectangle>): unknown {
  const setBounds = vi.fn()
  const win = { setBounds } as unknown as BrowserWindow
  avoidExactScreenSize(win)
  win.setBounds(bounds)
  expect(setBounds).toHaveBeenCalledOnce()
  return setBounds.mock.calls[0][0]
}

it.each([
  ['the primary screen', primary],
  ['another screen', above],
])('is one pixel taller than %s when it would match it', (_, display) => {
  expect(applied(display)).toEqual({ ...display, height: 1441 })
})

it.each([
  ['a smaller window', { x: 100, y: 100, width: 400, height: 300 }],
  ['a screen-sized window elsewhere', { ...primary, x: 10 }],
  ['a window that is already taller', { ...primary, height: 1441 }],
  ['a move without a size', { x: 0, y: 0 }],
])('leaves %s alone', (_, bounds) => {
  expect(applied(bounds)).toEqual(bounds)
})
