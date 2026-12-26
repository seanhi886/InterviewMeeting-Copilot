export type LLMProvider = 'gemini' | 'openai'
export type WorkMode = 'interview' | 'meeting'
export type AnswerStyle = 'casual' | 'formal'
export type ThinkingLevel = 'off' | 'low' | 'medium' | 'high' | 'xhigh'
export type ConnectionStatus = 'connected' | 'disconnected'
export type TriggerMode = 'manual' | 'vad'
export type FontSizeOption = 'sm' | 'md' | 'lg'
export type LayoutMode = 'vertical' | 'horizontal'
export type AudioSourceMode = 'system-loopback' | 'window-capture' | 'input-device'
export type AudioLanguage = 'ja' | 'zh' | 'en'

export interface ProviderConfig {
  apiKey: string
  model: string
  baseUrl: string
  thinkingLevel: ThinkingLevel
  connectionStatus: ConnectionStatus
  lastTestedLatencyMs?: number
  lastError?: string
}

export interface ContextDocs {
  targetCompany: string
  resume: string
  resumeFileName: string
  jd: string
  jdFileName: string
  glossary: string
}

export interface AppearanceSettings {
  opacity: number
  fontSize: FontSizeOption
  fontSizePx: number
  layoutMode: LayoutMode
  contentProtection: boolean
  alwaysOnTop: boolean
  skipTaskbar: boolean
  showChineseTranslation: boolean
  showAiChineseTranslation: boolean
}

export interface AudioSourceSettings {
  mode: AudioSourceMode
  language: AudioLanguage
  geminiAsrModel: string
  openaiAsrModel: string
  captureSourceId: string
  captureSourceName: string
  inputDeviceId: string
  inputDeviceLabel: string
  enableMic: boolean
  micDeviceId: string
  micDeviceLabel: string
}

export interface AppSettings {
  activeProvider: LLMProvider
  workMode: WorkMode
  answerLanguage: AudioLanguage
  answerStyle: AnswerStyle
  gemini: ProviderConfig
  openai: ProviderConfig
  triggerMode: TriggerMode
  contextWindowTurns: number
  enablePromptCaching: boolean
  systemPrompt: string
  meetingSystemPrompt: string
  context: ContextDocs
  appearance: AppearanceSettings
  audio: AudioSourceSettings
}

export interface TestConnectionResponse {
  ok: boolean
  latencyMs?: number
  error?: string
  settings: AppSettings
}

export interface FetchModelsResponse {
  ok: boolean
  models: string[]
  error?: string
}

export interface CaptureSourceItem {
  id: string
  name: string
  kind: 'screen' | 'window'
  meetingApp?: 'teams' | 'meet' | 'zoom'
}

export interface TranscriptItem {
  id: string
  speaker: 'interviewer' | 'user'
  sourceLabel: string
  language: AudioLanguage
  text: string
  textZh?: string
  timestamp: string
  createdAt: number
  isTranscribing?: boolean
  latencyMs?: number
}

export interface AiAnswerItem {
  id: string
  transcriptId: string
  questionText: string
  language: AudioLanguage
  style?: AnswerStyle
  intent: string
  phrase: string
  phraseZh?: string
  timestamp: string
  isLoading?: boolean
  error?: string
  modelUsed?: string
}

export interface TranscribeSegmentRequest {
  wavBytes: Uint8Array
  language: AudioLanguage
  speaker: 'interviewer' | 'user'
  previousContext?: string
}

export interface TranscribeSegmentResponse {
  ok: boolean
  text?: string
  textZh?: string
  needsAsyncZh?: boolean
  engine?: string
  latencyMs?: number
  error?: string
}

export interface GenerateAnswerRequest {
  answerId: string
  selectedTranscript: TranscriptItem
  recentTranscripts: TranscriptItem[]
}

export interface AnswerStreamUpdate {
  answerId: string
  intent: string
  phrase: string
  phraseZh?: string
  modelUsed?: string
}

export interface GenerateAnswerResponse {
  ok: boolean
  aborted?: boolean
  intent?: string
  phrase?: string
  phraseZh?: string
  modelUsed?: string
  error?: string
}

export interface ShortcutStatus {
  toggleOverlay: boolean
}

export interface ImportDocumentResult {
  canceled?: boolean
  fileName?: string
  content?: string
  error?: string
}

export interface RuntimeInfo {
  platform: string
  encryptionAvailable: boolean
  shortcuts: ShortcutStatus
}

export type PreferencePatch = Partial<
  Pick<AppSettings, 'workMode' | 'answerLanguage' | 'answerStyle'>
>

export interface CopilotAPI {
  getSettings: () => Promise<AppSettings>
  saveSettings: (settings: AppSettings) => Promise<AppSettings>
  updatePreferences: (patch: PreferencePatch) => Promise<AppSettings>
  saveAndTestProvider: (
    provider: LLMProvider,
    config: ProviderConfig
  ) => Promise<TestConnectionResponse>
  clearProviderApiKey: (provider: LLMProvider | 'all') => Promise<AppSettings>
  fetchProviderModels: (
    provider: LLMProvider,
    config: ProviderConfig
  ) => Promise<FetchModelsResponse>
  updateAppearance: (patch: Partial<AppearanceSettings>) => Promise<AppSettings>
  updateAudioSettings: (patch: Partial<AudioSourceSettings>) => Promise<AppSettings>
  listAudioCaptureSources: () => Promise<CaptureSourceItem[]>
  prepareAudioCaptureSource: (sourceId: string) => Promise<void>
  transcribeAudioSegment: (req: TranscribeSegmentRequest) => Promise<TranscribeSegmentResponse>
  translateSubtitleToChinese: (text: string) => Promise<string | undefined>
  generateAiAnswer: (req: GenerateAnswerRequest) => Promise<GenerateAnswerResponse>
  cancelAiAnswer: () => Promise<void>
  getRuntimeInfo: () => Promise<RuntimeInfo>
  openConfigFolder: () => Promise<void>
  importDocument: (title?: string) => Promise<ImportDocumentResult>
  hideWindow: () => Promise<void>
  toggleMaximizeWindow: () => Promise<boolean>
  isWindowMaximized: () => Promise<boolean>
  closeApp: () => Promise<void>
  onShortcutEvent: (callback: (action: 'toggle-settings') => void) => () => void
  onSettingsUpdated: (callback: (settings: AppSettings) => void) => () => void
  onWindowMaximizedChange: (callback: (maximized: boolean) => void) => () => void
  onAnswerStreamUpdate: (callback: (update: AnswerStreamUpdate) => void) => () => void
}
