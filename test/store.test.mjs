import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { MAX_FOLDERS, folderKeyOf, normalizeFolderPath } from '../src/core.js'
import { PromptStore, promptDomainSpec, resolveExistingFolder } from '../src/store.js'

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
  async deleteMany(keys) { let count = 0; for (const key of keys) if (this.records.delete(key)) count++; return count }
  async update(key, fn) { if (!this.records.has(key)) throw new Error('missing-key'); const next = fn(this.records.get(key)); this.records.set(key, next); return next }
}

function memoryDomain() {
  const global = new MemoryGlobal(structuredClone(promptDomainSpec.global.initial))
  const folders = new MemoryTable()
  let closed = false
  return {
    global,
    table(name) {
      if (name !== 'folders') throw new Error(`unexpected table ${name}`)
      return folders
    },
    async close() { closed = true },
    get closed() { return closed },
  }
}

function temporaryDirectory(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dsh-prompt-injector-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('prompt domain schemas parse valid records and reject malformed records', () => {
  assert.deepEqual(promptDomainSpec.global.schema.parse({ text: '', updatedAt: 0 }), { text: '', updatedAt: 0 })
  assert.equal(promptDomainSpec.global.schema.safeParse(null).success, false)
  const parseFolder = promptDomainSpec.tables.folders.valueSchema.parse
  assert.deepEqual(parseFolder({ path: 'D:\\work', text: 'x', includeSubfolders: true, updatedAt: 5 }), {
    path: 'D:\\work', text: 'x', includeSubfolders: true, updatedAt: 5,
  })
  assert.throws(() => parseFolder({ path: 'D:\\work', text: 'x' }))
})

test('saveGlobal persists normalized text and snapshot returns a detached copy', async () => {
  let now = 1000
  const store = new PromptStore(memoryDomain(), { now: () => now++ })
  assert.deepEqual(store.snapshot(), { global: { text: '', updatedAt: 0 }, folders: [] })
  const saved = await store.saveGlobal('one\r\ntwo')
  assert.deepEqual(saved, { text: 'one\ntwo', updatedAt: 1000 })
  const snapshot = store.snapshot()
  assert.equal(snapshot.global.text, 'one\ntwo')
  snapshot.global.text = 'mutated copy'
  assert.equal(store.snapshot().global.text, 'one\ntwo')
  await store.saveGlobal('')
  assert.equal(store.snapshot().global.text, '')
})

test('saveFolder canonicalizes paths, updates in place, and delete removes the rule', async (t) => {
  const dir = temporaryDirectory(t)
  let now = 2000
  const store = new PromptStore(memoryDomain(), { now: () => now++ })
  const saved = await store.saveFolder({ path: dir, text: 'folder prompt' })
  assert.equal(saved.path, resolveExistingFolder(dir))
  assert.equal(saved.key, folderKeyOf(saved.path))
  assert.equal(saved.includeSubfolders, true)
  assert.equal(saved.updatedAt, 2000)
  assert.equal(store.snapshot().folders.length, 1)
  assert.equal(store.injectionFor(path.join(dir, 'nested')).includes('folder prompt'), true)
  assert.equal(store.injectionFor(os.tmpdir()).includes('folder prompt'), false)

  const updated = await store.saveFolder({ path: dir + path.sep, text: 'updated', includeSubfolders: false })
  assert.equal(updated.key, saved.key)
  assert.equal(store.snapshot().folders.length, 1)
  assert.equal(store.snapshot().folders[0].text, 'updated')
  assert.equal(store.snapshot().folders[0].includeSubfolders, false)
  assert.equal(store.injectionFor(path.join(dir, 'nested')), '')
  assert.equal(store.injectionFor(dir).includes('updated'), true)

  assert.equal(await store.deleteFolder(saved.key), true)
  assert.equal(store.snapshot().folders.length, 0)
  assert.equal(await store.deleteFolder(saved.key), false)
})

test('saveFolder rejects missing folders, files, relative paths, and non-boolean options', async (t) => {
  const dir = temporaryDirectory(t)
  const file = path.join(dir, 'not-a-folder.txt')
  writeFileSync(file, 'x')
  const store = new PromptStore(memoryDomain())
  await assert.rejects(store.saveFolder({ path: path.join(dir, 'missing'), text: 'x' }), (error) => error.code === 'invalid-folder')
  await assert.rejects(store.saveFolder({ path: file, text: 'x' }), (error) => error.code === 'invalid-folder')
  await assert.rejects(store.saveFolder({ path: 'relative', text: 'x' }), (error) => error.code === 'invalid-path')
  await assert.rejects(store.saveFolder({ path: dir, text: 'x', includeSubfolders: 'yes' }), (error) => error.code === 'invalid-request')
  await assert.rejects(store.saveFolder(null), (error) => error.code === 'invalid-request')
  assert.equal(store.snapshot().folders.length, 0)
})

test('folder limit protects existing rules while updates remain possible at the limit', async () => {
  const store = new PromptStore(memoryDomain(), {
    platform: 'win32',
    resolveFolder: (value) => normalizeFolderPath(value, 'win32'),
  })
  for (let i = 0; i < MAX_FOLDERS; i++) {
    await store.saveFolder({ path: `D:\\synthetic\\folder-${i}`, text: `p${i}` })
  }
  assert.equal(store.snapshot().folders.length, MAX_FOLDERS)
  await assert.rejects(
    store.saveFolder({ path: 'D:\\synthetic\\one-too-many', text: 'no' }),
    (error) => error.code === 'too-many-folders',
  )
  const existing = store.snapshot().folders[20]
  const updated = await store.saveFolder({ path: existing.path, text: 'updated' })
  assert.equal(updated.key, existing.key)
  assert.equal(store.snapshot().folders.length, MAX_FOLDERS)
  assert.equal(store.snapshot().folders.find((folder) => folder.key === existing.key).text, 'updated')
})

test('importState replaces or merges prompts and keeps unrelated folders in merge mode', async () => {
  const store = new PromptStore(memoryDomain(), {
    platform: 'win32',
    resolveFolder: (value) => normalizeFolderPath(value, 'win32'),
  })
  await store.saveGlobal('old global')
  await store.saveFolder({ path: 'D:\\old', text: 'old folder', includeSubfolders: false })
  const document = {
    format: 'dsh-prompt-injector',
    version: 1,
    exportedAt: '2026-12-20T10:00:00.000Z',
    global: { text: 'new global' },
    folders: [{ path: 'D:\\Codes\\Draft', text: 'new folder', includeSubfolders: true }],
  }
  assert.deepEqual(await store.importState(document, 'merge'), { mode: 'merge', folderCount: 1 })
  let snapshot = store.snapshot()
  assert.equal(snapshot.global.text, 'new global')
  assert.deepEqual(snapshot.folders.map((folder) => folder.key), ['d:\\codes\\draft', 'd:\\old'])
  assert.equal(snapshot.folders.find((folder) => folder.key === 'd:\\old').text, 'old folder')
  assert.equal(snapshot.folders.find((folder) => folder.key === 'd:\\old').includeSubfolders, false)

  // An empty global in merge mode keeps the current global; a non-empty one replaces it.
  await store.importState({
    ...document,
    global: { text: '   ' },
    folders: [
      { path: 'd:\\codes\\draft', text: 'updated folder', includeSubfolders: false },
      { path: 'D:\\added', text: 'added folder' },
    ],
  }, 'merge')
  snapshot = store.snapshot()
  assert.equal(snapshot.global.text, 'new global')
  const updated = snapshot.folders.find((folder) => folder.key === 'd:\\codes\\draft')
  assert.equal(updated.text, 'updated folder')
  assert.equal(updated.includeSubfolders, false)
  assert.equal(snapshot.folders.find((folder) => folder.key === 'd:\\old').text, 'old folder')
  assert.equal(snapshot.folders.find((folder) => folder.key === 'd:\\added').text, 'added folder')

  await store.importState({
    ...document,
    global: { text: '' },
    folders: [{ path: 'D:\\only', text: 'only folder', includeSubfolders: true }],
  }, 'replace')
  snapshot = store.snapshot()
  assert.equal(snapshot.global.text, '')
  assert.deepEqual(snapshot.folders.map((folder) => folder.path), ['D:\\only'])
  assert.equal(snapshot.folders[0].text, 'only folder')
  assert.equal(snapshot.folders[0].includeSubfolders, true)
})

test('importState validates before writing and enforces the merge ceiling', async () => {
  const store = new PromptStore(memoryDomain(), {
    platform: 'win32',
    resolveFolder: (value) => normalizeFolderPath(value, 'win32'),
  })
  await store.saveGlobal('keep')
  await store.saveFolder({ path: 'D:\\a', text: 'a' })
  const initial = store.snapshot()
  const valid = {
    format: 'dsh-prompt-injector',
    version: 1,
    global: { text: 'new' },
    folders: [{ path: 'D:\\b', text: 'b' }],
  }
  await assert.rejects(store.importState({ ...valid, version: 99 }, 'replace'), (error) => error.code === 'unsupported-import-version')
  await assert.rejects(store.importState({ ...valid, folders: [{ path: 'D:\\a', text: 'x' }, { path: 'd:\\A', text: 'y' }] }, 'merge'), (error) => error.code === 'duplicate-folder')
  await assert.rejects(store.importState(valid, 'sideways'), (error) => error.code === 'invalid-request')
  assert.deepEqual(store.snapshot(), initial)

  const fill = new PromptStore(memoryDomain(), {
    platform: 'win32',
    resolveFolder: (value) => normalizeFolderPath(value, 'win32'),
  })
  for (let index = 0; index < MAX_FOLDERS; index++) {
    await fill.saveFolder({ path: `D:\\fill-${index}`, text: 'x' })
  }
  const full = fill.snapshot()
  await assert.rejects(fill.importState({ ...valid, folders: [{ path: 'D:\\one-more', text: 'no' }] }, 'merge'), (error) => error.code === 'too-many-folders')
  assert.deepEqual(fill.snapshot(), full)
  await fill.importState({ ...valid, folders: [{ path: 'D:\\one-more', text: 'replaced' }] }, 'replace')
  assert.deepEqual(fill.snapshot().folders.map((folder) => folder.path), ['D:\\one-more'])
})

test('importState rolls back previous prompts when a write fails partway through', async () => {
  const domain = memoryDomain()
  const table = domain.table('folders')
  const store = new PromptStore(domain, {
    platform: 'win32',
    now: () => 100,
    resolveFolder: (value) => normalizeFolderPath(value, 'win32'),
  })
  await store.saveGlobal('old global')
  await store.saveFolder({ path: 'D:\\old', text: 'old folder' })
  const initial = store.snapshot()
  const originalPut = table.put.bind(table)
  let puts = 0
  table.put = async (key, value) => {
    puts++
    if (puts === 2) throw new Error('disk full')
    return originalPut(key, value)
  }
  await assert.rejects(store.importState({
    format: 'dsh-prompt-injector',
    version: 1,
    global: { text: 'new global' },
    folders: [{ path: 'D:\\new-a', text: 'a' }, { path: 'D:\\new-b', text: 'b' }],
  }, 'replace'), /disk full/)
  table.put = originalPut
  assert.deepEqual(store.snapshot(), initial)
})

test('validateExistingFolder follows directory state', (t) => {
  const dir = temporaryDirectory(t)
  const child = path.join(dir, 'child')
  mkdirSync(child)
  assert.equal(resolveExistingFolder(child), resolveExistingFolder(child))
  assert.throws(() => resolveExistingFolder(path.join(dir, 'missing')), (error) => error.code === 'invalid-folder')
})
