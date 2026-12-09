/**
 * 零依赖 OpenAI-Compatible API 驱动。
 * 直接使用 Node 20+ 原生 fetch 对接 Ollama、DeepSeek API、OpenRouter、vLLM、
 * SiliconFlow 或任何标准 /chat/completions 端点，无需安装额外 SDK。
 */

export function createOpenAiCompatDriver(id, spec = {}) {
  const baseUrl = String(spec.baseUrl || '').replace(/\/+$/, '')
  const defaultModel = spec.model || 'gpt-4o-mini'
  const apiKeyEnv = spec.apiKeyEnv || ''
  const inlineApiKey = spec.apiKey || ''
  const name = spec.name || `OpenAI-Compatible (${id})`
  const vendor = spec.vendor || 'OpenAI-Compatible API'

  return {
    id,
    name,
    vendor,
    kind: 'openai-compat',
    binary: null,
    strengths: Array.isArray(spec.strengths) ? spec.strengths : ['api-backed', 'general'],
    supportsNativeResume: false,
    installHint: `Configure baseUrl and model in ~/.relaymux/config.json under openaiCompat.${id}`,

    async detect(env = process.env) {
      const resolvedUrl = baseUrl || (id === 'openai-compat' ? String(env.RELAYMUX_OPENAI_BASE_URL || env.OPENAI_BASE_URL || '').replace(/\/+$/, '') : '')
      const resolvedKey = inlineApiKey || (apiKeyEnv ? env[apiKeyEnv] : '') || (id === 'openai-compat' ? (env.RELAYMUX_OPENAI_API_KEY || env.OPENAI_API_KEY || '') : '')
      const isLocal = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(resolvedUrl)
      const available = Boolean(resolvedUrl && (isLocal || resolvedKey))
      return {
        id,
        name,
        vendor,
        kind: 'openai-compat',
        available,
        executable: resolvedUrl || null,
        version: available ? `model:${defaultModel}` : null,
        strengths: this.strengths,
        installHint: this.installHint,
      }
    },

    async invoke({ prompt, model, timeoutMs = 120_000, signal = null, env = process.env, sessionHistory = [] }) {
      const startedAt = Date.now()
      const resolvedUrl = baseUrl || String(env.RELAYMUX_OPENAI_BASE_URL || env.OPENAI_BASE_URL || '').replace(/\/+$/, '')
      const resolvedKey = inlineApiKey || (apiKeyEnv ? env[apiKeyEnv] : '') || env.RELAYMUX_OPENAI_API_KEY || env.OPENAI_API_KEY || ''
      const chosenModel = model || env.RELAYMUX_OPENAI_MODEL || defaultModel

      if (!resolvedUrl) {
        const err = new Error(`OpenAI-compatible driver "${id}" has no baseUrl configured.`)
        err.code = 'DRIVER_NOT_CONFIGURED'
        throw err
      }

      const endpoint = resolvedUrl.endsWith('/chat/completions')
        ? resolvedUrl
        : `${resolvedUrl}/chat/completions`

      const messages = [
        {
          role: 'system',
          content: spec.systemPrompt || 'You are a concise, accurate software engineering peer agent invoked through RelayMux.',
        },
      ]
      for (const turn of sessionHistory.slice(-8)) {
        if (turn.prompt) messages.push({ role: 'user', content: turn.prompt })
        if (turn.response) messages.push({ role: 'assistant', content: turn.response })
      }
      messages.push({ role: 'user', content: prompt })

      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(new Error(`Timed out after ${timeoutMs}ms`)), timeoutMs)
      if (typeof timer.unref === 'function') timer.unref()

      const forwardAbort = () => controller.abort(signal.reason)
      if (signal) {
        if (signal.aborted) controller.abort(signal.reason)
        else signal.addEventListener('abort', forwardAbort, { once: true })
      }

      try {
        const headers = { 'Content-Type': 'application/json' }
        if (resolvedKey) headers.Authorization = `Bearer ${resolvedKey}`

        const response = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: chosenModel,
            messages,
            temperature: spec.temperature ?? 0.2,
          }),
          signal: controller.signal,
        })

        const bodyText = await response.text()
        if (!response.ok) {
          return {
            ok: false,
            agent: id,
            model: chosenModel,
            text: '',
            stderr: bodyText.slice(0, 1000),
            error: `HTTP ${response.status} from ${endpoint}: ${bodyText.slice(0, 400)}`,
            exitCode: response.status,
            timedOut: false,
            durationMs: Date.now() - startedAt,
            nativeSessionId: null,
          }
        }

        const data = JSON.parse(bodyText)
        const content = data?.choices?.[0]?.message?.content ?? ''
        return {
          ok: true,
          agent: id,
          model: data.model || chosenModel,
          text: String(content).trim(),
          stderr: '',
          error: null,
          exitCode: 0,
          timedOut: false,
          durationMs: Date.now() - startedAt,
          nativeSessionId: null,
          usage: data.usage || null,
        }
      } catch (error) {
        const isAbort = error && (error.name === 'AbortError' || String(error.message).includes('Timed out'))
        return {
          ok: false,
          agent: id,
          model: chosenModel,
          text: '',
          stderr: '',
          error: error instanceof Error ? error.message : String(error),
          exitCode: -1,
          timedOut: Boolean(isAbort),
          durationMs: Date.now() - startedAt,
          nativeSessionId: null,
        }
      } finally {
        clearTimeout(timer)
        if (signal) signal.removeEventListener('abort', forwardAbort)
      }
    },
  }
}
