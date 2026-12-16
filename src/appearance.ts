import { useSyncExternalStore } from 'react'

export const themes = ['system', 'light', 'dark'] as const
export type Theme = typeof themes[number]
export type Unit = 'in' | 'cm'
export type PageView = 'pages' | 'continuous'
/** An unset view follows the screen: continuous on phones, pages elsewhere. */
export type Appearance = { theme: Theme; whitePage: boolean; unit: Unit; rulers: boolean; view?: PageView; typewriter?: boolean }

export const themeLabels: Record<Theme, string> = { system: 'Match system', light: 'Light', dark: 'Dark' }
// public/theme.js reads the same key before the app loads.
const storageKey = 'scenemargin-appearance'
const systemDark = window.matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set<() => void>()

function read(): Appearance {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
    return { theme: themes.find(theme => theme === saved.theme) ?? 'system', whitePage: saved.whitePage === true,
      unit: saved.unit === 'cm' ? 'cm' : 'in', rulers: saved.rulers !== false,
      view: saved.view === 'pages' || saved.view === 'continuous' ? saved.view : undefined, ...(saved.typewriter === true ? { typewriter: true } : {}) }
  } catch { return { theme: 'system', whitePage: false, unit: 'in', rulers: true } }
}

let current = read()

function apply() {
  const dark = current.theme === 'dark' || (current.theme === 'system' && systemDark.matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.documentElement.dataset.paper = current.whitePage ? 'white' : 'auto'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#191a1c' : '#ffffff')
}

function changed(next: Appearance) {
  current = next
  apply()
  listeners.forEach(listener => listener())
}

apply()
systemDark.addEventListener('change', apply)
window.addEventListener('storage', event => { if (event.key === storageKey) changed(read()) })

export function setAppearance(changes: Partial<Appearance>) {
  const next = { ...current, ...changes }
  try { localStorage.setItem(storageKey, JSON.stringify(next)) } catch { /* The choice still applies until this page closes. */ }
  changed(next)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useAppearance() {
  return useSyncExternalStore(subscribe, () => current)
}
