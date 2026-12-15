import { useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useAppearance, type Unit } from './appearance'
import { marginLimit, pixels, setMargin, type PageSetup, type Side } from './page'

export const perUnit: Record<Unit, number> = { in: 1, cm: 2.54 }
export const showLength = (inches: number, unit: Unit) => String(Number((inches * perUnit[unit]).toFixed(2)))

const names: Record<Side, string> = { top: 'Top margin', right: 'Right margin', bottom: 'Bottom margin', left: 'Left margin' }

function Handle({ side, page, unit, length, zoom, onPreview, onChange }: {
  side: Side; page: PageSetup; unit: Unit; length: number; zoom: number;
  onPreview: (value?: number) => void; onChange: (page: PageSetup) => void;
}) {
  const [drag, setDrag] = useState<{ start: number; value: number; current: number }>()
  const horizontal = side === 'left' || side === 'right'
  const fromEnd = side === 'right' || side === 'bottom'
  const value = drag?.current ?? page.margins[side]
  const step = unit === 'in' ? 1 / 16 : .1 / 2.54
  const snap = (next: number) => setMargin(page, side, Math.round(next / step) * step).margins[side]

  function move(event: PointerEvent) {
    if (!drag) return
    const travel = ((horizontal ? event.clientX : event.clientY) - drag.start) / zoom / pixels
    const current = snap(drag.value + (fromEnd ? -travel : travel))
    setDrag({ ...drag, current })
    onPreview(fromEnd ? length - current : current)
  }
  function finish(commit: boolean) {
    if (!drag) return
    setDrag(undefined)
    onPreview()
    if (commit && drag.current !== page.margins[side]) onChange(setMargin(page, side, drag.current))
  }
  function keys(event: KeyboardEvent) {
    const direction = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 0
    if (event.key === 'Escape' && drag) { event.stopPropagation(); finish(false); return }
    if (!direction) return
    event.preventDefault()
    onChange(setMargin(page, side, snap(value + direction * step * (fromEnd ? -1 : 1) * (event.shiftKey ? 4 : 1))))
  }
  return <button type="button" className={`ruler-handle ${side}`} role="slider" aria-label={names[side]} aria-orientation={horizontal ? 'horizontal' : 'vertical'}
    aria-valuemin={.25} aria-valuemax={Number(marginLimit(page, side).toFixed(2))} aria-valuenow={Number(value.toFixed(3))} aria-valuetext={`${showLength(value, unit)} ${unit}`}
    title={`${names[side]}: ${showLength(value, unit)} ${unit}`}
    style={{ [horizontal ? 'left' : 'top']: (fromEnd ? length - value : value) * pixels }}
    onPointerDown={event => {
      if (event.button) return
      event.currentTarget.setPointerCapture(event.pointerId)
      setDrag({ start: horizontal ? event.clientX : event.clientY, value: page.margins[side], current: page.margins[side] })
    }} onPointerMove={move} onPointerUp={() => finish(true)} onPointerCancel={() => finish(false)} onKeyDown={keys} />
}

function Scale({ length, unit, vertical }: { length: number; unit: Unit; vertical?: boolean }) {
  const size = pixels / perUnit[unit]
  const divisions = unit === 'in' ? 8 : 2
  const marks = Array.from({ length: Math.floor(length * perUnit[unit] * divisions) }, (_, index) => index + 1)
  const extent = length * pixels
  return <svg className="ruler-scale" width={vertical ? 20 : extent} height={vertical ? extent : 20} aria-hidden="true">
    {marks.map(mark => {
      const at = mark * size / divisions
      if (mark % divisions === 0) {
        if (extent - at < 8) return null
        return vertical ? <text key={mark} x={10} y={at} transform={`rotate(-90 10 ${at})`} dy={3.5}>{mark / divisions}</text> : <text key={mark} x={at} y={10} dy={3.5}>{mark / divisions}</text>
      }
      const reach = mark % (divisions / 2) === 0 ? 3 : 1.5
      return vertical ? <line key={mark} x1={10 - reach} x2={10 + reach} y1={at} y2={at} /> : <line key={mark} y1={10 - reach} y2={10 + reach} x1={at} x2={at} />
    })}
  </svg>
}

export function Rulers({ page, zoom, sheetTop, onChange }: { page: PageSetup; zoom: number; sheetTop: number; onChange: (page: PageSetup) => void }) {
  const { unit } = useAppearance()
  const [guide, setGuide] = useState<{ axis: 'x' | 'y'; at: number }>()
  const shared = { page, unit, zoom, onChange }
  const { margins, width, height } = page
  return <>
    <div className="ruler across" role="group" aria-label="Horizontal ruler">
      <div className="ruler-area" style={{ left: margins.left * pixels, right: margins.right * pixels }} />
      <Scale length={width} unit={unit} />
      {(['left', 'right'] as const).map(side => <Handle key={side} side={side} length={width} {...shared} onPreview={at => setGuide(at === undefined ? undefined : { axis: 'x', at })} />)}
      {guide?.axis === 'x' && <div className="ruler-guide" style={{ left: guide.at * pixels }} />}
    </div>
    <div className="ruler down" role="group" aria-label="Vertical ruler" style={{ top: sheetTop, height: height * pixels }}>
      <div className="ruler-area" style={{ top: margins.top * pixels, bottom: margins.bottom * pixels }} />
      <Scale length={height} unit={unit} vertical />
      {(['top', 'bottom'] as const).map(side => <Handle key={side} side={side} length={height} {...shared} onPreview={at => setGuide(at === undefined ? undefined : { axis: 'y', at })} />)}
      {guide?.axis === 'y' && <div className="ruler-guide" style={{ top: guide.at * pixels, width: width * pixels }} />}
    </div>
  </>
}
