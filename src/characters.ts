import type { Node as PMNode } from '@tiptap/pm/model'
import type { Kind } from './model'
import type { TextEdit } from './search'

/** Lines that name who speaks next. */
export const cueKinds: Kind[] = ['character', 'speaker']

export type Character = { name: string; cues: number }
export type RenameCounts = { cues: number; mentions: number; tabs: number }

/** The name in a cue, without extensions such as (V.O.) or (CONT'D), and where it sits in the line. */
export function cueName(text: string) {
  const from = text.length - text.trimStart().length
  const name = text.slice(from).replace(/\s*\(.*$/s, '').trimEnd()
  return { name, from, to: from + name.length }
}

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const letters = /\p{L}/u

/**
 * Writes the new name the way the old one was written where it's found: in capitals where the script
 * shouts it, as in cues and introductions, with a capital first letter in a sentence, and as typed otherwise.
 */
export function styleName(found: string, name: string) {
  if (letters.test(found) && found === found.toUpperCase()) return name.toUpperCase()
  const words = found.split(/(\s+)/)
  const titled = words.every(word => !letters.test(word) || word[0] === word[0].toUpperCase() && word.slice(1) === word.slice(1).toLowerCase())
  return titled ? capitalize(name) : name
}

/** Capitals at the start of each word, leaving the rest as typed, so McKenzie stays McKenzie. */
const capitalize = (name: string) => name.replace(/(^|[\s'’-])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase())

function textblocks(doc: PMNode, visit: (block: PMNode, start: number) => void) {
  doc.descendants((block, offset) => {
    if (!block.isTextblock) return true
    visit(block, offset + 1)
    return false
  })
}

/** Everyone with a cue in these documents, most cues first. Names are compared in capitals. */
export function listCharacters(docs: PMNode[]): Character[] {
  const counts = new Map<string, number>()
  for (const doc of docs) textblocks(doc, block => {
    if (!cueKinds.includes(block.attrs.kind)) return
    const name = cueName(block.textContent).name.toUpperCase()
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1)
  })
  return [...counts].map(([name, cues]) => ({ name, cues })).sort((a, b) => b.cues - a.cues || a.name.localeCompare(b.name))
}

/**
 * The changes that rename a character in one document: the name in each of their cues, keeping any
 * extension, and, with `mentions`, the name as a whole word anywhere else, such as in action or dialogue.
 */
export function renameEdits(doc: PMNode, from: string, to: string, mentions: boolean): (TextEdit & { cue: boolean })[] {
  const old = from.trim().toUpperCase()
  const name = to.trim()
  if (!old || !name) return []
  // Only as a name is written, in capitals or with capital initials, so renaming MAY leaves the word "may" alone.
  const forms = [...new Set([old, capitalize(old.toLowerCase())])].map(escape).join('|')
  const word = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${forms})(?![\\p{L}\\p{N}_])`, 'gu')
  const edits: (TextEdit & { cue: boolean })[] = []
  textblocks(doc, (block, start) => {
    const text = block.textBetween(0, block.content.size, '', '\n')
    if (cueKinds.includes(block.attrs.kind)) {
      const cue = cueName(text)
      if (cue.name.toUpperCase() === old) edits.push({ from: start + cue.from, to: start + cue.to, text: styleName(cue.name, name), cue: true })
      return
    }
    if (!mentions) return
    for (const match of text.matchAll(word)) {
      edits.push({ from: start + match.index, to: start + match.index + match[0].length, text: styleName(match[0], name), cue: false })
    }
  })
  return edits
}

/** How much renaming would change across a set of documents. */
export function renameCounts(docs: PMNode[], from: string, to: string, mentions: boolean): RenameCounts {
  const counts = { cues: 0, mentions: 0, tabs: 0 }
  for (const doc of docs) {
    const edits = renameEdits(doc, from, to || from, mentions)
    if (edits.length) counts.tabs++
    for (const edit of edits) counts[edit.cue ? 'cues' : 'mentions']++
  }
  return counts
}
