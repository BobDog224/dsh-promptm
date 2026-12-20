/**
 * Prompt Injector Host half: stores global and folder-scoped prompt rules and
 * adds the matching text to the system prompt of each conversation.
 */
import { API_PATH, SECTION_NAME, SECTION_ORDER } from './src/core.js'
import { createApiHandler } from './src/api.js'
import { PromptStore, promptDomainSpec } from './src/store.js'

/** Cordis plugin name. */
export const name = 'prompt-injector'

/** Services required for storage, prompt assembly, and the settings UI API. */
export const inject = ['systemPrompt', 'storageDomain', 'webServer']

/**
 * Open the prompt domain, register the owner-only settings API, and contribute
 * the dynamic system-prompt section. The section reads the current session's
 * directory on every assembly, so edits take effect at the next model step and
 * a working-directory move immediately changes which folder rules apply.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 */
export async function apply(ctx) {
  const logger = ctx.logger ?? console
  const domain = await ctx.storageDomain.open(promptDomainSpec)
  let closed = false

  // Registered first so opening storage always has an owner and teardown closes it.
  ctx.effect(() => async () => {
    closed = true
    await domain.close()
  }, 'prompt-injector: storage')

  try {
    const store = new PromptStore(domain)
    const handler = createApiHandler({ store, logger, isReady: () => !closed })

    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path: API_PATH,
      auth: 'required',
      handler,
    }), `prompt-injector: settings API ${API_PATH}`)

    ctx.effect(() => ctx.systemPrompt.section({
      name: SECTION_NAME,
      order: SECTION_ORDER,
      // User text may legitimately contain {{...}}; never resolve it as a
      // DSH prompt variable, which would either alter it or fail assembly.
      interpolate: false,
      // No static replacement notice: DSH's defaults distinguish "the following
      // replaces the earlier instructions" from "the earlier instructions no
      // longer apply" when the prompt is cleared.
      retirement: 'The user prompt injections from Prompt Injector no longer apply.',
      text(context) {
        if (closed || context?.session === undefined) return ''
        let cwd = ''
        try {
          const workingDirectory = typeof ctx.get === 'function' ? ctx.get('workingDirectory') : undefined
          cwd = workingDirectory !== undefined
            ? workingDirectory.get(context.session)
            : (context.session.header?.cwd ?? '')
        } catch (error) {
          try { logger.warn?.('prompt-injector: could not resolve the session directory', error) } catch {}
          cwd = context.session.header?.cwd ?? ''
        }
        try {
          return store.injectionFor(cwd)
        } catch (error) {
          try { logger.warn?.('prompt-injector: could not assemble prompt instructions', error) } catch {}
          return ''
        }
      },
    }), 'prompt-injector: system prompt section')
  } catch (error) {
    // Setup failed before all effects were installed; release the opened domain.
    closed = true
    await domain.close()
    throw error
  }
}
