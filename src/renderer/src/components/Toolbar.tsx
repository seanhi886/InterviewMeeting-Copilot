import React, { useEffect, useRef, useState } from 'react'
import {
  Columns2,
  Eye,
  Maximize2,
  Mic,
  Minimize2,
  Minus,
  Pin,
  PinOff,
  Rows2,
  Settings,
  ShieldCheck,
  ShieldOff,
  Square,
  Trash2,
  Type,
  X
} from 'lucide-react'
import type { AppearanceSettings, WorkMode } from '@shared/types'

interface ToolbarProps {
  isListening: boolean
  elapsedSeconds: number
  workMode: WorkMode
  appearance: AppearanceSettings
  settingsOpen: boolean
  isMaximized: boolean
  onSelectWorkMode: (mode: WorkMode) => void
  onToggleListen: () => void
  onClearContext: () => void
  onToggleLayoutMode: () => void
  onToggleAlwaysOnTop: () => void
  onToggleSettings: () => void
  onToggleContentProtection: () => void
  onOpacityChange: (opacity: number) => void
  onFontSizePxChange: (fontSizePx: number) => void
  onHideWindow: () => void
  onToggleMaximize: () => void
  onCloseApp: () => void
}

function formatTimer(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60)
  const secs = totalSeconds % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

const OPACITY_PRESETS = [0.35, 0.6, 0.8, 1]

const FONT_SIZE_PRESETS = [
  { id: 'sm', label: '小', px: 15 },
  { id: 'md', label: '中', px: 17 },
  { id: 'lg', label: '大', px: 20 }
] as const

function getFontTierLabel(px: number): string {
  if (px <= 15) return '小'
  if (px >= 19) return '大'
  return '中'
}

export const Toolbar: React.FC<ToolbarProps> = ({
  isListening,
  elapsedSeconds,
  workMode,
  appearance,
  settingsOpen,
  isMaximized,
  onSelectWorkMode,
  onToggleListen,
  onClearContext,
  onToggleLayoutMode,
  onToggleAlwaysOnTop,
  onToggleSettings,
  onToggleContentProtection,
  onOpacityChange,
  onFontSizePxChange,
  onHideWindow,
  onToggleMaximize,
  onCloseApp
}) => {
  const [openPopover, setOpenPopover] = useState<'none' | 'opacity' | 'font'>('none')
  const popoverGroupRef = useRef<HTMLDivElement | null>(null)
  const currentFontPx = appearance.fontSizePx || 17

  useEffect(() => {
    if (openPopover === 'none') return
    const handlePointerDown = (event: MouseEvent): void => {
      if (
        popoverGroupRef.current &&
        event.target instanceof Node &&
        !popoverGroupRef.current.contains(event.target)
      ) {
        setOpenPopover('none')
      }
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpenPopover('none')
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [openPopover])

  return (
    <header
      className={`drag-region relative flex items-center justify-between gap-2 border-b border-white/10 px-3 py-2.5 ${
        settingsOpen ? 'bg-[#0b1120]' : 'bg-slate-900/40'
      }`}
    >
      {/* Left: Working status dot (Green = Idle, Red = Working) + Timer + Interview/Meeting Mode */}
      <div className="flex min-w-0 items-center gap-2 pl-0.5">
        <span
          title={isListening ? '工作状态（正在监听会议声源）' : '非工作状态（待机中）'}
          className={`inline-flex h-3 w-3 shrink-0 rounded-full transition-all duration-200 ${
            isListening
              ? 'animate-pulse bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.95)] ring-2 ring-rose-400/35'
              : 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)] ring-2 ring-emerald-400/25'
          }`}
        />
        <span
          className={`rounded-md px-2 py-0.5 font-mono text-xs ${
            isListening
              ? 'bg-rose-500/20 text-rose-200 ring-1 ring-rose-400/40'
              : 'bg-white/10 text-slate-300'
          }`}
          title="会议监听计时器"
        >
          {formatTimer(elapsedSeconds)}
        </span>

        {/* Compact Interview / Meeting Mode Switch */}
        <div
          className="no-drag flex items-center rounded-lg border border-white/15 bg-black/30 p-0.5"
          title="切换工作场景：面试模式（候选人视角）或会议模式（在职同事/负责人视角）"
        >
          {(
            [
              { id: 'interview', label: '面试' },
              { id: 'meeting', label: '会议' }
            ] as const
          ).map((m) => {
            const active = workMode === m.id
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectWorkMode(m.id)}
                className={`rounded-md px-2 py-0.5 text-xs font-medium transition ${
                  active
                    ? m.id === 'meeting'
                      ? 'bg-teal-500/35 text-teal-100 ring-1 ring-teal-400/50'
                      : 'bg-indigo-500/40 text-indigo-100 ring-1 ring-indigo-400/50'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {m.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Right: Interactive action controls */}
      <div className="no-drag flex items-center gap-1">
        <button
          type="button"
          onClick={onToggleListen}
          title={isListening ? '停止监听' : '开始监听会议声音'}
          className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-[13px] font-medium transition ${
            isListening
              ? 'bg-rose-500/25 text-rose-200 ring-1 ring-rose-400/50 hover:bg-rose-500/35'
              : 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/40 hover:bg-emerald-500/30'
          }`}
        >
          {isListening ? <Square className="h-3.5 w-3.5 fill-current" /> : <Mic className="h-3.5 w-3.5" />}
          <span className="hidden sm:inline">{isListening ? '停止' : '监听'}</span>
        </button>

        <button
          type="button"
          onClick={onClearContext}
          title="清空全部字幕与 AI 回答"
          className="rounded-lg p-1.5 text-slate-300 transition hover:bg-white/15 hover:text-white"
        >
          <Trash2 className="h-4 w-4" />
        </button>

        <div className="mx-0.5 h-4 w-px bg-white/15" />

        <button
          type="button"
          onClick={onToggleContentProtection}
          title={
            appearance.contentProtection
              ? '防录屏/防共享已开启（点击关闭）'
              : '防录屏/防共享已关闭（点击开启）'
          }
          className={`rounded-lg p-1.5 transition ${
            appearance.contentProtection
              ? 'text-emerald-400 hover:bg-emerald-500/20'
              : 'text-amber-400 hover:bg-amber-500/20'
          }`}
        >
          {appearance.contentProtection ? (
            <ShieldCheck className="h-4 w-4" />
          ) : (
            <ShieldOff className="h-4 w-4" />
          )}
        </button>

        {/* Opacity & Font Size Popovers (dismiss cleanly on outside click or Escape) */}
        <div ref={popoverGroupRef} className="flex items-center gap-1">
          {/* Opacity Popover */}
          <div className="relative">
          <button
            type="button"
            onClick={() => setOpenPopover((v) => (v === 'opacity' ? 'none' : 'opacity'))}
            title={`调节透明度（当前 ${Math.round(appearance.opacity * 100)}%）`}
            className={`flex items-center gap-1 rounded-lg px-1.5 py-1 font-mono text-xs transition ${
              openPopover === 'opacity'
                ? 'bg-indigo-500/30 text-indigo-100 ring-1 ring-indigo-400/50'
                : 'text-slate-300 hover:bg-white/15 hover:text-white'
            }`}
          >
            <Eye className="h-4 w-4" />
            <span className="hidden md:inline">{Math.round(appearance.opacity * 100)}%</span>
          </button>

          {openPopover === 'opacity' && (
            <div className="absolute right-0 top-10 z-40 w-56 rounded-xl border border-white/15 bg-slate-900 p-3.5 shadow-2xl">
              <div className="mb-2 flex items-center justify-between text-[13px] text-slate-200">
                <span>界面半透明度</span>
                <span className="font-mono font-semibold text-indigo-300">
                  {Math.round(appearance.opacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={20}
                max={100}
                step={2}
                value={Math.round(appearance.opacity * 100)}
                onChange={(e) => onOpacityChange(Number(e.target.value) / 100)}
                className="w-full cursor-pointer"
              />
              <div className="mt-2.5 grid grid-cols-4 gap-1">
                {OPACITY_PRESETS.map((preset) => {
                  const active = Math.abs(appearance.opacity - preset) < 0.03
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => onOpacityChange(preset)}
                      className={`rounded py-1 font-mono text-xs transition ${
                        active
                          ? 'bg-indigo-500/35 text-indigo-100 ring-1 ring-indigo-400/50'
                          : 'bg-white/5 text-slate-400 hover:bg-white/10 hover:text-slate-200'
                      }`}
                    >
                      {Math.round(preset * 100)}%
                    </button>
                  )
                })}
              </div>
              <p className="mt-2 text-xs text-slate-400">
                打开设置中心时自动切换为 100% 不透明
              </p>
            </div>
          )}
        </div>

        {/* Font Size Popover (3 presets + free slider) */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenPopover((v) => (v === 'font' ? 'none' : 'font'))}
            title={`调节字体大小（当前 ${currentFontPx} 像素 · ${getFontTierLabel(currentFontPx)}）`}
            className={`flex items-center gap-0.5 rounded-lg px-1.5 py-1 text-xs font-semibold transition ${
              openPopover === 'font'
                ? 'bg-indigo-500/30 text-indigo-100 ring-1 ring-indigo-400/50'
                : 'text-slate-300 hover:bg-white/15 hover:text-white'
            }`}
          >
            <Type className="h-3.5 w-3.5" />
            <span>{getFontTierLabel(currentFontPx)}</span>
          </button>

          {openPopover === 'font' && (
            <div className="absolute right-0 top-10 z-40 w-56 rounded-xl border border-white/15 bg-slate-900 p-3.5 shadow-2xl">
              <div className="mb-2 flex items-center justify-between text-[13px] text-slate-200">
                <span>正文字体大小</span>
                <span className="font-mono font-semibold text-indigo-300">
                  {currentFontPx} ({getFontTierLabel(currentFontPx)})
                </span>
              </div>
              <input
                type="range"
                min={13}
                max={26}
                step={1}
                value={currentFontPx}
                onChange={(e) => onFontSizePxChange(Number(e.target.value))}
                className="w-full cursor-pointer"
              />
              <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                {FONT_SIZE_PRESETS.map((preset) => {
                  const active = currentFontPx === preset.px
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onFontSizePxChange(preset.px)}
                      className={`rounded py-1 text-xs font-medium transition ${
                        active
                          ? 'bg-indigo-500/35 text-indigo-100 ring-1 ring-indigo-400/50'
                          : 'bg-white/5 text-slate-400 hover:bg-white/10 hover:text-slate-200'
                      }`}
                    >
                      {preset.label} ({preset.px})
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>
        </div>

        {/* One-click Vertical / Horizontal Layout Toggle */}
        <button
          type="button"
          onClick={onToggleLayoutMode}
          title={
            appearance.layoutMode === 'horizontal'
              ? '当前左右并排显示（点击切换为上下分栏）'
              : '当前上下分栏显示（点击切换为左右并排）'
          }
          className={`rounded-lg p-1.5 transition ${
            appearance.layoutMode === 'horizontal'
              ? 'bg-indigo-500/25 text-indigo-200 ring-1 ring-indigo-400/50 hover:bg-indigo-500/35'
              : 'text-slate-300 hover:bg-white/15 hover:text-white'
          }`}
        >
          {appearance.layoutMode === 'horizontal' ? (
            <Rows2 className="h-4 w-4" />
          ) : (
            <Columns2 className="h-4 w-4" />
          )}
        </button>

        {/* One-click Always-on-Top Pin button directly to the left of Settings */}
        <button
          type="button"
          onClick={onToggleAlwaysOnTop}
          title={
            appearance.alwaysOnTop
              ? '当前已置顶在最前（点击取消置顶）'
              : '当前未置顶（点击置顶在最前）'
          }
          className={`rounded-lg p-1.5 transition ${
            appearance.alwaysOnTop
              ? 'bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/50 hover:bg-sky-500/35'
              : 'text-slate-300 hover:bg-white/15 hover:text-white'
          }`}
        >
          {appearance.alwaysOnTop ? (
            <Pin className="h-4 w-4" />
          ) : (
            <PinOff className="h-4 w-4" />
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setOpenPopover('none')
            onToggleSettings()
          }}
          title="打开设置中心（界面自动变为不透明）"
          className={`rounded-lg p-1.5 transition ${
            settingsOpen
              ? 'bg-indigo-500/35 text-indigo-100 ring-1 ring-indigo-400/50'
              : 'text-slate-200 hover:bg-white/15 hover:text-white'
          }`}
        >
          <Settings className="h-4 w-4" />
        </button>

        <div className="mx-0.5 h-4 w-px bg-white/15" />

        <button
          type="button"
          onClick={onHideWindow}
          title="隐藏到系统托盘 (Ctrl+\)"
          className="rounded-lg p-1.5 text-slate-300 transition hover:bg-white/15 hover:text-white"
        >
          <Minus className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onToggleMaximize}
          title={isMaximized ? '还原窗口大小' : '最大化窗口'}
          className="rounded-lg p-1.5 text-slate-300 transition hover:bg-white/15 hover:text-white"
        >
          {isMaximized ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </button>

        <button
          type="button"
          onClick={onCloseApp}
          title="退出应用"
          className="rounded-lg p-1.5 text-slate-300 transition hover:bg-rose-500/25 hover:text-rose-200"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </header>
  )
}
