import type { Block, Kind } from './model'

/**
 * Variables for game scripts. A choice can show only when a condition holds, written in square brackets at the
 * start or end of it, such as [if has_key] or [if gold >= 5 and not met_guard]. A choice or an outcome can change a
 * variable, such as [gold += 5] or [has_key = true]. Other bracketed text, such as [sighs], is ordinary script.
 */

export type VariableType = 'number' | 'boolean' | 'text'
export type VariableValue = number | boolean | string
export type GameVariable = { name: string; type: VariableType; initial: VariableValue; note?: string }

export const variableTypes: VariableType[] = ['number', 'boolean', 'text']
export const typeNames: Record<VariableType, string> = { number: 'Number', boolean: 'True or false', text: 'Text' }
export const variableLimit = 500
export const noteLimit = 200
export const textValueLimit = 200
const keywords = new Set(['if', 'and', 'or', 'not', 'true', 'false'])
export const isVariableName = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(value) && !keywords.has(value.toLowerCase())

export const defaultValue = (type: VariableType): VariableValue => type === 'number' ? 0 : type === 'boolean' ? false : ''
const typeOf = (value: VariableValue): VariableType => typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean' : 'text'

/** Reads a project's variables, leaving out any that can't be read rather than refusing the whole project. */
export function parseVariables(value: unknown): GameVariable[] {
  if (!Array.isArray(value)) return []
  const found = new Map<string, GameVariable>()
  for (const entry of value) {
    if (found.size >= variableLimit || typeof entry !== 'object' || !entry) continue
    const { name, type, initial, note } = entry as Record<string, unknown>
    if (!isVariableName(name) || found.has(name) || !variableTypes.includes(type as VariableType)) continue
    const kind = type as VariableType
    const valid = kind === 'number' ? typeof initial === 'number' && Number.isFinite(initial)
      : kind === 'boolean' ? typeof initial === 'boolean' : typeof initial === 'string' && initial.length <= textValueLimit
    const clean = typeof note === 'string' ? note.trim().slice(0, noteLimit) : ''
    found.set(name, { name, type: kind, initial: valid ? initial as VariableValue : defaultValue(kind), ...(clean ? { note: clean } : {}) })
  }
  return [...found.values()]
}

/** How a value is written in a script: numbers as they are, text in quotes. */
export const writeValue = (value: VariableValue) => typeof value === 'string' ? JSON.stringify(value) : String(value)

// Conditions and changes.

export type Expression =
  | { type: 'value'; value: VariableValue }
  | { type: 'name'; name: string; from: number; to: number }
  | { type: 'not'; operand: Expression }
  | { type: 'logic'; operator: 'and' | 'or'; left: Expression; right: Expression }
  | { type: 'compare'; operator: '==' | '!=' | '<' | '<=' | '>' | '>='; left: Expression; right: Expression }
export type Change = { name: string; operator: '=' | '+=' | '-='; value: Expression }

/** A bracketed condition or change in a script line. from and to cover the brackets, counted in the line's text. */
export type Logic = {
  from: number; to: number;
  /** A condition decides whether a choice shows; a change sets a variable. */
  kind: 'condition' | 'change';
  condition?: Expression; change?: Change;
  /** Every variable name it uses, with where it is in the line. */
  names: { name: string; from: number; to: number }[];
  /** What's wrong with it, in words for the writer. Empty when it's sound. */
  problems: string[];
}

type Token = { kind: 'number' | 'text' | 'word' | 'symbol'; value: string; from: number; to: number }

function tokenize(source: string, offset: number): Token[] | undefined {
  const tokens: Token[] = []
  const pattern = /\s*(?:(\d+(?:\.\d+)?)|"((?:[^"\\]|\\.)*)"|([A-Za-z_][A-Za-z0-9_]*)|(==|!=|<=|>=|\+=|-=|[<>=()-]))/y
  let at = 0
  while (at < source.length) {
    if (!source.slice(at).trim()) break
    pattern.lastIndex = at
    const match = pattern.exec(source)
    if (!match) return
    const start = offset + match.index + match[0].length - match[0].trimStart().length
    const end = offset + pattern.lastIndex
    if (match[1] !== undefined) tokens.push({ kind: 'number', value: match[1], from: start, to: end })
    else if (match[2] !== undefined) tokens.push({ kind: 'text', value: match[2].replace(/\\(.)/g, '$1'), from: start, to: end })
    else if (match[3] !== undefined) tokens.push({ kind: 'word', value: match[3], from: start, to: end })
    else tokens.push({ kind: 'symbol', value: match[4], from: start, to: end })
    at = pattern.lastIndex
  }
  return tokens
}

class Reader {
  at = 0
  constructor(readonly tokens: Token[]) {}
  peek(value?: string) { const token = this.tokens[this.at]; return token && (value === undefined || token.value.toLowerCase() === value) ? token : undefined }
  take(value?: string) { const token = this.peek(value); if (token) this.at++; return token }
  get done() { return this.at >= this.tokens.length }

  expression(): Expression | undefined { return this.or() }
  or(): Expression | undefined {
    let left = this.and()
    while (left && this.take('or')) { const right = this.and(); left = right && { type: 'logic', operator: 'or', left, right } }
    return left
  }
  and(): Expression | undefined {
    let left = this.not()
    while (left && this.take('and')) { const right = this.not(); left = right && { type: 'logic', operator: 'and', left, right } }
    return left
  }
  not(): Expression | undefined {
    if (this.take('not')) { const operand = this.not(); return operand && { type: 'not', operand } }
    return this.compare()
  }
  compare(): Expression | undefined {
    const left = this.value()
    const operator = left && this.tokens[this.at]?.kind === 'symbol' && ['==', '!=', '<', '<=', '>', '>='].includes(this.tokens[this.at].value) ? this.take()!.value : undefined
    if (!left || !operator) return left
    const right = this.value()
    return right && { type: 'compare', operator: operator as '==', left, right }
  }
  value(): Expression | undefined {
    const token = this.take()
    if (!token) return
    if (token.kind === 'number') return { type: 'value', value: Number(token.value) }
    if (token.kind === 'text') return { type: 'value', value: token.value }
    if (token.kind === 'symbol' && token.value === '-' && this.peek()?.kind === 'number') return { type: 'value', value: -Number(this.take()!.value) }
    if (token.kind === 'symbol' && token.value === '(') {
      const inner = this.expression()
      return inner && this.take(')') ? inner : undefined
    }
    if (token.kind !== 'word') return
    const word = token.value.toLowerCase()
    if (word === 'true' || word === 'false') return { type: 'value', value: word === 'true' }
    return keywords.has(word) ? undefined : { type: 'name', name: token.value, from: token.from, to: token.to }
  }
}

function namesIn(expression: Expression, into: Logic['names']) {
  if (expression.type === 'name') into.push({ name: expression.name, from: expression.from, to: expression.to })
  else if (expression.type === 'not') namesIn(expression.operand, into)
  else if (expression.type === 'logic' || expression.type === 'compare') { namesIn(expression.left, into); namesIn(expression.right, into) }
  return into
}

const described: Record<VariableType, string> = { number: 'a number', boolean: 'true or false', text: 'text' }

/** The type an expression gives, or undefined when a name in it is unknown and the type can't be told. */
function check(expression: Expression, variables: Map<string, GameVariable>, problems: string[]): VariableType | undefined {
  switch (expression.type) {
    case 'value': return typeOf(expression.value)
    case 'name': return variables.get(expression.name)?.type
    case 'not': {
      const type = check(expression.operand, variables, problems)
      if (type && type !== 'boolean') problems.push(`“not” needs something true or false, not ${described[type]}.`)
      return 'boolean'
    }
    case 'logic': {
      for (const side of [expression.left, expression.right]) {
        const type = check(side, variables, problems)
        if (type && type !== 'boolean') problems.push(`“${expression.operator}” joins things that are true or false, not ${described[type]}.`)
      }
      return 'boolean'
    }
    case 'compare': {
      const left = check(expression.left, variables, problems)
      const right = check(expression.right, variables, problems)
      if (left && right && left !== right) problems.push(`${described[left][0].toUpperCase()}${described[left].slice(1)} can’t be compared with ${described[right]}.`)
      else if (left && left !== 'number' && !['==', '!='].includes(expression.operator)) problems.push(`Only numbers can be compared with ${expression.operator}.`)
      return 'boolean'
    }
  }
}

function readCondition(source: string, offset: number, variables: Map<string, GameVariable>) {
  const problems: string[] = []
  const tokens = tokenize(source, offset)
  const reader = tokens && new Reader(tokens)
  const condition = reader?.expression()
  if (!condition || !reader?.done) return { names: [], problems: ['This condition can’t be read. Write it like [if gold >= 5] or [if has_key and not met_guard].'] }
  const type = check(condition, variables, problems)
  if (type && type !== 'boolean') problems.push(`A condition has to be true or false. Compare it with something, such as [if ${source.trim()} > 0].`)
  return { condition, names: namesIn(condition, []), problems }
}

function readChange(name: string, nameFrom: number, operator: Change['operator'], source: string, offset: number, variables: Map<string, GameVariable>) {
  const problems: string[] = []
  const tokens = tokenize(source, offset)
  const reader = tokens && new Reader(tokens)
  const value = reader?.value()
  const names: Logic['names'] = [{ name, from: nameFrom, to: nameFrom + name.length }]
  if (!value || !reader?.done || value.type === 'not') return { names, problems: [`This change can’t be read. Write it like [${name} = 3], [${name} += 1] or [${name} = true].`] }
  namesIn(value, names)
  const target = variables.get(name)?.type
  const given = check(value, variables, problems)
  if (target && operator !== '=' && target !== 'number') problems.push(`Only numbers can go up or down, and ${name} is ${described[target]}.`)
  else if (target && given && target !== given) problems.push(`${name} is ${described[target]}, so it can’t be set to ${described[given]}.`)
  return { change: { name, operator, value }, names, problems }
}

/** Bracketed conditions and changes in the text of a choice or an outcome. */
export function findLogic(text: string, kind: Kind, variables: Map<string, GameVariable>): Logic[] {
  if (kind !== 'choice' && kind !== 'outcome') return []
  const found: Logic[] = []
  for (const match of text.matchAll(/\[([^[\]\n]*)\]/g)) {
    const from = match.index!
    const to = from + match[0].length
    const inside = match[1]
    const start = from + 1
    const condition = inside.match(/^(\s*if\b)(.*)$/i)
    if (condition) {
      const read = readCondition(condition[2], start + condition[1].length, variables)
      const problems = [...read.problems]
      if (kind !== 'choice') problems.unshift('Conditions go on choices. An outcome always follows its choice.')
      found.push({ from, to, kind: 'condition', condition: read.condition, names: read.names, problems: unique(problems) })
      continue
    }
    const change = inside.match(/^(\s*)([A-Za-z_][A-Za-z0-9_]*)\s*(\+=|-=|=)(?!=)(.*)$/)
    if (!change || keywords.has(change[2].toLowerCase())) continue
    const valueStart = start + inside.length - change[4].length
    const read = readChange(change[2], start + change[1].length, change[3] as Change['operator'], change[4], valueStart, variables)
    found.push({ from, to, kind: 'change', change: read.change, names: read.names, problems: unique(read.problems) })
  }
  for (const logic of found) {
    const unknown = [...new Set(logic.names.map(item => item.name).filter(name => !variables.has(name)))]
    if (unknown.length) logic.problems.unshift(`${unknown.map(name => `“${name}”`).join(' and ')} ${unknown.length === 1 ? 'isn’t a variable yet' : 'aren’t variables yet'}. Add ${unknown.length === 1 ? 'it' : 'them'} in Format, Variables.`)
  }
  return found
}

const unique = (items: string[]) => [...new Set(items)]

export const variableMap = (variables: GameVariable[] = []) => new Map(variables.map(item => [item.name, item]))

/** Every paragraph, the ones inside table cells and dual dialogue included. */
function* paragraphs(blocks: Block[]): Generator<Block> {
  for (const block of blocks) {
    yield block
    for (const row of block.table?.rows ?? []) for (const cell of row) yield* paragraphs(cell.blocks)
    for (const side of block.dual ?? []) yield* paragraphs(side)
  }
}

export type VariableUse = { uses: number; guess?: VariableType }

/**
 * How often each name is used in these blocks, with a guess at the type of names that aren't variables yet, from
 * how they're used: added to or compared with a number, set to true or false, or set to text.
 */
export function variableUses(blocks: Block[], variables: GameVariable[] = []): Map<string, VariableUse> {
  const known = variableMap(variables)
  const uses = new Map<string, VariableUse>()
  const note = (name: string, guess?: VariableType) => {
    const entry = uses.get(name) ?? { uses: 0 }
    uses.set(name, { uses: entry.uses + 1, guess: entry.guess ?? guess })
  }
  const valueType = (expression?: Expression) => expression?.type === 'value' ? typeOf(expression.value) : undefined
  const guessCompare = (expression: Expression | undefined, inside = false) => {
    if (!expression) return
    if (expression.type === 'compare') {
      const { left, right } = expression
      if (left.type === 'name') note(left.name, valueType(right) ?? (['<', '<=', '>', '>='].includes(expression.operator) ? 'number' : undefined))
      else guessCompare(left, true)
      if (right.type === 'name') note(right.name, valueType(left))
      else guessCompare(right, true)
    } else if (expression.type === 'name') note(expression.name, inside ? undefined : 'boolean')
    else if (expression.type === 'not') guessCompare(expression.operand.type === 'name' ? { ...expression.operand } : expression.operand)
    else if (expression.type === 'logic') { guessCompare(expression.left); guessCompare(expression.right) }
  }
  for (const block of paragraphs(blocks)) for (const logic of findLogic(block.text, block.kind, known)) {
    if (logic.change) {
      note(logic.change.name, logic.change.operator === '=' ? valueType(logic.change.value) : 'number')
      if (logic.change.value.type === 'name') note(logic.change.value.name)
    } else guessCompare(logic.condition)
  }
  return uses
}

/** For each scene, by block index, how many of its conditions and changes have a problem. Lines before the first scene count for none. */
export function logicProblems(blocks: Block[], variables: GameVariable[] = []): Map<number, number> {
  const known = variableMap(variables)
  const counts = new Map<number, number>()
  let scene = -1
  blocks.forEach((block, index) => {
    if (block.kind === 'scene') scene = index
    if (scene < 0) return
    let found = 0
    for (const line of paragraphs([block])) found += findLogic(line.text, line.kind, known).filter(logic => logic.problems.length).length
    if (found) counts.set(scene, (counts.get(scene) ?? 0) + found)
  })
  return counts
}
