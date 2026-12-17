import { branchReport, sceneTitle, type BranchReport } from './branches'
import type { Block } from './model'
import { findLogic, variableMap, writeValue, type Expression, type GameVariable, type VariableValue } from './variables'

/**
 * Path checks for game scripts. Each variable's possible values are worked out from its starting value and every
 * change anywhere in the project, whatever order they come in. That errs towards more values, never fewer, so a
 * condition is only called impossible when no value its variables could ever have would make it hold.
 */

/** Numbers: the values set exactly, and whether adding or taking away can push them higher or lower. */
type Numbers = { type: 'number'; points: Set<number>; up: boolean; down: boolean }
type Booleans = { type: 'boolean'; points: Set<boolean> }
/** Text: the values set exactly, or any when it can be set from another variable. */
type Texts = { type: 'text'; points: Set<string>; any: boolean }
export type Possible = Numbers | Booleans | Texts
export type Possibilities = Map<string, Possible>

const start = (variable: GameVariable): Possible => variable.type === 'number' ? { type: 'number', points: new Set([variable.initial as number]), up: false, down: false }
  : variable.type === 'boolean' ? { type: 'boolean', points: new Set([variable.initial as boolean]) } : { type: 'text', points: new Set([variable.initial as string]), any: false }

/** Every paragraph, the ones inside table cells and dual dialogue included. */
function* paragraphs(blocks: Block[]): Generator<Block> {
  for (const block of blocks) {
    yield block
    for (const row of block.table?.rows ?? []) for (const cell of row) yield* paragraphs(cell.blocks)
    for (const side of block.dual ?? []) yield* paragraphs(side)
  }
}

/** The values each variable could have at some point, from every change in these blocks. */
export function possibleValues(blocks: Block[], variables: GameVariable[] = []): Possibilities {
  const known = variableMap(variables)
  const found: Possibilities = new Map(variables.map(variable => [variable.name, start(variable)]))
  const widen = (name: string) => {
    const now = found.get(name)
    if (now?.type === 'number') Object.assign(now, { up: true, down: true })
    else if (now?.type === 'boolean') now.points = new Set([true, false])
    else if (now?.type === 'text') now.any = true
  }
  for (const block of paragraphs(blocks)) {
    for (const logic of findLogic(block.text, block.kind, known)) {
      if (logic.kind !== 'change' || !logic.change || logic.problems.length) continue
      const { name, operator, value } = logic.change
      const now = found.get(name)
      if (!now) continue
      // A value copied from another variable, or anything else that isn't written out, could be anything of its type.
      if (value.type !== 'value') { widen(name); continue }
      if (operator === '=') {
        if (now.type === 'number' && typeof value.value === 'number') now.points.add(value.value)
        else if (now.type === 'boolean' && typeof value.value === 'boolean') now.points.add(value.value)
        else if (now.type === 'text' && typeof value.value === 'string') now.points.add(value.value)
      } else if (now.type === 'number' && typeof value.value === 'number' && value.value !== 0) {
        const higher = (operator === '+=') === (value.value > 0)
        if (higher) now.up = true
        else now.down = true
      }
    }
  }
  return found
}

/** An expression's possible results: values, or for conditions, whether it can come out true and whether false. */
type Result = { kind: 'values'; possible: Possible } | { kind: 'truth'; canTrue: boolean; canFalse: boolean } | undefined

const truth = (canTrue: boolean, canFalse: boolean): Result => ({ kind: 'truth', canTrue, canFalse })
const pairLimit = 400

function asTruth(result: Result): { canTrue: boolean; canFalse: boolean } | undefined {
  if (result?.kind === 'truth') return result
  if (result?.kind === 'values' && result.possible.type === 'boolean') return { canTrue: result.possible.points.has(true), canFalse: result.possible.points.has(false) }
}

/** The lowest and highest a number could be. */
const span = (numbers: Numbers) => ({ low: numbers.down ? -Infinity : Math.min(...numbers.points), high: numbers.up ? Infinity : Math.max(...numbers.points) })

function compare(operator: string, left: Possible, right: Possible): Result {
  if (left.type !== right.type) return
  const test = (a: VariableValue, b: VariableValue) => operator === '==' ? a === b : operator === '!=' ? a !== b
    : operator === '<' ? a < b : operator === '<=' ? a <= b : operator === '>' ? a > b : a >= b
  const exact = (side: Possible) => side.type === 'number' ? !side.up && !side.down : side.type === 'text' ? !side.any : true
  if (exact(left) && exact(right) && left.points.size * right.points.size <= pairLimit) {
    let canTrue = false
    let canFalse = false
    for (const a of left.points as Set<VariableValue>) for (const b of right.points as Set<VariableValue>) { if (test(a, b)) canTrue = true; else canFalse = true }
    return truth(canTrue, canFalse)
  }
  if (left.type !== 'number' || right.type !== 'number') return truth(true, true)
  const a = span(left)
  const b = span(right as Numbers)
  switch (operator) {
    case '<': return truth(a.low < b.high, a.high >= b.low)
    case '<=': return truth(a.low <= b.high, a.high > b.low)
    case '>': return truth(a.high > b.low, a.low <= b.high)
    case '>=': return truth(a.high >= b.low, a.low < b.high)
    case '==': return truth(a.low <= b.high && b.low <= a.high, true)
    default: return truth(true, a.low <= b.high && b.low <= a.high)
  }
}

function judge(expression: Expression, possible: Possibilities): Result {
  switch (expression.type) {
    case 'value': {
      const value = expression.value
      return { kind: 'values', possible: typeof value === 'number' ? { type: 'number', points: new Set([value]), up: false, down: false }
        : typeof value === 'boolean' ? { type: 'boolean', points: new Set([value]) } : { type: 'text', points: new Set([value]), any: false } }
    }
    case 'name': { const found = possible.get(expression.name); return found && { kind: 'values', possible: found } }
    case 'not': { const inner = asTruth(judge(expression.operand, possible)); return inner && truth(inner.canFalse, inner.canTrue) }
    case 'logic': {
      const left = asTruth(judge(expression.left, possible))
      const right = asTruth(judge(expression.right, possible))
      if (!left || !right) return
      return expression.operator === 'and' ? truth(left.canTrue && right.canTrue, left.canFalse || right.canFalse) : truth(left.canTrue || right.canTrue, left.canFalse && right.canFalse)
    }
    case 'compare': {
      const left = judge(expression.left, possible)
      const right = judge(expression.right, possible)
      return left?.kind === 'values' && right?.kind === 'values' ? compare(expression.operator, left.possible, right.possible) : undefined
    }
  }
}

/** Whether a condition can never hold, whatever path the player takes. */
export function neverHolds(expression: Expression, possible: Possibilities) {
  const result = asTruth(judge(expression, possible))
  return !!result && !result.canTrue
}

/** What a variable can be, in words, such as "always false", "only 0 or 10" or "3 or more". */
export function describePossible(name: string, possible: Possible) {
  const list = (values: VariableValue[]) => values.length === 1 ? writeValue(values[0]) : `${values.slice(0, -1).map(writeValue).join(', ')} or ${writeValue(values.at(-1)!)}`
  if (possible.type === 'boolean') return `${name} is always ${list([...possible.points])}`
  if (possible.type === 'text') return possible.any ? `${name} can be any text` : possible.points.size === 1 ? `${name} is always ${list([...possible.points])}` : `${name} is only ever ${list([...possible.points])}`
  const { low, high } = span(possible)
  if (!possible.up && !possible.down) return possible.points.size === 1 ? `${name} is always ${list([...possible.points])}` : `${name} is only ever ${list([...possible.points].sort((a, b) => a - b))}`
  if (possible.up && possible.down) return `${name} can be any number`
  return possible.up ? `${name} is never below ${writeValue(low)}` : `${name} is never above ${writeValue(high)}`
}

/** Why a condition can never hold: what each variable it uses can be. */
function namesIn(expression: Expression, into = new Set<string>()) {
  if (expression.type === 'name') into.add(expression.name)
  else if (expression.type === 'not') namesIn(expression.operand, into)
  else if (expression.type === 'logic' || expression.type === 'compare') { namesIn(expression.left, into); namesIn(expression.right, into) }
  return into
}

/** Why a condition can never hold, such as "has_key is always false", or an empty string when it holds by no reading at all. */
export function neverReason(expression: Expression, possible: Possibilities) {
  return [...namesIn(expression)].flatMap(name => { const found = possible.get(name); return found ? [describePossible(name, found)] : [] }).join(' and ')
}

/** The reason in a sentence about the condition itself, as the editor shows it. */
export const neverSentence = (reason: string) => reason ? `This condition can never hold, because ${reason}.` : 'This condition can never hold.'

/** For each choice, by block index, why its condition can never hold (see neverReason). Only the tab's own list of blocks is looked at. */
export function impossibleChoices(blocks: Block[], possible: Possibilities, variables: GameVariable[] = []): Map<number, string> {
  const known = variableMap(variables)
  const found = new Map<number, string>()
  blocks.forEach((block, index) => {
    if (block.kind !== 'choice') return
    const condition = findLogic(block.text, 'choice', known).find(item => item.kind === 'condition')
    if (condition?.condition && !condition.problems.length && neverHolds(condition.condition, possible)) found.set(index, neverReason(condition.condition, possible))
  })
  return found
}

export type PathReport = BranchReport & {
  /** Choices, by block index, that can never show, with the reason. */
  impossible: Map<number, string>;
}

/** The branch check for a tab, with choices that can never show taken out of the paths. */
export function pathReport(blocks: Block[], projectBlocks: Block[], variables: GameVariable[] = []): PathReport {
  const impossible = variables.length ? impossibleChoices(blocks, possibleValues(projectBlocks, variables), variables) : new Map<number, string>()
  return { ...branchReport(blocks, new Set(impossible.keys())), impossible }
}

/** Path problems in words, for the check before an export. Tab names are given when there's more than one tab. */
export function storyProblems(tabs: { name: string; blocks: Block[] }[], projectBlocks: Block[], variables: GameVariable[] = []) {
  const problems: { id: string; text: string }[] = []
  for (const tab of tabs) {
    if (!tab.blocks.some(block => block.kind === 'choice')) continue
    const report = pathReport(tab.blocks, projectBlocks, variables)
    const where = tabs.length > 1 ? ` (${tab.name})` : ''
    const scene = (index: number) => sceneTitle(tab.blocks[index].text)
    const sceneOf = (index: number) => { for (let at = index; at >= 0; at--) if (tab.blocks[at].kind === 'scene') return ` in ${scene(at)}`; return '' }
    const choice = (index: number) => `“${tab.blocks[index].text.replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim() || 'Untitled choice'}”`
    for (const index of report.unreachable) problems.push({ id: `${tab.name}:unreachable:${index}`, text: `No path reaches ${scene(index)}${where}.` })
    for (const index of report.stuck) problems.push({ id: `${tab.name}:stuck:${index}`, text: `No choice in ${scene(index)}${where} can ever show, so a player would be stuck there.` })
    for (const [index, reason] of report.impossible) problems.push({ id: `${tab.name}:never:${index}`, text: `${choice(index)}${sceneOf(index)}${where} can never show${reason ? `, because ${reason}` : ''}.` })
    for (const index of report.missing) problems.push({ id: `${tab.name}:missing:${index}`, text: `${choice(index)}${sceneOf(index)}${where} leads to a scene that’s gone.` })
  }
  return problems
}
