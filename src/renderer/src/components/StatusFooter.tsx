import React from 'react'
import { ShieldCheck, ShieldOff } from 'lucide-react'
import type { AppSettings, LLMProvider } from '@shared/types'

interface StatusFooterProps {
  settings: AppSettings
  settingsOpen: boolean
  onOpenSettings: (tab: 'engine' | 'audio' | 'context' | 'window') => void
}

const PROVIDER_SHORT: Record<LLMProvider, string> = {
  gemini: 'Gemini',
  openai: 'GPT'
}

export const StatusFooter: React.FC<StatusFooterProps> = ({
  settings,
  settingsOpen,
  onOpenSettings
}) => {
  const providerLabel = PROVIDER_SHORT[settings.activeProvider]
  const activeConfig = settings[settings.activeProvider]
  const activeModel = activeConfig.model || '未选择模型'
  const isConnected = activeConfig.connectionStatus === 'connected'
  const docsCount = [settings.context.resume.trim(), settings.context.jd.trim()].filter(Boolean).length

  return (
    <footer
      className={`flex items-center justify-between gap-2 border-t border-white/10 px-3 py-2 text-xs text-slate-300 ${
        settingsOpen ? 'bg-[#0b1120]' : 'bg-slate-900/40'
      }`}
    >
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={() => onOpenSettings('engine')}
          className="inline-flex max-w-[235px] items-center gap-1.5 truncate rounded bg-white/10 px-2 py-0.5 text-slate-100 transition hover:bg-white/15"
          title={`点击配置 AI 引擎（当前：${isConnected ? '已连接' : '未连接'}）`}
        >
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              isConnected ? 'bg-emerald-400' : 'bg-rose-400'
            }`}
          />
          <span className="truncate font-mono">
            {providerLabel}: {activeModel}
          </span>
          <span className={`shrink-0 text-[11px] ${isConnected ? 'text-emerald-300' : 'text-rose-300'}`}>
            {isConnected ? '已连接' : '未连接'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onOpenSettings('context')}
          className="hidden items-center gap-1 rounded bg-white/10 px-2 py-0.5 text-slate-200 transition hover:bg-white/15 sm:inline-flex"
        >
          <span>资料 {docsCount}/2</span>
        </button>
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        <span
          className={`inline-flex items-center gap-1 ${
            settings.appearance.contentProtection ? 'text-emerald-400' : 'text-amber-400'
          }`}
        >
          {settings.appearance.contentProtection ? (
            <ShieldCheck className="h-3.5 w-3.5" />
          ) : (
            <ShieldOff className="h-3.5 w-3.5" />
          )}
          <span>{settings.appearance.contentProtection ? '防共享隐身中' : '防共享关闭'}</span>
        </span>
        <span className="hidden font-mono text-slate-400 sm:inline">Ctrl+\ 显隐</span>
      </div>
    </footer>
  )
}
