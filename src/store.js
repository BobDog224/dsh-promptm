/**
 * Prompt persistence over the profile's storage domain and the read-side
 * helpers the system-prompt section uses. This module owns no Cordis APIs.
 */
import { realpathSync, statSync } from 'node:fs'
import {
  DOMAIN_NAME,
  MAX_FOLDERS,
  MAX_TEXT_LENGTH,
  PromptError,
  composeInjection,
  folderKeyOf,
  normalizeFolderPath,
  normalizeText,
  parseExportDocument,
  validateFolderRecord,
  validateGlobalRecord,
} from './core.js'

/**
 * Storage-domain declaration. The schemas are deliberately plain parser
 * objects: the storage-domain facility only requires `parse` (and
 * `safeParse` for a global), so this bundle needs no extra npm dependency.
 */
export const promptDomainSpec = {
  name: DOMAIN_NAME,
  version: 1,
  global: {
    initial: { text: '', updatedAt: 0 },
    schema: {
      parse(value) {
        return validateGlobalRecord(value)
      },
      safeParse(value) {
        try {
          return { success: true, data: validateGlobalRecord(value) }
        } catch (error) {
          return { success: false, error }
        }
      },
    },
  },
  tables: {
    folders: {
      valueSchema: {
        parse(value) {
          return validateFolderRecord(value)
        },
      },
    },
  },
}

/**
 * Canonicalize an existing directory for use as a folder rule. Other existing
 * folders are rejected so a fresh rule cannot be created for a path that no
 * session could currently occupy.
 * @param {unknown} value - human-entered absolute directory path.
 * @param {NodeJS.Platform} platform - platform path grammar.
 * @returns {string} real absolute path without a trailing separator.
 */
export function resolveExistingFolder(value, platform = process.platform) {
  const normalized = normalizeFolderPath(value, platform)
  let real
  try {
    real = realpathSync(normalized)
  } catch {
    throw new PromptError('invalid-folder', 'Folder does not exist or cannot be read')
  }
  let stats
  try {
    stats = statSync(real)
  } catch {
    throw new PromptError('invalid-folder', 'Folder does not exist or cannot be read')
  }
  if (!stats.isDirectory()) {
    throw new PromptError('invalid-folder', 'Folder path is not a directory')
  }
  return normalizeFolderPath(real, platform)
}

/** @param {{path: string}} a @param {{path: string}} b @returns {number} stable display order */
function compareFolders(a, b) {
  const left = a.path.toLowerCase()
  const right = b.path.toLowerCase()
  if (left < right) return -1
  if (left > right) return 1
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0
}

/**
 * In-memory view and mutation surface for prompt rules. Durable state comes
 * from storage-domain; reads stay synchronous so prompt assembly never waits
 * on disk.
 */
export class PromptStore {
  /**
   * @param {any} domain - opened storage-domain handle.
   * @param {{platform?: NodeJS.Platform, resolveFolder?: (value: unknown) => string, now?: () => number}} [options]
   */
  constructor(domain, options = {}) {
    this.domain = domain
    this.platform = options.platform ?? process.platform
    this.resolveFolder = options.resolveFolder ?? ((value) => resolveExistingFolder(value, this.platform))
    this.now = options.now ?? (() => Date.now())
    this.global = domain.global
    this.folders = domain.table('folders')
  }

  /**
   * Immutable-by-convention snapshot for the settings API and prompt assembly.
   * @returns {{global: {text: string, updatedAt: number}, folders: Array<{key: string, path: string, text: string, includeSubfolders: boolean, updatedAt: number}>}}
   */
  snapshot() {
    const global = this.global.get()
    const folders = []
    for (const [key, record] of this.folders.entries()) {
      folders.push({ key, ...record })
    }
    folders.sort(compareFolders)
    return {
      global: { text: global.text, updatedAt: global.updatedAt },
      folders,
    }
  }

  /**
   * Save or clear the global prompt. An empty string intentionally clears it.
   * @param {unknown} rawText - user-authored prompt text.
   * @returns {Promise<{text: string, updatedAt: number}>} saved record.
   */
  async saveGlobal(rawText) {
    const text = normalizeText(rawText)
    const record = { text, updatedAt: this.now() }
    await this.global.set(record)
    return { ...record }
  }

  /**
   * Create or update the prompt bound to one existing folder.
   * @param {{path: unknown, text: unknown, includeSubfolders?: unknown}} input - folder rule fields.
   * @returns {Promise<{key: string, path: string, text: string, includeSubfolders: boolean, updatedAt: number}>} saved rule.
   */
  async saveFolder(input) {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
      throw new PromptError('invalid-request', 'Folder prompt fields must be an object')
    }
    const includeSubfolders = input.includeSubfolders === undefined ? true : input.includeSubfolders
    if (typeof includeSubfolders !== 'boolean') {
      throw new PromptError('invalid-request', 'includeSubfolders must be a boolean')
    }
    const path = this.resolveFolder(input.path)
    const key = folderKeyOf(path, this.platform)
    const existing = this.folders.get(key)
    if (existing === undefined && this.folders.size >= MAX_FOLDERS) {
      throw new PromptError('too-many-folders', `At most ${MAX_FOLDERS} folder prompts can be configured`)
    }
    const record = {
      path,
      text: normalizeText(input.text),
      includeSubfolders,
      updatedAt: this.now(),
    }
    await this.folders.put(key, record)
    return { key, ...record }
  }

  /**
   * Remove one folder rule by its stable lookup key. Missing rules are a no-op.
   * @param {unknown} key - stable folder key from a snapshot.
   * @returns {Promise<boolean>} whether a rule was removed.
   */
  async deleteFolder(key) {
    if (typeof key !== 'string' || key === '') {
      throw new PromptError('invalid-request', 'A folder key is required')
    }
    return await this.folders.delete(key)
  }

  /**
   * Import one validated export document. `replace` mirrors the file exactly
   * (including an empty global prompt and zero folders); `merge` keeps current
   * folders absent from the file and replaces the global prompt only when the
   * file's global prompt has non-whitespace text. All records are validated
   * before the first write, and a best-effort rollback restores the previous
   * snapshot if a backend write fails partway through.
   * @param {unknown} document - parsed JSON from an export file.
   * @param {'merge'|'replace'} [mode] - how to combine with current prompts.
   * @returns {Promise<{mode: 'merge'|'replace', folderCount: number}>} summary of applied rules.
   */
  async importState(document, mode = 'replace') {
    if (mode !== 'merge' && mode !== 'replace') {
      throw new PromptError('invalid-request', 'Import mode must be merge or replace')
    }
    const parsed = parseExportDocument(document, this.platform)
    const before = this.snapshot()
    const imported = parsed.folders.map((folder) => ({
      key: folderKeyOf(folder.path, this.platform),
      ...folder,
    }))
    if (mode === 'merge') {
      const total = new Set([...this.folders.keys(), ...imported.map((folder) => folder.key)]).size
      if (total > MAX_FOLDERS) {
        throw new PromptError('too-many-folders', `At most ${MAX_FOLDERS} folder prompts can be configured`)
      }
    }
    const now = this.now()
    try {
      if (mode === 'replace') {
        await this.global.set({ text: parsed.globalText, updatedAt: now })
        for (const key of [...this.folders.keys()]) await this.folders.delete(key)
      } else if (parsed.globalText.trim() !== '') {
        await this.global.set({ text: parsed.globalText, updatedAt: now })
      }
      for (const folder of imported) {
        await this.folders.put(folder.key, {
          path: folder.path,
          text: folder.text,
          includeSubfolders: folder.includeSubfolders,
          updatedAt: now,
        })
      }
      return { mode, folderCount: imported.length }
    } catch (error) {
      try {
        await this.global.set({ ...before.global })
        const wanted = new Map(before.folders.map((folder) => [folder.key, folder]))
        for (const key of [...this.folders.keys()]) {
          if (!wanted.has(key)) await this.folders.delete(key)
        }
        for (const folder of before.folders) {
          await this.folders.put(folder.key, {
            path: folder.path,
            text: folder.text,
            includeSubfolders: folder.includeSubfolders,
            updatedAt: folder.updatedAt,
          })
        }
      } catch {
        /* Preserve the original failure; rollback is best-effort. */
      }
      throw error
    }
  }

  /**
   * The exact prompt section for one session's working directory.
   * @param {unknown} cwd - current working directory.
   * @returns {string} section text, or empty when no rule applies.
   */
  injectionFor(cwd) {
    return composeInjection(this.snapshot(), cwd, this.platform)
  }
}

/** Limits exposed to the settings UI so client-side counters match Host validation. */
export const PROMPT_LIMITS = Object.freeze({
  maxTextLength: MAX_TEXT_LENGTH,
  maxFolders: MAX_FOLDERS,
})
