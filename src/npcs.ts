import { cueKinds, cueName } from './characters'
import type { Block } from './model'

/**
 * NPC profiles for game scripts. A profile belongs to a character by the name in their cues, so the script
 * itself never changes: a profile only adds a color, a portrait and notes to a name the script already uses.
 * Renaming the character renames the profile with it.
 */

export type Npc = { name: string; color: string; note?: string; portrait?: string }

export const npcLimit = 200
export const npcNoteLimit = 500
export const npcNameLimit = 60
/** A portrait is shrunk to a small square before it's kept, so this is generous. */
export const portraitLimit = 60_000
export const portraitSize = 96
/** Colors that read on both themes. */
export const npcColors = ['#2b7bb9', '#b8483d', '#3f8a4f', '#8a5cc2', '#b7791f', '#2a9393', '#c2477f', '#5d6b7a']

const isColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
const isPortrait = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= portraitLimit && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(value)

/** The key a cue's name matches a profile by: the name without extensions, in capitals, as cues are written. */
export const npcKey = (name: string) => cueName(name).name.toUpperCase()

export function npcFor(name: string, npcs: Npc[] = []) {
  const key = npcKey(name)
  return key ? npcs.find(npc => npc.name === key) : undefined
}

/** Reads a project's NPCs, leaving out any that can't be read rather than refusing the whole project. */
export function parseNpcs(value: unknown): Npc[] {
  if (!Array.isArray(value)) return []
  const found = new Map<string, Npc>()
  for (const entry of value) {
    if (found.size >= npcLimit || typeof entry !== 'object' || !entry) continue
    const { name, color, note, portrait } = entry as Record<string, unknown>
    if (typeof name !== 'string') continue
    const key = npcKey(name.slice(0, npcNameLimit))
    if (!key || found.has(key)) continue
    const clean = typeof note === 'string' ? note.trim().slice(0, npcNoteLimit) : ''
    found.set(key, { name: key, color: isColor(color) ? color.toLowerCase() : nextColor([...found.values()]),
      ...(clean ? { note: clean } : {}), ...(isPortrait(portrait) ? { portrait } : {}) })
  }
  return [...found.values()]
}

/** A color no profile uses yet, or the next in turn once all are taken. */
export function nextColor(npcs: Npc[]) {
  return npcColors.find(color => !npcs.some(npc => npc.color === color)) ?? npcColors[npcs.length % npcColors.length]
}

/** Profiles with one renamed, as Rename character does to the script. A profile already under the new name is kept. */
export function renameNpc(npcs: Npc[], from: string, to: string): Npc[] {
  const old = npcKey(from), next = npcKey(to)
  if (!old || !next || old === next || !npcs.some(npc => npc.name === old)) return npcs
  if (npcs.some(npc => npc.name === next)) return npcs.filter(npc => npc.name !== old)
  return npcs.map(npc => npc.name === old ? { ...npc, name: next } : npc)
}

/** For each name that speaks, the scenes, by heading text, it speaks in, across the given tabs. */
export function speakingScenes(tabs: { blocks: Block[] }[]) {
  const scenes = new Map<string, Set<string>>()
  for (const tab of tabs) {
    let scene = ''
    tab.blocks.forEach((block, index) => {
      if (block.kind === 'scene') scene = `${index}:${block.text}`
      if (!cueKinds.includes(block.kind)) return
      const key = npcKey(block.text)
      if (key) scenes.set(key, (scenes.get(key) ?? new Set()).add(scene))
    })
  }
  return scenes
}

/** Shrinks a picture to a small square portrait, centered and cropped, as a data URL. */
export async function readPortrait(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error('Choose a PNG, JPEG, WebP or GIF picture.')
  if (file.size > 10_000_000) throw new Error('This picture is too large.')
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = portraitSize
  const side = Math.min(bitmap.width, bitmap.height)
  canvas.getContext('2d')!.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, portraitSize, portraitSize)
  bitmap.close()
  const url = canvas.toDataURL('image/webp', .85)
  const result = url.startsWith('data:image/webp') ? url : canvas.toDataURL('image/jpeg', .85)
  if (result.length > portraitLimit) throw new Error('This picture couldn’t be made small enough.')
  return result
}
