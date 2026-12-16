import { useState, type KeyboardEvent } from 'react'
import { Check, ChevronDown, Palette } from 'lucide-react'
import { Dialog } from './dialogs'
import { EditorMenu } from './EditorMenu'
import { normalizeColor } from './model'

const columns = 10
const hues = ['red berry', 'red', 'orange', 'yellow', 'green', 'cyan', 'cornflower blue', 'blue', 'purple', 'magenta']

/** Ten columns of hues, from a gray row and a bright row down through three light and three dark shades. */
const shades: [string, string[]][] = [
  ['', ['black', 'dark gray 4', 'dark gray 3', 'dark gray 2', 'dark gray 1', 'gray', 'light gray 1', 'light gray 2', 'light gray 3', 'white']],
  ['', hues],
  ['light 3', []], ['light 2', []], ['light 1', []], ['dark 1', []], ['dark 2', []], ['dark 3', []],
]
const values = [
  '#000000', '#434343', '#666666', '#999999', '#b7b7b7', '#cccccc', '#d9d9d9', '#efefef', '#f3f3f3', '#ffffff',
  '#980000', '#ff0000', '#ff9900', '#ffff00', '#00ff00', '#00ffff', '#4a86e8', '#0000ff', '#9900ff', '#ff00ff',
  '#e6b8af', '#f4cccc', '#fce5cd', '#fff2cc', '#d9ead3', '#d0e0e3', '#c9daf8', '#cfe2f3', '#d9d2e9', '#ead1dc',
  '#dd7e6b', '#ea9999', '#f9cb9c', '#ffe599', '#b6d7a8', '#a2c4c9', '#a4c2f4', '#9fc5e8', '#b4a7d6', '#d5a6bd',
  '#cc4125', '#e06666', '#f6b26b', '#ffd966', '#93c47d', '#76a5af', '#6d9eeb', '#6fa8dc', '#8e7cc3', '#c27ba0',
  '#a61c00', '#cc0000', '#e69138', '#f1c232', '#6aa84f', '#45818e', '#3c78d8', '#3d85c6', '#674ea7', '#a64d79',
  '#85200c', '#990000', '#b45f06', '#bf9000', '#38761d', '#134f5c', '#1155cc', '#0b5394', '#351c75', '#741b47',
  '#5b0f00', '#660000', '#783f04', '#7f6000', '#274e13', '#0c343d', '#1c4587', '#073763', '#20124d', '#4c1130',
]
const names = shades.flatMap(([shade, row]) => row.length ? row
  : hues.map(hue => `${shade.split(' ')[0]} ${hue} ${shade.split(' ')[1]}`))
export const colorPalette = values.map((color, index) => {
  const name = names[index]
  return { name: name[0].toUpperCase() + name.slice(1), color }
})

/** Dark swatches get a white tick, light ones a dark tick. */
function isDark(color: string) {
  const [r, g, b] = [1, 3, 5].map(start => parseInt(color.slice(start, start + 2), 16))
  return r * .299 + g * .587 + b * .114 < 150
}

function Swatches({ value, onChoose }: { value?: string; onChoose: (color: string) => void }) {
  const chosen = normalizeColor(value)
  const start = Math.max(0, colorPalette.findIndex(({ color }) => color === chosen))
  function move(event: KeyboardEvent<HTMLDivElement>) {
    const steps: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }
    const step = steps[event.key]
    const swatches = Array.from(event.currentTarget.querySelectorAll('button'))
    const index = swatches.findIndex(swatch => swatch === document.activeElement)
    const next = index + step
    // Moving up off the top row or down off the bottom one goes on to the menu's other buttons.
    if (!step || index < 0 || next < 0 || next >= swatches.length) {
      if (step && index >= 0) {
        event.preventDefault()
        event.stopPropagation()
        const buttons = Array.from(event.currentTarget.closest('.menu-popover')?.querySelectorAll<HTMLButtonElement>('button:enabled') ?? [])
        const outside = next < 0 ? buttons.slice(0, buttons.indexOf(swatches[0])).at(-1) : buttons[buttons.indexOf(swatches.at(-1)!) + 1]
        outside?.focus()
      }
      return
    }
    event.preventDefault()
    event.stopPropagation()
    swatches[next].focus()
  }
  return <div className="color-swatches" role="group" aria-label="Colors" onKeyDown={move}>
    {colorPalette.map(({ name, color }, index) => <button key={color} type="button" title={name} aria-label={name} aria-pressed={color === chosen}
      tabIndex={index === start ? 0 : -1} className={color === '#ffffff' || !isDark(color) ? 'light' : undefined} style={{ backgroundColor: color }}
      onClick={() => onChoose(color)}>{color === chosen && <Check size={13} strokeWidth={3} color={isDark(color) ? '#fff' : '#202124'} aria-hidden="true" />}</button>)}
  </div>
}

export function TextColor({ value, onChange, highlight = false }: { value?: string; onChange: (color?: string) => void; highlight?: boolean }) {
  const [custom, setCustom] = useState<string>()
  const color = normalizeColor(custom)
  const title = highlight ? 'Highlight color' : 'Text color'
  return <>
    <EditorMenu label={title} icon={highlight ? <ChevronDown size={13} /> : <Palette size={17} />} iconOnly extraClass={`ink-control color-menu ${highlight ? 'highlight-colors' : ''}`}
      content={close => <>
        <button type="button" className="color-reset" onClick={() => { close(); onChange() }}>{highlight ? 'Remove highlight' : 'Default text color'}</button>
        <Swatches value={value} onChoose={chosen => { close(); onChange(chosen) }} />
      </>}
      items={[{ label: 'Custom color…', separated: true, run: () => setCustom(value ?? (highlight ? '#fff09a' : '#20252c')) }]} />
    {custom !== undefined && <Dialog title={title} onClose={() => setCustom(undefined)}>
      <form onSubmit={event => { event.preventDefault(); if (color) { setCustom(undefined); onChange(color) } }}>
        <div className="ink-fields">
          <label className="form-label">Color picker<input type="color" value={color ?? '#20252c'} onChange={event => setCustom(event.target.value)} /></label>
          <label className="form-label">Hex color<input autoFocus maxLength={7} value={custom} onChange={event => setCustom(event.target.value)} /></label>
        </div>
        <div className="dialog-actions"><button type="button" className="button quiet" onClick={() => setCustom(undefined)}>Cancel</button><button className="button primary" disabled={!color}>Apply color</button></div>
      </form>
    </Dialog>}
  </>
}
