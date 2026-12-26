import React, { useEffect, useRef, useState } from 'react'
import {
  Brain,
  Check,
  Cpu,
  Eye,
  EyeOff,
  FileText,
  FileUp,
  FolderOpen,
  Keyboard,
  Loader2,
  Lock,
  Mic,
  RefreshCw,
  RotateCcw,
  Save,
  Sliders,
  Trash2,
  Volume2,
  Wifi,
  WifiOff,
  X
} from 'lucide-react'
import {
  DEFAULT_IT_GLOSSARY,
  DEFAULT_MEETING_SYSTEM_PROMPT,
  DEFAULT_SYSTEM_PROMPT,
  GEMINI_ASR_MODEL_PRESETS,
  GEMINI_MODEL_PRESETS,
  OPENAI_ASR_MODEL_PRESETS,
  OPENAI_MODEL_PRESETS,
  THINKING_LEVEL_OPTIONS
} from '@shared/prompts'
import type {
  AnswerStyle,
  AppSettings,
  AudioLanguage,
  AudioSourceMode,
  CaptureSourceItem,
  FontSizeOption,
  LayoutMode,
  LLMProvider,
  ProviderConfig,
  RuntimeInfo,
  TestConnectionResponse,
  ThinkingLevel
} from '@shared/types'
import type { AudioInputDeviceOption } from './CopilotView'

export type SettingsTab = 'engine' | 'audio' | 'context' | 'window'

interface SettingsModalProps {
  settings: AppSettings
  isListening: boolean
  runtimeInfo: RuntimeInfo | null
  initialTab: SettingsTab
  captureSources: CaptureSourceItem[]
  inputDevices: AudioInputDeviceOption[]
  refreshingSources: boolean
  onRefreshAudioSources: () => void
  onSave: (next: AppSettings) => Promise<void>
  onSaveAndTestProvider: (
    provider: LLMProvider,
    config: ProviderConfig
  ) => Promise<TestConnectionResponse>
  onClearProviderApiKey: (provider: LLMProvider | 'all') => Promise<AppSettings>
  onClose: () => void
}

const PROVIDER_OPTIONS: Array<{ id: LLMProvider; label: string; keyPlaceholder: string; basePlaceholder: string }> = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    keyPlaceholder: 'AIzaSy...',
    basePlaceholder: '留空使用官方默认地址'
  },
  {
    id: 'openai',
    label: 'OpenAI (GPT)',
    keyPlaceholder: 'sk-...',
    basePlaceholder: '留空默认 https://api.openai.com/v1'
  }
]

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  isListening,
  runtimeInfo,
  initialTab,
  captureSources,
  inputDevices,
  refreshingSources,
  onRefreshAudioSources,
  onSave,
  onSaveAndTestProvider,
  onClearProviderApiKey,
  onClose
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab)
  const [draft, setDraft] = useState<AppSettings>(settings)
  const [showApiKey, setShowApiKey] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testingConnection, setTestingConnection] = useState(false)
  const [deletingKey, setDeletingKey] = useState(false)
  const [deletedKeyNotice, setDeletedKeyNotice] = useState<string | null>(null)
  const [fetchingModels, setFetchingModels] = useState(false)
  const [fetchedModelsMap, setFetchedModelsMap] = useState<Record<LLMProvider, string[]>>({
    gemini: [],
    openai: []
  })
  const [fetchModelsMsg, setFetchModelsMsg] = useState<string | null>(null)
  const [savedFlag, setSavedFlag] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  const [showPromptEditor, setShowPromptEditor] = useState(false)
  const [promptEditorTab, setPromptEditorTab] = useState<'interview' | 'meeting'>(
    settings.workMode || 'interview'
  )
  const fetchModelsReqIdRef = useRef(0)
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    setActiveTab(initialTab)
  }, [initialTab])

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
    }
  }, [])

  const provider = draft.activeProvider
  const providerConfig = draft[provider]
  const providerMeta = PROVIDER_OPTIONS.find((p) => p.id === provider) ?? PROVIDER_OPTIONS[0]
  const presets = provider === 'gemini' ? GEMINI_MODEL_PRESETS : OPENAI_MODEL_PRESETS
  const fetchedModels = fetchedModelsMap[provider] ?? []
  const presetIds = new Set<string>(presets.map((p) => p.id))
  const extraFetchedModels = fetchedModels.filter((m) => !presetIds.has(m))
  const isKnownDropdownModel =
    presetIds.has(providerConfig.model) || extraFetchedModels.includes(providerConfig.model)

  const updateProviderField = (
    target: LLMProvider,
    field: 'apiKey' | 'model' | 'baseUrl',
    value: string
  ): void => {
    if (field === 'apiKey') {
      setDeletedKeyNotice(null)
    }
    setDraft((prev) => ({
      ...prev,
      [target]: {
        ...prev[target],
        [field]: value,
        connectionStatus: 'disconnected',
        lastError: undefined
      }
    }))
  }

  const updateThinkingLevel = (target: LLMProvider, thinkingLevel: ThinkingLevel): void => {
    setDraft((prev) => ({
      ...prev,
      [target]: {
        ...prev[target],
        thinkingLevel
      }
    }))
  }

  const handleSaveAndTestApiKey = async (): Promise<void> => {
    setDeletedKeyNotice(null)
    setTestingConnection(true)
    try {
      const res = await onSaveAndTestProvider(provider, draft[provider])
      setDraft((prev) => ({
        ...prev,
        activeProvider: res.settings.activeProvider,
        [provider]: res.settings[provider]
      }))
    } finally {
      setTestingConnection(false)
    }
  }

  const handleDeleteApiKey = async (target: LLMProvider | 'all'): Promise<void> => {
    fetchModelsReqIdRef.current += 1
    setFetchingModels(false)
    setDeletingKey(true)
    setDeletedKeyNotice(null)
    try {
      const updated = await onClearProviderApiKey(target)
      setShowApiKey(false)
      setFetchModelsMsg(null)
      setFetchedModelsMap((prev) =>
        target === 'all' ? { gemini: [], openai: [] } : { ...prev, [target]: [] }
      )
      setDraft((prev) => ({
        ...prev,
        gemini:
          target === 'all' || target === 'gemini'
            ? {
                ...prev.gemini,
                apiKey: '',
                connectionStatus: updated.gemini.connectionStatus,
                lastTestedLatencyMs: undefined,
                lastError: undefined
              }
            : prev.gemini,
        openai:
          target === 'all' || target === 'openai'
            ? {
                ...prev.openai,
                apiKey: '',
                connectionStatus: updated.openai.connectionStatus,
                lastTestedLatencyMs: undefined,
                lastError: undefined
              }
            : prev.openai
      }))
      const scopeLabel =
        target === 'all'
          ? '所有引擎'
          : target === 'gemini'
            ? 'Google Gemini'
            : 'OpenAI (GPT)'
      setDeletedKeyNotice(`已彻底从内存与本地配置文件中删除 ${scopeLabel} 的 API Key，不会残留或泄露`)
    } finally {
      setDeletingKey(false)
    }
  }

  const handleFetchModels = async (): Promise<void> => {
    const reqId = fetchModelsReqIdRef.current + 1
    fetchModelsReqIdRef.current = reqId
    const targetProvider = provider
    setFetchingModels(true)
    setFetchModelsMsg(null)
    try {
      const res = await window.copilotAPI.fetchProviderModels(
        targetProvider,
        draft[targetProvider]
      )
      if (fetchModelsReqIdRef.current !== reqId) return
      if (res.ok) {
        setFetchedModelsMap((prev) => ({ ...prev, [targetProvider]: res.models }))
        setFetchModelsMsg(`已拉取 ${res.models.length} 个可用模型`)
      } else {
        setFetchModelsMsg(`拉取失败：${res.error || '请检查 API Key 或网络'}`)
      }
    } finally {
      if (fetchModelsReqIdRef.current === reqId) {
        setFetchingModels(false)
      }
    }
  }

  const handleImportFile = async (field: 'resume' | 'jd'): Promise<void> => {
    setImportError(null)
    const title = field === 'resume' ? '导入个人履历书 / 职务经历书' : '导入目标岗位 JD（募集要項）'
    const res = await window.copilotAPI.importDocument(title)
    if (res.canceled) return
    if (res.error) {
      setImportError(`${res.fileName ? `[${res.fileName}] ` : ''}${res.error}`)
      return
    }
    if (typeof res.content === 'string') {
      setDraft((prev) => ({
        ...prev,
        context: {
          ...prev.context,
          [field]: res.content,
          [field === 'resume' ? 'resumeFileName' : 'jdFileName']: res.fileName || ''
        }
      }))
    }
  }

  const handleAudioModeChange = (mode: AudioSourceMode): void => {
    setDraft((prev) => {
      if (mode === 'system-loopback') {
        return {
          ...prev,
          audio: {
            ...prev.audio,
            mode,
            captureSourceName: '全部会议与系统声音'
          }
        }
      }
      if (mode === 'window-capture') {
        const first = captureSources[0]
        return {
          ...prev,
          audio: {
            ...prev.audio,
            mode,
            captureSourceId: prev.audio.captureSourceId || first?.id || '',
            captureSourceName: prev.audio.captureSourceId
              ? prev.audio.captureSourceName
              : first?.name || '请选择窗口或屏幕'
          }
        }
      }
      const firstDev = inputDevices[0]
      return {
        ...prev,
        audio: {
          ...prev.audio,
          mode,
          inputDeviceId: prev.audio.inputDeviceId || firstDev?.deviceId || 'default',
          inputDeviceLabel:
            prev.audio.inputDeviceLabel || firstDev?.label || '系统默认输入设备'
        }
      }
    })
  }

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    setSaving(true)
    try {
      await onSave(draft)
      setSavedFlag(true)
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
      savedTimerRef.current = setTimeout(() => setSavedFlag(false), 1600)
    } finally {
      setSaving(false)
    }
  }

  const draftFontPx = draft.appearance.fontSizePx || 17

  return (
    /* Completely opaque solid surface whenever Settings is open */
    <div className="no-drag absolute inset-0 z-30 flex flex-col overflow-hidden bg-[#070b14]">
      {/* Header */}
      <div className="drag-region flex items-center justify-between border-b border-white/10 bg-[#0b1120] px-4 py-3">
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 text-indigo-400" />
          <h2 className="text-base font-semibold text-white">设置中心</h2>
          <span className="rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
            不透明编辑模式
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="no-drag rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-4 gap-1.5 border-b border-white/10 bg-[#0d1424] p-2">
        {(
          [
            { id: 'engine', label: 'AI 引擎', icon: Cpu },
            { id: 'audio', label: '音频声源', icon: Volume2 },
            { id: 'context', label: '会前资料', icon: FileText },
            { id: 'window', label: '浮窗外观', icon: Keyboard }
          ] as const
        ).map((tab) => {
          const Icon = tab.icon
          const selected = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-[13px] font-medium transition ${
                selected
                  ? 'bg-indigo-600/35 text-indigo-100 ring-1 ring-indigo-400/50'
                  : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{tab.label}</span>
            </button>
          )
        })}
      </div>

      {/* Body */}
      <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col bg-[#070b14]">
        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-sm">
          {/* TAB 1: AI ENGINE */}
          {activeTab === 'engine' && (
            <>
              {/* Provider Dropdown + Connection Status Pill */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-medium text-slate-200">AI 引擎提供商</label>
                  {testingConnection ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/40 bg-indigo-500/15 px-2.5 py-0.5 text-xs font-medium text-indigo-200">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>连接测试中...</span>
                    </span>
                  ) : providerConfig.connectionStatus === 'connected' ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                      <Wifi className="h-3.5 w-3.5" />
                      <span>
                        已连接
                        {providerConfig.lastTestedLatencyMs
                          ? ` · ${providerConfig.lastTestedLatencyMs}ms`
                          : ''}
                      </span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/35 bg-rose-500/15 px-2.5 py-0.5 text-xs font-medium text-rose-300">
                      <WifiOff className="h-3.5 w-3.5" />
                      <span>未连接</span>
                    </span>
                  )}
                </div>

                <select
                  value={draft.activeProvider}
                  onChange={(e) => {
                    fetchModelsReqIdRef.current += 1
                    setFetchingModels(false)
                    setDeletedKeyNotice(null)
                    setFetchModelsMsg(null)
                    setShowApiKey(false)
                    setDraft((prev) => ({
                      ...prev,
                      activeProvider: e.target.value as LLMProvider
                    }))
                  }}
                  className="w-full rounded-lg border border-white/15 bg-[#0f172a] px-3 py-2.5 text-sm font-medium text-slate-100 focus:border-indigo-400 focus:outline-none"
                >
                  {PROVIDER_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Model Version Dropdown + Live Fetch + Custom Input */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-medium text-slate-200">模型版本</label>
                  <button
                    type="button"
                    disabled={fetchingModels}
                    onClick={() => void handleFetchModels()}
                    className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-[#0f172a] px-2 py-1 text-xs text-slate-300 transition hover:border-indigo-400/50 hover:text-white disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${fetchingModels ? 'animate-spin text-indigo-400' : ''}`}
                    />
                    <span>{fetchingModels ? '拉取中...' : '拉取账号可用模型'}</span>
                  </button>
                </div>
                <select
                  value={isKnownDropdownModel ? providerConfig.model : '__custom__'}
                  onChange={(e) => {
                    if (e.target.value !== '__custom__') {
                      updateProviderField(provider, 'model', e.target.value)
                    }
                  }}
                  className="w-full rounded-lg border border-white/15 bg-[#0f172a] px-3 py-2 text-sm text-slate-100 focus:border-indigo-400 focus:outline-none"
                >
                  <optgroup label="推荐最新模型">
                    {presets.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label}
                      </option>
                    ))}
                  </optgroup>
                  {extraFetchedModels.length > 0 && (
                    <optgroup label="账号实时拉取的模型">
                      {extraFetchedModels.map((modelId) => (
                        <option key={modelId} value={modelId}>
                          {modelId}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {!isKnownDropdownModel && (
                    <option value="__custom__">自定义模型：{providerConfig.model}</option>
                  )}
                </select>
                {fetchModelsMsg && (
                  <p className="text-xs text-indigo-300">{fetchModelsMsg}</p>
                )}
                <input
                  type="text"
                  value={providerConfig.model}
                  onChange={(e) => updateProviderField(provider, 'model', e.target.value)}
                  placeholder="也可直接输入任意最新自定义模型名称"
                  className="w-full rounded-lg border border-white/15 bg-[#0f172a] px-3 py-2 font-mono text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
                />
              </div>

              {/* Thinking Level Selector */}
              <div className="space-y-2 rounded-xl border border-white/10 bg-[#0d1424] p-3.5">
                <div className="flex items-center gap-1.5 font-medium text-slate-200">
                  <Brain className="h-4 w-4 text-indigo-400" />
                  <span>思考等级</span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {THINKING_LEVEL_OPTIONS.map((opt) => {
                    const active = (providerConfig.thinkingLevel || 'low') === opt.id
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateThinkingLevel(provider, opt.id)}
                        className={`rounded-lg border px-1.5 py-2 text-center transition ${
                          active
                            ? 'border-indigo-400/70 bg-indigo-600/35 text-indigo-100'
                            : 'border-white/10 bg-[#0f172a] text-slate-300 hover:border-white/25 hover:text-white'
                        }`}
                      >
                        <div className="text-[13px] font-semibold">{opt.label}</div>
                        <div className="mt-0.5 text-[10px] text-slate-400">{opt.desc}</div>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* AI Answer Language Selector */}
              <div className="space-y-2 rounded-xl border border-white/10 bg-[#0d1424] p-3.5">
                <div className="font-medium text-slate-200">AI 回答输出语言</div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'ja', label: '日语', desc: '商务敬语口语' },
                      { id: 'zh', label: '中文', desc: '直接中文回答' },
                      { id: 'en', label: '英语', desc: '职场英语口语' }
                    ] as Array<{ id: AudioLanguage; label: string; desc: string }>
                  ).map((lang) => {
                    const active = (draft.answerLanguage || 'ja') === lang.id
                    return (
                      <button
                        key={lang.id}
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({ ...prev, answerLanguage: lang.id }))
                        }
                        className={`rounded-lg border px-2 py-2 text-center transition ${
                          active
                            ? 'border-indigo-400/70 bg-indigo-600/35 text-indigo-100'
                            : 'border-white/10 bg-[#0f172a] text-slate-300 hover:border-white/25 hover:text-white'
                        }`}
                      >
                        <div className="text-[13px] font-semibold">{lang.label}</div>
                        <div className="mt-0.5 text-[11px] text-slate-400">{lang.desc}</div>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* AI Answer Style Selector */}
              <div className="space-y-2 rounded-xl border border-white/10 bg-[#0d1424] p-3.5">
                <div className="font-medium text-slate-200">AI 回答口吻风格（去书面腔 / 偏人类口语）</div>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      {
                        id: 'casual',
                        label: '自然口语',
                        desc: '面试、技术交流，像真人开口聊天，不端着'
                      },
                      {
                        id: 'formal',
                        label: '客户 / 上级',
                        desc: '偏会议敬语，礼貌稳重但不僵硬书面'
                      }
                    ] as Array<{ id: AnswerStyle; label: string; desc: string }>
                  ).map((st) => {
                    const active = (draft.answerStyle || 'casual') === st.id
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({ ...prev, answerStyle: st.id }))
                        }
                        className={`rounded-lg border px-3 py-2 text-left transition ${
                          active
                            ? st.id === 'formal'
                              ? 'border-amber-400/70 bg-amber-500/20 text-amber-100'
                              : 'border-teal-400/70 bg-teal-500/20 text-teal-100'
                            : 'border-white/10 bg-[#0f172a] text-slate-300 hover:border-white/25 hover:text-white'
                        }`}
                      >
                        <div className="text-[13px] font-semibold">{st.label}</div>
                        <div className="mt-0.5 text-[11px] text-slate-400">{st.desc}</div>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* API Key + Dedicated Save & Delete Buttons + Open Config Folder Button */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-medium text-slate-200">
                    {providerMeta.label} API Key
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
                      <Lock className="h-3.5 w-3.5" />
                      {runtimeInfo?.encryptionAvailable ? 'Windows DPAPI 本地加密' : '仅本地存储'}
                    </span>
                    <button
                      type="button"
                      disabled={
                        deletingKey ||
                        testingConnection ||
                        (!draft.gemini.apiKey.trim() &&
                          !draft.openai.apiKey.trim() &&
                          !settings.gemini.apiKey.trim() &&
                          !settings.openai.apiKey.trim())
                      }
                      onClick={() => void handleDeleteApiKey('all')}
                      title="一次性彻底清空 Gemini 与 OpenAI 全部已保存的 API Key"
                      className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-950/35 px-2 py-0.5 text-xs text-rose-200 transition hover:border-rose-400/60 hover:bg-rose-900/50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>清空全部密钥</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void window.copilotAPI.openConfigFolder()}
                      title="打开本地配置文件所在文件夹，可直接查看或手动删除已保存的密钥文件"
                      className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-[#0f172a] px-2 py-0.5 text-xs text-slate-300 transition hover:border-indigo-400/50 hover:text-white"
                    >
                      <FolderOpen className="h-3.5 w-3.5 text-amber-300" />
                      <span>打开保存目录</span>
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <input
                      type={showApiKey ? 'text' : 'password'}
                      value={providerConfig.apiKey}
                      onChange={(e) => updateProviderField(provider, 'apiKey', e.target.value)}
                      placeholder={providerMeta.keyPlaceholder}
                      className="w-full rounded-lg border border-white/15 bg-[#0f172a] px-3 py-2 pr-10 font-mono text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowApiKey((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                      title={showApiKey ? '隐藏 Key' : '显示 Key'}
                    >
                      {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={testingConnection || deletingKey}
                    onClick={() => void handleSaveAndTestApiKey()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {testingConnection ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    <span>{testingConnection ? '连接中...' : '保存'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={
                      deletingKey ||
                      testingConnection ||
                      (!providerConfig.apiKey.trim() && !settings[provider].apiKey.trim())
                    }
                    onClick={() => void handleDeleteApiKey(provider)}
                    title={`彻底删除 ${providerMeta.label} 本地配置文件与内存中的 API Key，防止泄露`}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-rose-500/45 bg-rose-600/20 px-3 py-2 text-sm font-medium text-rose-200 shadow-sm transition hover:bg-rose-600/35 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {deletingKey ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Trash2 className="h-4 w-4" />
                    )}
                    <span>删除</span>
                  </button>
                </div>

                {/* Deleted Key Confirmation Banner */}
                {deletedKeyNotice && (
                  <div className="flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-950/45 px-3 py-1.5 text-xs text-emerald-200">
                    <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span>{deletedKeyNotice}</span>
                  </div>
                )}

                {/* Live Connection Result Banner */}
                {!testingConnection && providerConfig.connectionStatus === 'connected' && (
                  <div className="flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-950/40 px-3 py-1.5 text-xs text-emerald-300">
                    <Wifi className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      已连接至 {providerMeta.label}（{providerConfig.model}）
                      {providerConfig.lastTestedLatencyMs
                        ? `，响应耗时 ${providerConfig.lastTestedLatencyMs}ms`
                        : ''}
                    </span>
                  </div>
                )}

                {!testingConnection &&
                  providerConfig.connectionStatus !== 'connected' &&
                  providerConfig.lastError && (
                    <div className="flex items-start gap-1.5 rounded-lg border border-rose-500/35 bg-rose-950/50 px-3 py-2 text-xs text-rose-200">
                      <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                      <span className="break-all">未连接：{providerConfig.lastError}</span>
                    </div>
                  )}
              </div>

              {/* Base URL */}
              <div className="space-y-1.5">
                <label className="font-medium text-slate-200">
                  自定义接口地址 <span className="text-xs text-slate-500">（可选，用于代理或中转）</span>
                </label>
                <input
                  type="text"
                  value={providerConfig.baseUrl}
                  onChange={(e) => updateProviderField(provider, 'baseUrl', e.target.value)}
                  placeholder={providerMeta.basePlaceholder}
                  className="w-full rounded-lg border border-white/15 bg-[#0f172a] px-3 py-2 font-mono text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
                />
              </div>

              {/* Context Window */}
              <div className="space-y-2 rounded-xl border border-white/10 bg-[#0d1424] p-3.5">
                <div className="flex items-center justify-between">
                  <label className="font-medium text-slate-100">滑动上下文轮数</label>
                  <span className="font-mono text-sm font-semibold text-indigo-300">
                    {draft.contextWindowTurns} 轮
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-slate-400">
                  生成回答时自动附带最近 N 句字幕作为背景，帮助 AI 理解面试官的连续追问；数值越小越快越省，推荐 4–6 轮
                </p>
                <input
                  type="range"
                  min={2}
                  max={12}
                  step={1}
                  value={draft.contextWindowTurns}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      contextWindowTurns: Number(e.target.value)
                    }))
                  }
                  className="w-full cursor-pointer"
                />
              </div>
            </>
          )}

          {/* TAB 2: AUDIO SOURCES */}
          {activeTab === 'audio' && (
            <>
              {/* Pre-start Language Selection */}
              <div className="space-y-2 rounded-xl border border-white/10 bg-[#0d1424] p-3.5">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-slate-100">音源识别语言（开始监听前手动指定）</div>
                    <div className="text-xs text-slate-400">
                      支持日语、中文、英语三种语言；开始监听前指定可显著提升识别准确率与断句适配性
                    </div>
                  </div>
                  {isListening && (
                    <span className="shrink-0 rounded bg-rose-500/20 px-2 py-0.5 text-xs text-rose-200">
                      监听中已锁定
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1">
                  {(
                    [
                      { id: 'ja', title: '日语', desc: '日语面试（推荐）' },
                      { id: 'zh', title: '中文', desc: '中文技术/业务面' },
                      { id: 'en', title: '英语', desc: '英语面试' }
                    ] as Array<{ id: AudioLanguage; title: string; desc: string }>
                  ).map((lang) => {
                    const selected = draft.audio.language === lang.id
                    return (
                      <button
                        key={lang.id}
                        type="button"
                        disabled={isListening}
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            audio: { ...prev.audio, language: lang.id }
                          }))
                        }
                        className={`rounded-xl border p-2.5 text-left transition ${
                          selected
                            ? 'border-sky-400/70 bg-sky-950/50 text-white'
                            : 'border-white/10 bg-[#0f172a] text-slate-300 hover:border-white/25'
                        } disabled:cursor-not-allowed disabled:opacity-60`}
                      >
                        <div className="font-semibold">{lang.title}</div>
                        <div className="mt-0.5 text-xs text-slate-400">{lang.desc}</div>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-slate-100">主监听声源（面试官语音）</div>
                  <div className="text-xs text-slate-400">
                    {isListening
                      ? '监听工作中已锁定声源与麦克风设置，请先停止监听后再切换'
                      : '选择要实时捕获与转写的 Windows 11 音频来源'}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {isListening && (
                    <span className="rounded bg-rose-500/20 px-2 py-0.5 text-xs text-rose-200">
                      监听中已锁定
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={isListening}
                    onClick={onRefreshAudioSources}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0f172a] px-3 py-1.5 text-[13px] text-slate-200 transition hover:border-sky-400/50 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshingSources ? 'animate-spin text-sky-400' : ''}`} />
                    <span>刷新声源</span>
                  </button>
                </div>
              </div>

              {/* Meeting Compatibility Guide for Teams / Google Meet / Zoom */}
              <div className="rounded-xl border border-sky-500/25 bg-sky-950/30 p-3 text-xs leading-relaxed text-sky-100">
                <div className="mb-1 font-semibold text-sky-300">
                  在线会议监听说明（Teams / Google Meet / Zoom）
                </div>
                <p className="text-slate-300">
                  已原生支持监听 Microsoft Teams、Google Meet（浏览器）与 Zoom 会议声音。推荐选择「全部会议与系统声音」或在下方直接点选已检测到的会议窗口；请确保会议软件中的「扬声器」与 Windows 11 当前默认播放设备一致，即可免装虚拟声卡直接收音。
                </p>
              </div>

              {/* Source Mode Selector */}
              <div className="space-y-2.5">
                {(
                  [
                    {
                      id: 'system-loopback',
                      title: '全部会议与系统声音（推荐）',
                      desc: '自动捕获 Teams / Google Meet / Zoom 等全部会议播放声音，免装虚拟声卡'
                    },
                    {
                      id: 'window-capture',
                      title: '指定在线会议窗口或屏幕',
                      desc: '从已检测到的 Teams / Google Meet / Zoom 窗口或显示器中选择监听目标'
                    },
                    {
                      id: 'input-device',
                      title: '指定音频输入 / 虚拟声卡设备',
                      desc: '适用于立体声混音、虚拟声卡或外接音频接口等自定义通道'
                    }
                  ] as const
                ).map((item) => {
                  const selected = draft.audio.mode === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={isListening}
                      onClick={() => handleAudioModeChange(item.id)}
                      className={`w-full rounded-xl border p-3 text-left transition ${
                        selected
                          ? 'border-sky-400/70 bg-sky-950/45 text-white'
                          : 'border-white/10 bg-[#0d1424] text-slate-300 hover:border-white/25'
                      } disabled:cursor-not-allowed disabled:opacity-60`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{item.title}</span>
                        {selected && (
                          <span className="shrink-0 rounded bg-sky-500/25 px-2 py-0.5 text-xs text-sky-200">
                            当前选择
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-xs text-slate-400">{item.desc}</div>
                    </button>
                  )
                })}
              </div>

              {/* Conditional dropdown for window-capture */}
              {draft.audio.mode === 'window-capture' && (
                <div className="space-y-2 rounded-xl border border-white/10 bg-[#0d1424] p-3.5">
                  <label className="font-medium text-slate-200">选择屏幕 / 会议窗口</label>
                  <select
                    value={draft.audio.captureSourceId}
                    disabled={isListening}
                    onChange={(e) => {
                      const found = captureSources.find((s) => s.id === e.target.value)
                      setDraft((prev) => ({
                        ...prev,
                        audio: {
                          ...prev.audio,
                          captureSourceId: e.target.value,
                          captureSourceName: found?.name || e.target.value
                        }
                      }))
                    }}
                    className="w-full rounded-lg border border-white/15 bg-[#0f172a] px-3 py-2 text-sm text-slate-100 focus:border-sky-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {captureSources.length === 0 ? (
                      <option value="">未检测到可用窗口（请点击右上角刷新）</option>
                    ) : (
                      captureSources.map((src) => (
                        <option key={src.id} value={src.id}>
                          [
                          {src.meetingApp === 'teams'
                            ? 'Teams 会议'
                            : src.meetingApp === 'meet'
                              ? 'Google Meet 会议'
                              : src.meetingApp === 'zoom'
                                ? 'Zoom 会议'
                                : src.kind === 'screen'
                                  ? '屏幕'
                                  : '窗口'}
                          ] {src.name}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}

              {/* Conditional dropdown for input-device */}
              {draft.audio.mode === 'input-device' && (
                <div className="space-y-2 rounded-xl border border-white/10 bg-[#0d1424] p-3.5">
                  <label className="font-medium text-slate-200">选择系统音频输入 / 虚拟声卡</label>
                  <select
                    value={draft.audio.inputDeviceId}
                    disabled={isListening}
                    onChange={(e) => {
                      const found = inputDevices.find((d) => d.deviceId === e.target.value)
                      setDraft((prev) => ({
                        ...prev,
                        audio: {
                          ...prev.audio,
                          inputDeviceId: e.target.value,
                          inputDeviceLabel: found?.label || '音频输入设备'
                        }
                      }))
                    }}
                    className="w-full rounded-lg border border-white/15 bg-[#0f172a] px-3 py-2 text-sm text-slate-100 focus:border-sky-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {inputDevices.length === 0 ? (
                      <option value="default">系统默认输入设备</option>
                    ) : (
                      inputDevices.map((dev) => (
                        <option key={dev.deviceId} value={dev.deviceId}>
                          {dev.label}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}

              {/* Secondary Channel: User Mic */}
              <div className="space-y-3 rounded-xl border border-white/10 bg-[#0d1424] p-3.5">
                <label className="flex cursor-pointer items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <Mic className="h-4 w-4 shrink-0 text-emerald-400" />
                    <div>
                      <div className="font-medium text-slate-100">
                        同时监听我的麦克风（双通道上下文）
                      </div>
                      <div className="text-xs text-slate-400">
                        可选：记录你自己的日语回答，让多轮追问的上下文更完整
                      </div>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={isListening}
                    checked={draft.audio.enableMic}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        audio: { ...prev.audio, enableMic: e.target.checked }
                      }))
                    }
                    className="h-4 w-4 accent-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </label>

                {draft.audio.enableMic && (
                  <div className="space-y-1.5 pt-1">
                    <label className="text-[13px] text-slate-300">选择麦克风设备</label>
                    <select
                      value={draft.audio.micDeviceId}
                      disabled={isListening}
                      onChange={(e) => {
                        const found = inputDevices.find((d) => d.deviceId === e.target.value)
                        setDraft((prev) => ({
                          ...prev,
                          audio: {
                            ...prev.audio,
                            micDeviceId: e.target.value,
                            micDeviceLabel: found?.label || '默认麦克风'
                          }
                        }))
                      }}
                      className="w-full rounded-lg border border-white/15 bg-[#0f172a] px-3 py-2 text-sm text-slate-100 focus:border-emerald-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {inputDevices.length === 0 ? (
                        <option value="default">默认麦克风</option>
                      ) : (
                        inputDevices.map((dev) => (
                          <option key={dev.deviceId} value={dev.deviceId}>
                            {dev.label}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                )}
              </div>

              {/* Speech-to-Text (ASR) Model Selection — Automatically linked to active AI Provider */}
              <div className="space-y-3 rounded-xl border border-white/10 bg-[#0d1424] p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-medium text-slate-100">语音转文字模型 (ASR)</div>
                    <div className="text-xs text-slate-400">
                      自动与「AI 引擎」联动，无需单独绑定 API Key
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="rounded-full border border-sky-400/40 bg-sky-500/15 px-2.5 py-0.5 text-xs font-medium text-sky-200">
                      {draft.activeProvider === 'gemini'
                        ? '联动：Google Gemini'
                        : '联动：OpenAI (GPT)'}
                    </span>
                    <button
                      type="button"
                      disabled={fetchingModels}
                      onClick={() => void handleFetchModels()}
                      title="拉取当前联动账号下可用的最新模型列表"
                      className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-[#0f172a] px-2 py-1 text-xs text-slate-300 transition hover:border-sky-400/50 hover:text-white disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${fetchingModels ? 'animate-spin text-sky-400' : ''}`}
                      />
                      <span>{fetchingModels ? '拉取中...' : '拉取账号可用模型'}</span>
                    </button>
                  </div>
                </div>

                {fetchModelsMsg && (
                  <p className="text-xs text-sky-300">{fetchModelsMsg}</p>
                )}

                {draft.activeProvider === 'gemini' && (() => {
                  const currentVal = draft.audio.geminiAsrModel ?? ''
                  const asrPresetIds = new Set<string>(GEMINI_ASR_MODEL_PRESETS.map((p) => p.id))
                  const fetchedAsrModels = (fetchedModelsMap.gemini ?? []).filter(
                    (m) => !asrPresetIds.has(m)
                  )
                  const isKnownAsr =
                    asrPresetIds.has(currentVal) || fetchedAsrModels.includes(currentVal)
                  return (
                    <div className="space-y-2">
                      <label className="text-[13px] font-medium text-slate-300">
                        Gemini 语音转写模型（自动使用 Gemini API Key）
                      </label>
                      <select
                        value={isKnownAsr ? currentVal : '__custom__'}
                        onChange={(e) => {
                          if (e.target.value !== '__custom__') {
                            setDraft((prev) => ({
                              ...prev,
                              audio: { ...prev.audio, geminiAsrModel: e.target.value }
                            }))
                          }
                        }}
                        className="w-full rounded-lg border border-white/15 bg-[#0f172a] px-3 py-2 text-sm text-slate-100 focus:border-sky-400 focus:outline-none"
                      >
                        <optgroup label="推荐语音转写模型">
                          {GEMINI_ASR_MODEL_PRESETS.map((p) => (
                            <option key={p.id || 'auto'} value={p.id}>
                              {p.label}
                            </option>
                          ))}
                        </optgroup>
                        {fetchedAsrModels.length > 0 && (
                          <optgroup label="账号实时拉取的模型">
                            {fetchedAsrModels.map((modelId) => (
                              <option key={modelId} value={modelId}>
                                {modelId}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {!isKnownAsr && (
                          <option value="__custom__">自定义模型：{currentVal}</option>
                        )}
                      </select>
                      <input
                        type="text"
                        value={currentVal}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            audio: { ...prev.audio, geminiAsrModel: e.target.value }
                          }))
                        }
                        placeholder="留空自动使用极速模型，或输入自定义 Gemini 模型名"
                        className="w-full rounded-lg border border-white/15 bg-[#0f172a] px-3 py-1.5 font-mono text-sm text-slate-100 placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                      />
                    </div>
                  )
                })()}

                {draft.activeProvider === 'openai' && (() => {
                  const currentVal = draft.audio.openaiAsrModel || 'gpt-4o-mini-transcribe'
                  const asrPresetIds = new Set<string>(OPENAI_ASR_MODEL_PRESETS.map((p) => p.id))
                  // Sort audio/transcribe/whisper models first so ASR models are immediately visible
                  const fetchedAsrModels = (fetchedModelsMap.openai ?? [])
                    .filter((m) => !asrPresetIds.has(m))
                    .sort((a, b) => {
                      const score = (id: string): number =>
                        /transcribe|whisper|audio|realtime/i.test(id) ? 0 : 1
                      return score(a) - score(b) || a.localeCompare(b)
                    })
                  const isKnownAsr =
                    asrPresetIds.has(currentVal) || fetchedAsrModels.includes(currentVal)
                  return (
                    <div className="space-y-2">
                      <label className="text-[13px] font-medium text-slate-300">
                        OpenAI 语音转写模型（自动使用 OpenAI API Key）
                      </label>
                      <select
                        value={isKnownAsr ? currentVal : '__custom__'}
                        onChange={(e) => {
                          if (e.target.value !== '__custom__') {
                            setDraft((prev) => ({
                              ...prev,
                              audio: { ...prev.audio, openaiAsrModel: e.target.value }
                            }))
                          }
                        }}
                        className="w-full rounded-lg border border-white/15 bg-[#0f172a] px-3 py-2 text-sm text-slate-100 focus:border-sky-400 focus:outline-none"
                      >
                        <optgroup label="推荐语音转写模型">
                          {OPENAI_ASR_MODEL_PRESETS.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label}
                            </option>
                          ))}
                        </optgroup>
                        {fetchedAsrModels.length > 0 && (
                          <optgroup label="账号实时拉取的模型">
                            {fetchedAsrModels.map((modelId) => (
                              <option key={modelId} value={modelId}>
                                {modelId}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {!isKnownAsr && (
                          <option value="__custom__">自定义模型：{currentVal}</option>
                        )}
                      </select>
                      <input
                        type="text"
                        value={currentVal}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            audio: { ...prev.audio, openaiAsrModel: e.target.value }
                          }))
                        }
                        placeholder="或输入自定义 OpenAI 语音转写模型名"
                        className="w-full rounded-lg border border-white/15 bg-[#0f172a] px-3 py-1.5 font-mono text-sm text-slate-100 placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                      />
                    </div>
                  )
                })()}
              </div>
            </>
          )}

          {/* TAB 3: PRE-INTERVIEW CONTEXT LIBRARY */}
          {activeTab === 'context' && (
            <>
              {importError && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-950/70 px-3 py-2 text-[13px] text-rose-200">
                  {importError}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="font-medium text-slate-200">
                  {draft.workMode === 'meeting' ? '会议主题 / 参会对象' : '目标公司 / 面试轮次'}
                </label>
                <input
                  type="text"
                  value={draft.context.targetCompany}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      context: { ...prev.context, targetCompany: e.target.value }
                    }))
                  }
                  placeholder={
                    draft.workMode === 'meeting'
                      ? '例：支付系统重构评审会 · 与日本客户研发团队'
                      : '例：某科技公司 · 一面技术面试（高级后端工程师）'
                  }
                  className="w-full rounded-lg border border-white/15 bg-[#0f172a] px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
                />
              </div>

              {/* Resume / Project Context */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-medium text-slate-200">
                    {draft.workMode === 'meeting' ? '项目背景 / 个人负责范围' : '个人简历 / 职务经历书'}
                    <span className="ml-1.5 text-xs text-slate-500">
                      ({draft.context.resume.length} 字)
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() => handleImportFile('resume')}
                    className="inline-flex items-center gap-1 rounded-md bg-indigo-600/30 px-2.5 py-1 text-[13px] text-indigo-200 transition hover:bg-indigo-600/45"
                  >
                    <FileUp className="h-3.5 w-3.5" />
                    <span>导入 PDF / 文本</span>
                  </button>
                </div>
                {draft.context.resumeFileName && (
                  <div className="text-xs text-emerald-400">
                    已导入：{draft.context.resumeFileName}
                  </div>
                )}
                <textarea
                  rows={5}
                  value={draft.context.resume}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      context: { ...prev.context, resume: e.target.value }
                    }))
                  }
                  placeholder="粘贴中文或日文版个人简历/职务经历书，或点击右上角导入文件…"
                  className="w-full resize-y rounded-lg border border-white/15 bg-[#0f172a] p-3 text-sm leading-relaxed text-slate-100 placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
                />
              </div>

              {/* JD / Meeting Agenda */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-medium text-slate-200">
                    {draft.workMode === 'meeting' ? '会议议程 / 需求要点' : '目标岗位描述（招聘要求）'}
                    <span className="ml-1.5 text-xs text-slate-500">
                      ({draft.context.jd.length} 字)
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() => handleImportFile('jd')}
                    className="inline-flex items-center gap-1 rounded-md bg-indigo-600/30 px-2.5 py-1 text-[13px] text-indigo-200 transition hover:bg-indigo-600/45"
                  >
                    <FileUp className="h-3.5 w-3.5" />
                    <span>导入 PDF / 文本</span>
                  </button>
                </div>
                {draft.context.jdFileName && (
                  <div className="text-xs text-emerald-400">
                    已导入：{draft.context.jdFileName}
                  </div>
                )}
                <textarea
                  rows={4}
                  value={draft.context.jd}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      context: { ...prev.context, jd: e.target.value }
                    }))
                  }
                  placeholder="粘贴目标岗位的职责内容、必备技能、加分项等…"
                  className="w-full resize-y rounded-lg border border-white/15 bg-[#0f172a] p-3 text-sm leading-relaxed text-slate-100 placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
                />
              </div>

              {/* Custom Glossary */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-medium text-slate-200">
                    高频专有名词 / 自定义词表
                    <span className="ml-1 text-xs text-slate-500">
                      （默认内置日本 IT / 网络 / 安全 / AWS 常用词）
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        context: { ...prev.context, glossary: DEFAULT_IT_GLOSSARY }
                      }))
                    }
                    className="inline-flex shrink-0 items-center gap-1 text-xs text-indigo-300 hover:text-indigo-200"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>恢复默认 IT 词表</span>
                  </button>
                </div>
                <textarea
                  rows={4}
                  value={draft.context.glossary}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      context: { ...prev.context, glossary: e.target.value }
                    }))
                  }
                  placeholder="例：VPC、Transit Gateway、IAM、WAF、Zero Trust、要件定義、障害対応等"
                  className="w-full resize-y rounded-lg border border-white/15 bg-[#0f172a] p-3 text-sm leading-relaxed text-slate-100 placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
                />
              </div>

              {/* System Prompt Preview / Edit (Interview & Meeting IT Prompts) */}
              <div className="rounded-xl border border-white/10 bg-[#0d1424] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowPromptEditor((v) => !v)}
                    className="font-medium text-slate-200 hover:text-white"
                  >
                    {showPromptEditor
                      ? '▼ 收起内置 IT 面试 / 会议系统提示词'
                      : '▶ 查看/自定义内置 IT 面试 / 会议系统提示词'}
                  </button>
                  {showPromptEditor && (
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((prev) =>
                          promptEditorTab === 'meeting'
                            ? { ...prev, meetingSystemPrompt: DEFAULT_MEETING_SYSTEM_PROMPT }
                            : { ...prev, systemPrompt: DEFAULT_SYSTEM_PROMPT }
                        )
                      }
                      className="inline-flex items-center gap-1 text-[13px] text-indigo-300 hover:text-indigo-200"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>恢复默认</span>
                    </button>
                  )}
                </div>
                {showPromptEditor && (
                  <div className="mt-2.5 space-y-2">
                    <div className="flex items-center gap-1.5">
                      {(
                        [
                          { id: 'interview', label: 'IT 面试系统提示词' },
                          { id: 'meeting', label: 'IT 会议系统提示词' }
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setPromptEditorTab(tab.id)}
                          className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                            promptEditorTab === tab.id
                              ? 'bg-indigo-600/35 text-indigo-100 ring-1 ring-indigo-400/50'
                              : 'bg-[#0f172a] text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                    <textarea
                      rows={10}
                      value={
                        promptEditorTab === 'meeting'
                          ? draft.meetingSystemPrompt
                          : draft.systemPrompt
                      }
                      onChange={(e) => {
                        const val = e.target.value
                        setDraft((prev) =>
                          promptEditorTab === 'meeting'
                            ? { ...prev, meetingSystemPrompt: val }
                            : { ...prev, systemPrompt: val }
                        )
                      }}
                      className="w-full rounded-lg border border-white/15 bg-[#0f172a] p-2.5 font-mono text-[13px] leading-relaxed text-slate-200 focus:border-indigo-400 focus:outline-none"
                    />
                  </div>
                )}
              </div>
            </>
          )}

          {/* TAB 4: WINDOW & SHORTCUTS */}
          {activeTab === 'window' && (
            <>
              <div className="space-y-2.5">
                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#0d1424] px-3.5 py-3">
                  <div>
                    <div className="font-medium text-slate-100">共享屏幕防捕获（防录屏保护）</div>
                    <div className="text-xs text-slate-400">
                      启用 Windows 11 系统级防捕获保护，Teams / Google Meet / Zoom 共享屏幕时对方完全不可见
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={draft.appearance.contentProtection}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        appearance: { ...prev.appearance, contentProtection: e.target.checked }
                      }))
                    }
                    className="h-4 w-4 shrink-0 accent-emerald-500"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#0d1424] px-3.5 py-3">
                  <div>
                    <div className="font-medium text-slate-100">悬浮窗置顶在最前</div>
                    <div className="text-xs text-slate-400">
                      默认关闭；也可点击顶部工具栏设定按钮左侧的图钉按钮一键开启/关闭
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={draft.appearance.alwaysOnTop}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        appearance: { ...prev.appearance, alwaysOnTop: e.target.checked }
                      }))
                    }
                    className="h-4 w-4 shrink-0 accent-sky-500"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#0d1424] px-3.5 py-3">
                  <div>
                    <div className="font-medium text-slate-100">Windows 任务栏隐身</div>
                    <div className="text-xs text-slate-400">
                      不在底部任务栏显示图标，仅保留右下角系统托盘入口
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={draft.appearance.skipTaskbar}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        appearance: { ...prev.appearance, skipTaskbar: e.target.checked }
                      }))
                    }
                    className="h-4 w-4 shrink-0 accent-indigo-500"
                  />
                </label>
              </div>

              {/* Opacity, Layout & Font Size */}
              <div className="space-y-4 rounded-xl border border-white/10 bg-[#0d1424] p-3.5">
                <div className="space-y-2">
                  <span className="font-medium text-slate-200">窗口分栏布局</span>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'vertical', label: '上下分栏' },
                        { id: 'horizontal', label: '左右并排' }
                      ] as Array<{ id: LayoutMode; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            appearance: { ...prev.appearance, layoutMode: opt.id }
                          }))
                        }
                        className={`rounded-lg py-2 text-[13px] font-medium transition ${
                          (draft.appearance.layoutMode || 'vertical') === opt.id
                            ? 'bg-indigo-600/35 text-indigo-100 ring-1 ring-indigo-400/50'
                            : 'bg-[#11192c] text-slate-400 hover:bg-[#19233c] hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-200">浮窗背景半透明度</span>
                    <span className="font-mono font-semibold text-indigo-300">
                      {Math.round(draft.appearance.opacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={100}
                    step={2}
                    value={Math.round(draft.appearance.opacity * 100)}
                    onChange={(e) => {
                      const nextOpacity = Number(e.target.value) / 100
                      setDraft((prev) => ({
                        ...prev,
                        appearance: { ...prev.appearance, opacity: nextOpacity }
                      }))
                    }}
                    className="w-full cursor-pointer"
                  />
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>20%（高透视）</span>
                    <span>默认 100% 不透明（设置页始终不透明）</span>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-200">正文字体大小</span>
                    <span className="font-mono font-semibold text-indigo-300">
                      {draftFontPx}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={13}
                    max={26}
                    step={1}
                    value={draftFontPx}
                    onChange={(e) => {
                      const px = Number(e.target.value)
                      const tier: FontSizeOption = px <= 15 ? 'sm' : px >= 19 ? 'lg' : 'md'
                      setDraft((prev) => ({
                        ...prev,
                        appearance: {
                          ...prev.appearance,
                          fontSize: tier,
                          fontSizePx: px
                        }
                      }))
                    }}
                    className="w-full cursor-pointer"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'sm', label: '小 (15px)', px: 15 },
                        { id: 'md', label: '中 (17px · 默认)', px: 17 },
                        { id: 'lg', label: '大 (20px)', px: 20 }
                      ] as { id: FontSizeOption; label: string; px: number }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            appearance: {
                              ...prev.appearance,
                              fontSize: opt.id,
                              fontSizePx: opt.px
                            }
                          }))
                        }
                        className={`rounded-lg py-1.5 text-[13px] font-medium transition ${
                          draftFontPx === opt.px
                            ? 'bg-indigo-600/35 text-indigo-100 ring-1 ring-indigo-400/50'
                            : 'bg-[#11192c] text-slate-400 hover:bg-[#19233c] hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Shortcuts status */}
              <div className="space-y-2 rounded-xl border border-white/10 bg-[#0d1424] p-3.5">
                <div className="font-medium text-slate-200">全局快捷键状态</div>
                <div className="space-y-2 text-[13px]">
                  {[
                    {
                      keys: 'Ctrl + \\',
                      label: '一键显示 / 隐藏悬浮窗',
                      ok: runtimeInfo?.shortcuts.toggleOverlay
                    }
                  ].map((sc) => (
                    <div
                      key={sc.keys}
                      className="flex items-center justify-between rounded-lg bg-[#0f172a] px-3 py-2"
                    >
                      <span className="text-slate-300">{sc.label}</span>
                      <div className="flex items-center gap-2">
                        <kbd className="rounded border border-white/15 bg-white/5 px-2 py-0.5 font-mono text-xs text-slate-200">
                          {sc.keys}
                        </kbd>
                        <span
                          className={`text-xs ${
                            sc.ok ? 'text-emerald-400' : 'text-amber-400'
                          }`}
                        >
                          {sc.ok ? '已注册' : '冲突'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between border-t border-white/10 bg-[#0b1120] px-4 py-3">
          <span className="text-[13px] text-slate-400">
            {savedFlag ? '配置已加密保存到本地' : '返回浮窗后自动恢复半透明视图'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/15 bg-[#11192c] px-3.5 py-1.5 text-sm text-slate-200 transition hover:bg-[#19233c]"
            >
              返回
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-60"
            >
              {savedFlag ? <Check className="h-4 w-4" /> : null}
              <span>{saving ? '保存中...' : savedFlag ? '已保存' : '保存配置'}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}
