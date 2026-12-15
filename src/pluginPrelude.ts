import { pluginApi } from './pluginApi'

/**
 * Runs inside the sandbox before a schema 2 plugin. It only reads the snapshot it was given and
 * queues changes; the app checks every one of them again, so nothing here has to be trusted.
 */
export const prelude = String.raw`(() => {
  'use strict'
  const handlers = new Map()
  const lines = []
  const show = value => {
    if (typeof value === 'string') return value
    if (value instanceof Error) return value.message
    try { return JSON.stringify(value) ?? String(value) } catch { return String(value) }
  }
  const log = (...values) => { if (lines.length < 50) lines.push(values.map(show).join(' ').slice(0, 500)) }
  globalThis.console = Object.freeze({ log, info: log, warn: log, error: log, debug: log })

  const register = type => (id, handler) => {
    if (typeof id !== 'string' || typeof handler !== 'function') throw new TypeError('plugin.' + type + ' needs an ID and a function.')
    handlers.set(type + ':' + id, handler)
  }
  globalThis.plugin = Object.freeze({
    ...Object.fromEntries(['command', 'panel', 'check', 'status', 'exporter', 'importer', 'on'].map(type => [type, register(type)])),
    apiVersion: '${pluginApi}',
  })

  const { stringify, parse } = JSON
  function context(input) {
    const actions = []
    const need = permission => { if (!input.granted.includes(permission)) throw new Error('This needs the “' + input.permissionLabels[permission] + '” permission.') }
    const script = value => { need('script.read'); return value }
    const project = value => { need('project.read'); return value }
    const edit = action => { need('script.edit'); actions.push(action) }
    const change = action => { need('project.write'); actions.push(action) }
    const blockAt = index => {
      const block = script(input.blocks)[index]
      if (!block) throw new RangeError('There is no block ' + index + '.')
      return block
    }
    const array = value => Array.isArray(value) ? value : [value]
    const scene = {
      format: input.format, kinds: input.kinds, kindNames: input.kindNames,
      blocks: () => script(input.blocks), block: blockAt,
      get selection() { return script(input.selection) },
      get current() { return script(input.current) },
      get comments() { return script(input.comments) },
      get title() { return project(input.project).title },
      get tab() { return project(input.project).tab },
      get tabs() { return project(input.project).tabs },
      get page() { return project(input.project).page },
      get titlePage() { return project(input.project).titlePage },
      get sceneNumbers() { return project(input.project).sceneNumbers },

      message: text => { actions.push({ type: 'message', text: show(text) }) },
      insert: (blocks, at) => edit({ type: 'insert', blocks: array(blocks), at }),
      replaceSelection: text => edit({ type: 'replaceSelection', text: String(text) }),
      replaceText: (block, from, to, text) => edit({ type: 'replaceText', block, from, to, text: String(text) }),
      setText: (index, text) => {
        // Only the part that differs is replaced, so formatting around it stays.
        const old = blockAt(index).text
        const next = String(text)
        if (old === next) return
        let start = 0
        let end = 0
        const shortest = Math.min(old.length, next.length)
        while (start < shortest && old[start] === next[start]) start++
        while (end < shortest - start && old[old.length - 1 - end] === next[next.length - 1 - end]) end++
        edit({ type: 'replaceText', block: index, from: start, to: old.length - end, text: next.slice(start, next.length - end) })
      },
      setKind: (block, kind) => edit({ type: 'setKind', block, kind }),
      style: (block, options) => edit({ ...options, type: 'style', block }),
      replaceBlocks: (at, count, blocks) => edit({ type: 'replaceBlocks', at, count, blocks: array(blocks ?? []) }),
      removeBlocks: (at, count = 1) => edit({ type: 'replaceBlocks', at, count, blocks: [] }),
      comment: (block, text, from, to) => { need('comments.write'); actions.push({ type: 'comment', block, text: String(text), from, to }) },
      addTab: (name, blocks = []) => change({ type: 'addTab', name, blocks: array(blocks) }),
      renameTab: (id, name) => change({ type: 'renameTab', id, name }),
      setPage: page => change({ type: 'setPage', page }),
      setTitlePage: titlePage => change({ type: 'setTitlePage', titlePage }),
      setSceneNumbers: value => change({ type: 'setSceneNumbers', value }),
    }
    const changed = {}
    const area = name => {
      const values = input.stored[name]
      return {
        get: (key, fallback) => Object.hasOwn(values, key) ? values[key] : fallback,
        set: (key, value) => { values[String(key)] = value; changed[name] = values },
        remove: key => { delete values[key]; changed[name] = values },
        keys: () => Object.keys(values),
      }
    }
    const storage = { ...area('shared'), script: area('script') }
    return { actions, changed, values: { scene, storage, fields: input.fields ?? {}, settings: input.settings, file: input.file } }
  }

  const call = (type, id, values) => {
    const handler = handlers.get(type + ':' + id)
    if (!handler) throw new Error('The plugin has no plugin.' + type + '("' + id + '") function.')
    const result = handler(values)
    if (result && typeof result.then === 'function') throw new Error('Plugin functions can’t be async.')
    return result
  }
  const tasks = {
    command: (input, values) => { call('command', input.id, values) },
    export: (input, values) => call('exporter', input.id, values),
    import: (input, values) => call('importer', input.id, values),
    live: (input, values) => {
      if (input.event && handlers.has('on:' + input.event)) call('on', input.event, values)
      const all = (type, ids, extra) => Object.fromEntries(ids.map(id => [id, call(type, id, extra ? { ...values, fields: extra[id] ?? {} } : values) ?? null]))
      return { checks: all('check', input.checks), status: all('status', input.status), panels: all('panel', input.panels, input.panelFields) }
    },
  }
  Object.defineProperty(globalThis, '__scenemargin', { value: Object.freeze({
    run(text) {
      const input = parse(text)
      const { actions, changed, values } = context(input)
      const result = tasks[input.task](input, values)
      return stringify({ result, actions, stored: changed })
    },
    logs: () => stringify(lines),
  }) })
})()`
