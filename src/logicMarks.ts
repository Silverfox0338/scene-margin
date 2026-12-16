import { Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { changedRanges } from './dictionary'
import { findLogic, variableMap, writeValue, type GameVariable, type Logic } from './variables'

const key = new PluginKey<DecorationSet>('logicMarks')

/** What a sound condition or change does, said when the pointer rests on it. */
function describe(logic: Logic) {
  if (logic.kind === 'condition') return 'This choice shows only when the condition holds.'
  const change = logic.change!
  const value = change.value.type === 'value' ? writeValue(change.value.value) : change.value.type === 'name' ? change.value.name : 'a value'
  return change.operator === '=' ? `Sets ${change.name} to ${value}.` : `${change.operator === '+=' ? 'Adds' : 'Takes'} ${value} ${change.operator === '+=' ? 'to' : 'from'} ${change.name}.`
}

function blockMarks(block: PMNode, start: number, variables: Map<string, GameVariable>, into: Decoration[]) {
  const kind = block.attrs.kind
  if (kind !== 'choice' && kind !== 'outcome') return
  const text = block.textBetween(0, block.content.size, '', '\n')
  for (const logic of findLogic(text, kind, variables)) {
    const problem = logic.problems.length > 0
    into.push(Decoration.inline(start + logic.from, start + logic.to, {
      class: problem ? 'script-logic logic-problem' : `script-logic logic-${logic.kind}`,
      title: problem ? logic.problems.join('\n') : describe(logic), spellcheck: 'false',
    }))
  }
}

function build(doc: PMNode, variables: Map<string, GameVariable>) {
  const found: Decoration[] = []
  doc.descendants((node, offset) => {
    if (!node.isTextblock) return true
    blockMarks(node, offset + 1, variables, found)
    return false
  })
  return DecorationSet.create(doc, found)
}

/**
 * Marks bracketed conditions and changes in choices and outcomes, so they read apart from the script, and
 * underlines any with a problem, such as a variable that hasn't been added yet, with the reason on hover.
 */
export const LogicMarks = Extension.create<{ variables: () => GameVariable[] }>({
  name: 'logicMarks',
  addOptions: () => ({ variables: () => [] }),
  addProseMirrorPlugins() {
    const variables = this.options.variables
    return [new Plugin<DecorationSet>({
      key,
      state: {
        init: (_config, state) => build(state.doc, variableMap(variables())),
        apply(transaction, previous, _old, state) {
          if (transaction.getMeta(key)) return build(state.doc, variableMap(variables()))
          if (!transaction.docChanged) return previous
          const known = variableMap(variables())
          let set = previous.map(transaction.mapping, state.doc)
          const seen = new Set<number>()
          for (const [from, to] of changedRanges(transaction)) {
            state.doc.nodesBetween(Math.max(0, from), Math.min(state.doc.content.size, to), (block, offset) => {
              if (!block.isTextblock) return true
              if (seen.has(offset)) return false
              seen.add(offset)
              const found: Decoration[] = []
              blockMarks(block, offset + 1, known, found)
              set = set.remove(set.find(offset + 1, offset + 1 + block.content.size)).add(state.doc, found)
              return false
            })
          }
          return set
        },
      },
      props: { decorations: state => key.getState(state) },
    })]
  },
})

/** Looks at every condition and change again after the project's variables change. */
export function refreshLogicMarks(view: { state: { tr: Transaction }; dispatch: (tr: Transaction) => void }) {
  view.dispatch(view.state.tr.setMeta(key, true).setMeta('addToHistory', false))
}
