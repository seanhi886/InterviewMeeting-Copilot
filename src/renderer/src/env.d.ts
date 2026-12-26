import type { CopilotAPI } from '@shared/types'

declare global {
  interface Window {
    copilotAPI: CopilotAPI
  }
}

export {}
