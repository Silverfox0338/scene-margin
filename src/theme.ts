import type { CSSProperties } from 'react'
import { luminance, type PluginTheme } from './plugins'

// tokens.css derives readable light and dark variants from these colors.
export function pluginTheme(theme?: PluginTheme): { style?: CSSProperties; 'data-plugin-theme'?: string; 'data-plugin-paper'?: string; 'data-plugin-dark-paper'?: string } {
  if (!theme) return {}
  const { accent, canvas, paper, ink, dark } = theme
  const light = luminance(accent)
  return {
    'data-plugin-theme': '',
    ...(paper ? { 'data-plugin-paper': '' } : {}),
    ...(dark?.paper ? { 'data-plugin-dark-paper': '' } : {}),
    style: {
      '--plugin-accent': accent, '--plugin-canvas': canvas,
      '--plugin-on-accent': light > .179 ? '#111111' : '#ffffff',
      '--plugin-accent-ink': light > .13 ? '#25211f' : accent,
      '--plugin-dark-accent': dark?.accent ?? accent,
      ...(dark?.canvas ? { '--plugin-dark-canvas': dark.canvas } : {}),
      ...(paper ? { '--plugin-paper': paper, '--plugin-ink': ink } : {}),
      ...(dark?.paper ? { '--plugin-dark-paper': dark.paper, '--plugin-dark-ink': dark.ink } : {}),
    } as CSSProperties,
  }
}
