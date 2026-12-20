import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')

function loadFactory() {
  let definition
  const sandbox = {
    window: { __ModuleLoader__: { load(value) { definition = value } } },
    console,
    document: undefined,
    fetch: (...args) => globalThis.fetch(...args),
  }
  vm.runInNewContext(source, sandbox, { filename: 'client.js' })
  assert.equal(definition.id, '@local/prompt-injector')
  const React = {
    createElement() { return null },
    useEffect() {},
    useRef() {},
    useState() {},
  }
  const plugin = definition.factory((name) => {
    if (name === 'react') return React
    throw new Error(`unexpected module request: ${name}`)
  })
  return { plugin, sandbox }
}

function makeClientContext() {
  const dictionaries = {}
  const effects = []
  const registrations = []
  const styles = []
  const ctx = {
    locale: {
      register(namespace, value) {
        dictionaries[namespace] = value
        return () => {}
      },
      bind(namespace) {
        return (key, vars) => {
          const dictionary = dictionaries[namespace] && dictionaries[namespace].zh
          let value = dictionary && typeof dictionary[key] === 'string' ? dictionary[key] : key
          if (vars) {
            for (const [name, replacement] of Object.entries(vars)) value = value.replaceAll('{' + name + '}', String(replacement))
          }
          return value
        }
      },
    },
    slots: {
      inject(name, callback) {
        registrations.push({ injected: name })
        callback()
        return () => {}
      },
      register(options, component) {
        registrations.push({ options, component })
        return () => {}
      },
    },
    effect(fn) {
      effects.push(fn())
    },
    get() { return undefined },
  }
  const document = {
    createElement() {
      return {
        attributes: {},
        textContent: '',
        setAttribute(key, value) { this.attributes[key] = value },
        remove() {},
      }
    },
    head: { appendChild(element) { styles.push(element) } },
  }
  return { ctx, dictionaries, effects, registrations, styles, document }
}

function applyWithDocument(plugin, sandbox, ctx, document) {
  sandbox.document = document
  plugin.apply(ctx)
}

test('client factory registers the top-left conversation entry, locale, and scoped styles', () => {
  const { plugin, sandbox } = loadFactory()
  assert.deepEqual([...plugin.inject].sort(), ['locale', 'slots'])
  const { ctx, dictionaries, effects, registrations, styles, document } = makeClientContext()
  applyWithDocument(plugin, sandbox, ctx, document)

  assert.ok(dictionaries.promptInjector)
  assert.deepEqual(Object.keys(dictionaries.promptInjector).sort(), ['en', 'zh'])
  assert.equal(dictionaries.promptInjector.zh.nav, '提示词注入')
  assert.equal(dictionaries.promptInjector.en.nav, 'Prompt injector')

  const entry = registrations.find((item) => item.options && item.options.name === 'conversation.header.leading')
  assert.ok(entry, 'top-left conversation header entry is registered')
  assert.equal(registrations.some((item) => item.options
    && (item.options.name === 'settings.section' || item.options.name === 'settings.section.icon')), false)
  assert.equal(typeof entry.component, 'function')
  assert.equal(typeof entry.component.Panel, 'function')
  assert.equal(typeof entry.component.api.load, 'function')
  assert.equal(typeof entry.component.api.saveGlobal, 'function')
  assert.equal(typeof entry.component.api.saveFolder, 'function')
  assert.equal(typeof entry.component.api.deleteFolder, 'function')
  assert.equal(typeof entry.component.api.importState, 'function')

  assert.equal(styles.length, 1)
  assert.equal(styles[0].attributes['data-dsh-prompt-injector'], '')
  assert.ok(styles[0].textContent.includes('.dshpi-page'))
  assert.ok(styles[0].textContent.includes('.dshpi-entry-button'))
  assert.ok(styles[0].textContent.includes('.dshpi-dialog'))
  assert.equal(effects.length, 2)
  for (const dispose of effects) assert.equal(typeof dispose, 'function')
})

test('every literal translation key used by the client exists in both languages', () => {
  const { plugin, sandbox } = loadFactory()
  const { ctx, dictionaries, document } = makeClientContext()
  applyWithDocument(plugin, sandbox, ctx, document)
  const keys = new Set()
  for (const match of source.matchAll(/\bt\('([A-Za-z0-9]+)'/g)) keys.add(match[1])
  assert.ok(keys.size > 20)
  for (const key of keys) {
    assert.equal(typeof dictionaries.promptInjector.zh[key], 'string', `zh missing ${key}`)
    assert.equal(typeof dictionaries.promptInjector.en[key], 'string', `en missing ${key}`)
  }
  assert.deepEqual(Object.keys(dictionaries.promptInjector.zh).sort(), Object.keys(dictionaries.promptInjector.en).sort())
})

test('the client sends only the expected API actions', async () => {
  const { plugin, sandbox } = loadFactory()
  const { ctx, registrations, document } = makeClientContext()
  applyWithDocument(plugin, sandbox, ctx, document)
  const entry = registrations.find((item) => item.options && item.options.name === 'conversation.header.leading')
  const api = entry.component.api
  const calls = []
  const previousFetch = globalThis.fetch
  globalThis.fetch = async (url, options) => {
    calls.push({ url, method: options.method, body: options.body ? JSON.parse(options.body) : undefined })
    return {
      ok: true,
      status: 200,
      async json() {
        return { ok: true, state: { global: { text: '', updatedAt: 0 }, folders: [] } }
      },
    }
  }
  try {
    await api.load()
    await api.saveGlobal('text')
    await api.saveFolder('D:\\work', 'folder text', false)
    await api.deleteFolder('d:\\work')
    await api.importState({ format: 'dsh-prompt-injector', version: 1, global: { text: 'x' }, folders: [] }, 'merge')
  } finally {
    if (previousFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = previousFetch
  }
  assert.equal(calls.length, 5)
  assert.equal(calls[0].url, '/prompt-injector/api')
  assert.equal(calls[0].method, 'GET')
  assert.deepEqual(calls[1].body, { action: 'saveGlobal', text: 'text' })
  assert.deepEqual(calls[2].body, { action: 'saveFolder', path: 'D:\\work', text: 'folder text', includeSubfolders: false })
  assert.deepEqual(calls[3].body, { action: 'deleteFolder', key: 'd:\\work' })
  assert.deepEqual(calls[4].body, {
    action: 'importState',
    document: { format: 'dsh-prompt-injector', version: 1, global: { text: 'x' }, folders: [] },
    mode: 'merge',
  })
})

test('client styles use only the documented theme tokens and no literal colors', () => {
  const { plugin, sandbox } = loadFactory()
  const { ctx, styles, document } = makeClientContext()
  applyWithDocument(plugin, sandbox, ctx, document)
  const css = styles[0].textContent
  const tokens = [...new Set([...css.matchAll(/var\((--[a-z0-9-]+)\)/g)].map((match) => match[1]))].sort()
  assert.deepEqual(tokens, [
    '--dsw-alias-bg-base',
    '--dsw-alias-bg-layer-1',
    '--dsw-alias-bg-layer-2',
    '--dsw-alias-border-l2',
    '--dsw-alias-brand-primary',
    '--dsw-alias-label-primary',
    '--dsw-alias-label-secondary',
    '--dsw-alias-state-error-primary',
    '--dsw-alias-state-success-primary',
    '--dsw-alias-state-warn-primary',
  ])
  assert.equal(/#[0-9a-f]{3,8}\b|\brgba?\(/i.test(css), false)
})
