import release from '@jitl/quickjs-wasmfile-release-sync'
import { newQuickJSWASMModuleFromVariant, type QuickJSWASMModule } from 'quickjs-emscripten-core'
import { prelude } from './pluginPrelude'

export type WorkerRequest = { schema: 1 | 2; code: string; input: unknown }
export type WorkerReply = { result?: string; error?: string; logs?: string[];
  /** The engine itself failed, so this worker shouldn't run anything else. */
  broken?: boolean }

const limits = {
  1: { memory: 8 * 1024 * 1024, time: 300, response: 100_000 },
  2: { memory: 64 * 1024 * 1024, time: 1000, response: 8_000_000 },
}
let engine: Promise<QuickJSWASMModule> | undefined

function describe(error: unknown) {
  const message = error instanceof Error ? error.message : 'Invalid plugin code or result.'
  if (message.includes('interrupted')) return 'The plugin exceeded its time limit.'
  if (message.includes('out of memory')) return 'The plugin used too much memory.'
  return message.slice(0, 250)
}

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  const reply: WorkerReply = {}
  try {
    engine ??= newQuickJSWASMModuleFromVariant(release)
    const runtime = (await engine).newRuntime()
    const limit = limits[data.schema]
    runtime.setMemoryLimit(limit.memory)
    runtime.setMaxStackSize(256 * 1024)
    const deadline = performance.now() + limit.time
    runtime.setInterruptHandler(() => performance.now() >= deadline)
    const vm = runtime.newContext()
    // Every run starts in an empty world: only text goes in, and only text comes out.
    const evaluate = (code: string, name: string) => vm.unwrapResult(vm.evalCode(code, name))
    try {
      vm.newString(JSON.stringify(data.input)).consume(handle => vm.setProp(vm.global, '__scenemarginInput', handle))
      if (data.schema === 2) evaluate(prelude, 'scenemargin.js').dispose()
      evaluate(data.code, 'plugin.js').dispose()
      const result = evaluate(data.schema === 2 ? '__scenemargin.run(__scenemarginInput)' : 'JSON.stringify(run(JSON.parse(__scenemarginInput)))', 'scenemargin.js')
        .consume(handle => vm.getString(handle))
      if (!result || result.length > limit.response) throw new Error('The plugin returned no usable response or its response was too large.')
      reply.result = result
    } catch (error) {
      reply.error = describe(error)
      const stack = error instanceof Error && error.cause && typeof error.cause === 'object' && 'stack' in error.cause ? String(error.cause.stack) : ''
      const line = stack.match(/plugin\.js:\d+(?::\d+)?/)?.[0]
      if (line) reply.logs = [`${reply.error} (${line})`]
    }
    try {
      if (data.schema === 2) {
        runtime.removeInterruptHandler()
        const lines: unknown = JSON.parse(evaluate('__scenemargin.logs()', 'scenemargin.js').consume(handle => vm.getString(handle)))
        if (Array.isArray(lines)) reply.logs = [...lines.slice(0, 50).map(line => String(line).slice(0, 500)), ...reply.logs ?? []]
      }
    } catch { /* Nothing was logged before the plugin failed. */ }
    vm.dispose()
    runtime.dispose()
  } catch (error) {
    if (!reply.result) reply.error ??= describe(error)
    reply.broken = true
  }
  self.postMessage(reply)
}
