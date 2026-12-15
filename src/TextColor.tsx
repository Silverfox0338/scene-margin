import { useState } from 'react'
import { ChevronDown, Palette } from 'lucide-react'
import { Dialog } from './dialogs'
import { EditorMenu } from './EditorMenu'
import { normalizeColor } from './model'

const palette = [
  ['Black', '#20252c'], ['Slate', '#536273'], ['Red', '#cc1a1a'], ['Orange', '#b04a1d'],
  ['Green', '#268c33'], ['Teal', '#00808c'], ['Blue', '#285ba7'], ['Purple', '#8c33bf'],
]
const highlights = [
  ['Yellow', '#fff09a'], ['Peach', '#ffd6ae'], ['Pink', '#ffc9dc'],
  ['Green', '#d9efac'], ['Blue', '#c2e8ff'], ['Lavender', '#dfd1fa'],
]

export function TextColor({ value, onChange, highlight = false }: { value?: string; onChange: (color?: string) => void; highlight?: boolean }) {
  const [custom, setCustom] = useState<string>()
  const color = normalizeColor(custom)
  const title = highlight ? 'Highlight color' : 'Text color'
  return <>
    <EditorMenu label={title} icon={highlight ? <ChevronDown size={13} /> : <Palette size={17} />} iconOnly extraClass={`ink-control ${highlight ? 'highlight-colors' : ''}`} items={[
      { label: highlight ? 'Remove highlight' : 'Default text color', run: () => onChange() },
      ...(highlight ? highlights : palette).map(([label, color]) => ({
        label, icon: <span className="ink-swatch" aria-hidden="true" style={{ backgroundColor: color }} />,
        run: () => onChange(color),
      })),
      { label: 'Custom color…', run: () => setCustom(value ?? (highlight ? '#fff09a' : '#20252c')) },
    ]} />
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
