import {
  app,
  BrowserWindow,
  desktopCapturer,
  globalShortcut,
  Menu,
  nativeImage,
  screen,
  session,
  Tray
} from 'electron'
import { join } from 'path'
import { getSettings, getWindowBounds, patchAppearance, saveWindowBounds } from './store'
import { registerIpcHandlers } from './ipc'
import type { AppearanceSettings, LayoutMode, ShortcutStatus } from '@shared/types'

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let isQuitting = false
let appliedLayoutMode: LayoutMode | null = null
let pendingCaptureSourceId = ''
const rememberedSizeByLayout: Partial<Record<LayoutMode, { width: number; height: number }>> = {}

const shortcutStatus: ShortcutStatus = {
  toggleOverlay: false
}

function createTrayIcon(): Electron.NativeImage {
  // Minimal 16x16 indigo badge icon embedded as SVG data URL (no external binary dependency)
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
      <rect x="2" y="2" width="28" height="28" rx="8" fill="#4f46e5"/>
      <path d="M9 11h14M16 11v11M11 22h10" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round"/>
      <circle cx="23.5" cy="9.5" r="2.5" fill="#34d399"/>
    </svg>
  `.trim()
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
  return nativeImage.createFromDataURL(dataUrl).resize({ width: 16, height: 16 })
}

const MIN_SIZE_BY_LAYOUT: Record<LayoutMode, { width: number; height: number }> = {
  vertical: { width: 620, height: 560 },
  horizontal: { width: 1020, height: 540 }
}

function getEffectiveMinSize(
  layout: LayoutMode,
  workAreaWidth: number,
  workAreaHeight: number
): { width: number; height: number } {
  const base = MIN_SIZE_BY_LAYOUT[layout]
  return {
    width: Math.min(base.width, Math.max(460, workAreaWidth - 24)),
    height: Math.min(base.height, Math.max(420, workAreaHeight - 24))
  }
}

function applyAppearanceToWindow(win: BrowserWindow, appearance: AppearanceSettings): void {
  // Windows 11 WDA_EXCLUDEFROMCAPTURE: completely hides overlay from screen sharing & capture
  win.setContentProtection(appearance.contentProtection)
  // 'screen-saver' level keeps the overlay above fullscreen Zoom / Meet / Teams windows when enabled
  if (appearance.alwaysOnTop) {
    win.setAlwaysOnTop(true, 'screen-saver')
  } else {
    win.setAlwaysOnTop(false)
  }
  win.setSkipTaskbar(appearance.skipTaskbar)
  // Keep native window opacity at 1 so text stays crisp while CSS backdrop handles adjustable
  // semi-transparency (and switches to 100% opaque immediately when Settings is open).
  win.setOpacity(1)

  const nextLayout = appearance.layoutMode || 'vertical'
  const currentBounds = win.getBounds()
  const display = screen.getDisplayMatching(currentBounds)
  const { x: waX, y: waY, width: waW, height: waH } = display.workArea
  const minSize = getEffectiveMinSize(nextLayout, waW, waH)

  // Always enforce layout-aware minimum window dimensions to prevent squished UI
  win.setMinimumSize(minSize.width, minSize.height)

  // Never override bounds while maximized — layout still updates seamlessly inside the maximized frame
  if (!win.isMaximized()) {
    // Smartly adjust window dimensions when switching between vertical (上下) and horizontal (左右)
    if (appliedLayoutMode !== null && appliedLayoutMode !== nextLayout) {
      rememberedSizeByLayout[appliedLayoutMode] = {
        width: currentBounds.width,
        height: currentBounds.height
      }

      const fallbackSize =
        nextLayout === 'horizontal'
          ? { width: Math.min(1080, waW - 40), height: Math.min(640, waH - 40) }
          : { width: Math.min(640, waW - 40), height: Math.min(740, waH - 40) }

      const targetSize = rememberedSizeByLayout[nextLayout] ?? fallbackSize
      const clampedWidth = Math.max(minSize.width, Math.min(targetSize.width, waW - 24))
      const clampedHeight = Math.max(minSize.height, Math.min(targetSize.height, waH - 24))

      const clampedX = Math.max(waX, Math.min(currentBounds.x, waX + waW - clampedWidth))
      const clampedY = Math.max(waY, Math.min(currentBounds.y, waY + waH - clampedHeight))

      win.setBounds(
        {
          x: Math.round(clampedX),
          y: Math.round(clampedY),
          width: Math.round(clampedWidth),
          height: Math.round(clampedHeight)
        },
        true
      )
    } else if (currentBounds.width < minSize.width || currentBounds.height < minSize.height) {
      const clampedWidth = Math.max(minSize.width, currentBounds.width)
      const clampedHeight = Math.max(minSize.height, currentBounds.height)
      const clampedX = Math.max(waX, Math.min(currentBounds.x, waX + waW - clampedWidth))
      const clampedY = Math.max(waY, Math.min(currentBounds.y, waY + waH - clampedHeight))
      win.setBounds(
        {
          x: Math.round(clampedX),
          y: Math.round(clampedY),
          width: Math.round(clampedWidth),
          height: Math.round(clampedHeight)
        },
        false
      )
    }
  }
  appliedLayoutMode = nextLayout
}

function toggleWindowVisibility(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isVisible()) {
    mainWindow.hide()
  } else {
    mainWindow.show()
    mainWindow.focus()
  }
}

function ensureWindowVisibleAndNotify(action: 'toggle-settings'): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (!mainWindow.isVisible()) {
    mainWindow.show()
  }
  mainWindow.webContents.send('shortcut:action', action)
}

function refreshTrayMenu(): void {
  if (!tray) return
  const settings = getSettings()
  const contextMenu = Menu.buildFromTemplate([
    {
      label: mainWindow?.isVisible() ? '隐藏悬浮窗 (Ctrl+\\)' : '显示悬浮窗 (Ctrl+\\)',
      click: () => toggleWindowVisibility()
    },
    { type: 'separator' },
    {
      label: settings.appearance.contentProtection ? '✓ 防录屏/防共享已开启' : '开启防录屏/防共享保护',
      click: () => {
        const updated = patchAppearance({
          contentProtection: !settings.appearance.contentProtection
        })
        if (mainWindow && !mainWindow.isDestroyed()) {
          applyAppearanceToWindow(mainWindow, updated.appearance)
          mainWindow.webContents.send('settings:updated', updated)
        }
        refreshTrayMenu()
      }
    },
    {
      label: '打开设置中心',
      click: () => ensureWindowVisibleAndNotify('toggle-settings')
    },
    { type: 'separator' },
    {
      label: '退出提词器',
      click: () => {
        isQuitting = true
        app.quit()
      }
    }
  ])
  tray.setContextMenu(contextMenu)
}

function setupTray(): void {
  if (tray) return
  tray = new Tray(createTrayIcon())
  tray.setToolTip('日语面试 AI 提词器 (Ctrl+\\ 显示/隐藏)')
  tray.on('click', () => toggleWindowVisibility())
  refreshTrayMenu()
}

function registerGlobalShortcuts(): void {
  globalShortcut.unregisterAll()

  shortcutStatus.toggleOverlay = globalShortcut.register('CommandOrControl+\\', () => {
    toggleWindowVisibility()
    refreshTrayMenu()
  })
}

function createMainWindow(): void {
  const settings = getSettings()
  const savedBounds = getWindowBounds()

  // Ensure initial position and dimensions respect layout minimum bounds
  const initialLayout = settings.appearance.layoutMode || 'vertical'
  const primaryDisplay = screen.getPrimaryDisplay()
  const { width: screenW, height: screenH } = primaryDisplay.workAreaSize
  const initialMin = getEffectiveMinSize(initialLayout, screenW, screenH)
  const defaultW = initialLayout === 'horizontal' ? 1080 : 640
  const defaultH = initialLayout === 'horizontal' ? 640 : 740
  const width = Math.max(initialMin.width, Math.min(savedBounds.width || defaultW, screenW - 24))
  const height = Math.max(initialMin.height, Math.min(savedBounds.height || defaultH, screenH - 24))
  const defaultX = Math.max(20, screenW - width - 28)
  const defaultY = 48

  const x =
    typeof savedBounds.x === 'number' && savedBounds.x >= -width + 80 && savedBounds.x <= screenW - 80
      ? savedBounds.x
      : defaultX
  const y =
    typeof savedBounds.y === 'number' && savedBounds.y >= 0 && savedBounds.y <= screenH - 80
      ? savedBounds.y
      : defaultY

  mainWindow = new BrowserWindow({
    x,
    y,
    width,
    height,
    minWidth: initialMin.width,
    minHeight: initialMin.height,
    frame: false,
    transparent: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    resizable: true,
    maximizable: true,
    fullscreenable: false,
    alwaysOnTop: settings.appearance.alwaysOnTop,
    skipTaskbar: settings.appearance.skipTaskbar,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  // Prevent unintended popup windows or navigation away from local app UI
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL
    if (devUrl && targetUrl.startsWith(devUrl)) return
    if (targetUrl.startsWith('file://')) return
    event.preventDefault()
  })

  applyAppearanceToWindow(mainWindow, settings.appearance)

  let boundsTimer: ReturnType<typeof setTimeout> | null = null
  const scheduleSaveBounds = (): void => {
    if (boundsTimer) clearTimeout(boundsTimer)
    boundsTimer = setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isMaximized()) {
        saveWindowBounds(mainWindow.getBounds())
      }
    }, 300)
  }

  mainWindow.on('move', scheduleSaveBounds)
  mainWindow.on('resize', scheduleSaveBounds)
  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:maximized-changed', true)
  })
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:maximized-changed', false)
  })
  mainWindow.on('show', () => refreshTrayMenu())
  mainWindow.on('hide', () => refreshTrayMenu())

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault()
      mainWindow?.hide()
    }
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

const gotSingleLock = app.requestSingleInstanceLock()
if (!gotSingleLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (!mainWindow.isVisible()) mainWindow.show()
      mainWindow.focus()
    }
  })

  app.whenReady().then(() => {
    // Enforce least-privilege media permissions inside our local desktop app
    session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
      return permission === 'media'
    })
    session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
      callback(permission === 'media' || permission === 'display-capture')
    })

    // Enable native Windows 11 WASAPI Loopback capture when renderer calls getDisplayMedia()
    // Always pair audio: 'loopback' with a screen source on Windows 11 for reliable Teams / Google Meet / Zoom audio capture
    session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
      try {
        const screens = await desktopCapturer.getSources({
          types: ['screen'],
          thumbnailSize: { width: 0, height: 0 }
        })
        const matchedScreen = pendingCaptureSourceId.startsWith('screen:')
          ? screens.find((s) => s.id === pendingCaptureSourceId)
          : undefined
        const targetScreen = matchedScreen || screens[0]

        if (!targetScreen) {
          callback({})
          return
        }
        callback({ video: targetScreen, audio: 'loopback' })
      } catch (err) {
        console.error('[main] setDisplayMediaRequestHandler failed:', err)
        callback({})
      }
    })

    registerIpcHandlers({
      getMainWindow: () => mainWindow,
      applyAppearanceToWindow,
      getShortcutStatus: () => ({ ...shortcutStatus }),
      refreshTrayMenu,
      setPendingCaptureSourceId: (sourceId: string) => {
        pendingCaptureSourceId = sourceId
      }
    })

    createMainWindow()
    setupTray()
    registerGlobalShortcuts()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow()
      } else {
        mainWindow?.show()
      }
    })
  })

  app.on('before-quit', () => {
    isQuitting = true
  })

  app.on('will-quit', () => {
    globalShortcut.unregisterAll()
  })
}
