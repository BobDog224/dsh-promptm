/**
 * Pure prompt-injector rules shared by the Host store, the HTTP API, and tests.
 * Folder-scoped rules never leak to an unrelated working directory; matching is
 * lexical on canonical absolute paths and case-insensitive on Windows.
 */
import path from 'node:path'

/** Maximum characters accepted for one prompt block. */
export const MAX_TEXT_LENGTH = 20000
/** Maximum number of folder-scoped prompt rules. */
export const MAX_FOLDERS = 100
/** Stable system-prompt section id; the same id carries every update and retirement. */
export const SECTION_NAME = 'prompt-injector:instructions'
/** Rendered after DSH's deployment suffix, so user instructions are the final section. */
export const SECTION_ORDER = 10250
/** Durable storage-domain name. */
export const DOMAIN_NAME = 'prompt_injector'
/** Owner-only settings API path. */
export const API_PATH = '/prompt-injector/api'
/** Marker and version of the portable import/export JSON document. */
export const EXPORT_FORMAT = 'dsh-prompt-injector'
export const EXPORT_VERSION = 1

/** Error carrying a stable code and the HTTP status the API should use. */
export class PromptError extends Error {
  /**
   * @param {string} code - stable, client-mappable error code.
   * @param {string} message - diagnostic text for logs and API consumers.
   * @param {number} status - HTTP status for API failures.
   */
  constructor(code, message, status = 400) {
    super(message)
    this.name = 'PromptError'
    this.code = code
    this.status = status
  }
}

/**
 * Count user-perceived text characters by Unicode code point, so an emoji
 * counts once instead of twice when enforcing the prompt limit.
 * @param {string} value - text to measure.
 * @returns {number} code-point count.
 */
export function textLength(value) {
  return Array.from(value).length
}

/**
 * Normalize line endings and enforce the prompt length ceiling.
 * @param {unknown} value - user-provided prompt text.
 * @returns {string} normalized text (outer whitespace is preserved).
 */
export function normalizeText(value) {
  if (typeof value !== 'string') {
    throw new PromptError('invalid-text', 'Prompt text must be a string')
  }
  const normalized = value.replace(/\r\n?/g, '\n')
  if (textLength(normalized) > MAX_TEXT_LENGTH) {
    throw new PromptError('text-too-long', `Prompt text must be at most ${MAX_TEXT_LENGTH} characters`)
  }
  return normalized
}

/**
 * Resolve an absolute folder path to a display spelling without a trailing separator.
 * @param {unknown} value - directory path, optionally wrapped in double quotes.
 * @param {NodeJS.Platform} platform - platform whose path grammar and casing rules apply.
 * @returns {string} normalized absolute path.
 */
export function normalizeFolderPath(value, platform = process.platform) {
  if (typeof value !== 'string') {
    throw new PromptError('invalid-folder', 'Folder path must be a string')
  }
  let input = value.trim()
  if (input.length >= 2 && input.startsWith('"') && input.endsWith('"')) {
    input = input.slice(1, -1).trim()
  }
  if (input === '') {
    throw new PromptError('invalid-folder', 'Folder path is required')
  }
  const pathApi = platform === 'win32' ? path.win32 : path.posix
  if (!pathApi.isAbsolute(input)) {
    throw new PromptError('invalid-path', 'Folder path must be absolute')
  }
  const root = pathApi.parse(pathApi.resolve(input)).root
  let normalized = pathApi.resolve(input)
  while (normalized.length > root.length && /[\\/]$/.test(normalized)) {
    normalized = normalized.slice(0, -1)
  }
  return normalized
}

/**
 * Stable lookup key for one folder. Windows paths compare case-insensitively.
 * @param {unknown} value - folder path.
 * @param {NodeJS.Platform} platform - platform whose path grammar and casing rules apply.
 * @returns {string} stable table key.
 */
export function folderKeyOf(value, platform = process.platform) {
  const normalized = normalizeFolderPath(value, platform)
  return platform === 'win32' ? normalized.toLowerCase() : normalized
}

/**
 * Depth below the filesystem root; used only to order applicable folder prompts
 * from the most general ancestor to the most specific descendant.
 * @param {unknown} value - folder path.
 * @param {NodeJS.Platform} platform - platform path grammar.
 * @returns {number} number of path segments below the root.
 */
export function folderDepth(value, platform = process.platform) {
  const normalized = normalizeFolderPath(value, platform)
  const pathApi = platform === 'win32' ? path.win32 : path.posix
  const root = pathApi.parse(normalized).root
  return normalized.slice(root.length).split(platform === 'win32' ? '\\' : '/').filter(Boolean).length
}

/**
 * Whether a session's current working directory is covered by one folder rule.
 * @param {unknown} sessionCwd - the session's current working directory.
 * @param {unknown} ruleFolder - the folder recorded on the rule.
 * @param {boolean} includeSubfolders - whether descendants are covered too.
 * @param {NodeJS.Platform} platform - platform path grammar and casing rules.
 * @returns {boolean} true when the rule applies.
 */
export function folderMatches(sessionCwd, ruleFolder, includeSubfolders = true, platform = process.platform) {
  let candidate
  let base
  try {
    candidate = folderKeyOf(sessionCwd, platform)
    base = folderKeyOf(ruleFolder, platform)
  } catch {
    return false
  }
  if (candidate === base) return true
  if (!includeSubfolders) return false
  const separator = platform === 'win32' ? '\\' : '/'
  const prefix = base.endsWith(separator) ? base : base + separator
  return candidate.startsWith(prefix)
}

/**
 * Pick the prompt blocks that apply to one session directory.
 * Global text applies first, then matching folder rules from shallowest to deepest.
 * @param {{global?: {text?: unknown}, folders?: readonly {path?: unknown, text?: unknown, includeSubfolders?: unknown}[]}} state - persisted state.
 * @param {unknown} cwd - the session's current working directory.
 * @param {NodeJS.Platform} platform - platform path grammar and casing rules.
 * @returns {{globalText: string, folders: Array<{path: string, text: string, includeSubfolders: boolean}>}} effective blocks.
 */
export function selectEffectivePrompts(state, cwd, platform = process.platform) {
  const globalText = typeof state?.global?.text === 'string' ? state.global.text.trim() : ''
  const folders = []
  const records = Array.isArray(state?.folders) ? state.folders : []
  for (const record of records) {
    if (record === null || typeof record !== 'object') continue
    const text = typeof record.text === 'string' ? record.text.trim() : ''
    if (text === '') continue
    const includeSubfolders = record.includeSubfolders !== false
    if (!folderMatches(cwd, record.path, includeSubfolders, platform)) continue
    folders.push({
      path: String(record.path),
      text,
      includeSubfolders,
    })
  }
  folders.sort((a, b) => {
    const depth = folderDepth(a.path, platform) - folderDepth(b.path, platform)
    if (depth !== 0) return depth
    return a.path.localeCompare(b.path, 'en', { numeric: true, sensitivity: 'base' })
  })
  return { globalText, folders }
}

/**
 * Put an Arabic number in front of every non-empty paragraph in one prompt
 * group. Numbering restarts at 1 for the global prompt and for each folder
 * prompt, matching the numbered blocks shown in the editor.
 * @param {unknown} text - one stored prompt group (paragraphs separated by blank lines).
 * @returns {string} numbered paragraphs joined by blank lines; empty when no paragraph has text.
 */
export function numberPromptParagraphs(text) {
  if (typeof text !== 'string') return ''
  const paragraphs = text.trim().split(/\n{2,}/).map((paragraph) => paragraph.trim()).filter(Boolean)
  return paragraphs.map((paragraph, index) => `${index + 1}. ${paragraph}`).join('\n\n')
}

/**
 * Render the exact system-prompt section text for one session directory.
 * @param {{global?: {text?: unknown}, folders?: readonly object[]}} state - persisted state.
 * @param {unknown} cwd - the session's current working directory.
 * @param {NodeJS.Platform} platform - platform path grammar and casing rules.
 * @returns {string} section text, or an empty string when nothing applies.
 */
export function composeInjection(state, cwd, platform = process.platform) {
  const effective = selectEffectivePrompts(state, cwd, platform)
  if (effective.globalText === '' && effective.folders.length === 0) return ''
  const blocks = [
    'The user configured the following standing instructions for this conversation through Prompt Injector. Apply them when they do not conflict with higher-priority instructions.',
  ]
  if (effective.globalText !== '') {
    blocks.push(`## Global prompt\n\n${numberPromptParagraphs(effective.globalText)}`)
  }
  for (const folder of effective.folders) {
    blocks.push(`## Folder prompt — ${folder.path}\n\n${numberPromptParagraphs(folder.text)}`)
  }
  return blocks.join('\n\n')
}

/**
 * Validate one portable export document before it can touch stored prompts.
 * Folder paths only need to be normalized absolute paths: a backup can be
 * imported on another device where a folder is not present yet, and such a
 * rule simply never matches until that directory exists.
 * @param {unknown} value - parsed JSON from an export file.
 * @param {NodeJS.Platform} platform - platform path grammar and casing rules.
 * @returns {{globalText: string, folders: Array<{path: string, text: string, includeSubfolders: boolean}>}} validated import plan.
 */
export function parseExportDocument(value, platform = process.platform) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new PromptError('invalid-import', 'Import file must contain a JSON object')
  }
  if (value.format !== EXPORT_FORMAT) {
    throw new PromptError('invalid-import', 'Import file is not a Prompt Injector export')
  }
  if (value.version !== EXPORT_VERSION) {
    throw new PromptError('unsupported-import-version', `Import file version ${String(value.version)} is not supported`)
  }
  if (value.global === null || typeof value.global !== 'object' || Array.isArray(value.global)
    || typeof value.global.text !== 'string') {
    throw new PromptError('invalid-import', 'Import file is missing the global prompt')
  }
  let globalText
  try {
    globalText = normalizeText(value.global.text)
  } catch (error) {
    if (error instanceof PromptError && error.code === 'text-too-long') throw error
    throw new PromptError('invalid-import', 'Import file contains invalid prompt text')
  }
  if (!Array.isArray(value.folders)) {
    throw new PromptError('invalid-import', 'Import file is missing the folder prompt list')
  }
  if (value.folders.length > MAX_FOLDERS) {
    throw new PromptError('too-many-folders', `At most ${MAX_FOLDERS} folder prompts can be configured`)
  }
  const folders = []
  const seen = new Set()
  for (const item of value.folders) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)
      || typeof item.path !== 'string' || typeof item.text !== 'string'
      || (item.includeSubfolders !== undefined && typeof item.includeSubfolders !== 'boolean')) {
      throw new PromptError('invalid-import', 'Import file contains an invalid folder prompt')
    }
    let path
    try {
      path = normalizeFolderPath(item.path, platform)
    } catch {
      throw new PromptError('invalid-import', 'Import file contains an invalid folder path')
    }
    let text
    try {
      text = normalizeText(item.text)
    } catch (error) {
      if (error instanceof PromptError && error.code === 'text-too-long') throw error
      throw new PromptError('invalid-import', 'Import file contains invalid prompt text')
    }
    const key = folderKeyOf(path, platform)
    if (seen.has(key)) {
      throw new PromptError('duplicate-folder', `Import file contains duplicate folder path: ${path}`)
    }
    seen.add(key)
    folders.push({ path, text, includeSubfolders: item.includeSubfolders !== false })
  }
  return { globalText, folders }
}

/**
 * Validate a stored global record. Used as the domain's schema parser.
 * @param {unknown} value - decoded record.
 * @returns {{text: string, updatedAt: number}} validated record.
 */
export function validateGlobalRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('prompt_injector global record must be an object')
  }
  if (typeof value.text !== 'string') throw new TypeError('prompt_injector global text must be a string')
  if (textLength(value.text) > MAX_TEXT_LENGTH) throw new TypeError('prompt_injector global text is too long')
  if (typeof value.updatedAt !== 'number' || !Number.isFinite(value.updatedAt)) {
    throw new TypeError('prompt_injector global updatedAt must be a finite number')
  }
  return { text: value.text, updatedAt: value.updatedAt }
}

/**
 * Validate a stored folder record. Used as the domain table's schema parser.
 * @param {unknown} value - decoded record.
 * @returns {{path: string, text: string, includeSubfolders: boolean, updatedAt: number}} validated record.
 */
export function validateFolderRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('prompt_injector folder record must be an object')
  }
  if (typeof value.path !== 'string' || value.path.trim() === '') {
    throw new TypeError('prompt_injector folder path must be a non-empty string')
  }
  if (typeof value.text !== 'string') throw new TypeError('prompt_injector folder text must be a string')
  if (textLength(value.text) > MAX_TEXT_LENGTH) throw new TypeError('prompt_injector folder text is too long')
  if (typeof value.includeSubfolders !== 'boolean') {
    throw new TypeError('prompt_injector folder includeSubfolders must be a boolean')
  }
  if (typeof value.updatedAt !== 'number' || !Number.isFinite(value.updatedAt)) {
    throw new TypeError('prompt_injector folder updatedAt must be a finite number')
  }
  return {
    path: value.path,
    text: value.text,
    includeSubfolders: value.includeSubfolders,
    updatedAt: value.updatedAt,
  }
}
