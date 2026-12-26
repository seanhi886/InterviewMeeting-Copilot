import { app, BrowserWindow, desktopCapturer, dialog, ipcMain, shell } from 'electron'
import { basename } from 'path'
import {
  clearProviderApiKey,
  getConfigFilePath,
  getSettings,
  isEncryptionAvailable,
  patchAppearance,
  patchAudioSettings,
  patchPreferences,
  saveSettings,
  updateProviderConfig
} from './store'
import { parseDocumentFile } from './pdfParser'
import { fetchProviderModels, testProviderConnection } from './llmTest'
import {
  clearAsrSessionCache,
  transcribeAudioSegment,
  translateSubtitleToChinese
} from './asrService'
import { cancelActiveAiAnswer, generateAiAnswer } from './llmService'
import type {
  AppSettings,
  AppearanceSettings,
  AudioSourceSettings,
  CaptureSourceItem,
  FetchModelsResponse,
  GenerateAnswerRequest,
  GenerateAnswerResponse,
  ImportDocumentResult,
  LLMProvider,
  PreferencePatch,
  ProviderConfig,
  RuntimeInfo,
  ShortcutStatus,
  TestConnectionResponse,
  TranscribeSegmentRequest,
  TranscribeSegmentResponse
} from '@shared/types'

interface IpcDependencies {
  getMainWindow: () => BrowserWindow | null
  applyAppearanceToWindow: (win: BrowserWindow, appearance: AppearanceSettings) => void
  getShortcutStatus: () => ShortcutStatus
  refreshTrayMenu: () => void
  setPendingCaptureSourceId: (sourceId: string) => void
}

export function registerIpcHandlers(deps: IpcDependencies): void {
  ipcMain.handle('settings:get', (): AppSettings => {
    return getSettings()
  })

  ipcMain.handle('settings:save', (_event, next: AppSettings): AppSettings => {
    const saved = saveSettings(next)
    const win = deps.getMainWindow()
    if (win && !win.isDestroyed()) {
      deps.applyAppearanceToWindow(win, saved.appearance)
    }
    deps.refreshTrayMenu()
    return saved
  })

  ipcMain.handle(
    'llm:save-and-test-provider',
    async (
      _event,
      provider: LLMProvider,
      config: ProviderConfig
    ): Promise<TestConnectionResponse> => {
      // Persist credentials first so the user's API key & model are always saved locally
      updateProviderConfig(provider, {
        ...config,
        connectionStatus: 'disconnected',
        lastError: undefined
      })

      const check = await testProviderConnection(provider, config)

      const updatedSettings = updateProviderConfig(provider, {
        ...config,
        connectionStatus: check.ok ? 'connected' : 'disconnected',
        lastTestedLatencyMs: check.latencyMs,
        lastError: check.ok ? undefined : check.error
      })

      return {
        ok: check.ok,
        latencyMs: check.latencyMs,
        error: check.error,
        settings: updatedSettings
      }
    }
  )

  ipcMain.handle(
    'llm:clear-api-key',
    (_event, provider: LLMProvider | 'all'): AppSettings => {
      cancelActiveAiAnswer()
      clearAsrSessionCache(provider === 'all' ? undefined : provider)
      return clearProviderApiKey(provider)
    }
  )

  ipcMain.handle(
    'llm:fetch-models',
    async (
      _event,
      provider: LLMProvider,
      config: ProviderConfig
    ): Promise<FetchModelsResponse> => {
      return fetchProviderModels(provider, config)
    }
  )

  ipcMain.handle('preferences:update', (_event, patch: PreferencePatch): AppSettings => {
    return patchPreferences(patch)
  })

  ipcMain.handle('appearance:update', (_event, patch: Partial<AppearanceSettings>): AppSettings => {
    const saved = patchAppearance(patch)
    const win = deps.getMainWindow()
    if (win && !win.isDestroyed()) {
      deps.applyAppearanceToWindow(win, saved.appearance)
    }
    deps.refreshTrayMenu()
    return saved
  })

  ipcMain.handle('audio:update', (_event, patch: Partial<AudioSourceSettings>): AppSettings => {
    return patchAudioSettings(patch)
  })

  ipcMain.handle('audio:prepare-capture-source', (_event, sourceId: string): void => {
    deps.setPendingCaptureSourceId(sourceId || '')
  })

  ipcMain.handle(
    'asr:transcribe',
    async (_event, req: TranscribeSegmentRequest): Promise<TranscribeSegmentResponse> => {
      return transcribeAudioSegment(req)
    }
  )

  ipcMain.handle('asr:translate-zh', async (_event, text: string): Promise<string | undefined> => {
    return translateSubtitleToChinese(text)
  })

  ipcMain.handle(
    'llm:generate-answer',
    async (event, req: GenerateAnswerRequest): Promise<GenerateAnswerResponse> => {
      return generateAiAnswer(req, (update) => {
        if (!event.sender.isDestroyed()) {
          event.sender.send('llm:answer-stream', update)
        }
      })
    }
  )

  ipcMain.handle('llm:cancel-answer', (): void => {
    cancelActiveAiAnswer()
  })

  ipcMain.handle('audio:list-capture-sources', async (): Promise<CaptureSourceItem[]> => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen', 'window'],
        thumbnailSize: { width: 0, height: 0 }
      })

      const detectMeetingApp = (name: string): CaptureSourceItem['meetingApp'] => {
        if (/microsoft teams|\bteams\b/i.test(name)) return 'teams'
        if (/google meet|^meet\s*[-–—]|\bmeet\.google\.com\b/i.test(name)) return 'meet'
        if (/zoom meeting|zoom workplace|\bzoom\b/i.test(name)) return 'zoom'
        return undefined
      }

      const items: CaptureSourceItem[] = sources
        .filter((src) => src.name && src.name.trim().length > 0 && src.name !== '日语面试 AI 提词器')
        .map((src) => {
          const kind: 'screen' | 'window' = src.id.startsWith('screen:') ? 'screen' : 'window'
          return {
            id: src.id,
            name: src.name,
            kind,
            meetingApp: kind === 'window' ? detectMeetingApp(src.name) : undefined
          }
        })

      // Prioritize detected Teams / Google Meet / Zoom meeting windows at the top
      items.sort((a, b) => {
        const rank = (x: CaptureSourceItem): number => {
          if (x.meetingApp) return 0
          if (x.kind === 'screen') return 1
          return 2
        }
        return rank(a) - rank(b)
      })

      return items
    } catch (err) {
      console.warn('[ipc] Failed to list capture sources:', err)
      return []
    }
  })

  ipcMain.handle('runtime:info', (): RuntimeInfo => {
    return {
      platform: process.platform,
      encryptionAvailable: isEncryptionAvailable(),
      shortcuts: deps.getShortcutStatus()
    }
  })

  ipcMain.handle('config:open-folder', (): void => {
    shell.showItemInFolder(getConfigFilePath())
  })

  ipcMain.handle('document:import', async (_event, title?: string): Promise<ImportDocumentResult> => {
    const win = deps.getMainWindow()
    const options: Electron.OpenDialogOptions = {
      title: title || '选择简历或岗位 JD 文件',
      properties: ['openFile'],
      filters: [
        { name: '文档文件 (PDF / TXT / Markdown)', extensions: ['pdf', 'txt', 'md'] },
        { name: '所有文件', extensions: ['*'] }
      ]
    }
    const result = win && !win.isDestroyed()
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)

    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true }
    }

    const filePath = result.filePaths[0]
    try {
      const content = await parseDocumentFile(filePath)
      return {
        fileName: basename(filePath),
        content
      }
    } catch (err) {
      return {
        fileName: basename(filePath),
        error: err instanceof Error ? err.message : '文件解析失败'
      }
    }
  })

  ipcMain.handle('window:hide', (): void => {
    const win = deps.getMainWindow()
    if (win && !win.isDestroyed()) {
      win.hide()
    }
  })

  ipcMain.handle('window:toggle-maximize', (): boolean => {
    const win = deps.getMainWindow()
    if (!win || win.isDestroyed()) return false
    if (win.isMaximized()) {
      win.unmaximize()
      return false
    }
    win.maximize()
    return true
  })

  ipcMain.handle('window:is-maximized', (): boolean => {
    const win = deps.getMainWindow()
    if (!win || win.isDestroyed()) return false
    return win.isMaximized()
  })

  ipcMain.handle('app:close', (): void => {
    app.quit()
  })
}
