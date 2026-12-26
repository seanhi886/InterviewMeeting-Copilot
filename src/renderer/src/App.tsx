import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Toolbar } from './components/Toolbar'
import { CopilotView, type AudioInputDeviceOption } from './components/CopilotView'
import { SettingsModal, type SettingsTab } from './components/SettingsModal'
import { StatusFooter } from './components/StatusFooter'
import { LiveAudioMonitor } from './audio/liveAudioMonitor'
import {
  DEFAULT_IT_GLOSSARY,
  DEFAULT_MEETING_SYSTEM_PROMPT,
  DEFAULT_SYSTEM_PROMPT
} from '@shared/prompts'
import type {
  AiAnswerItem,
  AnswerStyle,
  AppSettings,
  AudioLanguage,
  AudioSourceMode,
  CaptureSourceItem,
  LLMProvider,
  ProviderConfig,
  RuntimeInfo,
  TestConnectionResponse,
  TranscriptItem,
  WorkMode
} from '@shared/types'

const MAX_TRANSCRIPTS = 200
const MAX_AI_ANSWERS = 100
const MAX_IN_FLIGHT_ASR = 3
const SENTENCE_END_RE = /[。？！?!.]\s*$/

const FALLBACK_SETTINGS: AppSettings = {
  activeProvider: 'gemini',
  workMode: 'interview',
  answerLanguage: 'ja',
  answerStyle: 'casual',
  gemini: {
    apiKey: '',
    model: 'gemini-4-neon',
    baseUrl: '',
    thinkingLevel: 'low',
    connectionStatus: 'disconnected'
  },
  openai: {
    apiKey: '',
    model: 'gpt-6.2-sol',
    baseUrl: '',
    thinkingLevel: 'low',
    connectionStatus: 'disconnected'
  },
  triggerMode: 'manual',
  contextWindowTurns: 6,
  enablePromptCaching: true,
  systemPrompt: DEFAULT_SYSTEM_PROMPT,
  meetingSystemPrompt: DEFAULT_MEETING_SYSTEM_PROMPT,
  context: {
    targetCompany: '',
    resume: '',
    resumeFileName: '',
    jd: '',
    jdFileName: '',
    glossary: DEFAULT_IT_GLOSSARY
  },
  appearance: {
    opacity: 1,
    fontSize: 'md',
    fontSizePx: 17,
    layoutMode: 'vertical',
    contentProtection: true,
    alwaysOnTop: false,
    skipTaskbar: false,
    showChineseTranslation: true,
    showAiChineseTranslation: true
  },
  audio: {
    mode: 'system-loopback',
    language: 'ja',
    geminiAsrModel: '',
    openaiAsrModel: 'gpt-4o-mini-transcribe',
    captureSourceId: '',
    captureSourceName: '全部会议与系统声音',
    inputDeviceId: 'default',
    inputDeviceLabel: '系统默认输入设备',
    enableMic: false,
    micDeviceId: 'default',
    micDeviceLabel: '默认麦克风'
  }
}

const LANGUAGE_NAME: Record<AudioLanguage, string> = {
  ja: '日语',
  zh: '中文',
  en: '英语'
}

function formatNowTime(): string {
  const now = new Date()
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`
}

function getActiveAudioSourceLabel(settings: AppSettings): string {
  if (settings.audio.mode === 'system-loopback') return '会议与系统声音'
  if (settings.audio.mode === 'window-capture') {
    return settings.audio.captureSourceName || '指定会议窗口'
  }
  return settings.audio.inputDeviceLabel || '音频输入设备'
}

export default function App(): React.ReactElement {
  const [settings, setSettings] = useState<AppSettings>(FALLBACK_SETTINGS)
  const [runtimeInfo, setRuntimeInfo] = useState<RuntimeInfo | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('engine')
  const [isMaximized, setIsMaximized] = useState(false)
  const [isListening, setIsListening] = useState(false)
  const [audioLevel, setAudioLevel] = useState(0)
  const [pendingTranscribes, setPendingTranscribes] = useState(0)
  const [audioError, setAudioError] = useState<string | null>(null)
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const [toast, setToast] = useState<string | null>(null)

  // Audio source lists
  const [captureSources, setCaptureSources] = useState<CaptureSourceItem[]>([])
  const [inputDevices, setInputDevices] = useState<AudioInputDeviceOption[]>([])
  const [refreshingSources, setRefreshingSources] = useState(false)

  // Live audio monitor + race/session/concurrency guards
  const audioMonitorRef = useRef<LiveAudioMonitor | null>(null)
  const isStartingListenRef = useRef(false)
  const listenSessionIdRef = useRef(0)
  const inFlightAsrRef = useRef(0)

  // Debounced disk persistence timers for smooth slider dragging
  const opacitySaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const fontSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Transcript stream + selection + incoming highlight state
  const [transcripts, setTranscripts] = useState<TranscriptItem[]>([])
  const [selectedTranscriptId, setSelectedTranscriptId] = useState<string | null>(null)
  const [highlightedTranscriptId, setHighlightedTranscriptId] = useState<string | null>(null)
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // AI Answers (strictly bound to mouse-selected transcript sentences)
  const [aiAnswers, setAiAnswers] = useState<AiAnswerItem[]>([])
  const [focusedAnswerId, setFocusedAnswerId] = useState<string | null>(null)
  const focusAnswerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const transcriptsRef = useRef<TranscriptItem[]>(transcripts)
  const updateTranscripts = useCallback(
    (updater: (prev: TranscriptItem[]) => TranscriptItem[]): TranscriptItem[] => {
      const next = updater(transcriptsRef.current)
      transcriptsRef.current = next
      setTranscripts(next)
      return next
    },
    []
  )

  const showToast = useCallback((message: string) => {
    setToast(message)
  }, [])

  const focusAnswerCard = useCallback((answerId: string) => {
    setFocusedAnswerId(answerId)
    if (focusAnswerTimerRef.current) {
      clearTimeout(focusAnswerTimerRef.current)
    }
    focusAnswerTimerRef.current = setTimeout(() => {
      setFocusedAnswerId((curr) => (curr === answerId ? null : curr))
    }, 2400)
  }, [])

  const generateAnswerForTranscript = useCallback(
    async (target: TranscriptItem) => {
      const answerId = `ans-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
      const answerLang = settings.answerLanguage || 'ja'
      const answerStyle: AnswerStyle = settings.answerStyle === 'formal' ? 'formal' : 'casual'
      const placeholder: AiAnswerItem = {
        id: answerId,
        transcriptId: target.id,
        questionText: target.text,
        language: answerLang,
        style: answerStyle,
        intent: '',
        phrase: '',
        timestamp: formatNowTime(),
        isLoading: true
      }

      setAiAnswers((prev) => [...prev.slice(-(MAX_AI_ANSWERS - 1)), placeholder])
      focusAnswerCard(answerId)

      const res = await window.copilotAPI.generateAiAnswer({
        answerId,
        selectedTranscript: target,
        recentTranscripts: transcriptsRef.current.filter((t) => !t.isTranscribing)
      })

      if (res.aborted) {
        // User switched to another sentence or cleared while streaming; quietly drop obsolete card
        setAiAnswers((prev) => prev.filter((item) => item.id !== answerId))
        return
      }

      setAiAnswers((prev) =>
        prev.map((item) => {
          if (item.id !== answerId) return item
          if (!res.ok) {
            return {
              ...item,
              isLoading: false,
              error: res.error || 'AI 生成回答失败'
            }
          }
          return {
            ...item,
            isLoading: false,
            intent: res.intent || item.intent,
            phrase: res.phrase || item.phrase,
            phraseZh: res.phraseZh ?? item.phraseZh,
            modelUsed: res.modelUsed || item.modelUsed
          }
        })
      )
      focusAnswerCard(answerId)
    },
    [focusAnswerCard, settings.answerLanguage, settings.answerStyle]
  )

  const handleRegenerateAnswer = useCallback(
    (transcriptId: string) => {
      const target = transcriptsRef.current.find((t) => t.id === transcriptId && !t.isTranscribing)
      if (!target) {
        showToast('该句字幕已清空，无法重新生成')
        return
      }
      setSelectedTranscriptId(transcriptId)
      void generateAnswerForTranscript(target)
    },
    [generateAnswerForTranscript, showToast]
  )

  const handleSelectTranscript = useCallback(
    (transcriptId: string) => {
      setSelectedTranscriptId(transcriptId)
      const target = transcripts.find((t) => t.id === transcriptId)
      if (!target) return

      // If this selected sentence already has an answer matching active language & style, focus it; otherwise generate
      const targetAnswerLang = settings.answerLanguage || 'ja'
      const targetAnswerStyle: AnswerStyle = settings.answerStyle === 'formal' ? 'formal' : 'casual'
      const existing = [...aiAnswers]
        .reverse()
        .find(
          (a) =>
            a.transcriptId === transcriptId &&
            a.language === targetAnswerLang &&
            (a.style || 'casual') === targetAnswerStyle &&
            !a.error
        )
      if (existing) {
        focusAnswerCard(existing.id)
      } else {
        void generateAnswerForTranscript(target)
      }
    },
    [
      aiAnswers,
      focusAnswerCard,
      generateAnswerForTranscript,
      settings.answerLanguage,
      settings.answerStyle,
      transcripts
    ]
  )

  const triggerTranscriptHighlight = useCallback((id: string) => {
    setHighlightedTranscriptId(id)
    if (highlightTimerRef.current) {
      clearTimeout(highlightTimerRef.current)
    }
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedTranscriptId((curr) => (curr === id ? null : curr))
    }, 3600)
  }, [])

  const refreshAudioSources = useCallback(async () => {
    setRefreshingSources(true)
    try {
      const [sources, mediaDevices] = await Promise.all([
        window.copilotAPI.listAudioCaptureSources(),
        navigator.mediaDevices?.enumerateDevices
          ? navigator.mediaDevices.enumerateDevices()
          : Promise.resolve([])
      ])
      setCaptureSources(sources)

      const inputs: AudioInputDeviceOption[] = mediaDevices
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `音频输入设备 ${idx + 1}`
        }))
      setInputDevices(inputs)
    } catch (err) {
      console.warn('Failed to enumerate audio sources:', err)
    } finally {
      setRefreshingSources(false)
    }
  }, [])

  const stopListening = useCallback(() => {
    listenSessionIdRef.current += 1
    inFlightAsrRef.current = 0
    setPendingTranscribes(0)
    if (audioMonitorRef.current) {
      audioMonitorRef.current.stop()
      audioMonitorRef.current = null
    }
    setIsListening(false)
    setAudioLevel(0)
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 2600)
    return () => clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current)
      if (focusAnswerTimerRef.current) clearTimeout(focusAnswerTimerRef.current)
      if (opacitySaveTimerRef.current) clearTimeout(opacitySaveTimerRef.current)
      if (fontSaveTimerRef.current) clearTimeout(fontSaveTimerRef.current)
      audioMonitorRef.current?.stop()
    }
  }, [])

  useEffect(() => {
    if (!isListening) return
    const interval = setInterval(() => {
      setElapsedSeconds((s) => s + 1)
    }, 1000)
    return () => clearInterval(interval)
  }, [isListening])

  useEffect(() => {
    const loadInitial = async (): Promise<void> => {
      try {
        const [loadedSettings, info, maximized] = await Promise.all([
          window.copilotAPI.getSettings(),
          window.copilotAPI.getRuntimeInfo(),
          window.copilotAPI.isWindowMaximized()
        ])
        setSettings(loadedSettings)
        setRuntimeInfo(info)
        setIsMaximized(maximized)
      } catch (err) {
        console.error('Failed to load initial settings:', err)
      }
    }

    void loadInitial()
    void refreshAudioSources()

    const unsubscribeMaximized = window.copilotAPI.onWindowMaximizedChange((maximized) => {
      setIsMaximized(maximized)
    })

    const unsubscribeShortcut = window.copilotAPI.onShortcutEvent((action) => {
      if (action === 'toggle-settings') {
        setSettingsOpen(true)
      }
    })

    const unsubscribeSettings = window.copilotAPI.onSettingsUpdated((updated) => {
      setSettings(updated)
      showToast(
        updated.appearance.contentProtection
          ? '防录屏/防共享保护已开启'
          : '防录屏/防共享保护已关闭'
      )
    })

    const unsubscribeStream = window.copilotAPI.onAnswerStreamUpdate((update) => {
      setAiAnswers((prev) =>
        prev.map((item) =>
          item.id === update.answerId
            ? {
                ...item,
                intent: update.intent || item.intent,
                phrase: update.phrase || item.phrase,
                phraseZh: update.phraseZh ?? item.phraseZh,
                modelUsed: update.modelUsed || item.modelUsed
              }
            : item
        )
      )
    })

    return () => {
      unsubscribeMaximized()
      unsubscribeShortcut()
      unsubscribeSettings()
      unsubscribeStream()
    }
  }, [refreshAudioSources, showToast])

  const handleOpenSettings = (tab: SettingsTab = 'engine'): void => {
    setSettingsTab(tab)
    setSettingsOpen(true)
    if (tab === 'audio') {
      void refreshAudioSources()
    }
  }

  const handleSaveSettings = async (next: AppSettings): Promise<void> => {
    const saved = await window.copilotAPI.saveSettings(next)
    setSettings(saved)
    showToast('配置已保存到本地')
  }

  const handleSaveAndTestProvider = async (
    provider: LLMProvider,
    config: ProviderConfig
  ): Promise<TestConnectionResponse> => {
    const res = await window.copilotAPI.saveAndTestProvider(provider, config)
    setSettings(res.settings)
    if (res.ok) {
      showToast(`已连接（${config.model}${res.latencyMs ? ` · ${res.latencyMs}ms` : ''}）`)
    } else {
      showToast('未连接：请检查 API Key、模型名或网络代理')
    }
    return res
  }

  const handleClearProviderApiKey = async (
    provider: LLMProvider | 'all'
  ): Promise<AppSettings> => {
    if (isListening && (provider === 'all' || provider === settings.activeProvider)) {
      stopListening()
    }
    const updated = await window.copilotAPI.clearProviderApiKey(provider)
    setSettings(updated)
    const label =
      provider === 'all'
        ? '全部引擎'
        : provider === 'gemini'
          ? 'Google Gemini'
          : 'OpenAI (GPT)'
    showToast(`已彻底删除 ${label} 的本地 API Key`)
    return updated
  }

  const handleToggleContentProtection = async (): Promise<void> => {
    const nextVal = !settings.appearance.contentProtection
    const saved = await window.copilotAPI.updateAppearance({ contentProtection: nextVal })
    setSettings(saved)
    showToast(nextVal ? '已开启防录屏/防共享保护' : '已关闭防录屏/防共享保护')
  }

  const handleToggleLayoutMode = async (): Promise<void> => {
    const nextLayout =
      settings.appearance.layoutMode === 'horizontal' ? 'vertical' : 'horizontal'
    const saved = await window.copilotAPI.updateAppearance({ layoutMode: nextLayout })
    setSettings(saved)
    showToast(nextLayout === 'horizontal' ? '已切换为左右并排显示' : '已切换为上下分栏显示')
  }

  const handleToggleAlwaysOnTop = async (): Promise<void> => {
    const nextVal = !settings.appearance.alwaysOnTop
    const saved = await window.copilotAPI.updateAppearance({ alwaysOnTop: nextVal })
    setSettings(saved)
    showToast(nextVal ? '窗口已置顶在最前' : '已取消窗口置顶')
  }

  const handleOpacityChange = (opacity: number): void => {
    setSettings((prev) => ({
      ...prev,
      appearance: { ...prev.appearance, opacity }
    }))
    if (opacitySaveTimerRef.current) clearTimeout(opacitySaveTimerRef.current)
    opacitySaveTimerRef.current = setTimeout(() => {
      void window.copilotAPI.updateAppearance({ opacity })
    }, 220)
  }

  const handleSelectQuickAudioSource = async (
    mode: AudioSourceMode,
    sourceId: string,
    sourceName: string
  ): Promise<void> => {
    if (isListening) {
      showToast('监听工作中无法切换声源，请先停止监听')
      return
    }
    const patch =
      mode === 'system-loopback'
        ? { mode, captureSourceId: '', captureSourceName: sourceName }
        : mode === 'window-capture'
          ? { mode, captureSourceId: sourceId, captureSourceName: sourceName }
          : { mode, inputDeviceId: sourceId, inputDeviceLabel: sourceName }

    const saved = await window.copilotAPI.updateAudioSettings(patch)
    setSettings(saved)
    showToast(`监视声源已切换：${sourceName}`)
  }

  const handleSelectAudioLanguage = async (language: AudioLanguage): Promise<void> => {
    if (isListening) {
      showToast('监听工作中已锁定语言，请先停止监听再切换')
      return
    }
    const saved = await window.copilotAPI.updateAudioSettings({ language })
    setSettings(saved)
    showToast(`识别语言已设为：${LANGUAGE_NAME[language]}`)
  }

  const handleSelectWorkMode = async (workMode: WorkMode): Promise<void> => {
    setSettings((prev) => ({ ...prev, workMode }))
    const saved = await window.copilotAPI.updatePreferences({ workMode })
    setSettings((prev) => ({ ...prev, workMode: saved.workMode }))
    showToast(
      workMode === 'meeting'
        ? '已切换为会议模式（职场同事/负责人视角）'
        : '已切换为面试模式（求职候选人视角）'
    )
  }

  const handleSelectAnswerLanguage = async (answerLanguage: AudioLanguage): Promise<void> => {
    setSettings((prev) => ({ ...prev, answerLanguage }))
    const saved = await window.copilotAPI.updatePreferences({ answerLanguage })
    setSettings((prev) => ({ ...prev, answerLanguage: saved.answerLanguage }))
    showToast(`AI 回答语言已设为：${LANGUAGE_NAME[answerLanguage]}`)
  }

  const handleSelectAnswerStyle = async (answerStyle: AnswerStyle): Promise<void> => {
    setSettings((prev) => ({ ...prev, answerStyle }))
    const saved = await window.copilotAPI.updatePreferences({ answerStyle })
    setSettings((prev) => ({ ...prev, answerStyle: saved.answerStyle }))
    showToast(
      answerStyle === 'formal'
        ? '已切换为「客户/上级」风格（偏会议敬语，礼貌不书面）'
        : '已切换为「自然口语」风格（适合面试与技术交流）'
    )
  }

  const handleFontSizePxChange = (fontSizePx: number): void => {
    const clamped = Math.min(26, Math.max(13, Math.round(fontSizePx)))
    const fontSize = clamped <= 15 ? 'sm' : clamped >= 19 ? 'lg' : 'md'
    setSettings((prev) => ({
      ...prev,
      appearance: { ...prev.appearance, fontSize, fontSizePx: clamped }
    }))
    if (fontSaveTimerRef.current) clearTimeout(fontSaveTimerRef.current)
    fontSaveTimerRef.current = setTimeout(() => {
      void window.copilotAPI.updateAppearance({ fontSize, fontSizePx: clamped })
    }, 220)
  }

  const handleToggleChineseTranslation = async (): Promise<void> => {
    const nextVal = !settings.appearance.showChineseTranslation
    const saved = await window.copilotAPI.updateAppearance({ showChineseTranslation: nextVal })
    setSettings(saved)
  }

  const handleToggleAiChineseTranslation = async (): Promise<void> => {
    const nextVal = !settings.appearance.showAiChineseTranslation
    const saved = await window.copilotAPI.updateAppearance({ showAiChineseTranslation: nextVal })
    setSettings(saved)
  }

  const handleToggleMaximize = async (): Promise<void> => {
    const nextMaximized = await window.copilotAPI.toggleMaximizeWindow()
    setIsMaximized(nextMaximized)
  }

  const handleToggleListen = async (): Promise<void> => {
    if (isStartingListenRef.current) return

    if (isListening) {
      stopListening()
      showToast('已停止监听（待机状态，可切换语言与声源）')
      return
    }

    const activeProvider = settings.activeProvider
    const hasLinkedAsrKey =
      activeProvider === 'gemini'
        ? Boolean(settings.gemini.apiKey.trim())
        : Boolean(settings.openai.apiKey.trim())

    if (!hasLinkedAsrKey) {
      const msg =
        activeProvider === 'gemini'
          ? '当前 AI 引擎为 Google Gemini，请先在「设置中心 → AI 引擎」中填写并保存 Gemini API Key。'
          : '当前 AI 引擎为 OpenAI (GPT)，请先在「设置中心 → AI 引擎」中填写并保存 OpenAI API Key。'
      setAudioError(msg)
      showToast('请先在 AI 引擎中配置 API Key')
      return
    }

    isStartingListenRef.current = true
    setAudioError(null)
    const monitor = new LiveAudioMonitor()
    const lockedLanguage = settings.audio.language
    const lockedSourceLabel = getActiveAudioSourceLabel(settings)
    const sessionId = listenSessionIdRef.current + 1
    listenSessionIdRef.current = sessionId

    try {
      await monitor.start({
        mode: settings.audio.mode,
        captureSourceId: settings.audio.captureSourceId,
        inputDeviceId: settings.audio.inputDeviceId,
        enableMic: settings.audio.enableMic,
        micDeviceId: settings.audio.micDeviceId,
        onLevel: (level) => {
          if (listenSessionIdRef.current === sessionId) {
            setAudioLevel(level)
          }
        },
        onError: (msg) => {
          if (listenSessionIdRef.current === sessionId) {
            setAudioError(msg)
          }
        },
        onSourceEnded: (reason) => {
          if (listenSessionIdRef.current === sessionId) {
            stopListening()
            setAudioError(reason)
            showToast('监听声源已中断，已自动停止监听')
          }
        },
        onSpeechSegment: async (segment) => {
          if (listenSessionIdRef.current !== sessionId) return
          if (inFlightAsrRef.current >= MAX_IN_FLIGHT_ASR) {
            // Backpressure guard during network stalls to avoid API rate-limit cascades
            return
          }

          const slotId = `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
          const segmentEndedAt = Date.now()
          const segmentStartedAt = segmentEndedAt - Math.max(0, segment.durationMs)
          const slotSourceLabel =
            segment.speaker === 'user'
              ? settings.audio.micDeviceLabel || '麦克风'
              : lockedSourceLabel

          updateTranscripts((prev) => [
            ...prev.slice(-(MAX_TRANSCRIPTS - 1)),
            {
              id: slotId,
              speaker: segment.speaker,
              sourceLabel: slotSourceLabel,
              language: lockedLanguage,
              text: '',
              timestamp: formatNowTime(),
              createdAt: segmentEndedAt,
              isTranscribing: true
            }
          ])

          inFlightAsrRef.current += 1
          setPendingTranscribes(inFlightAsrRef.current)
          try {
            // Pass recent 2 completed subtitles as prior context for better homophone & katakana accuracy
            const previousContext = transcriptsRef.current
              .filter((t) => !t.isTranscribing && t.text)
              .slice(-2)
              .map((t) => t.text)
              .join(' ')

            const res = await window.copilotAPI.transcribeAudioSegment({
              wavBytes: segment.wavBytes,
              language: lockedLanguage,
              speaker: segment.speaker,
              previousContext
            })
            if (listenSessionIdRef.current !== sessionId) return

            if (!res.ok) {
              updateTranscripts((prev) => prev.filter((item) => item.id !== slotId))
              setAudioError(res.error || '语音转写失败')
              return
            }
            const text = (res.text || '').trim()
            if (!text) {
              updateTranscripts((prev) => prev.filter((item) => item.id !== slotId))
              return
            }

            setAudioError(null)

            // Atomically decide fragment stitching against the latest transcript state
            // using real inter-utterance pause gap (segmentStartedAt - prevItem.createdAt)
            let resolvedCardId: string | null = null
            let resolvedTextForZh = text
            const sep = lockedLanguage === 'en' ? ' ' : ''

            updateTranscripts((prev) => {
              const slotIndex = prev.findIndex((item) => item.id === slotId)
              if (slotIndex === -1) {
                // Slot was already cleared by user while ASR was in flight
                return prev
              }
              const currentSlot = prev[slotIndex]
              const prevItem = slotIndex > 0 ? prev[slotIndex - 1] : null
              const pauseGapMs = prevItem ? segmentStartedAt - prevItem.createdAt : Infinity
              const shouldStitch = Boolean(
                prevItem &&
                  !prevItem.isTranscribing &&
                  prevItem.speaker === currentSlot.speaker &&
                  prevItem.language === currentSlot.language &&
                  pauseGapMs <= 1600 &&
                  !SENTENCE_END_RE.test(prevItem.text) &&
                  prevItem.text.length + text.length <= 180
              )

              if (shouldStitch && prevItem) {
                const mergedText = `${prevItem.text}${sep}${text}`
                const mergedZh =
                  prevItem.textZh && res.textZh
                    ? `${prevItem.textZh} ${res.textZh}`
                    : res.textZh || prevItem.textZh
                resolvedCardId = prevItem.id
                resolvedTextForZh = mergedText
                return prev
                  .filter((item) => item.id !== slotId)
                  .map((item) =>
                    item.id === prevItem.id
                      ? {
                          ...item,
                          text: mergedText,
                          textZh: mergedZh,
                          latencyMs: res.latencyMs,
                          createdAt: segmentEndedAt
                        }
                      : item
                  )
              }

              resolvedCardId = slotId
              resolvedTextForZh = text
              return prev.map((item) =>
                item.id === slotId
                  ? {
                      ...item,
                      text,
                      textZh: res.textZh,
                      latencyMs: res.latencyMs,
                      isTranscribing: false
                    }
                  : item
              )
            })

            if (!resolvedCardId) return
            const targetId = resolvedCardId
            triggerTranscriptHighlight(targetId)

            // Non-blocking async Chinese summary for OpenAI (GPT) mode so original text displays with 0 extra wait
            if (res.needsAsyncZh) {
              void window.copilotAPI
                .translateSubtitleToChinese(resolvedTextForZh)
                .then((zh) => {
                  if (!zh || listenSessionIdRef.current !== sessionId) return
                  updateTranscripts((prev) =>
                    prev.map((item) => (item.id === targetId ? { ...item, textZh: zh } : item))
                  )
                })
            }
          } catch (err) {
            if (listenSessionIdRef.current === sessionId) {
              updateTranscripts((prev) => prev.filter((item) => item.id !== slotId))
              setAudioError(err instanceof Error ? err.message : '语音转写异常')
            }
          } finally {
            if (listenSessionIdRef.current === sessionId) {
              inFlightAsrRef.current = Math.max(0, inFlightAsrRef.current - 1)
              setPendingTranscribes(inFlightAsrRef.current)
            }
          }
        }
      })

      // If user somehow stopped while start() was resolving, immediately tear down
      if (listenSessionIdRef.current !== sessionId) {
        monitor.stop()
        return
      }

      audioMonitorRef.current = monitor
      setIsListening(true)
      showToast(`已开始实时监听 [${LANGUAGE_NAME[lockedLanguage]} · ${lockedSourceLabel}]`)
    } catch (err) {
      monitor.stop()
      const msg = err instanceof Error ? err.message : '启动声源捕获失败'
      setAudioError(`声源捕获失败：${msg}`)
      showToast('声源捕获启动失败')
    } finally {
      isStartingListenRef.current = false
    }
  }

  const handleClearTranscripts = (): void => {
    updateTranscripts(() => [])
    setSelectedTranscriptId(null)
    setHighlightedTranscriptId(null)
    setAudioError(null)
    showToast('实时字幕已清空')
  }

  const handleClearAnswers = (): void => {
    void window.copilotAPI.cancelAiAnswer()
    setAiAnswers([])
    setFocusedAnswerId(null)
    showToast('AI 回答提示已清空')
  }

  const handleClearContext = (): void => {
    void window.copilotAPI.cancelAiAnswer()
    updateTranscripts(() => [])
    setSelectedTranscriptId(null)
    setHighlightedTranscriptId(null)
    setAiAnswers([])
    setFocusedAnswerId(null)
    setAudioError(null)
    setElapsedSeconds(0)
    showToast('当前字幕与回答已清空')
  }

  // Opaque (alpha = 1) when Settings is open; adjustable semi-transparent backdrop in floating mode
  const backdropAlpha = settingsOpen ? 1 : settings.appearance.opacity

  return (
    <div
      style={{
        backgroundColor: `rgba(7, 11, 20, ${backdropAlpha})`
      }}
      className={`relative isolate flex h-full w-full flex-col overflow-hidden transition-colors duration-200 ${
        isMaximized ? 'border-0' : 'border border-white/15'
      }`}
    >
      <Toolbar
        isListening={isListening}
        elapsedSeconds={elapsedSeconds}
        workMode={settings.workMode || 'interview'}
        appearance={settings.appearance}
        settingsOpen={settingsOpen}
        isMaximized={isMaximized}
        onSelectWorkMode={(mode) => void handleSelectWorkMode(mode)}
        onToggleListen={() => void handleToggleListen()}
        onClearContext={handleClearContext}
        onToggleLayoutMode={() => void handleToggleLayoutMode()}
        onToggleAlwaysOnTop={() => void handleToggleAlwaysOnTop()}
        onToggleSettings={() => {
          setSettingsOpen((v) => {
            const next = !v
            if (next) void refreshAudioSources()
            return next
          })
        }}
        onToggleContentProtection={handleToggleContentProtection}
        onOpacityChange={handleOpacityChange}
        onFontSizePxChange={handleFontSizePxChange}
        onHideWindow={() => void window.copilotAPI.hideWindow()}
        onToggleMaximize={() => void handleToggleMaximize()}
        onCloseApp={() => void window.copilotAPI.closeApp()}
      />

      <CopilotView
        settings={settings}
        isListening={isListening}
        audioLevel={audioLevel}
        pendingTranscribes={pendingTranscribes}
        audioError={audioError}
        transcripts={transcripts}
        selectedTranscriptId={selectedTranscriptId}
        highlightedTranscriptId={highlightedTranscriptId}
        aiAnswers={aiAnswers}
        focusedAnswerId={focusedAnswerId}
        captureSources={captureSources}
        inputDevices={inputDevices}
        refreshingSources={refreshingSources}
        onRefreshAudioSources={() => void refreshAudioSources()}
        onSelectQuickAudioSource={(mode, id, name) =>
          void handleSelectQuickAudioSource(mode, id, name)
        }
        onSelectAudioLanguage={(lang) => void handleSelectAudioLanguage(lang)}
        onSelectAnswerLanguage={(lang) => void handleSelectAnswerLanguage(lang)}
        onSelectAnswerStyle={(style) => void handleSelectAnswerStyle(style)}
        onSelectTranscript={handleSelectTranscript}
        onRegenerateAnswer={handleRegenerateAnswer}
        onClearTranscripts={handleClearTranscripts}
        onClearAnswers={handleClearAnswers}
        onOpenSettings={handleOpenSettings}
        onToggleChineseTranslation={handleToggleChineseTranslation}
        onToggleAiChineseTranslation={() => void handleToggleAiChineseTranslation()}
      />

      <StatusFooter
        settings={settings}
        settingsOpen={settingsOpen}
        onOpenSettings={handleOpenSettings}
      />

      {settingsOpen && (
        <SettingsModal
          settings={settings}
          isListening={isListening}
          runtimeInfo={runtimeInfo}
          initialTab={settingsTab}
          captureSources={captureSources}
          inputDevices={inputDevices}
          refreshingSources={refreshingSources}
          onRefreshAudioSources={() => void refreshAudioSources()}
          onSave={handleSaveSettings}
          onSaveAndTestProvider={handleSaveAndTestProvider}
          onClearProviderApiKey={handleClearProviderApiKey}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {/* Subtle transient toast */}
      {toast && (
        <div className="pointer-events-none absolute bottom-11 left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-full border border-indigo-400/35 bg-slate-900 px-3.5 py-1.5 text-[13px] text-indigo-100 shadow-lg">
          {toast}
        </div>
      )}
    </div>
  )
}
