import { DEFAULT_MEETING_SYSTEM_PROMPT, DEFAULT_SYSTEM_PROMPT } from '@shared/prompts'
import { getSettings } from './store'
import { resolveSafeBaseUrl } from './urlSecurity'
import type {
  AnswerStreamUpdate,
  AnswerStyle,
  AppSettings,
  AudioLanguage,
  GenerateAnswerRequest,
  GenerateAnswerResponse,
  ProviderConfig,
  ThinkingLevel
} from '@shared/types'

let activeAnswerAbort: { answerId: string; controller: AbortController } | null = null

export function cancelActiveAiAnswer(): void {
  if (activeAnswerAbort) {
    activeAnswerAbort.controller.abort()
    activeAnswerAbort = null
  }
}

function buildSystemInstruction(settings: AppSettings): string {
  const isMeeting = settings.workMode === 'meeting'
  const basePrompt = isMeeting
    ? (settings.meetingSystemPrompt || DEFAULT_MEETING_SYSTEM_PROMPT).trim()
    : (settings.systemPrompt || DEFAULT_SYSTEM_PROMPT).trim()
  const parts: string[] = [basePrompt]

  if (settings.context.targetCompany.trim()) {
    parts.push(
      isMeeting
        ? `\n【会議テーマ・相手先】\n${settings.context.targetCompany.trim()}`
        : `\n【対象企業・面接ラウンド】\n${settings.context.targetCompany.trim()}`
    )
  }
  if (settings.context.resume.trim()) {
    parts.push(
      isMeeting
        ? `\n【プロジェクト背景・担当領域】\n${settings.context.resume.trim()}`
        : `\n【職務経歴書】\n${settings.context.resume.trim()}`
    )
  }
  if (settings.context.jd.trim()) {
    parts.push(
      isMeeting
        ? `\n【会議アジェンダ・要件メモ】\n${settings.context.jd.trim()}`
        : `\n【求人票（JD）】\n${settings.context.jd.trim()}`
    )
  }
  if (settings.context.glossary.trim()) {
    parts.push(`\n【専門用語・固有名詞】\n${settings.context.glossary.trim()}`)
  }

  parts.push(
    `\n【事実厳守（ハルシネーション防止）】\n資料・会話ログにない具体的な数値（％、金額、人数、期間など）や未経験の実績は絶対に捏造しないこと。数値がない場合は自然な定性表現で簡潔にまとめること。`
  )

  const answerLang: AudioLanguage = settings.answerLanguage || 'ja'
  const answerStyle: AnswerStyle = settings.answerStyle === 'formal' ? 'formal' : 'casual'

  parts.push(buildStyleAndFormatInstruction(answerLang, answerStyle, isMeeting))

  return parts.join('\n')
}

function buildStyleAndFormatInstruction(
  answerLang: AudioLanguage,
  answerStyle: AnswerStyle,
  isMeeting: boolean
): string {
  const isFormal = answerStyle === 'formal'

  if (answerLang === 'zh') {
    const toneRule = isFormal
      ? `【说话风格：客户 / 上级会议口吻】
- 面向客户或领导的得体口头汇报，礼貌清晰但不念稿、不打官腔。
- 常用自然衔接：例如「明白，这边我同步一下…」「有个点我想提前跟您确认一下…」「这块我们核实完马上发您」。`
      : `【说话风格：自然口语（面试 / 技术交流）】
- 像真人在镜头前和面试官或技术同事自然聊天，轻松真诚、有呼吸感，不需要追求完美或面面俱到。
- 常用自然口语：例如「这块我之前主要做的是…」「其实当时遇到的坑是…」「嗯，这个一般我们会先看…」。`

    return `
【输出语言：简体中文口语】
${toneRule}
【去 AI 味要求】
- 绝对不要像写作文或背模板（禁止「综上所述」「通过多维度赋能」「显著提升了系统可用性」这类公文腔）。
- 顺着对方刚才那句话自然接话：简单寒暄/确认就只回 1 句；技术或经历提问用 2–4 句顺口短句讲最核心的 1–2 个点即可。
- 开头自然变化，不要每次都套同一句开场白。
【输出格式（严格按以下标签输出，不要附加前言或 Markdown 代码块，也不要外加引号）】
[INTENT]
（10–18字以内的极简中文短语概括对方意图，单行不换行）
[PHRASE]
（直接可开口说出的自然中文${isMeeting ? '回应' : '回答'}）`
  }

  if (answerLang === 'en') {
    const toneRule = isFormal
      ? `【Speaking Style: Client / Executive Meeting Tone】
- Polite, composed spoken Business English suitable for clients, managers, or stakeholders — respectful yet still conversational, never stiff like a formal email.
- Natural openers/connectors: "That makes sense — on our side...", "Just to align on one thing...", "I'll double-check that and follow up right after."`
      : `【Speaking Style: Natural Spoken English (Interview / Tech Discussion)】
- Sound like a real engineer chatting on a video call — relaxed, direct, human, and imperfect in a natural way. Never sound like reciting a memorized script.
- Natural openers/connectors: "Yeah, so what we mainly did was...", "Actually, the tricky part we ran into was...", "Honestly, I haven't used X directly, though with Y we did..."`

    return `
【Output Language: Natural Spoken English】
${toneRule}
【De-AI / Human Speech Rules】
- Avoid corporate buzzword soup (NO "In conclusion, I leveraged robust methodologies to optimize synergy and drive excellence").
- Match the weight of the question: 1 short natural line for small talk/confirmations, or 2–4 easy-to-say spoken sentences focusing on 1–2 concrete points for technical questions.
- Vary how you start; don't repeat the same opener every time.
【Output Format (output strictly in these 3 tags in order, no extra preamble, no markdown fences, no wrapping quotes)】
[INTENT]
（10–18字以内的极简中文短语概括对方意图，单行不换行）
[PHRASE]
(Natural spoken English ready to say aloud)
[ZH]
（将上面的英语口语翻译成自然准确的中文大意）`
  }

  // Default: Japanese
  const toneRule = isFormal
    ? `【話し方スタイル：クライアント・上司向け（会議・報告）】
- お客様や上司・マネジメント層に向けた、丁寧で落ち着いた「口頭のビジネス日本語」。
- 礼儀正しさと安心感を保ちつつ、メール文や議事録のような硬い書き言葉にはしない。
- 自然な言い回し例：「承知いたしました。現状ですと〜」「一点だけ確認させていただきたいのですが〜」「少し整理しますと、〜という状況です」「確認のうえ後ほどご共有いたします」。
- NG（AI・書き言葉っぽい）：「包括的な観点から最適化を推進いたしました」「万全の体制で課題解決に邁進してまいります」。`
    : `【話し方スタイル：自然な話し言葉（面接・技術交流）】
- オンライン面接やエンジニア同士の技術会話で、生身の人間がマイク越しに普通に話す自然な日本語（です・ます調）。
- 完璧で整いすぎた文章にしない。少し肩の力を抜いた、言いやすく聞きやすい口語にする。
- 自然な言い回し例：「そうですね、そこは〜という形でやってました」「メインで見てたのは〜あたりですね」「正直なところ〜が少し大変だったんですが」「まずは〜から切り分ける感じですね」。
- NG（AI・原稿朗読っぽい）：「結論から申し上げますと、可用性とセキュリティの観点から最適化を図り、安定稼働を実現いたしました」。`

  return `
【出力言語：自然な日本語の話し言葉】
${toneRule}
【AIっぽさを消すルール】
- 毎回「結論から申し上げますと」「ご質問ありがとうございます」のような同じ出だしを繰り返さない。相手の発言を受けて自然に会話を始める。
- 完璧に全部説明しようとせず、質問の芯に当たる1〜2点だけを短く言いやすい文で話す（挨拶や軽い相槌なら1文、技術や経験の話なら2〜4文の自然な短文）。
- 漢字の熟語を連続させず、ひらがなや柔らかい接続（「〜ていて」「〜なんですけど」「〜あたりを」）を自然に混ぜる。
【出力フォーマット（必ず以下の3タグのみを順番通りに出力。余計な前置き・マークダウン記号・外側の「」は付けないこと）】
[INTENT]
（10–18字以内的极简中文短语概括对方意图，单行不换行）
[PHRASE]
（そのまま声に出して自然に話せる日本語の返答）
[ZH]
（将上面的日语口语翻译成自然准确的中文大意）`
}

function buildUserPrompt(req: GenerateAnswerRequest, windowTurns: number, isMeeting: boolean): string {
  const all = req.recentTranscripts
  const safeTurns = Math.max(1, windowTurns)

  // Anchor the sliding window directly around the mouse-selected sentence so clicking earlier subtitles gets exact lead-in context
  const selectedIdx = all.findIndex((item) => item.id === req.selectedTranscript.id)
  const anchored =
    selectedIdx !== -1
      ? all.slice(Math.max(0, selectedIdx - safeTurns + 1), Math.min(all.length, selectedIdx + 2))
      : all.slice(-safeTurns)

  const speakerLabel = (speaker: 'interviewer' | 'user'): string => {
    if (isMeeting) return speaker === 'interviewer' ? '相手発言' : '自分'
    return speaker === 'interviewer' ? '面接官' : '応募者'
  }

  const contextLines = anchored
    .map((item) => {
      const mark = item.id === req.selectedTranscript.id ? ' [★回答対象]' : ''
      return `[${item.timestamp}] ${speakerLabel(item.speaker)}${mark}: ${item.text}`
    })
    .join('\n')

  return [
    '以下は該当箇所前後の会話の流れです：',
    contextLines || req.selectedTranscript.text,
    '',
    '【相手が今言ったこと（これに対して自然に返す）】',
    req.selectedTranscript.text,
    '',
    '上記の流れを受けて、人がそのまま口頭で返すような自然で言いやすい返答を指定のタグ形式で出力してください（完璧にまとめすぎず、会話として自然なトーンを優先すること）。'
  ].join('\n')
}

function parseTaggedStream(raw: string): {
  intent: string
  phrase: string
  phraseZh?: string
} {
  const text = raw.replace(/^```(?:\w+)?\s*/i, '').replace(/\s*```$/i, '')

  const intentIdx = text.indexOf('[INTENT]')
  const phraseIdx = text.indexOf('[PHRASE]')
  const zhIdx = text.indexOf('[ZH]')

  if (intentIdx !== -1 || phraseIdx !== -1) {
    let intent = ''
    let phrase = ''
    let phraseZh = ''

    if (intentIdx !== -1) {
      const start = intentIdx + '[INTENT]'.length
      const end = phraseIdx !== -1 ? phraseIdx : zhIdx !== -1 ? zhIdx : text.length
      intent = text
        .slice(start, end)
        .replace(/\r?\n?\[P(?:H(?:R(?:A(?:S(?:E)?)?)?)?)?$/i, '')
        .replace(/\r?\n+/g, ' ')
        .trim()
    }
    if (phraseIdx !== -1) {
      const start = phraseIdx + '[PHRASE]'.length
      const end = zhIdx !== -1 ? zhIdx : text.length
      phrase = text
        .slice(start, end)
        .replace(/\r?\n?\[Z(?:H)?$/i, '')
        .trim()
    }
    if (zhIdx !== -1) {
      phraseZh = text.slice(zhIdx + '[ZH]'.length).trim()
    }

    return {
      intent,
      phrase,
      phraseZh: phraseZh || undefined
    }
  }

  // Avoid flashing partial opening tag prefixes like "[", "[I", "[IN", "[INTENT" before first tag completes
  const trimmedStart = text.trim()
  if (!trimmedStart || /^\[[A-Z]*\]?$/i.test(trimmedStart)) {
    return {
      intent: '',
      phrase: ''
    }
  }

  try {
    const jsonMatch = text.match(/\{[\s\S]*\}/)
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]) as {
        intent?: string
        phrase?: string
        phraseZh?: string
      }
      if (parsed.intent || parsed.phrase) {
        return {
          intent: (parsed.intent ?? '').trim(),
          phrase: (parsed.phrase ?? '').trim(),
          phraseZh: (parsed.phraseZh ?? '').trim() || undefined
        }
      }
    }
  } catch {
    // Still streaming or plain text
  }

  return {
    intent: '生成中…',
    phrase: text.trim()
  }
}

async function parseHttpError(res: Response): Promise<string> {
  try {
    const raw = await res.text()
    try {
      const json = JSON.parse(raw) as { error?: { message?: string } | string; message?: string }
      if (typeof json.error === 'string') return `HTTP ${res.status}: ${json.error}`
      if (json.error?.message) return `HTTP ${res.status}: ${json.error.message}`
      if (json.message) return `HTTP ${res.status}: ${json.message}`
    } catch {
      // plain
    }
    return `HTTP ${res.status}: ${raw.slice(0, 160)}`
  } catch {
    return `HTTP ${res.status}`
  }
}

function mapGeminiThinkingBudget(level: ThinkingLevel): number {
  switch (level) {
    case 'off':
      return 0
    case 'low':
      return 1024
    case 'medium':
      return 4096
    case 'high':
      return 8192
    case 'xhigh':
      return 16384
  }
}

async function consumeSseStream(
  res: Response,
  signal: AbortSignal,
  extractDelta: (jsonPayload: unknown) => string,
  onDelta: (accumulated: string) => void
): Promise<string> {
  if (!res.body) {
    throw new Error('模型未返回流式数据')
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''
  let accumulated = ''

  try {
    while (true) {
      if (signal.aborted) {
        await reader.cancel()
        const abortErr = new Error('aborted')
        abortErr.name = 'AbortError'
        throw abortErr
      }
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ''

      for (const rawLine of lines) {
        const line = rawLine.trim()
        if (!line.startsWith('data:')) continue
        const payloadStr = line.slice(5).trim()
        if (!payloadStr || payloadStr === '[DONE]') continue
        try {
          const parsed = JSON.parse(payloadStr) as unknown
          const delta = extractDelta(parsed)
          if (delta) {
            accumulated += delta
            onDelta(accumulated)
          }
        } catch {
          // Ignore partial/keepalive frames
        }
      }
    }
  } finally {
    reader.releaseLock()
  }

  if (!accumulated.trim()) {
    throw new Error('模型未返回有效文本内容')
  }
  return accumulated
}

async function streamGemini(
  config: ProviderConfig,
  systemPrompt: string,
  userPrompt: string,
  signal: AbortSignal,
  onAccumulated: (text: string) => void
): Promise<string> {
  const rawBase = resolveSafeBaseUrl(config.baseUrl, 'https://generativelanguage.googleapis.com')
  const apiBase = /\/v1(beta)?$/.test(rawBase) ? rawBase : `${rawBase}/v1beta`
  const model = config.model.trim()
  const url = `${apiBase}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`

  const send = async (includeThinking: boolean): Promise<Response> => {
    const generationConfig: Record<string, unknown> = {
      temperature: 0.65
    }
    if (includeThinking && config.thinkingLevel) {
      generationConfig.thinkingConfig = {
        thinkingBudget: mapGeminiThinkingBudget(config.thinkingLevel)
      }
    }

    return fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': config.apiKey.trim()
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig
      }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(45000)])
    })
  }

  let res = await send(true)
  if (!res.ok && res.status === 400) {
    res = await send(false)
  }
  if (!res.ok) {
    throw new Error(await parseHttpError(res))
  }

  return consumeSseStream(
    res,
    signal,
    (payload) => {
      const data = payload as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>
      }
      const parts = data.candidates?.[0]?.content?.parts ?? []
      return parts
        .filter((p) => !p.thought && typeof p.text === 'string')
        .map((p) => p.text ?? '')
        .join('')
    },
    onAccumulated
  )
}

async function streamOpenAI(
  config: ProviderConfig,
  systemPrompt: string,
  userPrompt: string,
  signal: AbortSignal,
  onAccumulated: (text: string) => void
): Promise<string> {
  const base = resolveSafeBaseUrl(config.baseUrl, 'https://api.openai.com/v1')
  const url = `${base}/chat/completions`
  const model = config.model.trim()

  const send = async (includeOptionalParams: boolean): Promise<Response> => {
    const payload: Record<string, unknown> = {
      model,
      stream: true,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ]
    }

    if (includeOptionalParams) {
      payload.temperature = 0.65
      if (config.thinkingLevel && config.thinkingLevel !== 'off') {
        payload.reasoning_effort = config.thinkingLevel
      }
    }

    return fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey.trim()}`
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.any([signal, AbortSignal.timeout(45000)])
    })
  }

  let res = await send(true)
  if (!res.ok && res.status === 400) {
    res = await send(false)
  }
  if (!res.ok) {
    throw new Error(await parseHttpError(res))
  }

  return consumeSseStream(
    res,
    signal,
    (payload) => {
      const data = payload as {
        choices?: Array<{ delta?: { content?: string } }>
      }
      return data.choices?.[0]?.delta?.content ?? ''
    },
    onAccumulated
  )
}

export async function generateAiAnswer(
  req: GenerateAnswerRequest,
  onStreamUpdate?: (update: AnswerStreamUpdate) => void
): Promise<GenerateAnswerResponse> {
  const settings = getSettings()
  const provider = settings.activeProvider
  const config = settings[provider]

  if (!config.apiKey.trim()) {
    return {
      ok: false,
      error: '请先在「设置中心 → AI 引擎」中填写并保存 API Key。'
    }
  }
  if (!config.model.trim()) {
    return {
      ok: false,
      error: '请先在「设置中心 → AI 引擎」中选择模型版本。'
    }
  }

  // Cancel any previous in-flight AI stream so switching sentences never wastes tokens or bandwidth
  cancelActiveAiAnswer()
  const controller = new AbortController()
  activeAnswerAbort = { answerId: req.answerId, controller }

  const isMeeting = settings.workMode === 'meeting'
  const systemPrompt = buildSystemInstruction(settings)
  const userPrompt = buildUserPrompt(req, settings.contextWindowTurns, isMeeting)
  const modelUsed = `${provider.toUpperCase()} · ${config.model}`

  let lastEmitAt = 0
  const handleAccumulated = (accumulated: string): void => {
    if (!onStreamUpdate || controller.signal.aborted) return
    const now = Date.now()
    if (now - lastEmitAt < 45) return
    lastEmitAt = now
    const partial = parseTaggedStream(accumulated)
    onStreamUpdate({
      answerId: req.answerId,
      intent: partial.intent,
      phrase: partial.phrase,
      phraseZh: partial.phraseZh,
      modelUsed
    })
  }

  try {
    const rawText =
      provider === 'gemini'
        ? await streamGemini(config, systemPrompt, userPrompt, controller.signal, handleAccumulated)
        : await streamOpenAI(
            config,
            systemPrompt,
            userPrompt,
            controller.signal,
            handleAccumulated
          )

    const parsed = parseTaggedStream(rawText)
    return {
      ok: true,
      intent: parsed.intent || '提炼对方核心意图',
      phrase: parsed.phrase || rawText.trim(),
      phraseZh: parsed.phraseZh,
      modelUsed
    }
  } catch (err) {
    if (controller.signal.aborted) {
      return { ok: false, aborted: true }
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'AI 生成回答失败'
    }
  } finally {
    if (activeAnswerAbort?.answerId === req.answerId) {
      activeAnswerAbort = null
    }
  }
}
