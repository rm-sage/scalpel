import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  BrowserWindow: { getFocusedWindow: () => null },
  screen: { getDisplayNearestPoint: () => ({ scaleFactor: 1 }) },
}))
vi.mock('./snap-canvas', () => ({ getSnapCanvasWindow: () => null, setSnapGhost: vi.fn() }))
vi.mock('@scalpel/platform', () => ({ platform: () => ({ windowTracker: { inputAllowed: () => true } }) }))

import { aroundNativeDialog } from './focus'
import { type OverlayState, overlays, setMainOverlayGetter } from './state'
import { dropTopmostWhileFocused } from './topmost'

/** Every window's Z-order, bottom to top. Topmost windows always sit above the rest. */
let stack: FakeWindow[] = []

class FakeWindow extends EventEmitter {
  topmost = true
  destroyed = false
  constructor() {
    super()
    stack.push(this)
  }
  moveTop = vi.fn(() => {
    stack = [...stack.filter((w) => w !== this), this]
  })
  setAlwaysOnTop = vi.fn((flag: boolean) => {
    if (this.destroyed) throw new Error('Object has been destroyed')
    if (this.topmost === flag) return
    this.topmost = flag
    this.moveTop()
  })
  isAlwaysOnTop = () => this.topmost
  isDestroyed = () => this.destroyed
}

const byHeight = () => [...stack.filter((w) => !w.topmost), ...stack.filter((w) => w.topmost)]

function wire(): FakeWindow {
  const win = new FakeWindow()
  dropTopmostWhileFocused(win as unknown as BrowserWindow)
  return win
}

function overlay(id = 'test'): FakeWindow {
  const win = wire()
  overlays.set(id, { win } as unknown as OverlayState)
  return win
}

function mainOverlay(): FakeWindow {
  const win = wire()
  setMainOverlayGetter(() => win as unknown as BrowserWindow)
  return win
}

beforeEach(() => {
  stack = []
  vi.stubGlobal('process', { ...process, platform: 'win32' })
})
afterEach(() => {
  // Leave no focus holder behind for the next test.
  for (const win of stack) win.emit('blur')
  overlays.clear()
  setMainOverlayGetter(() => null)
  vi.unstubAllGlobals()
})

describe('dropTopmostWhileFocused', () => {
  it('is an ordinary window while it holds focus and topmost again afterwards', () => {
    const win = overlay()
    win.emit('focus')
    expect(win.topmost).toBe(false)
    win.emit('blur')
    expect(win.topmost).toBe(true)
    expect(win.setAlwaysOnTop).toHaveBeenLastCalledWith(true, 'screen-saver')
  })

  it.each(['linux', 'darwin'])('leaves %s windows alone', (platform) => {
    vi.stubGlobal('process', { ...process, platform })
    const win = overlay()
    win.emit('focus')
    win.emit('blur')
    expect(win.setAlwaysOnTop).not.toHaveBeenCalled()
  })

  it('keeps the focused overlay above the others', () => {
    const main = mainOverlay()
    const pinned = overlay('pinned')
    const radial = overlay('radial')
    radial.emit('focus')
    expect(byHeight()).toEqual([pinned, main, radial])
    radial.emit('blur')
    expect(stack.every((w) => w.topmost)).toBe(true)
    main.emit('focus')
    expect(byHeight().at(-1)).toBe(main)
  })

  it.each([
    ['blur first', ['blur', 'focus']],
    ['focus first', ['focus', 'blur']],
  ])('follows focus from one overlay to another (%s)', (_, order) => {
    const from = overlay('from')
    const to = overlay('to')
    from.emit('focus')
    for (const event of order) (event === 'blur' ? from : to).emit(event)
    expect(stack.some((w) => w.topmost)).toBe(false)
    expect(byHeight().at(-1)).toBe(to)
    to.emit('blur')
    expect(stack.every((w) => w.topmost)).toBe(true)
  })

  it('restores the others when the focused window is destroyed', () => {
    const other = overlay('other')
    const win = overlay('win')
    win.emit('focus')
    win.destroyed = true
    win.emit('closed')
    expect(other.topmost).toBe(true)
  })
})

describe('with a native dialog', () => {
  /** Open a dialog from `win` the way Windows does: it takes the focus. */
  function openDialog(win: FakeWindow) {
    let close!: () => void
    const done = aroundNativeDialog(() => new Promise<void>((resolve) => (close = resolve)))
    win.emit('blur')
    return { close, done }
  }

  it('keeps every overlay below the dialog, then puts them back on top', async () => {
    const other = overlay('other')
    const win = overlay('win')
    win.emit('focus')
    const dialog = openDialog(win)
    expect([win.topmost, other.topmost]).toEqual([false, false])
    dialog.close()
    await dialog.done
    expect([win.topmost, other.topmost]).toEqual([true, true])
  })

  it('stays ordinary when the dialog hands focus back before it settles', async () => {
    const win = overlay()
    win.emit('focus')
    const dialog = openDialog(win)
    win.emit('focus')
    dialog.close()
    await dialog.done
    expect(win.topmost).toBe(false)
    win.emit('blur')
    expect(win.topmost).toBe(true)
  })

  it('restores an overlay created while the dialog was open', async () => {
    const win = overlay('win')
    win.emit('focus')
    const dialog = openDialog(win)
    const late = overlay('late')
    late.emit('focus')
    late.emit('blur')
    expect(late.topmost).toBe(false)
    dialog.close()
    await dialog.done
    expect(late.topmost).toBe(true)
  })
})
