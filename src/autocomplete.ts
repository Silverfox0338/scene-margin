import { Extension } from '@tiptap/core'
import { Plugin, PluginKey, TextSelection, type EditorState } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { docScenes, linkChoice, sceneTitle } from './branches'
import type { Format, Kind } from './model'
import { isScreenplay } from './page'
import { withoutContinued } from './pagination'

export type KnownLine = { kind: Kind; text: string }
/** Word lists that plugins add, in capitals. They come after words from the script itself. */
export type ExtraWords = Partial<Record<'character' | 'location' | 'time' | 'transition', string[]>>
type Suggestion = {
  label: string;
  /** Text added after the label. */
  suffix: string;
  /** Whether Enter also moves on to the next line. */
  finishes: boolean;
  /** For a choice, the scene heading it will lead to. The typed arrow is removed instead of the label being added. */
  scene?: number;
}
type Found = { from: number; items: Suggestion[] }

const times = ['DAY', 'NIGHT', 'MORNING', 'AFTERNOON', 'EVENING', 'DAWN', 'DUSK', 'CONTINUOUS', 'LATER', 'MOMENTS LATER', 'SAME TIME']
const transitions = ['CUT TO:', 'DISSOLVE TO:', 'SMASH CUT TO:', 'MATCH CUT TO:', 'FADE IN:', 'FADE OUT.', 'FADE TO BLACK.']
const sceneStarts = ['INT.', 'EXT.', 'INT./EXT.', 'EST.']
const scenePattern = /^((?:INT\.?\/EXT|EXT\.?\/INT|INT|EXT|EST|I\/E)\.?\s+)(.*)$/i
const limit = 6

function locationOf(heading: string) {
  const place = heading.trim().toUpperCase().match(scenePattern)?.[2] ?? ''
  const end = place.lastIndexOf(' - ')
  return (end > 0 ? place.slice(0, end) : place).trim()
}

/** Most recent first, without repeats. */
function recent(values: string[]) {
  return [...new Set(values.reverse())].filter(Boolean)
}

function matching(values: string[], typed: string) {
  const start = typed.toUpperCase()
  // Someone who has typed a whole known name should be able to press Enter and move on.
  if (values.includes(start)) return []
  return values.filter(value => value.startsWith(start)).slice(0, limit)
}

/** Typing -> at the end of a choice offers the tab's scenes, matched anywhere in their headings. */
function sceneLinks(state: EditorState): Found | undefined {
  const { $from } = state.selection
  if ($from.depth !== 1 || $from.parent.attrs.kind !== 'choice') return
  const typed = $from.parent.textContent.match(/\s*->\s*([^>]*)$/)
  if (!typed) return
  const query = typed[1].trim().toUpperCase()
  const items = docScenes(state.doc).filter(scene => scene.text.trim() && scene.text.toUpperCase().includes(query)).slice(0, limit)
    .map(scene => ({ label: sceneTitle(scene.text), suffix: '', finishes: false, scene: scene.pos }))
  return items.length ? { from: $from.pos - typed[0].length, items } : undefined
}

const logicWords = new Set(['if', 'and', 'or', 'not', 'true', 'false'])

/** Inside an open bracket in a choice or an outcome, a name being typed is matched against the project's variables. */
function variableNames(state: EditorState, names: string[]): Found | undefined {
  const { $from, empty } = state.selection
  if (!empty || !$from.depth || !['choice', 'outcome'].includes($from.parent.attrs.kind) || !names.length) return
  const before = $from.parent.textBetween(0, $from.parentOffset, '', '\n')
  const typed = before.match(/\[[^[\]\n]*?(?:^|[\s(=<>!\[])([A-Za-z_][A-Za-z0-9_]*)$/)?.[1] ?? before.match(/\[([A-Za-z_][A-Za-z0-9_]*)$/)?.[1]
  if (!typed || logicWords.has(typed.toLowerCase())) return
  // A name that runs on after the cursor is being edited, not typed.
  if (/^[A-Za-z0-9_]/.test($from.parent.textBetween($from.parentOffset, $from.parent.content.size, '', '\n'))) return
  const start = typed.toLowerCase()
  const items = names.filter(name => name.toLowerCase().startsWith(start) && name !== typed).slice(0, limit).map(label => ({ label, suffix: '', finishes: false }))
  return items.length ? { from: $from.pos - typed.length, items } : undefined
}

export function findSuggestions(state: EditorState, format: Format, others: KnownLine[], words: ExtraWords = {}, variables: string[] = []): Found | undefined {
  const { $from, empty } = state.selection
  const named = variableNames(state, variables)
  if (named) return named
  if (empty && $from.depth && $from.parentOffset === $from.parent.content.size && $from.parent.textContent.length === $from.parent.content.size) {
    const links = sceneLinks(state)
    if (links) return links
  }
  if (format === 'freeform' || !empty || !$from.depth || $from.parentOffset !== $from.parent.content.size) return
  const kind = $from.parent.attrs.kind as Kind
  const text = $from.parent.textContent
  if (text.length !== $from.parent.content.size || !text.trim()) return
  const known = (kinds: Kind[]) => {
    const lines = others.filter(line => kinds.includes(line.kind)).map(line => line.text)
    // Names inside dual dialogue count too.
    state.doc.descendants((node, position) => {
      if (node.type.name !== 'scriptBlock') return true
      if (position !== $from.before() && kinds.includes(node.attrs.kind)) lines.push(node.textContent)
      return false
    })
    return lines
  }
  const found = (typed: string, values: string[], suffix = '', finishes = true): Found | undefined => {
    const items = matching([...new Set(values)], typed).map(label => ({ label, suffix, finishes }))
    return items.length ? { from: $from.pos - typed.length, items } : undefined
  }
  if (kind === 'character' || kind === 'speaker') return found(text, [...recent(known([kind]).map(name => withoutContinued(name).toUpperCase())), ...words.character ?? []])
  if (kind === 'transition') return found(text, [...new Set([...recent(known(['transition']).map(item => item.trim().toUpperCase())), ...transitions, ...words.transition ?? []])])
  if (kind !== 'scene' || !isScreenplay(format)) return
  const heading = text.match(scenePattern)
  if (!heading) return found(text, sceneStarts, ' ', false)
  const place = heading[2]
  const dash = place.lastIndexOf(' - ')
  if (dash > 0) return found(place.slice(dash + 3), [...times, ...words.time ?? []])
  return place ? found(place, [...recent(known(['scene']).map(locationOf)), ...words.location ?? []], ' - ', false) : undefined
}

const suggestionKey = new PluginKey<boolean>('suggestions')

class SuggestionList {
  element = document.createElement('div')
  found?: Found
  active = 0
  view: EditorView
  read: () => KnownLine[]
  words: () => ExtraWords
  variables: () => string[]
  format: Format

  constructor(view: EditorView, format: Format, read: () => KnownLine[], words: () => ExtraWords, variables: () => string[]) {
    this.view = view
    this.words = words
    this.variables = variables
    this.format = format
    this.read = read
    this.element.className = 'suggestions'
    this.element.id = 'script-suggestions'
    this.element.setAttribute('role', 'listbox')
    this.element.setAttribute('aria-label', 'Suggestions')
    this.element.addEventListener('pointerdown', event => {
      const option = (event.target as Element).closest<HTMLElement>('[role="option"]')
      event.preventDefault()
      if (option) this.accept(Number(option.dataset.index))
    })
    window.addEventListener('scroll', this.place, true)
    window.addEventListener('resize', this.place)
    view.dom.addEventListener('blur', this.hide)
  }

  update(view: EditorView, previous: EditorState) {
    if (view.state.doc === previous.doc && view.state.selection.eq(previous.selection) && suggestionKey.getState(view.state) === suggestionKey.getState(previous)) return
    this.found = suggestionKey.getState(view.state) && view.hasFocus() ? findSuggestions(view.state, this.format, this.read(), this.words(), this.variables()) : undefined
    this.active = 0
    this.render()
  }

  render() {
    if (!this.found) { this.hide(); return }
    this.element.replaceChildren(...this.found.items.map((item, index) => {
      const option = document.createElement('div')
      option.id = `script-suggestion-${index}`
      option.dataset.index = String(index)
      option.setAttribute('role', 'option')
      option.setAttribute('aria-selected', String(index === this.active))
      option.textContent = item.label
      return option
    }))
    if (!this.element.isConnected) (this.view.dom.closest('.app') ?? document.body).append(this.element)
    this.view.dom.setAttribute('aria-controls', this.element.id)
    this.view.dom.setAttribute('aria-activedescendant', `script-suggestion-${this.active}`)
    this.place()
  }

  place = () => {
    if (!this.found || !this.element.isConnected) return
    const { left, top, bottom } = this.view.coordsAtPos(this.found.from)
    const { offsetWidth, offsetHeight } = this.element
    const below = bottom + 6 + offsetHeight <= window.innerHeight - 8
    this.element.style.left = `${Math.max(8, Math.min(left - 10, window.innerWidth - offsetWidth - 8))}px`
    this.element.style.top = `${below ? bottom + 6 : top - 6 - offsetHeight}px`
  }

  hide = () => {
    this.found = undefined
    this.element.remove()
    this.view.dom.removeAttribute('aria-controls')
    this.view.dom.removeAttribute('aria-activedescendant')
  }

  accept(index = this.active) {
    const found = this.found
    if (!found) return false
    const item = found.items[index]
    const { state } = this.view
    const { $from } = state.selection
    if (item.scene !== undefined) {
      // The arrow and what was typed after it go, and the choice leads to the scene.
      const tr = state.tr.delete(found.from, $from.pos)
      linkChoice(tr, $from.before(), tr.mapping.map(item.scene))
      this.view.dispatch(tr.scrollIntoView())
      return false
    }
    const tr = state.tr.replaceWith(found.from, $from.pos, state.schema.text(item.label + item.suffix, $from.marks()))
    this.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, found.from + item.label.length + item.suffix.length)).scrollIntoView())
    return item.finishes
  }

  key(event: KeyboardEvent) {
    if (!this.found || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return false
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const count = this.found.items.length
      this.active = (this.active + (event.key === 'ArrowDown' ? 1 : -1) + count) % count
      this.render()
      return true
    }
    if (event.key === 'Escape') {
      event.stopPropagation()
      this.view.dispatch(this.view.state.tr.setMeta(suggestionKey, false))
      return true
    }
    if (event.key === 'Tab' && !event.shiftKey) { this.accept(); return true }
    // A finished element lets Enter carry on to the next line.
    if (event.key === 'Enter' && !event.shiftKey) return !this.accept()
    return false
  }

  destroy() {
    this.hide()
    window.removeEventListener('scroll', this.place, true)
    window.removeEventListener('resize', this.place)
    this.view.dom.removeEventListener('blur', this.hide)
  }
}

export const Suggestions = Extension.create<{ format: Format; others: () => KnownLine[]; words: () => ExtraWords; variables: () => string[] }>({
  name: 'suggestions',
  // Has to see arrow keys, Enter and Tab before the script's own shortcuts.
  priority: 1000,
  addOptions() { return { format: 'freeform', others: () => [], words: () => ({}), variables: () => [] } },
  addProseMirrorPlugins() {
    const { format, others, words, variables } = this.options
    let list: SuggestionList | undefined
    return [new Plugin<boolean>({
      key: suggestionKey,
      state: {
        init: () => false,
        apply(transaction, previous) {
          const marked: boolean | undefined = transaction.getMeta(suggestionKey)
          if (marked !== undefined) return marked
          if (transaction.docChanged) return !transaction.getMeta('history$')
          return transaction.selectionSet ? false : previous
        },
      },
      view: view => list = new SuggestionList(view, format, others, words, variables),
      props: { handleKeyDown: (_, event) => list?.key(event) ?? false },
    })]
  },
})
