import assert from 'node:assert/strict'
import test from 'node:test'
import {
  MAX_TEXT_LENGTH,
  composeInjection,
  folderDepth,
  folderKeyOf,
  folderMatches,
  normalizeFolderPath,
  normalizeText,
  numberPromptParagraphs,
  parseExportDocument,
  selectEffectivePrompts,
  textLength,
  validateFolderRecord,
  validateGlobalRecord,
} from '../src/core.js'

test('normalizeText normalizes line endings and enforces the length limit', () => {
  assert.equal(normalizeText('a\r\nb\rc'), 'a\nb\nc')
  assert.equal(normalizeText('  keep outer whitespace  '), '  keep outer whitespace  ')
  assert.throws(() => normalizeText(42), (error) => error.code === 'invalid-text')
  assert.throws(() => normalizeText('x'.repeat(MAX_TEXT_LENGTH + 1)), (error) => error.code === 'text-too-long')
  assert.equal(normalizeText('x'.repeat(MAX_TEXT_LENGTH)).length, MAX_TEXT_LENGTH)
  assert.equal(textLength('😀'), 1)
  assert.equal(normalizeText('😀'.repeat(MAX_TEXT_LENGTH)), '😀'.repeat(MAX_TEXT_LENGTH))
  assert.throws(() => normalizeText('😀'.repeat(MAX_TEXT_LENGTH + 1)), (error) => error.code === 'text-too-long')
})

test('normalizeFolderPath understands Windows and POSIX paths', () => {
  assert.equal(normalizeFolderPath('D:\\Codes\\draft\\', 'win32'), 'D:\\Codes\\draft')
  assert.equal(normalizeFolderPath('D:/Codes/draft/', 'win32'), 'D:\\Codes\\draft')
  assert.equal(normalizeFolderPath('"D:\\Codes\\draft"', 'win32'), 'D:\\Codes\\draft')
  assert.equal(normalizeFolderPath('C:\\', 'win32'), 'C:\\')
  assert.equal(normalizeFolderPath('/tmp/demo/', 'linux'), '/tmp/demo')
  assert.equal(normalizeFolderPath('/', 'linux'), '/')
  assert.throws(() => normalizeFolderPath('relative/path', 'win32'), (error) => error.code === 'invalid-path')
  assert.throws(() => normalizeFolderPath('', 'win32'), (error) => error.code === 'invalid-folder')
  assert.throws(() => normalizeFolderPath(7, 'win32'), (error) => error.code === 'invalid-folder')
})

test('folder keys are lowercased only on Windows', () => {
  assert.equal(folderKeyOf('D:\\Codes\\Draft', 'win32'), 'd:\\codes\\draft')
  assert.equal(folderKeyOf('/work/Draft', 'linux'), '/work/Draft')
  assert.equal(folderDepth('D:\\Codes\\draft', 'win32'), 2)
  assert.equal(folderDepth('C:\\', 'win32'), 0)
  assert.equal(folderDepth('/work/draft', 'linux'), 2)
  assert.equal(folderDepth('/', 'linux'), 0)
})

test('folderMatches applies includeSubfolders and never matches sibling prefixes', () => {
  const root = 'D:\\Codes\\draft'
  assert.equal(folderMatches('D:\\Codes\\draft', root, false, 'win32'), true)
  assert.equal(folderMatches('d:\\codes\\DRAFT', root, false, 'win32'), true)
  assert.equal(folderMatches('D:\\Codes\\draft\\sub', root, true, 'win32'), true)
  assert.equal(folderMatches('D:\\Codes\\draft\\sub', root, false, 'win32'), false)
  assert.equal(folderMatches('D:\\Codes\\draft-old', root, true, 'win32'), false)
  assert.equal(folderMatches('D:\\Codes\\draftish\\deep', root, true, 'win32'), false)
  assert.equal(folderMatches('C:\\elsewhere', root, true, 'win32'), false)
  assert.equal(folderMatches('D:\\Codes\\draft\\sub', 'D:\\Codes', true, 'win32'), true)
  assert.equal(folderMatches('C:\\anything', 'C:\\', true, 'win32'), true)
  assert.equal(folderMatches('/work/demo', '/work/demo', false, 'linux'), true)
  assert.equal(folderMatches('/work/demo/sub', '/work/demo', true, 'linux'), true)
  assert.equal(folderMatches('/work/demo/sub', '/work/demo', false, 'linux'), false)
  assert.equal(folderMatches('/work/demo2', '/work/demo', true, 'linux'), false)
  assert.equal(folderMatches('/', '/', true, 'linux'), true)
  assert.equal(folderMatches('', root, true, 'win32'), false)
  assert.equal(folderMatches('not-absolute', root, true, 'win32'), false)
  assert.equal(folderMatches('D:\\Codes\\draft', 'relative', true, 'win32'), false)
})

test('selectEffectivePrompts picks only matching rules and orders broad to specific', () => {
  const state = {
    global: { text: '  GLOBAL  ' },
    folders: [
      { path: 'D:\\Codes\\draft\\sub', text: 'DEEP', includeSubfolders: true },
      { path: 'C:\\elsewhere', text: 'NO', includeSubfolders: true },
      { path: 'D:\\Codes\\draft', text: 'EXACT', includeSubfolders: false },
      { path: 'D:\\Codes\\draft', text: 'IGNORED-DUPLICATE?', includeSubfolders: false },
      { path: 'D:\\Codes', text: 'BROAD', includeSubfolders: true },
      { path: 'D:\\Codes\\draft', text: '   ', includeSubfolders: true },
    ],
  }
  const selected = selectEffectivePrompts(state, 'D:\\Codes\\draft\\sub', 'win32')
  assert.equal(selected.globalText, 'GLOBAL')
  assert.deepEqual(selected.folders.map((folder) => folder.text), ['BROAD', 'DEEP'])
  const composed = composeInjection(state, 'D:\\Codes\\draft\\sub', 'win32')
  assert.match(composed, /^The user configured/)
  assert.ok(composed.includes('## Global prompt\n\n1. GLOBAL'))
  assert.ok(composed.includes('## Folder prompt — D:\\Codes\n\n1. BROAD'))
  assert.ok(composed.includes('## Folder prompt — D:\\Codes\\draft\\sub\n\n1. DEEP'))
  assert.ok(composed.indexOf('GLOBAL') < composed.indexOf('BROAD'))
  assert.ok(composed.indexOf('BROAD') < composed.indexOf('DEEP'))
  assert.ok(!composed.includes('C:\\elsewhere'))
})

test('numberPromptParagraphs numbers non-empty paragraphs and restarts at 1 per prompt', () => {
  assert.equal(numberPromptParagraphs(''), '')
  assert.equal(numberPromptParagraphs('   '), '')
  assert.equal(numberPromptParagraphs(undefined), '')
  assert.equal(numberPromptParagraphs('one'), '1. one')
  assert.equal(numberPromptParagraphs('first\n\nsecond\n\nthird'), '1. first\n\n2. second\n\n3. third')
  assert.equal(numberPromptParagraphs('  first  \n\n \n\nsecond'), '1. first\n\n2. second')
  assert.equal(numberPromptParagraphs('line one\nline two'), '1. line one\nline two')
})

test('composeInjection numbers each prompt group and leaves existing content untouched', () => {
  const state = {
    global: { text: 'g1\n\ng2' },
    folders: [
      { path: 'D:\\Codes', text: 'b1\n\nb2', includeSubfolders: true },
      { path: 'D:\\Codes\\draft', text: 'd1', includeSubfolders: true },
    ],
  }
  const text = composeInjection(state, 'D:\\Codes\\draft', 'win32')
  assert.ok(text.includes('## Global prompt\n\n1. g1\n\n2. g2'))
  assert.ok(text.includes('## Folder prompt — D:\\Codes\n\n1. b1\n\n2. b2'))
  assert.ok(text.includes('## Folder prompt — D:\\Codes\\draft\n\n1. d1'))
})

test('parseExportDocument validates portable backup documents and normalizes paths', () => {
  const format = 'dsh-prompt-injector'
  const base = {
    format,
    version: 1,
    exportedAt: '2026-12-20T10:00:00.000Z',
    global: { text: 'global' },
    folders: [{ path: 'D:\\Codes\\draft', text: 'folder', includeSubfolders: false }],
  }
  assert.deepEqual(parseExportDocument(base, 'win32'), {
    globalText: 'global',
    folders: [{ path: 'D:\\Codes\\draft', text: 'folder', includeSubfolders: false }],
  })
  // A backup may be imported where the folder does not exist yet; path grammar is still checked.
  assert.deepEqual(parseExportDocument({
    ...base,
    folders: [{ path: '"D:\\missing\\folder\\"', text: 'later' }],
  }, 'win32').folders, [{ path: 'D:\\missing\\folder', text: 'later', includeSubfolders: true }])
  assert.deepEqual(parseExportDocument({ ...base, folders: [] }, 'linux'), { globalText: 'global', folders: [] })

  assert.throws(() => parseExportDocument(null, 'win32'), (error) => error.code === 'invalid-import')
  assert.throws(() => parseExportDocument({ ...base, format: 'something-else' }, 'win32'), (error) => error.code === 'invalid-import')
  assert.throws(() => parseExportDocument({ ...base, version: 2 }, 'win32'), (error) => error.code === 'unsupported-import-version')
  assert.throws(() => parseExportDocument({ ...base, global: { text: 1 } }, 'win32'), (error) => error.code === 'invalid-import')
  assert.throws(() => parseExportDocument({ ...base, folders: {} }, 'win32'), (error) => error.code === 'invalid-import')
  assert.throws(() => parseExportDocument({ ...base, folders: [{ path: 'relative', text: 'x' }] }, 'win32'), (error) => error.code === 'invalid-import')
  assert.throws(() => parseExportDocument({ ...base, folders: [{ path: 'D:\\a', text: 'x' }, { path: 'd:\\A', text: 'y' }] }, 'win32'), (error) => error.code === 'duplicate-folder')
  assert.throws(() => parseExportDocument({
    ...base,
    global: { text: 'x'.repeat(MAX_TEXT_LENGTH + 1) },
  }, 'win32'), (error) => error.code === 'text-too-long')
  assert.throws(() => parseExportDocument({
    ...base,
    folders: Array.from({ length: 101 }, (_, index) => ({ path: `D:\\folder-${index}`, text: 'x' })),
  }, 'win32'), (error) => error.code === 'too-many-folders')
})

test('exact folder rules do not match descendants', () => {
  const state = {
    global: { text: '' },
    folders: [{ path: 'D:\\Codes\\draft', text: 'EXACT', includeSubfolders: false }],
  }
  assert.equal(composeInjection(state, 'D:\\Codes\\draft', 'win32').includes('EXACT'), true)
  assert.equal(composeInjection(state, 'D:\\Codes\\draft\\sub', 'win32'), '')
})

test('composeInjection returns empty without matches and preserves literal prompt text', () => {
  const state = { global: { text: '' }, folders: [{ path: 'D:\\Codes\\draft', text: 'Use {{value}} literally', includeSubfolders: true }] }
  assert.equal(composeInjection(state, 'C:\\elsewhere', 'win32'), '')
  const text = composeInjection(state, 'D:\\Codes\\draft', 'win32')
  assert.equal(text.includes('Use {{value}} literally'), true)
  assert.equal(text.includes('1. Use {{value}} literally'), true)
  assert.equal(text.startsWith('## Folder prompt — D:\\Codes\\draft'), false)
  assert.equal(text.includes('## Folder prompt — D:\\Codes\\draft'), true)
})

test('stored-record validators reject malformed state', () => {
  assert.deepEqual(validateGlobalRecord({ text: '', updatedAt: 1 }), { text: '', updatedAt: 1 })
  assert.throws(() => validateGlobalRecord(null))
  assert.throws(() => validateGlobalRecord({ text: 1, updatedAt: 1 }))
  assert.throws(() => validateGlobalRecord({ text: '', updatedAt: Infinity }))
  assert.deepEqual(validateFolderRecord({ path: 'D:\\a', text: 'x', includeSubfolders: true, updatedAt: 2 }), {
    path: 'D:\\a', text: 'x', includeSubfolders: true, updatedAt: 2,
  })
  assert.throws(() => validateFolderRecord({ path: '', text: 'x', includeSubfolders: true, updatedAt: 2 }))
  assert.throws(() => validateFolderRecord({ path: 'D:\\a', text: 'x', includeSubfolders: 'yes', updatedAt: 2 }))
  assert.throws(() => validateFolderRecord({ path: 'D:\\a', text: 'x', includeSubfolders: true }))
})
