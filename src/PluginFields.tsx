import type { Field, FieldValue } from './plugins'

/** One input a plugin declared, in a panel or in its settings. */
export function PluginField({ field, value, onChange }: { field: Field; value: FieldValue; onChange: (value: FieldValue) => void }) {
  switch (field.type) {
    case 'checkbox': return <label className="check-row"><input type="checkbox" checked={value === true} onChange={event => onChange(event.target.checked)} /> {field.label}</label>
    case 'select': return <label className="form-label">{field.label}<select value={String(value)} onChange={event => onChange(event.target.value)}>
      {field.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
    case 'number': return <label className="form-label">{field.label}<input type="number" min={field.min} max={field.max} step="any" defaultValue={Number(value)} onChange={event => {
      const next = event.target.valueAsNumber
      if (Number.isFinite(next) && next >= field.min && next <= field.max) onChange(next)
    }} /></label>
    case 'textarea': return <label className="form-label">{field.label}<textarea rows={4} value={String(value)} placeholder={field.placeholder} maxLength={20_000} onChange={event => onChange(event.target.value)} /></label>
    case 'input': return <label className="form-label">{field.label}<input value={String(value)} placeholder={field.placeholder} maxLength={2000} onChange={event => onChange(event.target.value)} /></label>
  }
}
