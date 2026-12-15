import { useState, type KeyboardEvent } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import { Table } from 'lucide-react'
import { EditorMenu, type MenuAction } from './EditorMenu'
import { changeTable, insertTable, tableState, type TableAction } from './tables'

const size = 8

function GridPicker({ onChoose }: { onChoose: (rows: number, columns: number) => void }) {
  const [chosen, setChosen] = useState({ row: 0, column: 0 })
  function move(event: KeyboardEvent<HTMLDivElement>) {
    const steps: Record<string, [number, number]> = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }
    const step = steps[event.key]
    if (!step) return
    event.preventDefault()
    event.stopPropagation()
    const row = Math.min(size, Math.max(1, chosen.row + step[0]))
    const column = Math.min(size, Math.max(1, chosen.column + step[1]))
    event.currentTarget.querySelectorAll('button')[(row - 1) * size + column - 1].focus()
  }
  return <div className="grid-picker" onKeyDown={move}>
    <div className="grid-cells" role="group" aria-label="Table size">{Array.from({ length: size * size }, (_, index) => {
      const row = Math.floor(index / size) + 1
      const column = index % size + 1
      const choose = () => setChosen({ row, column })
      return <button key={index} tabIndex={index ? -1 : 0} className={row <= chosen.row && column <= chosen.column ? 'chosen' : ''} aria-label={`${column} by ${row} table`}
        onPointerEnter={choose} onFocus={choose} onClick={() => onChoose(row, column)} />
    })}</div>
    <p aria-hidden="true">{chosen.row ? `${chosen.column} × ${chosen.row}` : 'Choose a size'}</p>
  </div>
}

/** Picks a grid size outside a table, and changes the table when the cursor is in one. */
export function TableMenu({ editor }: { editor: Editor }) {
  const state = useEditorState({ editor, selector: ({ editor }) => tableState(editor) })
  const item = (label: string, action: TableAction, extra: Partial<MenuAction> = {}): MenuAction => ({ label, run: () => { changeTable(editor, action) }, ...extra })
  return <EditorMenu label="Table" extraClass={`table-menu ${state ? 'in-table' : ''}`} icon={<Table size={16} />} iconOnly
    content={state ? undefined : close => <GridPicker onChoose={(rows, columns) => { close(); insertTable(editor, rows, columns) }} />}
    items={state ? [
      item('Insert row above', 'row-above', { disabled: !state.rows }), item('Insert row below', 'row-below', { disabled: !state.rows }),
      item('Insert column left', 'column-left', { disabled: !state.columns }), item('Insert column right', 'column-right', { disabled: !state.columns }),
      item('Merge cells', 'merge', { disabled: !state.merge, separated: true }), item('Split cell', 'split', { disabled: !state.split }), item('Even out columns', 'even'),
      item('Add line above table', 'line-above', { separated: true }), item('Add line below table', 'line-below'),
      item('Delete row', 'delete-row', { separated: true }), item('Delete column', 'delete-column'), item('Delete table', 'delete'),
    ] : []} />
}
