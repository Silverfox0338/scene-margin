import { Node, type Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment, type Node as PMNode } from '@tiptap/pm/model'
import { Plugin, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { addColumnAfter, addColumnBefore, addRowAfter, addRowBefore, CellSelection, deleteColumn, deleteRow, deleteTable, goToNextCell, isInTable, mergeCells, selectedRect, splitCell, tableEditing, TableMap } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import { validWidths } from './tableModel'

const columnLimit = 20
const rowLimit = 500
const roles: Record<string, string> = { scriptTable: 'table', tableRow: 'row', tableCell: 'cell' }
const span = (element: HTMLElement, name: string) => Math.max(1, Math.min(100, Number(element.getAttribute(name)) || 1))

/** Column widths are shares of the text width, so a table always fits its page. */
export const ScriptTable = Node.create({
  name: 'scriptTable',
  content: 'tableRow+',
  isolating: true,
  extendNodeSchema: extension => ({ tableRole: roles[extension.name] }),
  addAttributes() { return { widths: { default: null, rendered: false } } },
  parseHTML() {
    return [{ tag: 'table', priority: 60, getAttrs: element => {
      const widths = (element.getAttribute('data-widths') ?? '').split(',').map(Number)
      return { widths: validWidths(widths) ? widths : null }
    } }]
  },
  renderHTML({ node }) {
    const { widths } = node.attrs as { widths: number[] | null }
    return ['table', { class: 'script-table', ...(widths ? { 'data-widths': widths.join(',') } : {}) },
      ...(widths ? [['colgroup', ...widths.map(width => ['col', { style: `width: ${(width * 100).toFixed(3)}%` }])]] : []), ['tbody', 0]]
  },
  addKeyboardShortcuts() {
    const clear = () => {
      const { selection } = this.editor.state
      return selection instanceof CellSelection && selection.isRowSelection() && selection.isColSelection() && run(this.editor, deleteTable)
    }
    return { Backspace: clear, Delete: clear, 'Mod-Backspace': clear }
  },
  addProseMirrorPlugins() {
    return [columnResizer(), tableEditing(), new Plugin({
      appendTransaction(transactions, _, state) {
        if (!transactions.some(item => item.docChanged) || transactions.some(item => item.getMeta('history$'))) return
        const { tr, doc } = state
        doc.forEach((node, position) => {
          const { widths } = node.attrs
          if (node.type.name === 'scriptTable' && widths && widths.length !== TableMap.get(node).width) tr.setNodeMarkup(position, undefined, { widths: null })
        })
        // There always has to be somewhere to write after a table.
        if (doc.lastChild?.type.name === 'scriptTable') tr.insert(doc.content.size, state.schema.nodes.scriptBlock.create())
        return tr.docChanged ? tr : undefined
      },
    })]
  },
})

export const TableRow = Node.create({
  name: 'tableRow',
  content: 'tableCell*',
  parseHTML() { return [{ tag: 'tr' }] },
  renderHTML() { return ['tr', 0] },
})

export const TableCell = Node.create({
  name: 'tableCell',
  content: 'scriptBlock+',
  isolating: true,
  addAttributes() {
    return {
      colspan: { default: 1, parseHTML: element => span(element, 'colspan'), renderHTML: ({ colspan }) => colspan > 1 ? { colspan } : {} },
      rowspan: { default: 1, parseHTML: element => span(element, 'rowspan'), renderHTML: ({ rowspan }) => rowspan > 1 ? { rowspan } : {} },
      // Part of prosemirror-tables' own cell shape. Widths are kept on the table instead.
      colwidth: { default: null, rendered: false },
    }
  },
  parseHTML() { return [{ tag: 'td' }, { tag: 'th' }] },
  renderHTML({ HTMLAttributes }) { return ['td', { ...HTMLAttributes, class: 'script-cell' }, 0] },
})

type Command = (state: EditorState, dispatch?: (tr: Transaction) => void) => boolean

function run(editor: Editor, command: Command, adjust?: (tr: Transaction) => void) {
  editor.commands.focus(undefined, { scrollIntoView: false })
  return command(editor.state, tr => {
    adjust?.(tr)
    editor.view.dispatch(closeHistory(tr).scrollIntoView())
  })
}

export function insertTable(editor: Editor, rows: number, columns: number) {
  return run(editor, (state, dispatch) => {
    const { scriptTable, tableRow, tableCell, scriptBlock } = state.schema.nodes
    const { $to } = state.selection
    const after = $to.depth ? $to.after(1) : $to.pos
    const row = () => tableRow.create(null, Array.from({ length: columns }, () => tableCell.createAndFill()!))
    const table = scriptTable.create(null, Array.from({ length: rows }, row))
    const follows = state.doc.resolve(after).nodeAfter?.type === scriptBlock
    const tr = state.tr.insert(after, Fragment.fromArray(follows ? [table] : [table, scriptBlock.create()]))
    dispatch?.(tr.setSelection(TextSelection.near(tr.doc.resolve(after + 3))))
    return true
  })
}

export type TableAction = 'row-above' | 'row-below' | 'column-left' | 'column-right' | 'delete-row' | 'delete-column' | 'merge' | 'split' | 'even' | 'line-above' | 'line-below' | 'delete'

/** What can be done where the cursor is, or nothing when it is outside a table. */
export function tableState({ state }: Editor) {
  if (!isInTable(state)) return
  const { map } = selectedRect(state)
  return { merge: mergeCells(state), split: splitCell(state), rows: map.height < rowLimit, columns: map.width < columnLimit }
}

export function changeTable(editor: Editor, action: TableAction) {
  if (!isInTable(editor.state)) return false
  const { left, right, top, bottom, map, table, tableStart } = selectedRect(editor.state)
  const position = tableStart - 1
  const widths = table.attrs.widths as number[] | null
  const setWidths = (next: number[] | null) => (tr: Transaction) => {
    const total = next?.reduce((sum, width) => sum + width, 0)
    tr.setNodeMarkup(position, undefined, { widths: next && total ? next.map(width => width / total) : null })
  }
  const addColumn = (command: Command, index: number) => run(editor, command, widths ? setWidths([...widths.slice(0, index), 1 / map.width, ...widths.slice(index)]) : undefined)
  const addLine = (at: number) => run(editor, (state, dispatch) => {
    const tr = state.tr.insert(at, state.schema.nodes.scriptBlock.create())
    dispatch?.(tr.setSelection(TextSelection.create(tr.doc, at + 1)))
    return true
  })
  switch (action) {
    case 'row-above': return map.height < rowLimit && run(editor, addRowBefore)
    case 'row-below': return map.height < rowLimit && run(editor, addRowAfter)
    case 'column-left': return map.width < columnLimit && addColumn(addColumnBefore, left)
    case 'column-right': return map.width < columnLimit && addColumn(addColumnAfter, right)
    case 'delete-row': return run(editor, top === 0 && bottom === map.height ? deleteTable : deleteRow)
    case 'delete-column': return left === 0 && right === map.width ? run(editor, deleteTable)
      : run(editor, deleteColumn, widths ? setWidths([...widths.slice(0, left), ...widths.slice(right)]) : undefined)
    case 'merge': return run(editor, mergeCells)
    case 'split': return run(editor, splitCell)
    case 'even': return run(editor, (state, dispatch) => { dispatch?.(state.tr); return true }, setWidths(null))
    case 'line-above': return addLine(position)
    case 'line-below': return addLine(position + table.nodeSize)
    case 'delete': return run(editor, deleteTable)
  }
}

/** Moves between cells, adding a row after the last one. */
export function nextCell(editor: Editor, direction: 1 | -1) {
  const move = () => run(editor, goToNextCell(direction))
  if (move() || direction < 0) return true
  if (changeTable(editor, 'row-below')) move()
  return true
}

type Edge = { position: number; table: PMNode; index: number; box: DOMRect }

function edgeAt(view: EditorView, event: MouseEvent): Edge | undefined {
  const cell = event.target instanceof Element ? event.target.closest<HTMLTableCellElement>('.script-cell') : null
  const element = cell?.closest('table')
  if (!cell || !element || !view.dom.contains(cell)) return
  const { left, right } = cell.getBoundingClientRect()
  const side = right - event.clientX <= 5 ? 1 : event.clientX - left <= 5 ? 0 : undefined
  if (side === undefined) return
  const $cell = view.state.doc.resolve(view.posAtDOM(cell, 0))
  if ($cell.depth < 3 || $cell.node(1).type.name !== 'scriptTable') return
  const table = $cell.node(1)
  const map = TableMap.get(table)
  const { left: start, right: end } = map.findCell($cell.before(3) - $cell.start(1))
  const index = side ? end : start
  return index > 0 && index < map.width ? { position: $cell.before(1), table, index, box: element.getBoundingClientRect() } : undefined
}

/** Drags the line between two columns. Works in shares of the table, so page zoom never matters. */
function columnResizer() {
  let dragging = false
  return new Plugin({ props: { handleDOMEvents: {
    mousemove(view, event) {
      if (!dragging) view.dom.classList.toggle('on-column-edge', !event.buttons && !!edgeAt(view, event))
      return false
    },
    mouseleave(view) {
      if (!dragging) view.dom.classList.remove('on-column-edge')
      return false
    },
    mousedown(view, event) {
      const edge = event.button ? undefined : edgeAt(view, event)
      if (!edge) return false
      event.preventDefault()
      const { position, table, index, box } = edge
      const count = TableMap.get(table).width
      const widths: number[] = table.attrs.widths ?? Array.from({ length: count }, () => 1 / count)
      const before = widths.slice(0, index - 1).reduce((sum, width) => sum + width, 0)
      const both = widths[index - 1] + widths[index]
      const least = Math.min(.04, both / 3)
      const share = (x: number) => Math.min(both - least, Math.max(least, (x - box.left) / box.width - before))
      const line = document.createElement('div')
      line.className = 'column-guide'
      const draw = (x: number) => { line.style.left = `${box.left + (before + share(x)) * box.width}px` }
      line.style.top = `${box.top}px`
      line.style.height = `${box.height}px`
      draw(event.clientX)
      const host = view.dom.closest('.app') ?? document.body
      host.append(line)
      dragging = true
      const move = (next: MouseEvent) => draw(next.clientX)
      const finish = (next: MouseEvent) => {
        window.removeEventListener('mousemove', move)
        window.removeEventListener('mouseup', finish)
        line.remove()
        dragging = false
        if (view.isDestroyed) return
        view.dom.classList.remove('on-column-edge')
        if (Math.abs(next.clientX - event.clientX) < 2 || view.state.doc.nodeAt(position) !== table) return
        const size = share(next.clientX)
        const changed = widths.map((width, column) => column === index - 1 ? size : column === index ? both - size : width)
        view.dispatch(closeHistory(view.state.tr).setNodeMarkup(position, undefined, { widths: changed }))
      }
      window.addEventListener('mousemove', move)
      window.addEventListener('mouseup', finish)
      return true
    },
  } } })
}
