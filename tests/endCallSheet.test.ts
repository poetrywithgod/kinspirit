// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EndCallSheet } from '../src/app/EndCallSheet'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement | null = null
const show = async (props: Partial<Parameters<typeof EndCallSheet>[0]> = {}) => {
  const p = { onLeave: vi.fn(), onEnd: vi.fn(async () => true), onClose: vi.fn(), ...props }
  host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  await act(async () => root.render(createElement(EndCallSheet, p)))
  return { p, root }
}
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('.sheet button')]
const byText = (t: string) => buttons().find((b) => b.textContent?.includes(t))!

afterEach(() => {
  host?.remove()
  host = null
})

describe('the leave-or-end choice', () => {
  it('offers leaving, ending for everyone, and cancel', async () => {
    await show()
    expect(document.querySelector('[role=dialog]')?.getAttribute('aria-label')).toBe('Leave or end the call')
    expect(buttons().map((b) => b.textContent)).toEqual(['Leave call (others stay in it)', 'End call for everyone', 'Cancel'])
    expect(byText('End call for everyone').classList.contains('danger')).toBe(true)
  })
  it('Leave only leaves', async () => {
    const { p } = await show()
    await act(async () => byText('Leave call').click())
    expect(p.onLeave).toHaveBeenCalledTimes(1)
    expect(p.onEnd).not.toHaveBeenCalled()
  })
  it('End call for everyone ends it and closes the choice', async () => {
    const { p } = await show()
    await act(async () => byText('End call for everyone').click())
    expect(p.onEnd).toHaveBeenCalledTimes(1)
    expect(p.onLeave).not.toHaveBeenCalled()
    expect(p.onClose).toHaveBeenCalledTimes(1)
  })
  it('shows progress and cannot be tapped twice while ending', async () => {
    let finish: (v: boolean) => void = () => undefined
    const { p } = await show({ onEnd: vi.fn(() => new Promise<boolean>((r) => (finish = r))) })
    await act(async () => byText('End call for everyone').click())
    expect(byText('Ending for everyone').disabled).toBe(true)
    expect(buttons().every((b) => b.disabled)).toBe(true)
    await act(async () => byText('Ending for everyone').click())
    expect(p.onEnd).toHaveBeenCalledTimes(1)
    await act(async () => finish(true))
    expect(p.onClose).toHaveBeenCalled()
  })
  it('Cancel and a tap outside close it without doing anything', async () => {
    const { p } = await show()
    await act(async () => byText('Cancel').click())
    await act(async () => (document.querySelector('.sheet-wrap') as HTMLElement).click())
    expect(p.onClose).toHaveBeenCalledTimes(2)
    expect(p.onLeave).not.toHaveBeenCalled()
    expect(p.onEnd).not.toHaveBeenCalled()
  })
})
