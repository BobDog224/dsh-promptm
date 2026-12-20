import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import test from 'node:test'
import { createApiHandler, MAX_BODY_BYTES } from '../src/api.js'
import { PromptError } from '../src/core.js'

function response() {
  return {
    statusCode: 200,
    headers: {},
    body: '',
    ended: false,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value },
    end(value) { this.body = value === undefined ? '' : String(value); this.ended = true },
    json() { return JSON.parse(this.body) },
  }
}

function request(method, body, headers = {}) {
  const chunks = body === undefined ? [] : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))]
  const req = Readable.from(chunks)
  req.method = method
  req.headers = headers
  return req
}

async function invoke(handler, req, peer = { principal: { kind: 'owner' } }) {
  const res = response()
  await handler(req, res, peer)
  assert.equal(res.ended, true)
  return res
}

function makeStore() {
  const state = {
    global: { text: 'initial', updatedAt: 1 },
    folders: [{ key: 'd:\\work\\a', path: 'D:\\work\\a', text: 'a', includeSubfolders: true, updatedAt: 2 }],
  }
  return {
    actions: [],
    state,
    snapshot() { return structuredClone(state) },
    async saveGlobal(text) {
      this.actions.push(['saveGlobal', text])
      state.global = { text, updatedAt: 10 }
      return { ...state.global }
    },
    async saveFolder(input) {
      this.actions.push(['saveFolder', input])
      const key = String(input.path).toLowerCase()
      const folder = {
        key,
        path: input.path,
        text: input.text,
        includeSubfolders: input.includeSubfolders !== false,
        updatedAt: 11,
      }
      state.folders = state.folders.filter((item) => item.key !== key)
      state.folders.push(folder)
      return { ...folder }
    },
    async deleteFolder(key) {
      this.actions.push(['deleteFolder', key])
      const before = state.folders.length
      state.folders = state.folders.filter((item) => item.key !== key)
      return state.folders.length !== before
    },
    async importState(document, mode) {
      this.actions.push(['importState', document, mode])
      if (mode === 'replace') {
        state.global = { text: document.global.text, updatedAt: 12 }
        state.folders = document.folders.map((folder) => ({
          key: String(folder.path).toLowerCase(),
          path: folder.path,
          text: folder.text,
          includeSubfolders: folder.includeSubfolders !== false,
          updatedAt: 12,
        }))
      } else {
        if (String(document.global.text).trim() !== '') state.global = { text: document.global.text, updatedAt: 12 }
        for (const folder of document.folders) {
          const key = String(folder.path).toLowerCase()
          state.folders = state.folders.filter((item) => item.key !== key)
          state.folders.push({
            key, path: folder.path, text: folder.text,
            includeSubfolders: folder.includeSubfolders !== false, updatedAt: 12,
          })
        }
      }
      return { mode, folderCount: document.folders.length }
    },
  }
}

function makeHandler(overrides = {}) {
  const store = overrides.store ?? makeStore()
  const warnings = []
  const handler = createApiHandler({
    store,
    logger: { warn: (...args) => warnings.push(args) },
    isReady: overrides.isReady,
  })
  return { store, handler, warnings }
}

test('GET returns the owner-visible state and limits with no-store headers', async () => {
  const { handler, store } = makeHandler()
  const res = await invoke(handler, request('GET', undefined, {}))
  assert.equal(res.statusCode, 200)
  assert.equal(res.headers['cache-control'], 'no-store')
  assert.equal(res.headers['content-type'], 'application/json; charset=utf-8')
  const body = res.json()
  assert.equal(body.ok, true)
  assert.deepEqual(body.state, store.snapshot())
  assert.equal(body.limits.maxTextLength, 20000)
  assert.equal(body.limits.maxFolders, 100)
  assert.equal(body.state.folders[0].text, 'a')
})

test('saveGlobal and saveFolder forward validated fields and return the fresh state', async () => {
  const { handler, store } = makeHandler()
  const global = await invoke(handler, request('POST', { action: 'saveGlobal', text: 'new global' }, {
    'content-type': 'application/json; charset=utf-8',
  }))
  assert.equal(global.statusCode, 200)
  assert.equal(global.json().global.text, 'new global')
  assert.equal(global.json().state.global.text, 'new global')
  assert.deepEqual(store.actions[0], ['saveGlobal', 'new global'])

  const folder = await invoke(handler, request('POST', {
    action: 'saveFolder', path: 'D:\\work\\b', text: 'scope', includeSubfolders: false,
  }, { 'content-type': 'application/json' }))
  assert.equal(folder.statusCode, 200)
  assert.equal(folder.json().folder.path, 'D:\\work\\b')
  assert.equal(folder.json().folder.includeSubfolders, false)
  assert.deepEqual(store.actions[1], ['saveFolder', { path: 'D:\\work\\b', text: 'scope', includeSubfolders: false }])
  assert.equal(folder.json().state.folders.some((item) => item.text === 'scope'), true)
})

test('deleteFolder removes one rule and reports whether it existed', async () => {
  const { handler, store } = makeHandler()
  const first = await invoke(handler, request('POST', { action: 'deleteFolder', key: 'd:\\work\\a' }, {
    'content-type': 'application/json',
  }))
  assert.equal(first.statusCode, 200)
  assert.equal(first.json().removed, true)
  assert.equal(first.json().state.folders.length, 0)
  assert.deepEqual(store.actions[0], ['deleteFolder', 'd:\\work\\a'])
  const second = await invoke(handler, request('POST', { action: 'deleteFolder', key: 'missing' }, {
    'content-type': 'application/json',
  }))
  assert.equal(second.json().removed, false)
})

test('importState forwards the document and mode, returns the fresh state, and rejects bad envelopes', async () => {
  const { handler, store } = makeHandler()
  const document = {
    format: 'dsh-prompt-injector',
    version: 1,
    global: { text: 'imported global' },
    folders: [{ path: 'D:\\work\\imported', text: 'imported folder', includeSubfolders: false }],
  }
  const merged = await invoke(handler, request('POST', { action: 'importState', document, mode: 'merge' }, {
    'content-type': 'application/json; charset=utf-8',
  }))
  assert.equal(merged.statusCode, 200)
  assert.equal(merged.json().ok, true)
  assert.deepEqual(merged.json().result, { mode: 'merge', folderCount: 1 })
  assert.equal(merged.json().state.global.text, 'imported global')
  assert.equal(merged.json().state.folders.some((folder) => folder.path === 'D:\\work\\imported'), true)
  assert.deepEqual(store.actions[0], ['importState', document, 'merge'])

  const badMode = await invoke(handler, request('POST', { action: 'importState', document, mode: 'sideways' }, {
    'content-type': 'application/json',
  }))
  assert.equal(badMode.statusCode, 400)
  assert.equal(badMode.json().error.code, 'invalid-request')
  const missing = await invoke(handler, request('POST', { action: 'importState', mode: 'merge' }, {
    'content-type': 'application/json',
  }))
  assert.equal(missing.statusCode, 400)
  assert.equal(missing.json().error.code, 'invalid-request')
  assert.equal(store.actions.length, 1)
})

test('only an owner peer may use the API', async () => {
  const { handler } = makeHandler()
  for (const peer of [null, {}, { principal: { kind: 'guest' } }]) {
    const res = await invoke(handler, request('GET', undefined, {}), peer)
    assert.equal(res.statusCode, 403)
    assert.equal(res.json().error.code, 'forbidden')
  }
})

test('method, media type, envelope, and body errors have stable codes', async () => {
  const { handler } = makeHandler()
  const wrongMethod = await invoke(handler, request('DELETE'))
  assert.equal(wrongMethod.statusCode, 405)
  assert.equal(wrongMethod.headers.allow, 'GET, POST')
  assert.equal(wrongMethod.json().error.code, 'method-not-allowed')

  const wrongType = await invoke(handler, request('POST', { action: 'saveGlobal', text: 'x' }, { 'content-type': 'text/plain' }))
  assert.equal(wrongType.statusCode, 415)
  assert.equal(wrongType.json().error.code, 'unsupported-media-type')

  const malformed = await invoke(handler, request('POST', '{not-json', { 'content-type': 'application/json' }))
  assert.equal(malformed.statusCode, 400)
  assert.equal(malformed.json().error.code, 'invalid-request')

  const array = await invoke(handler, request('POST', [], { 'content-type': 'application/json' }))
  assert.equal(array.statusCode, 400)
  assert.equal(array.json().error.code, 'invalid-request')

  const missingAction = await invoke(handler, request('POST', { text: 'x' }, { 'content-type': 'application/json' }))
  assert.equal(missingAction.statusCode, 400)
  assert.equal(missingAction.json().error.code, 'invalid-request')

  const unknown = await invoke(handler, request('POST', { action: 'dropEverything' }, { 'content-type': 'application/json' }))
  assert.equal(unknown.statusCode, 400)
  assert.equal(unknown.json().error.code, 'invalid-action')

  const badGlobal = await invoke(handler, request('POST', { action: 'saveGlobal', text: 3 }, { 'content-type': 'application/json' }))
  assert.equal(badGlobal.statusCode, 400)
  assert.equal(badGlobal.json().error.code, 'invalid-text')

  const badFolder = await invoke(handler, request('POST', { action: 'saveFolder', path: 'x' }, { 'content-type': 'application/json' }))
  assert.equal(badFolder.statusCode, 400)
  assert.equal(badFolder.json().error.code, 'invalid-request')

  const badOption = await invoke(handler, request('POST', {
    action: 'saveFolder', path: 'D:\\x', text: 't', includeSubfolders: 'yes',
  }, { 'content-type': 'application/json' }))
  assert.equal(badOption.statusCode, 400)
  assert.equal(badOption.json().error.code, 'invalid-request')

  const badDelete = await invoke(handler, request('POST', { action: 'deleteFolder' }, { 'content-type': 'application/json' }))
  assert.equal(badDelete.statusCode, 400)
  assert.equal(badDelete.json().error.code, 'invalid-request')
})

test('oversized bodies are rejected before dispatch', async () => {
  const { handler, store } = makeHandler()
  const declared = await invoke(handler, request('POST', '{}', {
    'content-type': 'application/json',
    'content-length': String(MAX_BODY_BYTES + 1),
  }))
  assert.equal(declared.statusCode, 413)
  assert.equal(declared.json().error.code, 'payload-too-large')
  assert.equal(store.actions.length, 0)

  const chunked = await invoke(handler, request('POST', 'x'.repeat(MAX_BODY_BYTES + 1), {
    'content-type': 'application/json',
  }))
  assert.equal(chunked.statusCode, 413)
  assert.equal(chunked.json().error.code, 'payload-too-large')
  assert.equal(store.actions.length, 0)
})

test('not-ready and unexpected failures fail safely', async () => {
  const { handler, warnings } = makeHandler({ isReady: () => false })
  const notReady = await invoke(handler, request('GET'))
  assert.equal(notReady.statusCode, 503)
  assert.equal(notReady.json().error.code, 'not-ready')

  const store = makeStore()
  store.saveGlobal = async () => { throw new PromptError('too-many-folders', 'limit reached') }
  const limited = makeHandler({ store })
  const limitedRes = await invoke(limited.handler, request('POST', { action: 'saveGlobal', text: 'x' }, {
    'content-type': 'application/json',
  }))
  assert.equal(limitedRes.statusCode, 400)
  assert.equal(limitedRes.json().error.code, 'too-many-folders')
  assert.equal(limited.warnings.length, 0)

  store.saveGlobal = async () => { throw new Error('secret internal detail') }
  const broken = makeHandler({ store })
  const brokenRes = await invoke(broken.handler, request('POST', { action: 'saveGlobal', text: 'x' }, {
    'content-type': 'application/json',
  }))
  assert.equal(brokenRes.statusCode, 500)
  assert.equal(brokenRes.json().error.code, 'internal')
  assert.equal(brokenRes.body.includes('secret internal detail'), false)
  assert.equal(broken.warnings.length, 1)
})
