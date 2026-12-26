import { getSettings } from './store'
import { resolveSafeBaseUrl } from './urlSecurity'
import type {
  AudioLanguage,
  TranscribeSegmentRequest,
  TranscribeSegmentResponse
} from '@shared/types'

const LANGUAGE_DISPLAY: Record<AudioLanguage, string> = {
  ja: 'Japanese',
  zh: 'Simplified Chinese',
  en: 'English'
}

// Known Whisper / Gemini silence-hallucination artifacts (never filters real polite phrases like ありがとうございます)
const HALLUCINATION_PATTERNS: RegExp[] = [
  /^(ご視聴|ご覧)(いただき)?ありがとうございました[。！!]*$/i,
  /^チャンネル登録(よろしく)?お願いします[。！!]*$/i,
  /^(字幕|字幕制作|翻訳|提供|MBCニュース|NHKニュース|おやすみなさい)[。！!・:\s]*$/i,
  /^(谢谢观看|感谢收看|请订阅|字幕由|优优独播剧场)[。！!]*$/i,
  /^(thank you for watching|thanks for watching|please subscribe|subtitles by|amara\.org)[.!\s]*$/i,
  /^[\s.,!?。、？！…・\-—~()（）「」『』"'\[\]]+$/
]

function isHallucinationOrNoise(text: string): boolean {
  const normalized = text.trim()
  if (!normalized) return true
  if (HALLUCINATION_PATTERNS.some((re) => re.test(normalized))) return true
  return false
}

// Fast-path session caches so we never pay model fallback overhead more than once
let cachedGeminiAsrProfile: {
  cacheKey: string
  model: string
  supportsZeroThinking: boolean
} | null = null

let cachedOpenAiSttProfile: {
  cacheKey: string
  model: string
} | null = null

export function clearAsrSessionCache(provider?: 'gemini' | 'openai'): void {
  if (!provider || provider === 'gemini') {
    cachedGeminiAsrProfile = null
  }
  if (!provider || provider === 'openai') {
    cachedOpenAiSttProfile = null
  }
}

async function parseError(res: Response): Promise<string> {
  try {
    const raw = await res.text()
    try {
      const parsed = JSON.parse(raw) as { error?: { message?: string } | string; message?: string }
      if (typeof parsed.error === 'string') return `HTTP ${res.status}: ${parsed.error}`
      if (parsed.error?.message) return `HTTP ${res.status}: ${parsed.error.message}`
      if (parsed.message) return `HTTP ${res.status}: ${parsed.message}`
    } catch {
      // plain text fallback
    }
    return `HTTP ${res.status}: ${raw.slice(0, 140)}`
  } catch {
    return `HTTP ${res.status}`
  }
}

function parsePlainTextTranscript(
  raw: string,
  expectZhLine: boolean
): { text: string; textZh?: string } {
  const cleaned = raw.replace(/^```(?:\w+)?\s*/i, '').replace(/\s*```$/i, '').trim()
  if (!cleaned || /^NONE$/i.test(cleaned) || cleaned === '""' || cleaned === '[]') {
    return { text: '' }
  }

  if (!expectZhLine) {
    const text = cleaned.replace(/^TEXT[:：]\s*/i, '').trim()
    return isHallucinationOrNoise(text) ? { text: '' } : { text }
  }

  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  let text = ''
  let textZh = ''
  for (const line of lines) {
    if (/^ZH[:：]/i.test(line)) {
      textZh = line.replace(/^ZH[:：]\s*/i, '').trim()
    } else if (!text) {
      text = line.replace(/^TEXT[:：]\s*/i, '').trim()
    } else if (!textZh) {
      textZh = line
    }
  }

  if (/^NONE$/i.test(text) || isHallucinationOrNoise(text)) return { text: '' }
  return {
    text,
    textZh: textZh && !/^NONE$/i.test(textZh) ? textZh : undefined
  }
}

async function transcribeWithGemini(
  wavBuffer: Buffer,
  language: AudioLanguage,
  apiKey: string,
  configuredModel: string,
  manualAsrModel: string,
  baseUrl: string,
  glossary: string,
  previousContext: string,
  wantChineseSummary: boolean
): Promise<TranscribeSegmentResponse> {
  const startedAt = Date.now()
  const rawBase = resolveSafeBaseUrl(baseUrl, 'https://generativelanguage.googleapis.com')
  const apiBase = /\/v1(beta)?$/.test(rawBase) ? rawBase : `${rawBase}/v1beta`
  const explicitModel = manualAsrModel.trim()
  const cacheKey = `${apiBase}|${apiKey.trim().slice(-8)}|${explicitModel || configuredModel.trim()}`
  const wavBase64 = wavBuffer.toString('base64')

  const expectZh = wantChineseSummary && language !== 'zh'
  const glossaryPart = glossary.trim() ? ` Terms: ${glossary.trim().slice(0, 300)}.` : ''
  const contextPart = previousContext.trim()
    ? ` Prior context (for homophone accuracy only, do not repeat): "${previousContext.trim().slice(-200)}".`
    : ''
  const prompt = expectZh
    ? `Transcribe ONLY the new audio verbatim in ${LANGUAGE_DISPLAY[language]}.${glossaryPart}${contextPart} If silence/noise only, reply NONE. Format strictly in 2 lines:\nLine1: transcript\nZH: concise Chinese meaning`
    : `Transcribe ONLY the new audio verbatim in ${LANGUAGE_DISPLAY[language]}.${glossaryPart}${contextPart} If silence/noise only, reply NONE. Output transcript only.`

  const callCandidate = async (
    targetModel: string,
    zeroThinking: boolean
  ): Promise<Response> => {
    const url = `${apiBase}/models/${encodeURIComponent(targetModel)}:generateContent`
    const generationConfig: Record<string, unknown> = {
      temperature: 0,
      maxOutputTokens: expectZh ? 220 : 140
    }
    if (zeroThinking) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 }
    }
    return fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey.trim()
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              { inlineData: { mimeType: 'audio/wav', data: wavBase64 } }
            ]
          }
        ],
        generationConfig
      }),
      signal: AbortSignal.timeout(15000)
    })
  }

  const candidateModels: string[] = []
  if (explicitModel) {
    candidateModels.push(explicitModel)
  } else if (cachedGeminiAsrProfile?.cacheKey === cacheKey) {
    candidateModels.push(cachedGeminiAsrProfile.model)
  } else {
    for (const m of [
      'gemini-3.5-flash-lite',
      'gemini-4-hydrogen',
      'gemini-helium',
      configuredModel.trim()
    ]) {
      if (m && !candidateModels.includes(m)) candidateModels.push(m)
    }
  }

  let res: Response | null = null
  let usedModel = candidateModels[0]
  let usedZeroThinking =
    cachedGeminiAsrProfile?.cacheKey === cacheKey
      ? cachedGeminiAsrProfile.supportsZeroThinking
      : true

  for (const model of candidateModels) {
    usedModel = model
    usedZeroThinking =
      cachedGeminiAsrProfile?.cacheKey === cacheKey
        ? cachedGeminiAsrProfile.supportsZeroThinking
        : true

    res = await callCandidate(model, usedZeroThinking)
    if (!res.ok && res.status === 400 && usedZeroThinking) {
      usedZeroThinking = false
      res = await callCandidate(model, false)
    }

    if (res.ok) {
      cachedGeminiAsrProfile = {
        cacheKey,
        model,
        supportsZeroThinking: usedZeroThinking
      }
      break
    }

    if (explicitModel) break
    if (res.status !== 404 && res.status !== 403 && res.status !== 400) {
      break
    }
  }

  const latencyMs = Date.now() - startedAt
  if (!res || !res.ok) {
    return {
      ok: false,
      engine: `Gemini (${usedModel})`,
      latencyMs,
      error: res ? await parseError(res) : 'Gemini 语音转写请求失败'
    }
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>
  }
  const rawText = (data.candidates?.[0]?.content?.parts ?? [])
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text ?? '')
    .join('')
    .trim()

  const parsed = parsePlainTextTranscript(rawText, expectZh)
  return {
    ok: true,
    text: parsed.text,
    textZh: parsed.textZh,
    engine: `Gemini (${usedModel})`,
    latencyMs
  }
}

async function transcribeWithOpenAI(
  wavBuffer: Buffer,
  language: AudioLanguage,
  apiKey: string,
  baseUrl: string,
  manualAsrModel: string,
  glossary: string,
  previousContext: string,
  wantChineseSummary: boolean
): Promise<TranscribeSegmentResponse> {
  const startedAt = Date.now()
  const base = resolveSafeBaseUrl(baseUrl, 'https://api.openai.com/v1')
  const url = `${base}/audio/transcriptions`
  const explicitModel = manualAsrModel.trim()
  const cacheKey = `${base}|${apiKey.trim().slice(-8)}|${explicitModel || 'auto'}`

  const promptHint = [previousContext.trim().slice(-180), glossary.trim().slice(0, 220)]
    .filter(Boolean)
    .join(' | ')

  const sendWithModel = async (sttModel: string): Promise<Response> => {
    const form = new FormData()
    const blobBytes = new Uint8Array(wavBuffer.byteLength)
    blobBytes.set(wavBuffer)
    form.append('file', new Blob([blobBytes], { type: 'audio/wav' }), 'segment.wav')
    form.append('model', sttModel)
    form.append('language', language)
    form.append('temperature', '0')
    if (promptHint) {
      form.append('prompt', promptHint)
    }

    return fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey.trim()}`
      },
      body: form,
      signal: AbortSignal.timeout(15000)
    })
  }

  let usedModel =
    explicitModel ||
    (cachedOpenAiSttProfile?.cacheKey === cacheKey
      ? cachedOpenAiSttProfile.model
      : 'gpt-4o-mini-transcribe')

  let res = await sendWithModel(usedModel)
  if (!explicitModel && !res.ok && usedModel !== 'whisper-1' && (res.status === 400 || res.status === 404)) {
    usedModel = 'whisper-1'
    res = await sendWithModel(usedModel)
  }

  const latencyMs = Date.now() - startedAt
  if (!res.ok) {
    return {
      ok: false,
      engine: `OpenAI (${usedModel})`,
      latencyMs,
      error: await parseError(res)
    }
  }

  cachedOpenAiSttProfile = { cacheKey, model: usedModel }
  const data = (await res.json()) as { text?: string }
  const rawText = (data.text ?? '').trim()
  const text = isHallucinationOrNoise(rawText) ? '' : rawText

  // Return immediately so original subtitle appears at 0 extra wait; Chinese summary fills in asynchronously
  return {
    ok: true,
    text,
    needsAsyncZh: Boolean(text && wantChineseSummary && language !== 'zh'),
    engine: `OpenAI (${usedModel})`,
    latencyMs
  }
}

export async function translateSubtitleToChinese(text: string): Promise<string | undefined> {
  const cleaned = text.trim()
  if (!cleaned) return undefined
  const settings = getSettings()
  const openaiKey = (settings.openai.apiKey || '').trim()
  if (!openaiKey) return undefined

  try {
    const base = resolveSafeBaseUrl(settings.openai.baseUrl, 'https://api.openai.com/v1')
    const model = settings.openai.model.trim() || 'gpt-6-luna'

    const sendTranslation = async (reasoningEffort?: 'minimal' | 'low'): Promise<Response> => {
      const payload: Record<string, unknown> = {
        model,
        messages: [
          {
            role: 'system',
            content:
              'Translate the utterance into one concise, natural Simplified Chinese sentence. Output the Chinese translation only.'
          },
          { role: 'user', content: cleaned }
        ],
        // Keep generous ceiling because reasoning models count thinking tokens inside max_completion_tokens
        max_completion_tokens: 280
      }
      if (reasoningEffort) {
        payload.reasoning_effort = reasoningEffort
      }
      return fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openaiKey}`
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000)
      })
    }

    let res = await sendTranslation('minimal')
    if (!res.ok && res.status === 400) {
      res = await sendTranslation('low')
    }
    if (!res.ok && res.status === 400) {
      res = await sendTranslation(undefined)
    }
    if (!res.ok) return undefined
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> }
    return (data.choices?.[0]?.message?.content ?? '').trim() || undefined
  } catch {
    return undefined
  }
}

export async function transcribeAudioSegment(
  req: TranscribeSegmentRequest
): Promise<TranscribeSegmentResponse> {
  const settings = getSettings()
  const geminiKey = (settings.gemini.apiKey || '').trim()
  const openaiKey = (settings.openai.apiKey || '').trim()
  const glossary = settings.context.glossary || ''
  const previousContext = req.previousContext || ''
  const wantZh = settings.appearance.showChineseTranslation
  const wavBuffer = Buffer.from(req.wavBytes)

  try {
    // Strictly follow the active AI engine provider (Gemini -> Gemini Key, GPT -> OpenAI Key)
    if (settings.activeProvider === 'gemini') {
      if (!geminiKey) {
        return {
          ok: false,
          error: '当前 AI 引擎为 Google Gemini，请先在「设置中心 → AI 引擎」中填写并保存 Gemini API Key。'
        }
      }
      return await transcribeWithGemini(
        wavBuffer,
        req.language,
        geminiKey,
        settings.gemini.model,
        settings.audio.geminiAsrModel || '',
        settings.gemini.baseUrl,
        glossary,
        previousContext,
        wantZh
      )
    }

    if (!openaiKey) {
      return {
        ok: false,
        error: '当前 AI 引擎为 OpenAI (GPT)，请先在「设置中心 → AI 引擎」中填写并保存 OpenAI API Key。'
      }
    }
    return await transcribeWithOpenAI(
      wavBuffer,
      req.language,
      openaiKey,
      settings.openai.baseUrl,
      settings.audio.openaiAsrModel || 'gpt-4o-mini-transcribe',
      glossary,
      previousContext,
      wantZh
    )
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : '语音转写请求失败'
    }
  }
}
