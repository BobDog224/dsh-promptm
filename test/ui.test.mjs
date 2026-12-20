import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
const LIMITS = { maxTextLength: 20000, maxFolders: 100 }

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function createApi() {
  const server = { global: { text: '', updatedAt: 0 }, folders: [] }
  const calls = []
  const api = {
    load: async () => {
      calls.push(['load'])
      return { ok: true, state: clone(server), limits: LIMITS }
    },
    saveGlobal: async (text) => {
      calls.push(['saveGlobal', text])
      server.global = { text, updatedAt: 1 }
      return { ok: true, state: clone(server), global: { ...server.global }, limits: LIMITS }
    },
    saveFolder: async (path, text, includeSubfolders) => {
      calls.push(['saveFolder', path, text, includeSubfolders])
      const key = String(path).toLowerCase()
      const exists = server.folders.some((item) => item.key === key)
      if (!exists && server.folders.length >= LIMITS.maxFolders) {
        throw Object.assign(new Error('limit reached'), { code: 'too-many-folders' })
      }
      const folder = { key, path, text, includeSubfolders, updatedAt: 2 }
      server.folders = server.folders.filter((item) => item.key !== key)
      server.folders.push(folder)
      return { ok: true, state: clone(server), folder: { ...folder }, limits: LIMITS }
    },
    deleteFolder: async (key) => {
      calls.push(['deleteFolder', key])
      const before = server.folders.length
      server.folders = server.folders.filter((item) => item.key !== key)
      return { ok: true, state: clone(server), removed: server.folders.length !== before, limits: LIMITS }
    },
    importState: async (document, mode) => {
      const incoming = clone(document)
      calls.push(['importState', incoming, mode])
      if (mode === 'replace') {
        server.global = { text: incoming.global.text, updatedAt: 3 }
        server.folders = incoming.folders.map((folder) => ({
          key: String(folder.path).toLowerCase(),
          path: folder.path,
          text: folder.text,
          includeSubfolders: folder.includeSubfolders !== false,
          updatedAt: 3,
        }))
      } else {
        if (String(incoming.global.text).trim() !== '') server.global = { text: incoming.global.text, updatedAt: 3 }
        for (const folder of incoming.folders) {
          const key = String(folder.path).toLowerCase()
          server.folders = server.folders.filter((item) => item.key !== key)
          server.folders.push({
            key,
            path: folder.path,
            text: folder.text,
            includeSubfolders: folder.includeSubfolders !== false,
            updatedAt: 3,
          })
        }
      }
      return {
        ok: true,
        state: clone(server),
        result: { mode, folderCount: incoming.folders.length },
        limits: LIMITS,
      }
    },
  }
  return { api, server, calls }
}

function flatten(value, output = []) {
  if (Array.isArray(value)) {
    for (const item of value) flatten(item, output)
  } else if (value !== null && value !== undefined && value !== false && value !== true) {
    output.push(value)
  }
  return output
}

function createReact() {
  const hooks = {
    states: [],
    refs: [],
    effects: [],
    pending: [],
    index: 0,
  }
  const React = {
    createElement(type, props, ...children) {
      return { type, props: props || {}, children: flatten(children) }
    },
    useState(initial) {
      const index = hooks.index++
      if (!(index in hooks.states)) {
        hooks.states[index] = typeof initial === 'function' ? initial() : initial
      }
      return [hooks.states[index], (next) => {
        const value = typeof next === 'function' ? next(hooks.states[index]) : next
        if (!Object.is(value, hooks.states[index])) {
          hooks.states[index] = value
          hooks.dirty = true
        }
      }]
    },
    useRef(initial) {
      const index = hooks.index++
      if (!(index in hooks.refs)) hooks.refs[index] = { current: initial }
      return hooks.refs[index]
    },
    useEffect(fn, deps) {
      const index = hooks.index++
      const previous = hooks.effects[index]
      const changed = previous === undefined || deps === undefined
        || deps.some((dep, at) => !Object.is(dep, previous.deps ? previous.deps[at] : undefined))
      if (changed) hooks.pending.push({ index, fn, deps })
    },
  }
  return { React, hooks }
}

function loadApp(api, options = {}) {
  const { React, hooks } = createReact()
  let definition
  const timers = new Map()
  let nextTimer = 1
  const errors = []
  const listeners = {}
  const confirmations = []
  let confirmResult = options.confirmResult ?? true
  const windowObject = {
    __ModuleLoader__: { load(value) { definition = value } },
    setTimeout(fn) { const id = nextTimer++; timers.set(id, fn); return id },
    clearTimeout(id) { timers.delete(id) },
    confirm(message) {
      confirmations.push(String(message))
      return confirmResult
    },
    sessionStorage: options.storage,
    addEventListener(name, fn) {
      if (!listeners[name]) listeners[name] = []
      listeners[name].push(fn)
    },
    removeEventListener(name, fn) {
      if (!listeners[name]) return
      listeners[name] = listeners[name].filter((item) => item !== fn)
    },
  }
  const sandbox = {
    window: windowObject,
    console: { error: (...args) => errors.push(args), warn() {}, log() {} },
    document: undefined,
    fetch: (...args) => globalThis.fetch(...args),
  }
  vm.runInNewContext(source, sandbox, { filename: 'client.js' })
  const plugin = definition.factory((name) => {
    if (name === 'react') return React
    throw new Error(`unexpected module: ${name}`)
  })
  const dictionaries = {}
  const registrations = []
  const styles = []
  const clientDisposers = []
  const ctx = {
    locale: {
      register(namespace, value) { dictionaries[namespace] = value; return () => {} },
      bind(namespace) {
        return (key, vars) => {
          let value = dictionaries[namespace] && dictionaries[namespace].zh[key]
          if (typeof value !== 'string') value = key
          if (vars) for (const [name, replacement] of Object.entries(vars)) value = value.replaceAll('{' + name + '}', String(replacement))
          return value
        }
      },
    },
    slots: {
      inject(name, callback) { callback(); return () => {} },
      register(options, component) { registrations.push({ options, component }); return () => {} },
    },
    effect(fn) {
      const disposer = fn()
      if (typeof disposer === 'function') clientDisposers.push(disposer)
    },
    get() { return undefined },
  }
  sandbox.document = {
    createElement() { return { setAttribute() {}, textContent: '', remove() {} } },
    head: { appendChild(element) { styles.push(element) } },
  }
  plugin.apply(ctx)
  const registration = registrations.find((entry) => entry.options.name === 'conversation.header.leading')
  assert.ok(registration, 'top-left header entry registered')
  const section = { component: registration.component.Panel }
  assert.equal(typeof section.component, 'function')
  const workspaces = {
    items: options.workspaces ?? [{ workspaceId: 'ws-draft', path: 'D:\\Codes\\draft', title: 'draft' }],
  }
  const pickerResult = options.pickerResult ?? 'D:\\Codes\\picked'
  let pickCount = 0
  const props = {
    t: (key, vars) => {
      let value = dictionaries.promptInjector.zh[key]
      if (typeof value !== 'string') value = key
      if (vars) for (const [name, replacement] of Object.entries(vars)) value = value.replaceAll('{' + name + '}', String(replacement))
      return value
    },
    api,
    pickDirectory: async () => { pickCount++; return pickerResult },
    useWorkspaces: (selector) => selector(workspaces),
  }
  if (typeof options.downloadFile === 'function') props.downloadFile = options.downloadFile

  function build(node) {
    if (node === null || node === undefined || node === false) return null
    if (Array.isArray(node)) return node.map(build).filter(Boolean)
    if (typeof node === 'string' || typeof node === 'number') return { type: '#text', text: String(node) }
    if (node.type === '#text') return node
    if (typeof node.type === 'function') return build(node.type(node.props))
    return {
      type: node.type,
      props: node.props,
      children: flatten(node.children).map(build).filter(Boolean),
    }
  }

  let tree = null
  function render() {
    hooks.index = 0
    hooks.pending = []
    tree = build(React.createElement(section.component, props))
    for (const pending of hooks.pending) {
      const previous = hooks.effects[pending.index]
      if (previous && typeof previous.cleanup === 'function') previous.cleanup()
      const cleanup = pending.fn()
      hooks.effects[pending.index] = { deps: pending.deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined }
    }
    hooks.dirty = false
  }

  function mount() {
    hooks.dirty = true
    render()
  }

  async function settle() {
    for (let i = 0; i < 12; i++) {
      if (hooks.dirty) render()
      await Promise.resolve()
      await new Promise((resolve) => setImmediate(resolve))
    }
    if (hooks.dirty) render()
    return tree
  }

  function unmount() {
    for (const effect of [...hooks.effects].reverse()) {
      if (effect && typeof effect.cleanup === 'function') effect.cleanup()
    }
    for (const disposer of [...clientDisposers].reverse()) disposer()
  }

  return {
    mount,
    settle,
    unmount,
    get tree() { return tree },
    pickCount: () => pickCount,
    errors,
    styles,
    listeners,
    confirmations,
    setConfirmResult(value) { confirmResult = Boolean(value) },
  }
}

function allNodes(node, output = []) {
  if (node === null || node === undefined) return output
  output.push(node)
  if (node.children) for (const child of node.children) allNodes(child, output)
  return output
}

function textOf(node) {
  if (node === null || node === undefined) return ''
  if (node.type === '#text') return node.text
  return (node.children || []).map(textOf).join('')
}

function byId(tree, id) {
  return allNodes(tree).find((node) => node.props && node.props.id === id)
}

function buttonByText(tree, text) {
  const normalized = text.replace(/\s+/g, '')
  return allNodes(tree).find((node) => node.type === 'button' && textOf(node).replace(/\s+/g, '') === normalized)
}

function buttonsByText(tree, text) {
  const normalized = text.replace(/\s+/g, '')
  return allNodes(tree).filter((node) => node.type === 'button' && textOf(node).replace(/\s+/g, '') === normalized)
}

function setInput(node, value) {
  assert.ok(node, 'input node exists')
  node.props.onChange({ target: { value } })
}

function toggle(node, checked) {
  assert.ok(node, 'toggle exists')
  node.props.onChange({ target: { checked } })
}

function click(node) {
  assert.ok(node, 'button exists')
  node.props.onClick()
}

function blockEditors(tree, idPrefix) {
  return allNodes(tree).filter((node) => node.type === 'textarea' && node.props && node.props.className === 'dshpi-block-input'
    && (idPrefix === undefined || String(node.props.id || '').startsWith(idPrefix + '-block-')))
}

function blockNumbers(tree, idPrefix) {
  return allNodes(tree).filter((node) => node.type === 'span' && node.props
    && node.props.className === 'dshpi-block-number' && node.props['data-editor'] === idPrefix).map(textOf)
}

function noticeOf(tree) {
  return allNodes(tree).find((node) => node.props && node.props.role === 'status' && node.props['data-kind'])
}

test('the prompt panel loads, saves global and folder prompts, picks folders, toggles scope, and deletes', async () => {
  const { api, calls } = createApi()
  const app = loadApp(api)
  app.mount()
  let tree = await app.settle()

  assert.match(textOf(tree), /提示词注入/)
  assert.ok(byId(tree, 'dshpi-global-block-0'))
  assert.ok(byId(tree, 'dshpi-add-block-0'))
  assert.match(textOf(tree), /还没有文件夹提示词/)
  assert.equal(buttonByText(tree, '保存全局提示词').props.disabled, true)

  // The limit counts code points, and an over-limit draft explains itself in place.
  setInput(byId(tree, 'dshpi-global-block-0'), '😀'.repeat(20001))
  await app.settle()
  tree = app.tree
  assert.equal(byId(tree, 'dshpi-global-block-0').props['aria-invalid'], 'true')
  assert.equal(buttonByText(tree, '保存全局提示词').props.disabled, true)
  assert.match(textOf(tree), /提示词不能超过 20000 个字符/)

  // Global save.
  setInput(byId(tree, 'dshpi-global-block-0'), '  全局指令  \n{{literal}}')
  await app.settle()
  tree = app.tree
  assert.match(textOf(tree), /有未保存的更改/)
  assert.equal((app.listeners.beforeunload || []).length, 1)
  assert.equal(buttonByText(tree, '保存全局提示词').props.disabled, false)
  click(buttonByText(tree, '保存全局提示词'))
  tree = await app.settle()
  assert.deepEqual(calls.find((call) => call[0] === 'saveGlobal'), ['saveGlobal', '  全局指令  \n{{literal}}'])
  assert.match(textOf(noticeOf(tree)), /全局提示词已保存/)
  assert.equal(buttonByText(tree, '保存全局提示词').props.disabled, true)
  assert.equal((app.listeners.beforeunload || []).length, 0)

  // Add form starts with the workspace chip and browse button.
  click(buttonByText(tree, 'draft'))
  await app.settle()
  tree = app.tree
  assert.equal(byId(tree, 'dshpi-add-path').props.value, 'D:\\Codes\\draft')
  assert.equal(buttonByText(tree, '保存文件夹提示词').props.disabled, true)
  setInput(byId(tree, 'dshpi-add-block-0'), '文件夹专用提示词')
  await app.settle()
  tree = app.tree
  assert.equal(buttonByText(tree, '保存文件夹提示词').props.disabled, false)
  click(buttonByText(tree, '保存文件夹提示词'))
  tree = await app.settle()

  assert.deepEqual(calls.find((call) => call[0] === 'saveFolder'), ['saveFolder', 'D:\\Codes\\draft', '文件夹专用提示词', true])
  assert.ok(byId(tree, 'dshpi-folder-0-block-0'))
  assert.equal(byId(tree, 'dshpi-folder-0-block-0').props.value, '文件夹专用提示词')
  assert.match(textOf(tree), /文件夹提示词已保存/)
  assert.equal(byId(tree, 'dshpi-add-path').props.value, '')
  assert.equal(byId(tree, 'dshpi-add-block-0').props.value, '')
  assert.equal(buttonByText(tree, '保存更改').props.disabled, true)

  // Edit the folder rule and turn off subfolder matching.
  setInput(byId(tree, 'dshpi-folder-0-block-0'), '更新后的提示词')
  toggle(byId(tree, 'dshpi-folder-subfolders-0'), false)
  await app.settle()
  tree = app.tree
  assert.equal(buttonByText(tree, '保存更改').props.disabled, false)
  assert.match(textOf(tree), /有未保存的更改/)
  click(buttonByText(tree, '保存更改'))
  tree = await app.settle()
  assert.deepEqual(calls.filter((call) => call[0] === 'saveFolder').at(-1), ['saveFolder', 'D:\\Codes\\draft', '更新后的提示词', false])
  assert.match(textOf(noticeOf(tree)), /文件夹提示词已保存/)
  assert.equal(buttonByText(tree, '保存更改').props.disabled, true)

  // Discard restores the saved values.
  setInput(byId(tree, 'dshpi-folder-0-block-0'), '临时输入')
  toggle(byId(tree, 'dshpi-folder-subfolders-0'), true)
  await app.settle()
  tree = app.tree
  click(buttonByText(tree, '还原'))
  tree = await app.settle()
  assert.equal(byId(tree, 'dshpi-folder-0-block-0').props.value, '更新后的提示词')
  assert.equal(byId(tree, 'dshpi-folder-subfolders-0').props.checked, false)
  assert.equal(buttonByText(tree, '保存更改').props.disabled, true)

  // The browse button asks the host picker and updates the path.
  click(buttonByText(tree, '浏览…'))
  tree = await app.settle()
  assert.equal(app.pickCount(), 1)
  assert.equal(byId(tree, 'dshpi-add-path').props.value, 'D:\\Codes\\picked')

  // Delete goes through an inline confirmation.
  const deleteButton = allNodes(tree).find((node) => node.type === 'button' && typeof node.props['aria-label'] === 'string' && node.props['aria-label'].startsWith('删除 ') && node.props['aria-label'].includes('draft'))
  assert.ok(deleteButton)
  click(deleteButton)
  tree = await app.settle()
  assert.match(textOf(tree), /删除这个文件夹的提示词？/)
  const confirm = allNodes(tree).find((node) => node.props && node.props.role === 'alertdialog')
  assert.ok(confirm)
  assert.ok(confirm.props['aria-labelledby'])
  assert.ok(confirm.props['aria-describedby'])
  assert.equal(Boolean(buttonByText(tree, '确认删除').props.disabled), false)
  click(buttonByText(tree, '取消'))
  tree = await app.settle()
  assert.equal(buttonByText(tree, '确认删除'), undefined)
  assert.ok(byId(tree, 'dshpi-folder-0-block-0'))
  const deleteAgain = allNodes(tree).find((node) => node.type === 'button' && typeof node.props['aria-label'] === 'string' && node.props['aria-label'].startsWith('删除 '))
  click(deleteAgain)
  tree = await app.settle()
  click(buttonByText(tree, '确认删除'))
  tree = await app.settle()
  assert.deepEqual(calls.filter((call) => call[0] === 'deleteFolder'), [['deleteFolder', 'd:\\codes\\draft']])
  assert.equal(byId(tree, 'dshpi-folder-0-block-0'), undefined)
  assert.match(textOf(tree), /还没有文件夹提示词/)
  assert.match(textOf(noticeOf(tree)), /已删除文件夹提示词/)
  assert.deepEqual(app.errors, [])
  app.unmount()
})

test('save failures show a localized error and keep the draft, and load failure offers a working retry', async () => {
  const { api } = createApi()
  let failLoad = true
  const load = api.load
  api.load = async () => {
    if (failLoad) throw Object.assign(new Error('offline'), { code: 'network' })
    return load()
  }
  const app = loadApp(api)
  app.mount()
  let tree = await app.settle()
  assert.match(textOf(tree), /无法读取提示词/)
  assert.ok(buttonByText(tree, '重试'))

  failLoad = false
  click(buttonByText(tree, '重试'))
  tree = await app.settle()
  assert.ok(byId(tree, 'dshpi-global-block-0'))
  assert.match(textOf(tree), /全局提示词/)

  const saveGlobal = api.saveGlobal
  api.saveGlobal = async () => { throw Object.assign(new Error('too long'), { code: 'text-too-long' }) }
  setInput(byId(tree, 'dshpi-global-block-0'), '保留这段输入')
  await app.settle()
  tree = app.tree
  click(buttonByText(tree, '保存全局提示词'))
  tree = await app.settle()
  assert.match(textOf(noticeOf(tree)), /提示词不能超过 20000 个字符/)
  assert.equal(byId(tree, 'dshpi-global-block-0').props.value, '保留这段输入')
  assert.equal(buttonByText(tree, '保存全局提示词').props.disabled, false)

  api.saveGlobal = saveGlobal
  click(buttonByText(tree, '保存全局提示词'))
  tree = await app.settle()
  assert.match(textOf(noticeOf(tree)), /全局提示词已保存/)
  assert.equal(app.errors.length, 2) // load failure + save failure; successful save logs nothing
  app.unmount()
})

test('unsaved global, folder, and add-form drafts survive closing and reopening the prompt panel', async () => {
  const { api, server } = createApi()
  const values = new Map()
  const storage = {
    getItem(key) { return values.has(key) ? values.get(key) : null },
    setItem(key, value) { values.set(key, String(value)) },
    removeItem(key) { values.delete(key) },
  }

  const first = loadApp(api, { storage })
  first.mount()
  let tree = await first.settle()
  setInput(byId(tree, 'dshpi-global-block-0'), '未保存的全局草稿')
  await first.settle()
  tree = first.tree

  click(buttonByText(tree, 'draft'))
  await first.settle()
  setInput(byId(first.tree, 'dshpi-add-block-0'), '已保存的文件夹提示词')
  await first.settle()
  click(buttonByText(first.tree, '保存文件夹提示词'))
  tree = await first.settle()

  setInput(byId(tree, 'dshpi-folder-0-block-0'), '未保存的文件夹草稿')
  await first.settle()
  click(buttonByText(first.tree, '浏览…'))
  tree = await first.settle()
  setInput(byId(tree, 'dshpi-add-block-0'), '未保存的新增草稿')
  await first.settle()
  assert.ok(values.has('dsh.prompt-injector.drafts.v1'))
  assert.equal(server.global.text, '')
  assert.equal(server.folders[0].text, '已保存的文件夹提示词')
  first.unmount()

  const second = loadApp(api, { storage })
  second.mount()
  tree = await second.settle()
  assert.equal(byId(tree, 'dshpi-global-block-0').props.value, '未保存的全局草稿')
  assert.equal(byId(tree, 'dshpi-folder-0-block-0').props.value, '未保存的文件夹草稿')
  assert.equal(byId(tree, 'dshpi-add-path').props.value, 'D:\\Codes\\picked')
  assert.equal(byId(tree, 'dshpi-add-block-0').props.value, '未保存的新增草稿')
  assert.match(textOf(tree), /有未保存的更改/)

  // Saving the global draft clears only that stored draft; the other drafts remain recoverable.
  click(buttonByText(tree, '保存全局提示词'))
  tree = await second.settle()
  assert.equal(server.global.text, '未保存的全局草稿')
  assert.equal(byId(tree, 'dshpi-global-block-0').props.value, '未保存的全局草稿')
  second.unmount()

  const third = loadApp(api, { storage })
  third.mount()
  tree = await third.settle()
  assert.equal(byId(tree, 'dshpi-global-block-0').props.value, '未保存的全局草稿')
  assert.equal(byId(tree, 'dshpi-folder-0-block-0').props.value, '未保存的文件夹草稿')
  assert.equal(byId(tree, 'dshpi-add-block-0').props.value, '未保存的新增草稿')
  third.unmount()
})

test('the folder limit is explained, new folders are refused by the host, and existing-folder updates still succeed', async () => {
  const { api, server } = createApi()
  for (let index = 0; index < 100; index++) {
    server.folders.push({
      key: 'd:\\synthetic\\' + index,
      path: 'D:\\synthetic\\' + index,
      text: 'rule ' + index,
      includeSubfolders: true,
      updatedAt: 1,
    })
  }
  const app = loadApp(api)
  app.mount()
  let tree = await app.settle()
  assert.match(textOf(tree), /已达到 100 条上限/)

  setInput(byId(tree, 'dshpi-add-path'), 'D:\\synthetic\\0')
  setInput(byId(tree, 'dshpi-add-block-0'), '更新后的第 0 条')
  await app.settle()
  tree = app.tree
  assert.equal(buttonByText(tree, '保存文件夹提示词').props.disabled, false)
  click(buttonByText(tree, '保存文件夹提示词'))
  tree = await app.settle()
  assert.equal(server.folders.find((folder) => folder.key === 'd:\\synthetic\\0').text, '更新后的第 0 条')
  assert.equal(server.folders.length, 100)
  assert.match(textOf(noticeOf(tree)), /文件夹提示词已保存/)

  setInput(byId(tree, 'dshpi-add-path'), 'D:\\synthetic\\new')
  setInput(byId(tree, 'dshpi-add-block-0'), '不能新建')
  await app.settle()
  tree = app.tree
  assert.equal(buttonByText(tree, '保存文件夹提示词').props.disabled, false)
  click(buttonByText(tree, '保存文件夹提示词'))
  tree = await app.settle()
  assert.match(textOf(tree), /最多只能配置 100 个文件夹提示词/)
  assert.equal(server.folders.length, 100)
  assert.equal(byId(tree, 'dshpi-add-path').props.value, 'D:\\synthetic\\new')
  assert.equal(byId(tree, 'dshpi-add-block-0').props.value, '不能新建')
  app.unmount()
})

test('the block editor numbers paragraphs automatically, keeps order through add/move/remove, and saves plain text', async () => {
  const { api, server } = createApi()
  const app = loadApp(api)
  app.mount()
  let tree = await app.settle()

  assert.equal(blockEditors(tree, 'dshpi-global').length, 1)
  assert.deepEqual(blockNumbers(tree, 'dshpi-global'), ['1.'])
  assert.equal(allNodes(tree).filter((node) => node.props && node.props.className === 'dshpi-level-button').length, 0)
  assert.equal(byId(tree, 'dshpi-global-block-0').props.onKeyDown, undefined)
  setInput(byId(tree, 'dshpi-global-block-0'), '总则')
  await app.settle()
  tree = app.tree
  assert.match(byId(tree, 'dshpi-global-block-0').props['aria-label'], /第 1 段/)
  assert.doesNotMatch(byId(tree, 'dshpi-global-block-0').props['aria-label'], /标题/)

  click(buttonByText(tree, '添加一段'))
  tree = await app.settle()
  assert.deepEqual(blockNumbers(tree, 'dshpi-global'), ['1.', '2.'])
  setInput(byId(tree, 'dshpi-global-block-1'), '细则')
  await app.settle()
  tree = app.tree

  // Add a block from the in-block action: later numbers shift automatically.
  const addAfterButtons = allNodes(tree).filter((node) => node.type === 'button'
    && typeof node.props['aria-label'] === 'string' && node.props['aria-label'].startsWith('在第 ')
    && node.props['aria-label'].endsWith(' 段后添加一段'))
  click(addAfterButtons[0])
  tree = await app.settle()
  assert.deepEqual(blockNumbers(tree, 'dshpi-global'), ['1.', '2.', '3.'])
  setInput(byId(tree, 'dshpi-global-block-1'), '补充')
  await app.settle()
  tree = app.tree
  assert.equal(byId(tree, 'dshpi-global-block-1').props.value, '补充')
  assert.equal(byId(tree, 'dshpi-global-block-2').props.value, '细则')

  // Moving a block changes its position and keeps the numbers sequential.
  click(allNodes(tree).filter((node) => node.type === 'button'
    && typeof node.props['aria-label'] === 'string' && node.props['aria-label'].startsWith('下移第 '))[1])
  tree = await app.settle()
  assert.deepEqual(blockNumbers(tree, 'dshpi-global'), ['1.', '2.', '3.'])
  assert.equal(byId(tree, 'dshpi-global-block-1').props.value, '细则')
  assert.equal(byId(tree, 'dshpi-global-block-2').props.value, '补充')
  click(buttonByText(tree, '添加一段'))
  tree = await app.settle()
  setInput(byId(tree, 'dshpi-global-block-3'), '使用说明')
  await app.settle()
  tree = app.tree
  assert.deepEqual(blockNumbers(tree, 'dshpi-global'), ['1.', '2.', '3.', '4.'])

  // Removing a just-added block asks first, then renumbers the remaining blocks.
  click(buttonByText(tree, '添加一段'))
  tree = await app.settle()
  assert.deepEqual(blockNumbers(tree, 'dshpi-global'), ['1.', '2.', '3.', '4.', '5.'])
  setInput(byId(tree, 'dshpi-global-block-4'), '待删除')
  await app.settle()
  tree = app.tree
  const removeButtons = allNodes(tree).filter((node) => node.type === 'button'
    && typeof node.props['aria-label'] === 'string' && node.props['aria-label'].startsWith('删除第 '))
  assert.equal(removeButtons[0].props.disabled, false)
  app.setConfirmResult(false)
  click(removeButtons[4])
  tree = await app.settle()
  assert.equal(blockEditors(tree, 'dshpi-global').length, 5)
  assert.equal(app.confirmations.length, 1)
  assert.match(app.confirmations[0], /删除第 5 段/)
  app.setConfirmResult(true)
  const removeAgain = allNodes(tree).filter((node) => node.type === 'button'
    && typeof node.props['aria-label'] === 'string' && node.props['aria-label'].startsWith('删除第 '))
  click(removeAgain[4])
  tree = await app.settle()
  assert.equal(app.confirmations.length, 2)
  assert.equal(blockEditors(tree, 'dshpi-global').length, 4)
  assert.equal(byId(tree, 'dshpi-global-block-4'), undefined)
  assert.deepEqual(blockNumbers(tree, 'dshpi-global'), ['1.', '2.', '3.', '4.'])

  click(buttonByText(tree, '保存全局提示词'))
  tree = await app.settle()
  assert.equal(server.global.text, '总则\n\n细则\n\n补充\n\n使用说明')
  assert.match(textOf(noticeOf(tree)), /全局提示词已保存/)
  assert.deepEqual(blockNumbers(tree, 'dshpi-global'), ['1.', '2.', '3.', '4.'])

  // The same numbered editor is used by the add form; numbers are not stored in the text.
  click(buttonByText(tree, 'draft'))
  tree = await app.settle()
  assert.deepEqual(blockNumbers(tree, 'dshpi-add'), ['1.'])
  setInput(byId(tree, 'dshpi-add-block-0'), '文件夹标题')
  await app.settle()
  tree = app.tree
  click(buttonsByText(tree, '添加一段').at(-1))
  tree = await app.settle()
  assert.deepEqual(blockNumbers(tree, 'dshpi-add'), ['1.', '2.'])
  setInput(byId(tree, 'dshpi-add-block-1'), '文件夹第二段')
  await app.settle()
  tree = app.tree
  click(buttonByText(tree, '保存文件夹提示词'))
  tree = await app.settle()
  assert.equal(server.folders.length, 1)
  assert.equal(server.folders[0].text, '文件夹标题\n\n文件夹第二段')
  assert.match(textOf(noticeOf(tree)), /文件夹提示词已保存/)
  assert.equal(byId(tree, 'dshpi-add-block-0').props.value, '')
  assert.deepEqual(blockNumbers(tree, 'dshpi-add'), ['1.'])
  app.unmount()
})

test('saved prompts reopen as numbered plain-text blocks, including literal # lines', async () => {
  const { api, server } = createApi()
  server.global.text = '# 总则\n\n这是第一段。\n\n## 规则\n\n- 第一条\n- 第二条'
  const app = loadApp(api)
  app.mount()
  const tree = await app.settle()
  const blocks = blockEditors(tree, 'dshpi-global')
  assert.equal(blocks.length, 4)
  assert.deepEqual(blocks.map((node) => node.props.value), ['# 总则', '这是第一段。', '## 规则', '- 第一条\n- 第二条'])
  assert.deepEqual(blockNumbers(tree, 'dshpi-global'), ['1.', '2.', '3.', '4.'])
  assert.equal(allNodes(tree).filter((node) => node.props && node.props.className === 'dshpi-level-button').length, 0)
  blocks.forEach((node, index) => {
    assert.equal(node.props['data-level'], undefined)
    assert.match(node.props['aria-label'], new RegExp(`第 ${index + 1} 段`))
  })
  assert.equal(blockEditors(tree, 'dshpi-global').filter((node) => !node.props.disabled).length, 4)
  app.unmount()
})

test('export downloads the saved configuration as a portable JSON document and requires a clean draft', async () => {
  const { api, server } = createApi()
  server.global = { text: '全局第一段\n\n全局第二段', updatedAt: 1 }
  server.folders = [
    { key: 'd:\\work\\a', path: 'D:\\work\\a', text: '范围 A', includeSubfolders: true, updatedAt: 2 },
    { key: 'd:\\work\\b', path: 'D:\\work\\b', text: '范围 B', includeSubfolders: false, updatedAt: 2 },
  ]
  const downloads = []
  const app = loadApp(api, { downloadFile: (name, text) => { downloads.push({ name, text }) } })
  app.mount()
  let tree = await app.settle()
  assert.match(textOf(tree), /备份与迁移/)
  assert.ok(buttonByText(tree, '导出配置'))
  assert.ok(buttonByText(tree, '导入配置'))

  click(buttonByText(tree, '导出配置'))
  tree = await app.settle()
  assert.equal(downloads.length, 1)
  assert.match(downloads[0].name, /^prompt-injector-\d{8}-\d{6}\.json$/)
  const document = JSON.parse(downloads[0].text)
  assert.deepEqual(document, {
    format: 'dsh-prompt-injector',
    version: 1,
    exportedAt: document.exportedAt,
    global: { text: '全局第一段\n\n全局第二段' },
    folders: [
      { path: 'D:\\work\\a', text: '范围 A', includeSubfolders: true },
      { path: 'D:\\work\\b', text: '范围 B', includeSubfolders: false },
    ],
  })
  assert.match(document.exportedAt, /^\d{4}-\d{2}-\d{2}T/)
  assert.match(textOf(noticeOf(tree)), /已生成导出文件：prompt-injector-\d{8}-\d{6}\.json/)

  // Unsaved edits cannot be exported silently.
  setInput(byId(tree, 'dshpi-global-block-0'), '未保存的修改')
  await app.settle()
  tree = app.tree
  click(buttonByText(tree, '导出配置'))
  tree = await app.settle()
  assert.equal(downloads.length, 1)
  assert.match(textOf(noticeOf(tree)), /请先保存或还原未保存的更改，再导出配置/)

  click(buttonByText(tree, '还原'))
  tree = await app.settle()
  click(buttonByText(tree, '导出配置'))
  tree = await app.settle()
  assert.equal(downloads.length, 2)
  assert.deepEqual(JSON.parse(downloads[1].text).global, { text: '全局第一段\n\n全局第二段' })
  app.unmount()
})

test('import previews a backup, applies merge or replace, and reports invalid, dirty, or oversized input', async () => {
  const { api, server, calls } = createApi()
  server.global = { text: '旧全局', updatedAt: 1 }
  server.folders = [{ key: 'd:\\old', path: 'D:\\old', text: '旧文件夹', includeSubfolders: true, updatedAt: 2 }]
  const app = loadApp(api)
  app.mount()
  let tree = await app.settle()

  const pick = async (name, text, size) => {
    tree = app.tree
    const input = byId(tree, 'dshpi-import-file')
    assert.ok(input, 'hidden import file input exists')
    input.props.onChange({
      target: {
        value: 'C:\\fakepath\\' + name,
        files: [{ name, size: size === undefined ? text.length : size, text: async () => text }],
      },
    })
    tree = await app.settle()
  }
  const radio = (value) => allNodes(tree).find((node) => node.type === 'input'
    && node.props && node.props.type === 'radio' && node.props.value === value)
  const guard = () => calls.filter((call) => call[0] === 'importState').length

  const document = {
    format: 'dsh-prompt-injector',
    version: 1,
    exportedAt: '2026-12-20T10:00:00.000Z',
    global: { text: '新全局' },
    folders: [{ path: 'D:\\new', text: '新文件夹', includeSubfolders: false }],
  }
  await pick('backup.json', JSON.stringify(document))
  assert.match(textOf(tree), /确认导入「backup\.json」/)
  assert.match(textOf(tree), /全局提示词：有内容（3 字符）；文件夹提示词：1 条/)
  assert.equal(radio('merge').props.checked, true)
  assert.equal(radio('replace').props.checked, false)
  assert.equal(buttonByText(tree, '导出配置').props.disabled, true)
  assert.equal(buttonByText(tree, '导入配置').props.disabled, true)
  assert.equal(guard(), 0)

  // Default merge keeps the current folder and replaces the global prompt.
  click(buttonByText(tree, '确认导入'))
  tree = await app.settle()
  assert.equal(guard(), 1)
  assert.equal(calls.filter((call) => call[0] === 'importState')[0][2], 'merge')
  assert.match(textOf(noticeOf(tree)), /已导入配置（1 条文件夹提示词）/)
  assert.equal(byId(tree, 'dshpi-import-title'), undefined)
  assert.equal(server.global.text, '新全局')
  assert.equal(server.folders.length, 2)
  assert.equal(server.folders.find((folder) => folder.key === 'd:\\old').text, '旧文件夹')
  assert.equal(server.folders.find((folder) => folder.key === 'd:\\new').text, '新文件夹')
  assert.equal(server.folders.find((folder) => folder.key === 'd:\\new').includeSubfolders, false)
  assert.equal(byId(tree, 'dshpi-global-block-0').props.value, '新全局')
  assert.equal(textOf(tree).includes('旧文件夹'), false) // folder cards show path names, not old prompt text

  // Replace clears everything, including the global prompt when the file has none.
  const replaceDocument = {
    ...document,
    global: { text: '' },
    folders: [{ path: 'D:\\only', text: '唯一', includeSubfolders: true }],
  }
  await pick('replace.json', JSON.stringify(replaceDocument))
  assert.match(textOf(tree), /全局提示词：为空；文件夹提示词：1 条/)
  radio('replace').props.onChange({ target: { checked: true } })
  tree = await app.settle()
  assert.equal(radio('replace').props.checked, true)
  assert.equal(radio('merge').props.checked, false)
  click(buttonByText(tree, '确认导入'))
  tree = await app.settle()
  assert.equal(guard(), 2)
  assert.equal(calls.filter((call) => call[0] === 'importState')[1][2], 'replace')
  assert.equal(server.global.text, '')
  assert.deepEqual(server.folders.map((folder) => folder.path), ['D:\\only'])
  assert.equal(byId(tree, 'dshpi-global-block-0').props.value, '')
  assert.match(textOf(noticeOf(tree)), /已导入配置（1 条文件夹提示词）/)

  // Invalid JSON and non-export JSON never reach the import API.
  await pick('broken.json', '{bad')
  assert.match(textOf(noticeOf(tree)), /不是有效的提示词注入导出文件/)
  assert.equal(byId(tree, 'dshpi-import-title'), undefined)
  await pick('other.json', JSON.stringify({ hello: 'world' }))
  assert.match(textOf(noticeOf(tree)), /不是有效的提示词注入导出文件/)
  assert.equal(byId(tree, 'dshpi-import-title'), undefined)
  assert.equal(guard(), 2)

  // Edits made after the preview opened also block confirmation instead of being discarded.
  await pick('backup.json', JSON.stringify(document))
  assert.ok(byId(tree, 'dshpi-import-title'))
  setInput(byId(tree, 'dshpi-global-block-0'), '预览后编辑')
  await app.settle()
  tree = app.tree
  click(buttonByText(tree, '确认导入'))
  tree = await app.settle()
  assert.equal(guard(), 2)
  assert.match(textOf(noticeOf(tree)), /请先保存或还原未保存的更改，再导入配置/)
  assert.ok(byId(tree, 'dshpi-import-title'))
  click(buttonByText(tree, '还原'))
  tree = await app.settle()
  click(buttonByText(tree, '取消导入'))
  tree = await app.settle()
  assert.equal(byId(tree, 'dshpi-import-title'), undefined)

  // Unsaved edits must be saved or discarded before importing.
  setInput(byId(tree, 'dshpi-global-block-0'), '未保存')
  await app.settle()
  tree = app.tree
  await pick('backup.json', JSON.stringify(document))
  assert.match(textOf(noticeOf(tree)), /请先保存或还原未保存的更改，再导入配置/)
  assert.equal(byId(tree, 'dshpi-import-title'), undefined)
  assert.equal(guard(), 2)
  click(buttonByText(tree, '还原'))
  tree = await app.settle()

  // Cancel discards the preview without calling the API.
  await pick('backup.json', JSON.stringify(document))
  assert.ok(byId(tree, 'dshpi-import-title'))
  click(buttonByText(tree, '取消导入'))
  tree = await app.settle()
  assert.equal(byId(tree, 'dshpi-import-title'), undefined)
  assert.equal(guard(), 2)

  // Oversized files are refused before reading their contents.
  await pick('huge.json', '{}', 16 * 1024 * 1024 + 1)
  assert.match(textOf(noticeOf(tree)), /导入文件太大/)
  assert.equal(byId(tree, 'dshpi-import-title'), undefined)
  assert.equal(guard(), 2)
  app.unmount()
})
