import { Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { changedRanges } from './dictionary'
import type { Block, Kind } from './model'
import { neverHolds, neverReason, neverSentence, possibleValues, type Possibilities } from './paths'
import { findLogic, variableMap, writeValue, type GameVariable, type Logic } from './variables'

/** The marks, and the values every variable could have, which decide which conditions can never hold. */
type Marks = { set: DecorationSet; possible: Possibilities; signature: string }
const key = new PluginKey<Marks>('logicMarks')

/** The choices and outcomes of a script document, as blocks, to find the changes in. */
function logicLines(doc: PMNode): Block[] {
  const lines: Block[] = []
  doc.descendants(node => {
    if (!node.isTextblock) return true
    if (node.attrs.kind === 'choice' || node.attrs.kind === 'outcome') lines.push({ kind: node.attrs.kind as Kind, text: node.textBetween(0, node.content.size, '', '\n') })
    return false
  })
  return lines
}

const signatureOf = (possible: Possibilities) => JSON.stringify([...possible].map(([name, value]) => [name, { ...value, points: [...value.points] }]))

/** What a sound condition or change does, said when the pointer rests on it. */
function describe(logic: Logic) {
  if (logic.kind === 'condition') return 'This choice shows only when the condition holds.'
  const change = logic.change!
  const value = change.value.type === 'value' ? writeValue(change.value.value) : change.value.type === 'name' ? change.value.name : 'a value'
  return change.operator === '=' ? `Sets ${change.name} to ${value}.` : `${change.operator === '+=' ? 'Adds' : 'Takes'} ${value} ${change.operator === '+=' ? 'to' : 'from'} ${change.name}.`
}

function blockMarks(block: PMNode, start: number, variables: Map<string, GameVariable>, possible: Possibilities, into: Decoration[]) {
  const kind = block.attrs.kind
  if (kind !== 'choice' && kind !== 'outcome') return
  const text = block.textBetween(0, block.content.size, '', '\n')
  for (const logic of findLogic(text, kind, variables)) {
    const problem = logic.problems.length > 0
    // Only a choice's condition can make it never show; one on an outcome is already a problem.
    const never = !problem && kind === 'choice' && logic.condition && neverHolds(logic.condition, possible)
    into.push(Decoration.inline(start + logic.from, start + logic.to, {
      class: problem ? 'script-logic logic-problem' : never ? 'script-logic logic-never' : `script-logic logic-${logic.kind}`,
      title: problem ? logic.problems.join('\n') : never ? `${neverSentence(neverReason(logic.condition!, possible))} So this choice never shows.` : describe(logic), spellcheck: 'false',
    }))
  }
}

function build(doc: PMNode, variables: Map<string, GameVariable>, possible: Possibilities) {
  const found: Decoration[] = []
  doc.descendants((node, offset) => {
    if (!node.isTextblock) return true
    blockMarks(node, offset + 1, variables, possible, found)
    return false
  })
  return DecorationSet.create(doc, found)
}

/**
 * Marks bracketed conditions and changes in choices and outcomes, so they read apart from the script, and
 * underlines any with a problem, such as a variable that hasn't been added yet, with the reason on hover.
 */
export const LogicMarks = Extension.create<{ variables: () => GameVariable[]; others: () => Block[] }>({
  name: 'logicMarks',
  addOptions: () => ({ variables: () => [], others: () => [] }),
  addProseMirrorPlugins() {
    const { variables, others } = this.options
    const fresh = (doc: PMNode): Marks => {
      const list = variables()
      const possible = possibleValues([...logicLines(doc), ...others()], list)
      return { set: build(doc, variableMap(list), possible), possible, signature: signatureOf(possible) }
    }
    return [new Plugin<Marks>({
      key,
      state: {
        init: (_config, state) => fresh(state.doc),
        apply(transaction, previous, _old, state) {
          if (transaction.getMeta(key)) return fresh(state.doc)
          if (!transaction.docChanged) return previous
          const list = variables()
          const known = variableMap(list)
          const possible = list.length ? possibleValues([...logicLines(state.doc), ...others()], list) : previous.possible
          const signature = list.length ? signatureOf(possible) : previous.signature
          // A change that widens or narrows what a variable can be may settle conditions anywhere in the script.
          if (signature !== previous.signature) return { set: build(state.doc, known, possible), possible, signature }
          let set = previous.set.map(transaction.mapping, state.doc)
          const seen = new Set<number>()
          for (const [from, to] of changedRanges(transaction)) {
            state.doc.nodesBetween(Math.max(0, from), Math.min(state.doc.content.size, to), (block, offset) => {
              if (!block.isTextblock) return true
              if (seen.has(offset)) return false
              seen.add(offset)
              const found: Decoration[] = []
              blockMarks(block, offset + 1, known, possible, found)
              set = set.remove(set.find(offset + 1, offset + 1 + block.content.size)).add(state.doc, found)
              return false
            })
          }
          return { set, possible, signature }
        },
      },
      props: { decorations: state => key.getState(state)?.set },
    })]
  },
})

/** Looks at every condition and change again after the project's variables change. */
export function refreshLogicMarks(view: { state: { tr: Transaction }; dispatch: (tr: Transaction) => void }) {
  view.dispatch(view.state.tr.setMeta(key, true).setMeta('addToHistory', false))
}
