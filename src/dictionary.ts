import { Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { cueKinds, cueName } from './characters'

/** How many words one script's dictionary can hold, and how long each can be. */
export const dictionaryLimit = 2000
export const wordLimit = 60
const word = /[\p{L}\p{M}][\p{L}\p{M}'’-]*/gu
const key = new PluginKey<Known>('knownWords')
type Known = { names: string; set: DecorationSet }

/** A word as the dictionary keeps it, or nothing when it isn't one word. */
export function cleanWord(value: string) {
  const trimmed = value.trim().replace(/^['’-]+|['’-]+$/g, '')
  return trimmed.length <= wordLimit && trimmed.match(word)?.[0] === trimmed ? trimmed : undefined
}

/** The script's own words, then the words a browser has no way to know: character names. */
export function parseDictionary(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const words = new Map<string, string>()
  for (const item of value) {
    const clean = typeof item === 'string' ? cleanWord(item) : undefined
    if (clean && words.size < dictionaryLimit) words.set(clean.toLowerCase(), clean)
  }
  return [...words.values()]
}

/** The words in everyone's cue names, in lower case. */
function nameWords(doc: PMNode) {
  const names = new Set<string>()
  doc.descendants(block => {
    if (!block.isTextblock) return true
    if (cueKinds.includes(block.attrs.kind)) for (const match of cueName(block.textContent).name.matchAll(word)) names.add(match[0].toLowerCase())
    return false
  })
  return [...names].sort().join(' ')
}

function blockDecorations(block: PMNode, start: number, accepted: Set<string>, into: Decoration[]) {
  const text = block.textBetween(0, block.content.size, '￼', '￼')
  for (const match of text.matchAll(word)) {
    if (!accepted.has(match[0].toLowerCase())) continue
    into.push(Decoration.inline(start + match.index, start + match.index + match[0].length, { spellcheck: 'false', class: 'known-word' }))
  }
}

function build(doc: PMNode, accepted: Set<string>) {
  const found: Decoration[] = []
  doc.descendants((block, offset) => {
    if (!block.isTextblock) return true
    blockDecorations(block, offset + 1, accepted, found)
    return false
  })
  return DecorationSet.create(doc, found)
}

/** Where a transaction changed the document, in the new document's positions. */
export function changedRanges(transaction: Transaction) {
  const ranges: [number, number][] = []
  transaction.mapping.maps.forEach((map, index) => {
    const later = transaction.mapping.slice(index + 1)
    map.forEach((_oldStart, _oldEnd, newStart, newEnd) => ranges.push([later.map(newStart, -1), later.map(newEnd, 1)]))
  })
  return ranges
}

/**
 * Turns the browser's spell check off for the words a script accepts: those in its dictionary and the
 * names of its characters. Browsers offer pages no other way to teach their spell check a word.
 */
export const KnownWords = Extension.create<{ words: () => string[] }>({
  name: 'knownWords',
  addOptions: () => ({ words: () => [] }),
  addProseMirrorPlugins() {
    const words = this.options.words
    const accepted = (names: string) => new Set([...words().map(item => item.toLowerCase()), ...names.split(' ').filter(Boolean)])
    return [new Plugin<Known>({
      key,
      state: {
        init: (_config, state) => {
          const names = nameWords(state.doc)
          return { names, set: build(state.doc, accepted(names)) }
        },
        apply(transaction, previous, _old, state) {
          if (!transaction.docChanged && !transaction.getMeta(key)) return previous
          const names = nameWords(state.doc)
          const all = accepted(names)
          if (transaction.getMeta(key) || names !== previous.names) return { names, set: build(state.doc, all) }
          // Only the paragraphs that changed are looked at again.
          let set = previous.set.map(transaction.mapping, state.doc)
          const seen = new Set<number>()
          for (const [from, to] of changedRanges(transaction)) {
            state.doc.nodesBetween(Math.max(0, from), Math.min(state.doc.content.size, to), (block, offset) => {
              if (!block.isTextblock) return true
              if (seen.has(offset)) return false
              seen.add(offset)
              const found: Decoration[] = []
              blockDecorations(block, offset + 1, all, found)
              set = set.remove(set.find(offset + 1, offset + 1 + block.content.size)).add(state.doc, found)
              return false
            })
          }
          return { names, set }
        },
      },
      props: { decorations: state => key.getState(state)?.set },
    })]
  },
})

/** Looks at the whole script again after its dictionary changes. */
export function refreshKnownWords(view: { state: { tr: Transaction }; dispatch: (tr: Transaction) => void }) {
  view.dispatch(view.state.tr.setMeta(key, true).setMeta('addToHistory', false))
}
