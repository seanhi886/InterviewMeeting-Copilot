import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowDown,
  AudioLines,
  BookOpenCheck,
  CheckCircle2,
  Languages,
  Loader2,
  Lock,
  Mic,
  MousePointerClick,
  RefreshCw,
  RotateCw,
  Sparkles,
  Trash2,
  Volume2
} from 'lucide-react'
import type {
  AiAnswerItem,
  AnswerStyle,
  AppSettings,
  AudioLanguage,
  AudioSourceMode,
  CaptureSourceItem,
  TranscriptItem
} from '@shared/types'

export interface AudioInputDeviceOption {
  deviceId: string
  label: string
}

interface CopilotViewProps {
  settings: AppSettings
  isListening: boolean
  audioLevel: number
  pendingTranscribes: number
  audioError: string | null
  transcripts: TranscriptItem[]
  selectedTranscriptId: string | null
  highlightedTranscriptId: string | null
  aiAnswers: AiAnswerItem[]
  focusedAnswerId: string | null
  captureSources: CaptureSourceItem[]
  inputDevices: AudioInputDeviceOption[]
  refreshingSources: boolean
  onRefreshAudioSources: () => void
  onSelectQuickAudioSource: (
    mode: AudioSourceMode,
    sourceId: string,
    sourceName: string
  ) => void
  onSelectAudioLanguage: (language: AudioLanguage) => void
  onSelectAnswerLanguage: (language: AudioLanguage) => void
  onSelectAnswerStyle: (style: AnswerStyle) => void
  onSelectTranscript: (transcriptId: string) => void
  onRegenerateAnswer: (transcriptId: string) => void
  onClearTranscripts: () => void
  onClearAnswers: () => void
  onOpenSettings: (tab?: 'engine' | 'audio' | 'context' | 'window') => void
  onToggleChineseTranslation: () => void
  onToggleAiChineseTranslation: () => void
}

const LANGUAGE_OPTIONS: Array<{ id: AudioLanguage; label: string }> = [
  { id: 'ja', label: '日语' },
  { id: 'zh', label: '中文' },
  { id: 'en', label: '英语' }
]

const LANGUAGE_BADGE: Record<AudioLanguage, string> = {
  ja: '日语',
  zh: '中文',
  en: '英语'
}

const STYLE_OPTIONS: Array<{ id: AnswerStyle; label: string; title: string }> = [
  {
    id: 'casual',
    label: '自然口语',
    title: '自然口语：适合面试、技术交流，像真人开口聊天，不端着、不念稿'
  },
  {
    id: 'formal',
    label: '客户/上级',
    title: '客户/上级：适合对客户或上级会议汇报，礼貌稳重但依然像真人说话'
  }
]

const STYLE_BADGE: Record<AnswerStyle, string> = {
  casual: '自然口语',
  formal: '客户/上级'
}

const MEETING_APP_LABEL: Record<NonNullable<CaptureSourceItem['meetingApp']>, string> = {
  teams: 'Teams 会议',
  meet: 'Google Meet 会议',
  zoom: 'Zoom 会议'
}

// High-speed ease-out cubic scroll (~110ms) — ~4x faster than Chromium's default smooth scroll
function fastScrollTo(container: HTMLElement | null, targetTop: number, durationMs = 110): void {
  if (!container) return
  const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight)
  const clampedTarget = Math.max(0, Math.min(targetTop, maxScroll))
  const startTop = container.scrollTop
  const delta = clampedTarget - startTop
  if (Math.abs(delta) < 2) {
    container.scrollTop = clampedTarget
    return
  }

  const startTime = performance.now()
  const step = (now: number): void => {
    const progress = Math.min(1, (now - startTime) / durationMs)
    const eased = 1 - Math.pow(1 - progress, 3)
    container.scrollTop = startTop + delta * eased
    if (progress < 1) {
      requestAnimationFrame(step)
    }
  }
  requestAnimationFrame(step)
}

export const CopilotView: React.FC<CopilotViewProps> = ({
  settings,
  isListening,
  audioLevel,
  pendingTranscribes,
  audioError,
  transcripts,
  selectedTranscriptId,
  highlightedTranscriptId,
  aiAnswers,
  focusedAnswerId,
  captureSources,
  inputDevices,
  refreshingSources,
  onRefreshAudioSources,
  onSelectQuickAudioSource,
  onSelectAudioLanguage,
  onSelectAnswerLanguage,
  onSelectAnswerStyle,
  onSelectTranscript,
  onRegenerateAnswer,
  onClearTranscripts,
  onClearAnswers,
  onOpenSettings,
  onToggleChineseTranslation,
  onToggleAiChineseTranslation
}) => {
  const basePx = settings.appearance.fontSizePx || 17
  const intentPx = Math.max(12, basePx - 2)
  const phrasePx = basePx + 2
  const subPx = Math.max(13, basePx - 2)
  const headingPx = Math.max(14, basePx - 1)
  const activeConfig = settings[settings.activeProvider]
  const isMeetingMode = settings.workMode === 'meeting'
  const hasApiKey = Boolean(activeConfig.apiKey.trim())
  const hasResume = Boolean(settings.context.resume.trim())
  const hasJd = Boolean(settings.context.jd.trim())
  const showSetupBanner = isMeetingMode ? !hasApiKey : !hasApiKey || !hasResume || !hasJd

  // Transcript auto-scroll refs
  const transcriptScrollRef = useRef<HTMLDivElement | null>(null)
  const [isTranscriptScrolledUp, setIsTranscriptScrolledUp] = useState(false)
  const [unreadTranscripts, setUnreadTranscripts] = useState(0)
  const prevTranscriptCountRef = useRef(transcripts.length)

  // AI Answer auto-scroll refs (fast-scroll focused/completed answer card cleanly to top of viewport)
  const answerScrollRef = useRef<HTMLDivElement | null>(null)
  const answerCardRefs = useRef<Map<string, HTMLDivElement>>(new Map())

  // Boost mouse-wheel scroll speed in both panes for faster interview scanning
  useEffect(() => {
    const containers = [transcriptScrollRef.current, answerScrollRef.current].filter(
      (el): el is HTMLDivElement => Boolean(el)
    )
    const onWheel = (event: WheelEvent): void => {
      if (event.ctrlKey || event.deltaY === 0) return
      const target = event.currentTarget as HTMLDivElement | null
      if (!target) return
      if (target.scrollHeight <= target.clientHeight) return
      event.preventDefault()
      target.scrollTop += event.deltaY * 1.75
    }

    for (const el of containers) {
      el.addEventListener('wheel', onWheel, { passive: false })
    }
    return () => {
      for (const el of containers) {
        el.removeEventListener('wheel', onWheel)
      }
    }
  }, [])

  const scrollTranscriptToBottom = useCallback((durationMs = 100) => {
    const el = transcriptScrollRef.current
    if (!el) return
    fastScrollTo(el, el.scrollHeight, durationMs)
    setIsTranscriptScrolledUp(false)
    setUnreadTranscripts(0)
  }, [])

  const handleTranscriptScroll = (): void => {
    const el = transcriptScrollRef.current
    if (!el) return
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    const scrolledUp = distanceFromBottom > 42
    setIsTranscriptScrolledUp(scrolledUp)
    if (!scrolledUp) {
      setUnreadTranscripts(0)
    }
  }

  // Track completion signature so finishing a transcription ALSO triggers immediate scroll
  const completedTranscriptCount = transcripts.reduce(
    (acc, item) => acc + (item.isTranscribing ? 0 : 1),
    0
  )
  const prevCompletedTranscriptRef = useRef(completedTranscriptCount)

  // Fast auto-scroll transcript when a new slot arrives OR when a transcription completes
  useEffect(() => {
    const grew = transcripts.length > prevTranscriptCountRef.current
    const completedNew = completedTranscriptCount > prevCompletedTranscriptRef.current
    prevTranscriptCountRef.current = transcripts.length
    prevCompletedTranscriptRef.current = completedTranscriptCount

    if (transcripts.length === 0) {
      setUnreadTranscripts(0)
      setIsTranscriptScrolledUp(false)
      return
    }

    if (!grew && !completedNew) return

    if (completedNew) {
      requestAnimationFrame(() => {
        scrollTranscriptToBottom(95)
      })
      return
    }

    if (isTranscriptScrolledUp) {
      setUnreadTranscripts((n) => n + 1)
    } else {
      requestAnimationFrame(() => {
        scrollTranscriptToBottom(95)
      })
    }
  }, [
    transcripts.length,
    completedTranscriptCount,
    highlightedTranscriptId,
    isTranscriptScrolledUp,
    scrollTranscriptToBottom
  ])

  const completedAnswerCount = aiAnswers.reduce((acc, a) => acc + (a.isLoading ? 0 : 1), 0)

  // Fast auto-scroll AI Hint pane to top of newly created / focused / completed answer card
  useEffect(() => {
    if (!focusedAnswerId) return
    requestAnimationFrame(() => {
      const container = answerScrollRef.current
      const cardEl = answerCardRefs.current.get(focusedAnswerId)
      if (!container || !cardEl) return
      const targetTop =
        cardEl.getBoundingClientRect().top -
        container.getBoundingClientRect().top +
        container.scrollTop -
        8
      fastScrollTo(container, targetTop, 110)
    })
  }, [focusedAnswerId, aiAnswers.length, completedAnswerCount])

  const meetingSources = captureSources.filter((s) => Boolean(s.meetingApp))
  const otherCaptureSources = captureSources.filter((s) => !s.meetingApp)

  // Encode current quick-select value
  const quickSelectValue =
    settings.audio.mode === 'system-loopback'
      ? 'system-loopback::'
      : settings.audio.mode === 'window-capture'
        ? `window-capture::${settings.audio.captureSourceId}`
        : `input-device::${settings.audio.inputDeviceId}`

  const handleQuickSourceChange = (raw: string): void => {
    const [mode, id = ''] = raw.split('::') as [AudioSourceMode, string]
    if (mode === 'system-loopback') {
      onSelectQuickAudioSource('system-loopback', '', '全部会议与系统声音')
      return
    }
    if (mode === 'window-capture') {
      const found = captureSources.find((s) => s.id === id)
      const label = found?.meetingApp
        ? `${MEETING_APP_LABEL[found.meetingApp]} · ${found.name}`
        : found?.name || '指定窗口/屏幕'
      onSelectQuickAudioSource('window-capture', id, label)
      return
    }
    const dev = inputDevices.find((d) => d.deviceId === id)
    onSelectQuickAudioSource('input-device', id, dev?.label || '指定输入设备')
  }

  const selectedTranscript = transcripts.find((t) => t.id === selectedTranscriptId) || null
  const isHorizontal = settings.appearance.layoutMode === 'horizontal'

  return (
    <main
      className={`flex min-h-0 flex-1 overflow-hidden ${
        isHorizontal ? 'flex-row divide-x divide-white/10' : 'flex-col divide-y divide-white/10'
      }`}
    >
      {/* Transcript Zone: Exact 40% (4:6) in both vertical and horizontal layouts */}
      <section className="relative flex min-h-0 min-w-0 flex-[4_1_0%] flex-col">
        {/* Audio Source & Pre-Start Language Selector Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-black/20 px-3 py-2">
          <div className="flex min-w-[200px] flex-1 items-center gap-1.5">
            <Volume2 className="h-4 w-4 shrink-0 text-sky-400" />
            <select
              value={quickSelectValue}
              disabled={isListening}
              onChange={(e) => handleQuickSourceChange(e.target.value)}
              title={
                isListening
                  ? '监听工作中已锁定声源，请先停止监听后再切换'
                  : '选择要监听的会议或系统声源（支持 Teams、Google Meet、Zoom）'
              }
              className="min-w-0 flex-1 truncate rounded-md border border-white/15 bg-slate-900/90 px-2 py-1 text-[13px] text-slate-100 focus:border-sky-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            >
              <option value="system-loopback::">
                全部会议与系统声音（Teams / Google Meet / Zoom）
              </option>
              {meetingSources.length > 0 && (
                <optgroup label="已检测到的在线会议（Teams / Google Meet / Zoom）">
                  {meetingSources.map((src) => (
                    <option key={src.id} value={`window-capture::${src.id}`}>
                      [{src.meetingApp ? MEETING_APP_LABEL[src.meetingApp] : '会议'}] {src.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {otherCaptureSources.length > 0 && (
                <optgroup label="其他屏幕 / 应用程序窗口">
                  {otherCaptureSources.map((src) => (
                    <option key={src.id} value={`window-capture::${src.id}`}>
                      [{src.kind === 'screen' ? '屏幕' : '窗口'}] {src.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {inputDevices.length > 0 && (
                <optgroup label="音频输入 / 虚拟声卡设备">
                  {inputDevices.map((dev) => (
                    <option key={dev.deviceId} value={`input-device::${dev.deviceId}`}>
                      [设备] {dev.label}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>

            <button
              type="button"
              disabled={isListening}
              onClick={onRefreshAudioSources}
              title="刷新在线会议与可用声源列表"
              className="shrink-0 rounded-md p-1.5 text-slate-300 transition hover:bg-white/10 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshingSources ? 'animate-spin text-sky-400' : ''}`} />
            </button>
          </div>

          {/* Pre-start Audio Language Picker (日语 / 中文 / 英语) */}
          <div className="flex shrink-0 items-center gap-1.5">
            <div
              title={
                isListening
                  ? '监听工作中语言已锁定，请先停止监听后再切换语言'
                  : '开始监听前手动指定声源语言（日语 / 中文 / 英语）'
              }
              className={`flex items-center rounded-lg border p-0.5 ${
                isListening
                  ? 'border-rose-400/30 bg-rose-950/30 opacity-75'
                  : 'border-white/15 bg-slate-900/90'
              }`}
            >
              {isListening && <Lock className="mx-1 h-3 w-3 text-rose-300" />}
              {LANGUAGE_OPTIONS.map((opt) => {
                const active = settings.audio.language === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isListening}
                    onClick={() => onSelectAudioLanguage(opt.id)}
                    className={`rounded-md px-2 py-0.5 text-xs font-medium transition ${
                      active
                        ? 'bg-sky-500/35 text-sky-100 ring-1 ring-sky-400/50'
                        : 'text-slate-400 hover:text-slate-100'
                    } disabled:cursor-not-allowed`}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>

            {settings.audio.enableMic && (
              <button
                type="button"
                onClick={() => onOpenSettings('audio')}
                title={`已开启麦克风双通道：${settings.audio.micDeviceLabel}`}
                className="hidden shrink-0 items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-xs text-emerald-300 ring-1 ring-emerald-500/30 sm:inline-flex"
              >
                <Mic className="h-3 w-3" />
                <span>+麦克风</span>
              </button>
            )}
          </div>
        </div>

        {/* Transcript Subheader with Live Audio Level Meter */}
        <div className="flex items-center justify-between gap-2 px-3 py-1.5">
          <div className="flex min-w-0 items-center gap-2 text-[13px] font-medium text-slate-200">
            <AudioLines
              className={`h-4 w-4 shrink-0 ${
                isListening ? 'text-rose-400' : 'text-sky-400'
              }`}
            />
            <span className="text-shadow-crisp shrink-0">实时字幕</span>

            {/* Live Audio Level Bars when listening */}
            {isListening && (
              <div
                className="flex h-3.5 items-end gap-0.5 rounded bg-black/30 px-1.5 py-0.5"
                title="实时采集音量电平"
              >
                {[0.18, 0.35, 0.55, 0.75, 0.92].map((threshold, idx) => {
                  const active = audioLevel >= threshold * 0.45
                  return (
                    <span
                      key={idx}
                      style={{ height: `${Math.max(25, Math.min(100, (idx + 1) * 20))}%` }}
                      className={`w-1 rounded-full transition-colors duration-75 ${
                        active ? 'bg-emerald-400' : 'bg-slate-600/70'
                      }`}
                    />
                  )
                })}
              </div>
            )}

            {pendingTranscribes > 0 && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-sky-500/20 px-2 py-0.5 text-[11px] text-sky-200">
                <Loader2 className="h-3 w-3 animate-spin" />
                <span>转写中</span>
              </span>
            )}

            {highlightedTranscriptId && pendingTranscribes === 0 && (
              <span className="shrink-0 rounded-full bg-sky-500/25 px-2 py-0.5 text-[11px] font-semibold tracking-wider text-sky-200 ring-1 ring-sky-400/50">
                新文字
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onClearTranscripts}
              disabled={transcripts.length === 0}
              title="清空实时字幕区"
              className="flex items-center gap-1 rounded-md bg-white/5 px-2 py-1 text-xs text-slate-300 transition hover:bg-rose-500/20 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>清空</span>
            </button>

            <button
              type="button"
              onClick={onToggleChineseTranslation}
              className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs transition ${
                settings.appearance.showChineseTranslation
                  ? 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/35'
                  : 'bg-white/5 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Languages className="h-3.5 w-3.5" />
              <span>中文大意</span>
            </button>
          </div>
        </div>

        {/* Audio / ASR Error Banner */}
        {audioError && (
          <div className="mx-3 mb-2 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span className="break-all leading-relaxed">{audioError}</span>
          </div>
        )}

        {/* Scrollable Selectable Transcript Stream */}
        <div
          ref={transcriptScrollRef}
          onScroll={handleTranscriptScroll}
          className="flex-1 space-y-2 overflow-y-auto px-3 pb-3"
        >
          {transcripts.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 px-4 py-4 text-center">
              <p className="text-sm font-medium text-slate-200">
                {isListening
                  ? `正在实时监听会议声音（${LANGUAGE_BADGE[settings.audio.language]}），有语音说话后将自动转为文字…`
                  : `点击顶部「监听」按钮开始实时采集会议声音（当前语言：${LANGUAGE_BADGE[settings.audio.language]}）`}
              </p>
              <p className="text-xs text-slate-400">
                {isListening
                  ? '音量条跳动即表示已成功采集到会议音频；每句话停顿约 0.45 秒后自动高速转写并高亮显示'
                  : '支持直接监听 Teams、Google Meet、Zoom 会议声音；开始前请确认声源、语言与设置中心的密钥'}
              </p>
            </div>
          ) : (
            <>
              {transcripts.map((item) => {
                const isSelected = item.id === selectedTranscriptId
                const isFreshHighlight = item.id === highlightedTranscriptId

                return (
                  <div
                    key={item.id}
                    role={item.isTranscribing ? undefined : 'button'}
                    tabIndex={item.isTranscribing ? -1 : 0}
                    onClick={() => {
                      if (!item.isTranscribing) onSelectTranscript(item.id)
                    }}
                    onKeyDown={(e) => {
                      if (!item.isTranscribing && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault()
                        onSelectTranscript(item.id)
                      }
                    }}
                    className={`group relative rounded-xl border p-3 text-left transition-all duration-200 ${
                      item.isTranscribing
                        ? 'border-sky-400/35 bg-sky-950/25'
                        : isSelected
                          ? 'cursor-pointer border-indigo-400 bg-indigo-500/20 ring-1 ring-indigo-400/50'
                          : isFreshHighlight
                            ? 'transcript-new-highlight cursor-pointer border-sky-400/80 bg-sky-500/15'
                            : 'cursor-pointer border-white/10 bg-black/25 hover:border-white/30 hover:bg-white/[0.06]'
                    }`}
                  >
                    {/* Left indicator bar */}
                    {(isSelected || isFreshHighlight) && !item.isTranscribing && (
                      <span
                        className={`absolute bottom-2.5 left-0 top-2.5 w-1 rounded-r-full ${
                          isSelected
                            ? 'bg-indigo-400 shadow-[0_0_10px_rgba(129,140,248,0.9)]'
                            : 'bg-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.9)]'
                        }`}
                      />
                    )}

                    <div className="mb-1 flex items-center justify-between gap-2 pl-2 text-xs">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className={`shrink-0 font-semibold ${
                            item.speaker === 'interviewer' ? 'text-sky-300' : 'text-emerald-300'
                          }`}
                        >
                          {item.speaker === 'interviewer'
                            ? isMeetingMode
                              ? '对方'
                              : '面试官'
                            : '我方'}
                        </span>
                        <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[11px] text-slate-300">
                          {LANGUAGE_BADGE[item.language]}
                        </span>
                        <span className="truncate text-slate-400">· {item.sourceLabel}</span>
                        {isFreshHighlight && !item.isTranscribing && (
                          <span className="shrink-0 animate-pulse rounded bg-sky-400/30 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-sky-100">
                            新
                          </span>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {item.isTranscribing ? (
                          <span className="inline-flex items-center gap-1 text-[11px] text-sky-300">
                            <Loader2 className="h-3 w-3 animate-spin" />
                            <span>识别中…</span>
                          </span>
                        ) : isSelected ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/35 px-2 py-0.5 text-[11px] font-semibold text-indigo-100 ring-1 ring-indigo-300/40">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>已选中</span>
                          </span>
                        ) : (
                          <span className="hidden text-[11px] text-slate-400 group-hover:inline">
                            点击回答
                          </span>
                        )}
                        {item.latencyMs && !item.isTranscribing && (
                          <span className="font-mono text-[11px] text-slate-500">
                            {item.latencyMs}毫秒
                          </span>
                        )}
                        <span className="font-mono text-slate-400">{item.timestamp}</span>
                      </div>
                    </div>

                    {item.isTranscribing ? (
                      <p className="pl-2 text-sm text-sky-200/80">正在高速识别刚刚捕获的语音片段…</p>
                    ) : (
                      <>
                        <p
                          style={{ fontSize: `${basePx}px` }}
                          className="text-shadow-crisp pl-2 font-medium leading-relaxed text-slate-50"
                        >
                          {item.text}
                        </p>

                        {settings.appearance.showChineseTranslation &&
                          item.language !== 'zh' &&
                          item.textZh && (
                            <p
                              style={{ fontSize: `${subPx}px` }}
                              className="mt-1 pl-2 leading-snug text-slate-300/90"
                            >
                              中文大意：{item.textZh}
                            </p>
                          )}
                      </>
                    )}
                  </div>
                )
              })}
            </>
          )}
        </div>

        {/* Floating "Jump to Latest" button when user scrolled up and new speech arrived */}
        {isTranscriptScrolledUp && (
          <button
            type="button"
            onClick={() => scrollTranscriptToBottom(90)}
            className="absolute bottom-3 right-4 z-10 flex items-center gap-1 rounded-full border border-sky-400/50 bg-sky-600/90 px-3 py-1.5 text-[13px] font-medium text-white shadow-lg backdrop-blur transition hover:bg-sky-500"
          >
            <ArrowDown className="h-3.5 w-3.5" />
            <span>{unreadTranscripts > 0 ? `${unreadTranscripts} 条新语音` : '回到底部'}</span>
          </button>
        )}
      </section>

      {/* AI Hint Zone: Exact 60% (4:6) in both vertical and horizontal layouts */}
      <section className="flex min-h-0 min-w-0 flex-[6_1_0%] flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <div className="flex min-w-0 items-center gap-1.5 text-[13px] font-medium text-slate-200">
            <Sparkles className="h-4 w-4 shrink-0 text-indigo-400" />
            <span className="text-shadow-crisp shrink-0">AI 回答提示</span>
            {selectedTranscript && (
              <span className="hidden truncate rounded bg-indigo-500/20 px-2 py-0.5 text-xs font-normal text-indigo-200 sm:inline">
                仅针对选中句
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {/* AI Answer Style Switcher (自然口语 / 客户/上级) */}
            <div
              title="切换 AI 回答口吻风格：自然口语（面试/技术交流）或客户/上级（偏会议汇报）"
              className="flex items-center rounded-lg border border-white/15 bg-slate-900/90 p-0.5"
            >
              {STYLE_OPTIONS.map((opt) => {
                const active = (settings.answerStyle || 'casual') === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    title={opt.title}
                    onClick={() => onSelectAnswerStyle(opt.id)}
                    className={`rounded-md px-2 py-0.5 text-xs font-medium transition ${
                      active
                        ? opt.id === 'formal'
                          ? 'bg-amber-500/30 text-amber-100 ring-1 ring-amber-400/50'
                          : 'bg-teal-500/35 text-teal-100 ring-1 ring-teal-400/50'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>

            {/* AI Answer Language Switcher (日语 / 中文 / 英语) */}
            <div
              title="选择 AI 回答输出语言（日语 / 中文 / 英语）"
              className="flex items-center rounded-lg border border-white/15 bg-slate-900/90 p-0.5"
            >
              {LANGUAGE_OPTIONS.map((opt) => {
                const active = (settings.answerLanguage || 'ja') === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onSelectAnswerLanguage(opt.id)}
                    className={`rounded-md px-2 py-0.5 text-xs font-medium transition ${
                      active
                        ? 'bg-indigo-500/40 text-indigo-100 ring-1 ring-indigo-400/50'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>

            <button
              type="button"
              onClick={onClearAnswers}
              disabled={aiAnswers.length === 0}
              title="清空 AI 回答提示区"
              className="flex items-center gap-1 rounded-md bg-white/5 px-2 py-1 text-xs text-slate-300 transition hover:bg-rose-500/20 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>清空</span>
            </button>
            <button
              type="button"
              onClick={onToggleAiChineseTranslation}
              title="切换显示 AI 回答的中文大意翻译"
              className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs transition ${
                settings.appearance.showAiChineseTranslation
                  ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/35'
                  : 'bg-white/5 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Languages className="h-3.5 w-3.5" />
              <span>中文大意</span>
            </button>
          </div>
        </div>

        <div ref={answerScrollRef} className="flex-1 space-y-3 overflow-y-auto px-3 pb-4">
          {showSetupBanner && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/15 px-3 py-2 text-[13px] text-amber-100">
              <div className="flex items-center gap-2">
                <BookOpenCheck className="h-4 w-4 shrink-0 text-amber-300" />
                <span>
                  待配置：
                  {[
                    !hasApiKey && '引擎密钥',
                    !isMeetingMode && !hasResume && '个人简历',
                    !isMeetingMode && !hasJd && '岗位描述'
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onOpenSettings(!hasApiKey ? 'engine' : 'context')}
                className="shrink-0 rounded-md bg-amber-400/25 px-2.5 py-1 text-xs font-medium text-amber-50 transition hover:bg-amber-400/35"
              >
                去配置
              </button>
            </div>
          )}

          {aiAnswers.length === 0 ? (
            <div className="flex h-40 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-white/15 bg-black/20 px-4 text-center">
              <MousePointerClick className="h-6 w-6 text-indigo-400/80" />
              <p className="text-sm font-medium text-slate-200">
                点击「实时字幕」中的任意一句话即可触发回答
              </p>
              <p className="text-xs text-slate-400">
                AI 只会针对您鼠标选中的那句话生成回答参考与中文大意，并自动滚动到最佳阅读位置
              </p>
            </div>
          ) : (
            aiAnswers.map((ans) => {
              const isFocused = ans.id === focusedAnswerId
              const isCurrentSelection = ans.transcriptId === selectedTranscriptId

              return (
                <div
                  key={ans.id}
                  ref={(el) => {
                    if (el) {
                      answerCardRefs.current.set(ans.id, el)
                    } else {
                      answerCardRefs.current.delete(ans.id)
                    }
                  }}
                  className={`scroll-mt-2 space-y-2.5 rounded-xl border p-3.5 shadow-inner transition-all duration-300 ${
                    isFocused
                      ? 'transcript-new-highlight border-indigo-400/80 bg-indigo-950/45'
                      : isCurrentSelection
                        ? 'border-indigo-400/45 bg-slate-900/65'
                        : 'border-white/10 bg-slate-900/40 opacity-80'
                  }`}
                >
                  {/* Quoted Target Sentence Header */}
                  <div className="flex items-start justify-between gap-2 border-b border-white/10 pb-2">
                    <div className="min-w-0 flex-1">
                      <div className="mb-0.5 flex flex-wrap items-center gap-1.5 text-xs text-indigo-300">
                        <span className="font-semibold">针对选中句</span>
                        <span className="rounded bg-white/10 px-1.5 py-0.5 text-[11px] text-slate-300">
                          {LANGUAGE_BADGE[ans.language]}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[11px] ${
                            (ans.style || 'casual') === 'formal'
                              ? 'bg-amber-500/20 text-amber-200'
                              : 'bg-teal-500/20 text-teal-200'
                          }`}
                        >
                          {STYLE_BADGE[ans.style || 'casual']}
                        </span>
                        {ans.modelUsed && (
                          <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[11px] text-indigo-200">
                            {ans.modelUsed}
                          </span>
                        )}
                      </div>
                      <p className="line-clamp-2 text-xs text-slate-300">{ans.questionText}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {!ans.isLoading && (
                        <button
                          type="button"
                          onClick={() => onRegenerateAnswer(ans.transcriptId)}
                          title="针对这一句重新生成一条回答"
                          className="inline-flex items-center gap-1 rounded-md bg-white/5 px-1.5 py-0.5 text-[11px] text-slate-300 transition hover:bg-indigo-500/25 hover:text-indigo-100"
                        >
                          <RotateCw className="h-3 w-3" />
                          <span>重生成</span>
                        </button>
                      )}
                      <span className="font-mono text-xs text-slate-400">{ans.timestamp}</span>
                    </div>
                  </div>

                  {ans.isLoading && !ans.intent && !ans.phrase ? (
                    <div className="flex items-center gap-2 py-4 text-sm text-indigo-200">
                      <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                      <span>正在结合个人简历与岗位要求流式生成回答…</span>
                    </div>
                  ) : ans.error ? (
                    <div className="flex items-start gap-2 rounded-lg border border-rose-500/35 bg-rose-950/50 p-3 text-xs text-rose-200">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                      <span className="break-all leading-relaxed">{ans.error}</span>
                    </div>
                  ) : (
                    <>
                      {/* 🎯 意图: compact single line, one size smaller */}
                      {ans.intent && (
                        <p
                          style={{ fontSize: `${intentPx}px` }}
                          className="truncate leading-snug text-slate-300"
                          title={ans.intent}
                        >
                          <span className="font-semibold text-amber-300">🎯 意图：</span>
                          {ans.intent.replace(/\r?\n+/g, ' ')}
                        </p>
                      )}

                      {/* 🗣️ 回答参考: one size larger, bright high-contrast highlight */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <div
                            style={{ fontSize: `${headingPx}px` }}
                            className="font-semibold text-emerald-300"
                          >
                            🗣️ 回答参考
                          </div>
                          {ans.isLoading && (
                            <span className="inline-flex items-center gap-1 text-xs text-indigo-300">
                              <Loader2 className="h-3 w-3 animate-spin" />
                              <span>流式输出中…</span>
                            </span>
                          )}
                        </div>
                        <div
                          style={{ fontSize: `${phrasePx}px` }}
                          className="text-shadow-crisp rounded-xl border border-emerald-400/60 bg-gradient-to-br from-emerald-500/25 via-emerald-500/15 to-teal-500/15 p-3 font-semibold leading-relaxed text-white shadow-[0_0_16px_rgba(16,185,129,0.18)] ring-1 ring-emerald-300/25"
                        >
                          {ans.phrase || '…'}
                        </div>
                        {settings.appearance.showAiChineseTranslation &&
                          ans.language !== 'zh' &&
                          ans.phraseZh && (
                            <div
                              style={{ fontSize: `${subPx}px` }}
                              className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-2 leading-relaxed text-slate-200"
                            >
                              <span className="font-medium text-emerald-300">中文大意：</span>
                              {ans.phraseZh}
                            </div>
                          )}
                      </div>
                    </>
                  )}
                </div>
              )
            })
          )}
        </div>
      </section>
    </main>
  )
}
