import { contextBridge, ipcRenderer } from 'electron'
import type {
  AnswerStreamUpdate,
  AppSettings,
  AppearanceSettings,
  AudioSourceSettings,
  CopilotAPI,
  GenerateAnswerRequest,
  LLMProvider,
  PreferencePatch,
  ProviderConfig,
  TranscribeSegmentRequest
} from '@shared/types'

const api: CopilotAPI = {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (settings: AppSettings) => ipcRenderer.invoke('settings:save', settings),
  updatePreferences: (patch: PreferencePatch) => ipcRenderer.invoke('preferences:update', patch),
  saveAndTestProvider: (provider: LLMProvider, config: ProviderConfig) =>
    ipcRenderer.invoke('llm:save-and-test-provider', provider, config),
  clearProviderApiKey: (provider: LLMProvider | 'all') =>
    ipcRenderer.invoke('llm:clear-api-key', provider),
  fetchProviderModels: (provider: LLMProvider, config: ProviderConfig) =>
    ipcRenderer.invoke('llm:fetch-models', provider, config),
  updateAppearance: (patch: Partial<AppearanceSettings>) => ipcRenderer.invoke('appearance:update', patch),
  updateAudioSettings: (patch: Partial<AudioSourceSettings>) => ipcRenderer.invoke('audio:update', patch),
  listAudioCaptureSources: () => ipcRenderer.invoke('audio:list-capture-sources'),
  prepareAudioCaptureSource: (sourceId: string) =>
    ipcRenderer.invoke('audio:prepare-capture-source', sourceId),
  transcribeAudioSegment: (req: TranscribeSegmentRequest) =>
    ipcRenderer.invoke('asr:transcribe', req),
  translateSubtitleToChinese: (text: string) => ipcRenderer.invoke('asr:translate-zh', text),
  generateAiAnswer: (req: GenerateAnswerRequest) => ipcRenderer.invoke('llm:generate-answer', req),
  cancelAiAnswer: () => ipcRenderer.invoke('llm:cancel-answer'),
  getRuntimeInfo: () => ipcRenderer.invoke('runtime:info'),
  openConfigFolder: () => ipcRenderer.invoke('config:open-folder'),
  importDocument: (title?: string) => ipcRenderer.invoke('document:import', title),
  hideWindow: () => ipcRenderer.invoke('window:hide'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('window:toggle-maximize'),
  isWindowMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  closeApp: () => ipcRenderer.invoke('app:close'),
  onShortcutEvent: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, action: 'toggle-settings'): void => {
      callback(action)
    }
    ipcRenderer.on('shortcut:action', handler)
    return () => {
      ipcRenderer.removeListener('shortcut:action', handler)
    }
  },
  onSettingsUpdated: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, settings: AppSettings): void => {
      callback(settings)
    }
    ipcRenderer.on('settings:updated', handler)
    return () => {
      ipcRenderer.removeListener('settings:updated', handler)
    }
  },
  onWindowMaximizedChange: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, maximized: boolean): void => {
      callback(maximized)
    }
    ipcRenderer.on('window:maximized-changed', handler)
    return () => {
      ipcRenderer.removeListener('window:maximized-changed', handler)
    }
  },
  onAnswerStreamUpdate: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, update: AnswerStreamUpdate): void => {
      callback(update)
    }
    ipcRenderer.on('llm:answer-stream', handler)
    return () => {
      ipcRenderer.removeListener('llm:answer-stream', handler)
    }
  }
}

contextBridge.exposeInMainWorld('copilotAPI', api)
