import { useEffect, useState } from 'react'
import { setAppearance, useAppearance, type Unit } from './appearance'
import type { Draft } from './model'
import { formatPage, isScreenplay, paperSize, paperSizes, resizePage, savePageDefault, setMargin, sides, titleFields, type PageSetup, type PaperSize, type TitlePage } from './page'
import { perUnit, showLength } from './Ruler'

const titleLabels: Record<keyof TitlePage, string> = { title: 'Title', credit: 'Credit line', author: 'Author', source: 'Based on', date: 'Draft date', contact: 'Contact details' }
const sideLabels = { top: 'Top', bottom: 'Bottom', left: 'Left', right: 'Right' }

function LengthField({ label, name, inches, unit, onChange }: { label: string; name?: string; inches: number; unit: Unit; onChange: (inches: number) => void }) {
  const shown = showLength(inches, unit)
  const [value, setValue] = useState(shown)
  useEffect(() => { setValue(shown) }, [shown])
  function commit() {
    const next = Number(value.replace(',', '.'))
    if (value.trim() && Number.isFinite(next) && value !== shown) onChange(next / perUnit[unit])
    // The limit may return the same length, so put the accepted value back.
    setValue(shown)
  }
  return <label className="length-field"><span>{label}</span><span className="length-input"><input inputMode="decimal" aria-label={name ?? label} value={value}
    onFocus={event => event.target.select()} onChange={event => setValue(event.target.value)} onBlur={commit}
    onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commit() } }} /><span>{unit}</span></span></label>
}

export function PagePanel({ draft, page, onChange }: { draft: Draft; page: PageSetup; onChange: (changes: Partial<Draft>) => void }) {
  const { unit } = useAppearance()
  const [savedDefault, setSavedDefault] = useState<string>()
  const size = paperSize(page)
  const landscape = page.width > page.height
  const setPage = (next: PageSetup) => { setSavedDefault(undefined); onChange({ page: next }) }
  const { titlePage } = draft

  return <div className="tools-body page-panel">
    <section><h3>Paper</h3>
      <label className="form-label">Size<select value={size} onChange={event => {
        if (event.target.value === 'custom') return
        const { width, height } = paperSizes[event.target.value as PaperSize]
        setPage(landscape ? resizePage(page, height, width) : resizePage(page, width, height))
      }}>{(Object.keys(paperSizes) as PaperSize[]).map(name => <option key={name} value={name}>{paperSizes[name].label}</option>)}
        {size === 'custom' && <option value="custom">Custom</option>}</select></label>
      <div className="field-pair">
        <LengthField label="Width" inches={page.width} unit={unit} onChange={width => setPage(resizePage(page, width, page.height))} />
        <LengthField label="Height" inches={page.height} unit={unit} onChange={height => setPage(resizePage(page, page.width, height))} />
      </div>
      <div className="choice-row" role="group" aria-label="Orientation">
        <button aria-pressed={!landscape} onClick={() => { if (landscape) setPage(resizePage(page, page.height, page.width)) }}>Portrait</button>
        <button aria-pressed={landscape} onClick={() => { if (!landscape) setPage(resizePage(page, page.height, page.width)) }}>Landscape</button>
      </div>
    </section>
    <section><div className="section-heading"><h3>Margins</h3><div className="choice-row small" role="group" aria-label="Units">
      <button aria-pressed={unit === 'in'} onClick={() => setAppearance({ unit: 'in' })}>in</button>
      <button aria-pressed={unit === 'cm'} onClick={() => setAppearance({ unit: 'cm' })}>cm</button>
    </div></div>
      <div className="field-pair">{sides.map(side => <LengthField key={side} label={sideLabels[side]} name={`${sideLabels[side]} margin`} inches={page.margins[side]} unit={unit}
        onChange={value => setPage(setMargin(page, side, value))} />)}</div>
      <div className="page-actions">
        <button className="button quiet compact" onClick={() => setPage({ ...formatPage(draft.template.format), header: page.header })}>Reset</button>
        <button className="button quiet compact" onClick={() => setSavedDefault(savePageDefault(page) ? 'New scripts will use this page.' : 'This browser could not save the default.')}>Use for new scripts</button>
      </div>
      {savedDefault && <p className="panel-note" role="status">{savedDefault}</p>}
    </section>
    <section><h3>Header and numbers</h3>
      <label className="form-label">Header text<input value={page.header} maxLength={120} onChange={event => setPage({ ...page, header: event.target.value })} /></label>
      <label className="check-row"><input type="checkbox" checked={page.pageNumbers} onChange={event => setPage({ ...page, pageNumbers: event.target.checked })} /> Page numbers from page 2</label>
      {isScreenplay(draft.template.format) && <label className="check-row"><input type="checkbox" checked={!!draft.sceneNumbers} onChange={event => onChange({ sceneNumbers: event.target.checked })} /> Scene numbers</label>}
    </section>
    <section><h3>Title page</h3>
      <label className="check-row"><input type="checkbox" checked={!!titlePage} onChange={event => onChange({
        titlePage: event.target.checked ? { title: draft.name, credit: 'Written by', author: '', source: '', date: '', contact: '' } : undefined,
      })} /> Include a title page</label>
      {titlePage && titleFields.map(key => <label className="form-label" key={key}>{titleLabels[key]}{key === 'contact'
        ? <textarea rows={3} value={titlePage[key]} maxLength={600} onChange={event => onChange({ titlePage: { ...titlePage, [key]: event.target.value } })} />
        : <input value={titlePage[key]} maxLength={200} onChange={event => onChange({ titlePage: { ...titlePage, [key]: event.target.value } })} />}</label>)}
    </section>
  </div>
}
