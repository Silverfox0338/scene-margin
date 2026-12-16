import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Dialog } from './dialogs'
import { defaultValue, isVariableName, noteLimit, textValueLimit, typeNames, variableLimit, variableTypes, type GameVariable, type VariableType, type VariableUse } from './variables'

type Row = { key: number; name: string; type: VariableType; initial: string; note: string }

const shown = (variable: GameVariable): string => typeof variable.initial === 'string' ? variable.initial : String(variable.initial)

/** The starting value a row's text gives, or undefined if it can't be one for the row's type. */
function startingValue(row: Row) {
  if (row.type === 'boolean') return row.initial === 'true'
  if (row.type === 'text') return row.initial.length <= textValueLimit ? row.initial : undefined
  const number = row.initial.trim() === '' ? 0 : Number(row.initial)
  return Number.isFinite(number) ? number : undefined
}

/**
 * The project's variables: their names, types and starting values, how often the script uses each, and the
 * names the script uses that aren't variables yet.
 */
export function VariablesDialog({ variables, uses, onClose, onSave }: {
  variables: GameVariable[];
  /** How often every name is used across the project's tabs. */
  uses: Map<string, VariableUse>;
  onClose: () => void; onSave: (variables: GameVariable[]) => void;
}) {
  const [rows, setRows] = useState<Row[]>(() => variables.map((variable, key) => ({ key, name: variable.name, type: variable.type, initial: shown(variable), note: variable.note ?? '' })))
  const [next, setNext] = useState(variables.length)
  const change = (key: number, changes: Partial<Row>) => setRows(rows.map(row => row.key === key ? { ...row, ...changes } : row))
  const add = (name = '', type: VariableType = 'number') => {
    setRows([...rows, { key: next, name, type, initial: String(defaultValue(type)), note: '' }])
    setNext(next + 1)
  }
  const problem = (row: Row) => !row.name.trim() ? 'Give it a name.'
    : !isVariableName(row.name.trim()) ? 'Use letters, digits and underscores, starting with a letter, and not if, and, or, not, true or false.'
    : rows.some(other => other.key !== row.key && other.name.trim() === row.name.trim()) ? 'Another variable has this name.'
    : startingValue(row) === undefined ? (row.type === 'number' ? 'The starting value has to be a number.' : 'The starting value is too long.') : ''
  const problems = rows.map(problem)
  const names = new Set(rows.map(row => row.name.trim()))
  const missing = [...uses].filter(([name]) => !names.has(name) && isVariableName(name))
  // A variable the script uses that has been renamed or removed here.
  const renamed = variables.some(variable => !names.has(variable.name) && (uses.get(variable.name)?.uses ?? 0) > 0)

  function save() {
    if (problems.some(Boolean)) return
    onSave(rows.map(row => ({ name: row.name.trim(), type: row.type, initial: startingValue(row)!, ...(row.note.trim() ? { note: row.note.trim().slice(0, noteLimit) } : {}) })))
  }

  return <Dialog title="Variables" description="Choices check them with conditions such as [if gold >= 5], and choices and outcomes change them, such as [gold += 5]. Every tab shares them." wide onClose={onClose}>
    <form onSubmit={event => { event.preventDefault(); save() }}>
      {rows.length ? <table className="variables-table">
        <thead><tr><th scope="col">Name</th><th scope="col">Type</th><th scope="col">Starts as</th><th scope="col">Note</th><th scope="col">Used</th><th scope="col"><span className="sr-only">Remove</span></th></tr></thead>
        <tbody>{rows.map((row, index) => {
          const label = row.name.trim() || `variable ${index + 1}`
          const used = uses.get(row.name.trim())?.uses ?? 0
          return <tr key={row.key}>
            <td><input aria-label={`Name of ${label}`} value={row.name} maxLength={40} spellCheck={false} autoFocus={!row.name && index === rows.length - 1}
              aria-invalid={!!problems[index]} aria-describedby={problems[index] ? `variable-problem-${row.key}` : undefined} onChange={event => change(row.key, { name: event.target.value })} />
              {problems[index] && <small className="field-problem" id={`variable-problem-${row.key}`}>{problems[index]}</small>}</td>
            <td><select aria-label={`Type of ${label}`} value={row.type} onChange={event => {
              const type = event.target.value as VariableType
              change(row.key, { type, initial: String(defaultValue(type)) })
            }}>{variableTypes.map(type => <option key={type} value={type}>{typeNames[type]}</option>)}</select></td>
            <td>{row.type === 'boolean'
              ? <select aria-label={`Starting value of ${label}`} value={row.initial === 'true' ? 'true' : 'false'} onChange={event => change(row.key, { initial: event.target.value })}>
                <option value="false">false</option><option value="true">true</option></select>
              : <input aria-label={`Starting value of ${label}`} value={row.initial} inputMode={row.type === 'number' ? 'decimal' : undefined}
                maxLength={textValueLimit} onChange={event => change(row.key, { initial: event.target.value })} />}</td>
            <td><input aria-label={`Note for ${label}`} value={row.note} maxLength={noteLimit} onChange={event => change(row.key, { note: event.target.value })} /></td>
            <td className="variable-uses">{used ? `${used}×` : 'Not used'}</td>
            <td><button type="button" className="icon-button" aria-label={`Remove ${label}`} title="Remove" onClick={() => setRows(rows.filter(item => item.key !== row.key))}><Trash2 size={15} /></button></td>
          </tr>
        })}</tbody>
      </table> : <p className="panel-note">This project has no variables yet.</p>}
      <button type="button" className="button quiet" disabled={rows.length >= variableLimit} onClick={() => add()}><Plus size={15} />Add variable</button>
      {missing.length > 0 && <section className="variables-missing" aria-label="Used in the script but not added">
        <h3>Used in the script but not added</h3>
        <ul>{missing.map(([name, use]) => <li key={name}><code>{name}</code><span>{use.uses}× {use.guess ? `· looks like ${typeNames[use.guess].toLowerCase()}` : ''}</span>
          <button type="button" className="button quiet" disabled={rows.length >= variableLimit} onClick={() => add(name, use.guess ?? 'number')}>Add {name}</button></li>)}</ul>
      </section>}
      {renamed && <p className="panel-note">Renaming a variable here doesn’t change the script. Conditions and changes that use the old name will be marked until you change them, for example with Find and replace.</p>}
      <div className="dialog-actions">
        <button type="button" className="button quiet" onClick={onClose}>Cancel</button>
        <button className="button primary" disabled={problems.some(Boolean)}>Save variables</button>
      </div>
    </form>
  </Dialog>
}
