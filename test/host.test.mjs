import assert from 'node:assert/strict'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { apply, inject, name } from '../index.js'
import { API_PATH, SECTION_NAME, SECTION_ORDER } from '../src/core.js'
import { promptDomainSpec } from '../src/store.js'

class MemoryGlobal {
  constructor(value) { this.value = value }
  get() { return this.value }
  async set(value) { this.value = value }
}

class MemoryTable {
  constructor() { this.records = new Map() }
  get(key) { return this.records.get(key) }
  entries() { return [...this.records.entries()][Symbol.iterator]() }
  keys() { return [...this.records.keys()][Symbol.iterator]() }
  get size() { return this.records.size }
  async put(key, value) { this.records.set(key, value) }
  async delete(key) { return this.records.delete(key) }
}

function memoryDomain(spec) {
  const global = new MemoryGlobal(structuredClone(spec.global.initial))
  const folders = new MemoryTable()
  return {
    global,
    table(tableName) {
      if (tableName !== 'folders') throw new Error(`unexpected table ${tableName}`)
      return folders
    },
    closed: false,
    async close() { this.closed = true },
  }
}

function response() {
  return {
    statusCode: 200,
    headers: {},
    body: '',
    ended: false,
    setHeader(key, value) { this.headers[key.toLowerCase()] = value },
    end(value) { this.body = value === undefined ? '' : String(value); this.ended = true },
    json() { return JSON.parse(this.body) },
  }
}

function request(method, body) {
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))]
  const req = Readable.from(chunks)
  req.method = method
  req.headers = body === undefined ? {} : { 'content-type': 'application/json' }
  return req
}

async function api(handler, method, body) {
  const res = response()
  await handler(request(method, body), res, { principal: { kind: 'owner' } })
  return res
}

test('Host wiring injects only matching prompts and updates them live through the settings API', async (t) => {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'dsh-prompt-injector-host-')))
  const outside = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'dsh-prompt-injector-other-')))
  t.after(() => {
    rmSync(dir, { recursive: true, force: true })
    rmSync(outside, { recursive: true, force: true })
  })
  assert.equal(name, 'prompt-injector')
  assert.deepEqual([...inject].sort(), ['storageDomain', 'systemPrompt', 'webServer'])

  let opened
  const routes = []
  const sections = []
  const effects = []
  let workingDirectoryOverride
  const ctx = {
    logger: { warn() {} },
    storageDomain: {
      async open(spec) {
        assert.equal(spec, promptDomainSpec)
        opened = memoryDomain(spec)
        return opened
      },
    },
    effect(fn) {
      effects.push(fn())
    },
    webServer: {
      register(route) {
        routes.push(route)
        return () => {}
      },
    },
    systemPrompt: {
      section(section) {
        sections.push(section)
        return () => {}
      },
    },
    get(service) {
      if (service === 'workingDirectory') return { get: (session) => workingDirectoryOverride ?? session.header.cwd }
      return undefined
    },
  }

  await apply(ctx)
  assert.ok(opened)
  assert.equal(routes.length, 1)
  assert.equal(routes[0].path, API_PATH)
  assert.equal(routes[0].kind, 'exact')
  assert.equal(routes[0].auth, 'required')
  assert.equal(typeof routes[0].handler, 'function')
  assert.equal(sections.length, 1)
  const section = sections[0]
  assert.equal(section.name, SECTION_NAME)
  assert.equal(section.order, SECTION_ORDER)
  assert.equal(section.interpolate, false)
  assert.equal(typeof section.text, 'function')
  assert.equal(section.text({}), '')

  const handler = routes[0].handler
  const initial = await api(handler, 'GET')
  assert.equal(initial.statusCode, 200)
  assert.deepEqual(initial.json().state, { global: { text: '', updatedAt: 0 }, folders: [] })

  const globalResult = await api(handler, 'POST', { action: 'saveGlobal', text: 'GLOBAL {{literal}}' })
  assert.equal(globalResult.statusCode, 200)
  const folderResult = await api(handler, 'POST', {
    action: 'saveFolder', path: dir, text: 'FOLDER ONLY', includeSubfolders: true,
  })
  assert.equal(folderResult.statusCode, 200)
  assert.equal(folderResult.json().state.folders.length, 1)

  const inside = section.text({ session: { header: { cwd: dir } } })
  assert.match(inside, /^The user configured/)
  assert.ok(inside.includes('GLOBAL {{literal}}'))
  assert.ok(inside.includes('FOLDER ONLY'))
  assert.ok(inside.includes(dir))

  const nested = section.text({ session: { header: { cwd: path.join(dir, 'not-yet-created', 'nested') } } })
  assert.ok(nested.includes('FOLDER ONLY'))

  workingDirectoryOverride = outside
  const outsideText = section.text({ session: { header: { cwd: dir } } })
  assert.ok(outsideText.includes('GLOBAL {{literal}}'))
  assert.ok(!outsideText.includes('FOLDER ONLY'))
  workingDirectoryOverride = undefined

  const updated = await api(handler, 'POST', { action: 'saveFolder', path: dir, text: 'FOLDER UPDATED', includeSubfolders: false })
  assert.equal(updated.statusCode, 200)
  assert.equal(updated.json().state.folders.length, 1)
  const exact = section.text({ session: { header: { cwd: dir } } })
  assert.ok(exact.includes('FOLDER UPDATED'))
  assert.ok(!exact.includes('FOLDER ONLY'))
  assert.equal(section.text({ session: { header: { cwd: path.join(dir, 'nested') } } }).includes('FOLDER UPDATED'), false)

  await api(handler, 'POST', { action: 'saveGlobal', text: '' })
  const onlyFolder = section.text({ session: { header: { cwd: dir } } })
  assert.ok(!onlyFolder.includes('GLOBAL'))
  assert.ok(onlyFolder.includes('FOLDER UPDATED'))

  const removed = await api(handler, 'POST', { action: 'deleteFolder', key: folderResult.json().folder.key })
  assert.equal(removed.json().removed, true)
  assert.equal(section.text({ session: { header: { cwd: dir } } }), '')

  const imported = await api(handler, 'POST', {
    action: 'importState',
    mode: 'replace',
    document: {
      format: 'dsh-prompt-injector',
      version: 1,
      global: { text: 'IMPORTED GLOBAL' },
      folders: [{ path: dir, text: 'IMPORTED FOLDER', includeSubfolders: true }],
    },
  })
  assert.equal(imported.statusCode, 200)
  assert.equal(imported.json().state.global.text, 'IMPORTED GLOBAL')
  assert.equal(imported.json().state.folders.length, 1)
  assert.equal(imported.json().result.mode, 'replace')
  const afterImport = section.text({ session: { header: { cwd: dir } } })
  assert.ok(afterImport.includes('1. IMPORTED GLOBAL'))
  assert.ok(afterImport.includes('1. IMPORTED FOLDER'))

  // Closing the plugin releases storage and makes the route fail closed.
  for (let index = effects.length - 1; index >= 0; index--) {
    const cleanup = effects[index]
    if (typeof cleanup === 'function') await cleanup()
  }
  assert.equal(opened.closed, true)
  assert.equal(section.text({ session: { header: { cwd: dir } } }), '')
  const afterStop = await api(handler, 'GET')
  assert.equal(afterStop.statusCode, 503)
  assert.equal(afterStop.json().error.code, 'not-ready')
})

test('Host falls back to the session header cwd when the working-directory service is unavailable', async () => {
  let section
  let opened
  const ctx = {
    logger: { warn() {} },
    storageDomain: { async open(spec) { opened = memoryDomain(spec); return opened } },
    effect(fn) { fn() },
    webServer: { register() { return () => {} } },
    systemPrompt: { section(value) { section = value; return () => {} } },
    get() { return undefined },
  }
  await apply(ctx)
  await opened.global.set({ text: 'GLOBAL FALLBACK', updatedAt: 1 })
  await opened.table('folders').put('d:\\fallback', {
    path: 'D:\\fallback', text: 'HEADER CWD ONLY', includeSubfolders: true, updatedAt: 1,
  })
  const text = section.text({ session: { header: { cwd: 'D:\\fallback\\child' } } })
  assert.ok(text.includes('GLOBAL FALLBACK'))
  assert.ok(text.includes('HEADER CWD ONLY'))
  assert.equal(section.text({ session: { header: { cwd: 'C:\\elsewhere' } } }).includes('HEADER CWD ONLY'), false)
})
