/**
 * The plugin API this copy of Scene Margin offers to schema 2 plugins, as "major.minor".
 * A minor version only adds; a plugin written for 1.0 keeps working under 1.4. A major version
 * may remove or change something, so it gets its own entry here and the previous one stays.
 * Keep plugin-api.d.ts, the prelude and plugin-guide.txt in step when this changes.
 */
export const pluginApi = '1.0'
/** Each major API version that runs here, with the newest minor version of it. */
const supportedApi: Record<number, number> = { 1: 0 }
/** Schema 2 plugins written before apiVersion existed target the first API. */
export const firstApi = '1.0'

const readApi = (value: string) => {
  const [major, minor] = value.split('.').map(Number)
  return { major, minor }
}

/** Why a plugin can't run here, or nothing if it can. */
export function apiProblem(apiVersion: string | undefined) {
  if (apiVersion === undefined) return undefined
  const { major, minor } = readApi(apiVersion)
  const newest = supportedApi[major]
  const runs = Object.keys(supportedApi).map(value => `${value}.x`).join(' and ')
  if (newest === undefined) return `This plugin was written for plugin API ${major}.x. This copy of Scene Margin runs plugins for API ${runs}.`
  if (minor > newest) return `This plugin needs plugin API ${apiVersion}, and this copy of Scene Margin has ${major}.${newest}. Update Scene Margin to use it.`
  return undefined
}
