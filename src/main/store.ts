import Store from 'electron-store'
import { safeStorage } from 'electron'
import {
  DEFAULT_IT_GLOSSARY,
  DEFAULT_MEETING_SYSTEM_PROMPT,
  DEFAULT_SYSTEM_PROMPT
} from '@shared/prompts'
import type {
  AppSettings,
  AppearanceSettings,
  AudioSourceSettings,
  LLMProvider,
  PreferencePatch,
  ProviderConfig
} from '@shared/types'

interface WindowBounds {
  x?: number
  y?: number
  width: number
  height: number
}

interface StoreSchema {
  schemaVersion: number
  settings: AppSettings
  windowBounds: WindowBounds
}

const CURRENT_SCHEMA_VERSION = 7
const ENC_PREFIX = 'dpapi:'

export const FONT_PRESET_PX = {
  sm: 15,
  md: 17,
  lg: 20
} as const

export const DEFAULT_SETTINGS: AppSettings = {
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
    fontSizePx: FONT_PRESET_PX.md,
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

const store = new Store<StoreSchema>({
  name: 'copilot-config',
  clearInvalidConfig: true,
  defaults: {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    settings: DEFAULT_SETTINGS,
    windowBounds: {
      width: 640,
      height: 740
    }
  }
})

// Upgrade existing local config smoothly to latest defaults
const storedSchemaVersion = store.get('schemaVersion') ?? 1
if (storedSchemaVersion < CURRENT_SCHEMA_VERSION) {
  const existing = store.get('settings') as (Partial<AppSettings> & { activeProvider?: string }) | undefined
  if (existing) {
    const legacyGeminiModels = new Set(['gemini-2.5-flash', 'gemini-2.5-pro'])
    const legacyOpenaiModels = new Set(['gpt-4o-mini', 'gpt-4o', 'gpt-5-mini', 'gpt-5.4-mini'])
    const validProvider: LLMProvider =
      existing.activeProvider === 'openai' ? 'openai' : 'gemini'

    // Use explicit whitelisted fields during migration so deprecated providers (e.g. deepseek) are scrubbed from disk immediately
    const migratedSettings: AppSettings = {
      activeProvider: validProvider,
      workMode: existing.workMode === 'meeting' ? 'meeting' : 'interview',
      answerLanguage:
        existing.answerLanguage === 'zh' || existing.answerLanguage === 'en'
          ? existing.answerLanguage
          : 'ja',
      answerStyle: existing.answerStyle === 'formal' ? 'formal' : 'casual',
      triggerMode: existing.triggerMode === 'vad' ? 'vad' : 'manual',
      contextWindowTurns: existing.contextWindowTurns ?? DEFAULT_SETTINGS.contextWindowTurns,
      enablePromptCaching: existing.enablePromptCaching ?? DEFAULT_SETTINGS.enablePromptCaching,
      systemPrompt:
        storedSchemaVersion < 7 ? DEFAULT_SYSTEM_PROMPT : (existing.systemPrompt || DEFAULT_SYSTEM_PROMPT),
      meetingSystemPrompt:
        storedSchemaVersion < 7
          ? DEFAULT_MEETING_SYSTEM_PROMPT
          : (existing.meetingSystemPrompt || DEFAULT_MEETING_SYSTEM_PROMPT),
      gemini: {
        ...DEFAULT_SETTINGS.gemini,
        ...(existing.gemini ?? {}),
        model:
          !existing.gemini?.model || legacyGeminiModels.has(existing.gemini.model)
            ? DEFAULT_SETTINGS.gemini.model
            : existing.gemini.model
      },
      openai: {
        ...DEFAULT_SETTINGS.openai,
        ...(existing.openai ?? {}),
        model:
          !existing.openai?.model || legacyOpenaiModels.has(existing.openai.model)
            ? DEFAULT_SETTINGS.openai.model
            : existing.openai.model
      },
      context: {
        ...DEFAULT_SETTINGS.context,
        ...(existing.context ?? {}),
        glossary: existing.context?.glossary?.trim()
          ? existing.context.glossary
          : DEFAULT_IT_GLOSSARY
      },
      appearance: {
        ...DEFAULT_SETTINGS.appearance,
        ...(existing.appearance ?? {}),
        opacity: storedSchemaVersion < 2 ? 1 : (existing.appearance?.opacity ?? 1),
        alwaysOnTop: storedSchemaVersion < 3 ? false : (existing.appearance?.alwaysOnTop ?? false),
        fontSize: storedSchemaVersion < 3 ? 'md' : (existing.appearance?.fontSize ?? 'md'),
        fontSizePx:
          storedSchemaVersion < 3
            ? FONT_PRESET_PX.md
            : (existing.appearance?.fontSizePx ?? FONT_PRESET_PX.md)
      },
      audio: {
        ...DEFAULT_SETTINGS.audio,
        ...(existing.audio ?? {}),
        captureSourceName:
          !existing.audio?.captureSourceName ||
          existing.audio.captureSourceName.includes('WASAPI')
            ? DEFAULT_SETTINGS.audio.captureSourceName
            : existing.audio.captureSourceName
      }
    }
    store.set('settings', migratedSettings)
  }
  store.set('schemaVersion', CURRENT_SCHEMA_VERSION)
}

function encryptSecret(plain: string): string {
  if (!plain) return ''
  try {
    if (safeStorage.isEncryptionAvailable()) {
      const buf = safeStorage.encryptString(plain)
      return `${ENC_PREFIX}${buf.toString('base64')}`
    }
  } catch (err) {
    console.warn('[store] safeStorage encrypt failed, falling back:', err)
  }
  return plain
}

function decryptSecret(stored: string): string {
  if (!stored) return ''
  if (stored.startsWith(ENC_PREFIX)) {
    try {
      if (safeStorage.isEncryptionAvailable()) {
        const buf = Buffer.from(stored.slice(ENC_PREFIX.length), 'base64')
        return safeStorage.decryptString(buf)
      }
    } catch (err) {
      console.warn('[store] safeStorage decrypt failed:', err)
      return ''
    }
  }
  return stored
}

function mergeSettings(raw: Partial<AppSettings> | undefined): AppSettings {
  const validProvider: LLMProvider = raw?.activeProvider === 'openai' ? 'openai' : 'gemini'
  // Explicitly construct whitelisted fields so deprecated keys (e.g. legacy providers) are never carried forward on disk
  return {
    activeProvider: validProvider,
    workMode: raw?.workMode === 'meeting' ? 'meeting' : 'interview',
    answerLanguage:
      raw?.answerLanguage === 'zh' || raw?.answerLanguage === 'en' ? raw.answerLanguage : 'ja',
    answerStyle: raw?.answerStyle === 'formal' ? 'formal' : 'casual',
    gemini: {
      ...DEFAULT_SETTINGS.gemini,
      ...(raw?.gemini ?? {})
    },
    openai: {
      ...DEFAULT_SETTINGS.openai,
      ...(raw?.openai ?? {})
    },
    triggerMode: raw?.triggerMode === 'vad' ? 'vad' : 'manual',
    contextWindowTurns: raw?.contextWindowTurns ?? DEFAULT_SETTINGS.contextWindowTurns,
    enablePromptCaching: raw?.enablePromptCaching ?? DEFAULT_SETTINGS.enablePromptCaching,
    systemPrompt: raw?.systemPrompt ?? DEFAULT_SETTINGS.systemPrompt,
    meetingSystemPrompt: raw?.meetingSystemPrompt ?? DEFAULT_SETTINGS.meetingSystemPrompt,
    context: {
      ...DEFAULT_SETTINGS.context,
      ...(raw?.context ?? {})
    },
    appearance: {
      ...DEFAULT_SETTINGS.appearance,
      ...(raw?.appearance ?? {})
    },
    audio: {
      ...DEFAULT_SETTINGS.audio,
      ...(raw?.audio ?? {})
    }
  }
}

export function getSettings(): AppSettings {
  const raw = store.get('settings')
  const merged = mergeSettings(raw)
  return {
    ...merged,
    gemini: {
      ...merged.gemini,
      apiKey: decryptSecret(merged.gemini.apiKey)
    },
    openai: {
      ...merged.openai,
      apiKey: decryptSecret(merged.openai.apiKey)
    }
  }
}

export function saveSettings(next: AppSettings): AppSettings {
  const merged = mergeSettings(next)
  const clampedOpacity = Math.min(1, Math.max(0.2, Number(merged.appearance.opacity) || 1))
  const clampedFontSizePx = Math.min(
    26,
    Math.max(13, Math.round(Number(merged.appearance.fontSizePx) || FONT_PRESET_PX.md))
  )
  const derivedFontSize =
    clampedFontSizePx <= 15 ? 'sm' : clampedFontSizePx >= 19 ? 'lg' : 'md'

  const sanitized: AppSettings = {
    ...merged,
    contextWindowTurns: Math.min(20, Math.max(1, Math.round(Number(merged.contextWindowTurns) || 6))),
    appearance: {
      ...merged.appearance,
      opacity: clampedOpacity,
      fontSize: derivedFontSize,
      fontSizePx: clampedFontSizePx
    }
  }

  const persisted: AppSettings = {
    ...sanitized,
    gemini: {
      ...sanitized.gemini,
      apiKey: encryptSecret(sanitized.gemini.apiKey.trim())
    },
    openai: {
      ...sanitized.openai,
      apiKey: encryptSecret(sanitized.openai.apiKey.trim())
    }
  }

  store.set('settings', persisted)
  return getSettings()
}

export function updateProviderConfig(provider: LLMProvider, config: ProviderConfig): AppSettings {
  const current = getSettings()
  return saveSettings({
    ...current,
    activeProvider: provider,
    [provider]: {
      ...current[provider],
      ...config
    }
  })
}

export function clearProviderApiKey(target: LLMProvider | 'all'): AppSettings {
  const current = getSettings()
  const wipe = (cfg: ProviderConfig): ProviderConfig => ({
    ...cfg,
    apiKey: '',
    connectionStatus: 'disconnected',
    lastTestedLatencyMs: undefined,
    lastError: undefined
  })

  return saveSettings({
    ...current,
    gemini: target === 'all' || target === 'gemini' ? wipe(current.gemini) : current.gemini,
    openai: target === 'all' || target === 'openai' ? wipe(current.openai) : current.openai
  })
}

export function patchPreferences(patch: PreferencePatch): AppSettings {
  const current = getSettings()
  return saveSettings({
    ...current,
    ...patch
  })
}

export function patchAppearance(patch: Partial<AppearanceSettings>): AppSettings {
  const current = getSettings()
  return saveSettings({
    ...current,
    appearance: {
      ...current.appearance,
      ...patch
    }
  })
}

export function patchAudioSettings(patch: Partial<AudioSourceSettings>): AppSettings {
  const current = getSettings()
  return saveSettings({
    ...current,
    audio: {
      ...current.audio,
      ...patch
    }
  })
}

export function getWindowBounds(): WindowBounds {
  return store.get('windowBounds')
}

export function saveWindowBounds(bounds: WindowBounds): void {
  store.set('windowBounds', bounds)
}

export function isEncryptionAvailable(): boolean {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

export function getConfigFilePath(): string {
  return store.path
}
