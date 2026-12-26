import { resolveSafeBaseUrl } from './urlSecurity'
import type { FetchModelsResponse, LLMProvider, ProviderConfig } from '@shared/types'

export interface ConnectionCheckResult {
  ok: boolean
  latencyMs?: number
  error?: string
}

async function extractErrorMessage(res: Response): Promise<string> {
  const statusLabel = `HTTP ${res.status}`
  try {
    const text = await res.text()
    if (!text) return statusLabel
    try {
      const json = JSON.parse(text) as {
        error?: { message?: string; status?: string } | string
        message?: string
      }
      if (typeof json.error === 'string') return `${statusLabel}: ${json.error}`
      if (json.error?.message) return `${statusLabel}: ${json.error.message}`
      if (json.message) return `${statusLabel}: ${json.message}`
    } catch {
      // Fall back to plain snippet
    }
    return `${statusLabel}: ${text.slice(0, 160)}`
  } catch {
    return statusLabel
  }
}

async function testGemini(config: ProviderConfig): Promise<ConnectionCheckResult> {
  const apiKey = config.apiKey.trim()
  const model = config.model.trim()
  const rawBase = resolveSafeBaseUrl(config.baseUrl, 'https://generativelanguage.googleapis.com')
  const apiBase = /\/v1(beta)?$/.test(rawBase) ? rawBase : `${rawBase}/v1beta`
  const url = `${apiBase}/models/${encodeURIComponent(model)}:generateContent`

  const startedAt = Date.now()
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: 'ping' }] }],
      generationConfig: { maxOutputTokens: 32 }
    }),
    signal: AbortSignal.timeout(15000)
  })
  const latencyMs = Date.now() - startedAt

  if (res.ok) {
    return { ok: true, latencyMs }
  }
  return { ok: false, latencyMs, error: await extractErrorMessage(res) }
}

async function testOpenAICompatible(
  config: ProviderConfig,
  defaultBaseUrl: string,
  preferMaxCompletionTokens: boolean
): Promise<ConnectionCheckResult> {
  const apiKey = config.apiKey.trim()
  const model = config.model.trim()
  const base = resolveSafeBaseUrl(config.baseUrl, defaultBaseUrl)
  const url = `${base}/chat/completions`

  const sendRequest = async (useCompletionTokens: boolean): Promise<Response> => {
    const payload: Record<string, unknown> = {
      model,
      messages: [{ role: 'user', content: 'ping' }]
    }
    if (useCompletionTokens) {
      payload.max_completion_tokens = 64
    } else {
      payload.max_tokens = 32
    }

    return fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000)
    })
  }

  const startedAt = Date.now()
  let res = await sendRequest(preferMaxCompletionTokens)

  // Graceful fallback for third-party relays that only support max_tokens
  if (!res.ok && res.status === 400 && preferMaxCompletionTokens) {
    const firstErr = await extractErrorMessage(res)
    if (firstErr.toLowerCase().includes('max_completion_tokens')) {
      res = await sendRequest(false)
    } else {
      return { ok: false, latencyMs: Date.now() - startedAt, error: firstErr }
    }
  }

  const latencyMs = Date.now() - startedAt
  if (res.ok) {
    return { ok: true, latencyMs }
  }
  return { ok: false, latencyMs, error: await extractErrorMessage(res) }
}

export async function testProviderConnection(
  provider: LLMProvider,
  config: ProviderConfig
): Promise<ConnectionCheckResult> {
  if (!config.apiKey.trim()) {
    return { ok: false, error: '请先填写 API Key' }
  }
  if (!config.model.trim()) {
    return { ok: false, error: '请先选择或输入模型名称' }
  }

  try {
    if (provider === 'gemini') {
      return await testGemini(config)
    }
    return await testOpenAICompatible(config, 'https://api.openai.com/v1', true)
  } catch (err) {
    if (err instanceof Error) {
      if (err.name === 'TimeoutError' || err.name === 'AbortError') {
        return { ok: false, error: '连接超时（15s），请检查网络或代理接口地址' }
      }
      return { ok: false, error: err.message }
    }
    return { ok: false, error: '网络连接失败' }
  }
}

export async function fetchProviderModels(
  provider: LLMProvider,
  config: ProviderConfig
): Promise<FetchModelsResponse> {
  const apiKey = config.apiKey.trim()
  if (!apiKey) {
    return { ok: false, models: [], error: '请先填写 API Key 再拉取可用模型' }
  }

  try {
    if (provider === 'gemini') {
      const rawBase = resolveSafeBaseUrl(
        config.baseUrl,
        'https://generativelanguage.googleapis.com'
      )
      const apiBase = /\/v1(beta)?$/.test(rawBase) ? rawBase : `${rawBase}/v1beta`
      const url = `${apiBase}/models?pageSize=100`
      const res = await fetch(url, {
        headers: { 'x-goog-api-key': apiKey },
        signal: AbortSignal.timeout(15000)
      })
      if (!res.ok) {
        return { ok: false, models: [], error: await extractErrorMessage(res) }
      }
      const data = (await res.json()) as {
        models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>
      }
      const models = (data.models ?? [])
        .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
        .map((m) => (m.name ?? '').replace(/^models\//, ''))
        .filter(Boolean)
      return { ok: true, models }
    }

    const base = resolveSafeBaseUrl(config.baseUrl, 'https://api.openai.com/v1')
    const res = await fetch(`${base}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(15000)
    })
    if (!res.ok) {
      return { ok: false, models: [], error: await extractErrorMessage(res) }
    }
    const data = (await res.json()) as { data?: Array<{ id?: string }> }
    const models = (data.data ?? [])
      .map((m) => m.id ?? '')
      .filter(Boolean)
      .sort()
    return { ok: true, models }
  } catch (err) {
    return {
      ok: false,
      models: [],
      error: err instanceof Error ? err.message : '拉取模型列表失败'
    }
  }
}
