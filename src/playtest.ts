import { sceneTitle } from './branches'
import type { Block, Kind } from './model'
import { findLogic, variableMap, writeValue, type Expression, type GameVariable, type Logic, type VariableValue } from './variables'

/**
 * Plays a game script the way a player meets it. A scene shows its lines up to its first choice. Each choice owns
 * the lines below it until the next choice, which are its result. Picking a choice applies its changes, shows its
 * result, and goes to the scene it leads to, or else on to the next scene, as the outline's branch check reads it.
 */

export type Values = Record<string, VariableValue>

/** A line of the script as the player sees it, with its conditions and changes taken out. */
export type Line = { kind: Kind; text: string; index: number }

export type ChoiceOption = {
  index: number; text: string;
  /** Whether the choice shows now. A choice with a condition that can't be checked doesn't. */
  open: boolean;
  /** Why a hidden choice is hidden, in words. */
  reason?: string;
  /** The condition as written, such as [if gold >= 5]. */
  condition?: string;
}

export type Scene = {
  index: number; title: string; lines: Line[]; choices: ChoiceOption[];
  /** Where the scene carries on when it has no choices: the next scene's block index, or null at the end. */
  next: number | null;
}

/** The blocks of each scene: where it starts and where the next one does. */
function sceneRange(blocks: Block[], index: number) {
  let end = index + 1
  while (end < blocks.length && blocks[end].kind !== 'scene') end++
  return { end, next: end < blocks.length ? end : null }
}

/** Text with its bracketed conditions and changes removed, and the spaces they leave tidied. */
export function playerText(text: string, kind: Kind) {
  const logic = findLogic(text, kind, new Map())
  let result = text
  for (const item of [...logic].reverse()) result = result.slice(0, item.from) + result.slice(item.to)
  return result.replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+([.,!?;:])/g, '$1').trim()
}

/** Lines that show as script: speech, action and the rest, but not empty ones or nested tables and pictures. */
function shown(block: Block, index: number): Line[] {
  if (block.dual) return block.dual.flat().flatMap(item => { const text = playerText(item.text, item.kind); return text ? [{ kind: item.kind, text, index }] : [] })
  if (block.kind === 'image' || block.table) return []
  const text = playerText(block.text, block.kind)
  return text ? [{ kind: block.kind, text, index }] : []
}

export function evaluate(expression: Expression, values: Values): VariableValue | undefined {
  switch (expression.type) {
    case 'value': return expression.value
    case 'name': return Object.hasOwn(values, expression.name) ? values[expression.name] : undefined
    case 'not': { const value = evaluate(expression.operand, values); return typeof value === 'boolean' ? !value : undefined }
    case 'logic': {
      const left = evaluate(expression.left, values)
      if (typeof left !== 'boolean') return
      if (expression.operator === 'and' && !left) return false
      if (expression.operator === 'or' && left) return true
      const right = evaluate(expression.right, values)
      return typeof right === 'boolean' ? right : undefined
    }
    case 'compare': {
      const left = evaluate(expression.left, values)
      const right = evaluate(expression.right, values)
      if (left === undefined || right === undefined || typeof left !== typeof right) return
      switch (expression.operator) {
        case '==': return left === right
        case '!=': return left !== right
        default:
          if (typeof left !== 'number' || typeof right !== 'number') return
          return expression.operator === '<' ? left < right : expression.operator === '<=' ? left <= right : expression.operator === '>' ? left > right : left >= right
      }
    }
  }
}

/** The values every variable starts with. */
export const startingValues = (variables: GameVariable[] = []): Values => Object.fromEntries(variables.map(item => [item.name, item.initial]))

export function readScene(blocks: Block[], index: number, values: Values, variables: GameVariable[] = []): Scene | undefined {
  if (blocks[index]?.kind !== 'scene') return
  const known = variableMap(variables)
  const { end, next } = sceneRange(blocks, index)
  const lines: Line[] = []
  const choices: ChoiceOption[] = []
  for (let at = index + 1; at < end; at++) {
    const block = blocks[at]
    if (block.kind === 'choice') {
      const condition = findLogic(block.text, 'choice', known).find(item => item.kind === 'condition')
      const option: ChoiceOption = { index: at, text: playerText(block.text, 'choice') || 'Untitled choice', open: true }
      if (condition) {
        option.condition = block.text.slice(condition.from, condition.to)
        const result = condition.problems.length || !condition.condition ? undefined : evaluate(condition.condition, values)
        if (result !== true) Object.assign(option, { open: false, reason: result === false ? 'Its condition doesn’t hold.' : `Its condition can’t be checked: ${condition.problems[0] ?? 'a variable has no value'}` })
      }
      choices.push(option)
      continue
    }
    // Lines after the first choice belong to the choices.
    if (!choices.length) lines.push(...shown(block, at))
  }
  return { index, title: sceneTitle(blocks[index].text), lines, choices, next }
}

/** What happens after a choice: its result, the changes made, and where the story goes. */
export type Outcome = {
  lines: Line[];
  /** Each change, said in words, such as "gold: 10 → 15". */
  changes: string[];
  /** Changes that couldn't be made, and why. */
  skipped: string[];
  values: Values;
  /** The block index of the scene that comes next, or null at the end of the script. */
  next: number | null;
  /** The choice leads to a scene that's gone. */
  missing: boolean;
}

function applyChanges(logic: Logic[], values: Values, into: Outcome) {
  for (const item of logic) {
    if (item.kind !== 'change' || !item.change) continue
    const { name, operator, value } = item.change
    if (item.problems.length) { into.skipped.push(`${name}: ${item.problems[0]}`); continue }
    const given = evaluate(value, values)
    const before = values[name]
    const after = operator === '=' ? given : typeof before === 'number' && typeof given === 'number' ? before + (operator === '+=' ? given : -given) : undefined
    if (after === undefined) { into.skipped.push(`${name}: a value it uses has no value yet.`); continue }
    values[name] = after
    into.changes.push(`${name}: ${writeValue(before)} → ${writeValue(after)}`)
  }
}

export function choose(blocks: Block[], choice: number, values: Values, variables: GameVariable[] = []): Outcome {
  const known = variableMap(variables)
  const next = { ...values }
  let scene = choice
  while (scene >= 0 && blocks[scene].kind !== 'scene') scene--
  const { end, next: following } = sceneRange(blocks, Math.max(scene, 0))
  const outcome: Outcome = { lines: [], changes: [], skipped: [], values: next, next: following, missing: false }
  const block = blocks[choice]
  applyChanges(findLogic(block.text, 'choice', known), next, outcome)
  for (let at = choice + 1; at < end && blocks[at].kind !== 'choice'; at++) {
    applyChanges(findLogic(blocks[at].text, blocks[at].kind, known), next, outcome)
    outcome.lines.push(...shown(blocks[at], at))
  }
  if (block.target) {
    const found = blocks.findIndex(item => item.kind === 'scene' && item.sceneId === block.target)
    if (found < 0) Object.assign(outcome, { missing: true, next: null })
    else outcome.next = found
  }
  return outcome
}

/** The scene a playtest from this block starts in: the one the block is in, or the first scene. */
export function startScene(blocks: Block[], from = 0) {
  for (let at = Math.min(from, blocks.length - 1); at >= 0; at--) if (blocks[at].kind === 'scene') return at
  const first = blocks.findIndex(block => block.kind === 'scene')
  return first < 0 ? undefined : first
}
