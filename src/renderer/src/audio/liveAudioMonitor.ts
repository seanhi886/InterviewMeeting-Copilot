import type { AudioSourceMode } from '@shared/types'

export interface SpeechSegmentPayload {
  wavBytes: Uint8Array
  durationMs: number
  speaker: 'interviewer' | 'user'
}

export interface LiveAudioMonitorOptions {
  mode: AudioSourceMode
  captureSourceId: string
  inputDeviceId: string
  enableMic: boolean
  micDeviceId: string
  onLevel: (level: number) => void
  onSpeechSegment: (segment: SpeechSegmentPayload) => void
  onError: (message: string) => void
  onSourceEnded?: (reason: string) => void
}

const TARGET_SAMPLE_RATE = 16000
const MIN_SPEECH_RMS = 0.006
const MIN_SUSTAIN_RMS = 0.0045
const SILENCE_HANGOVER_MS = 450
const SOFT_SPLIT_AFTER_MS = 3600
const SOFT_SPLIT_PAUSE_MS = 180
const MIN_SPEECH_MS = 300
const MAX_SEGMENT_MS = 6500
const PRE_ROLL_MS = 220

function downsampleTo16k(input: Float32Array, inputSampleRate: number): Int16Array {
  if (inputSampleRate === TARGET_SAMPLE_RATE) {
    const out = new Int16Array(input.length)
    for (let i = 0; i < input.length; i++) {
      const clamped = Math.max(-1, Math.min(1, input[i]))
      out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff
    }
    return out
  }

  const ratio = inputSampleRate / TARGET_SAMPLE_RATE
  const newLength = Math.max(1, Math.round(input.length / ratio))
  const out = new Int16Array(newLength)
  let offsetResult = 0
  let offsetBuffer = 0

  while (offsetResult < newLength) {
    const nextOffsetBuffer = Math.min(input.length, Math.round((offsetResult + 1) * ratio))
    let accum = 0
    let count = 0
    for (let i = offsetBuffer; i < nextOffsetBuffer; i++) {
      accum += input[i]
      count++
    }
    const sample = count > 0 ? accum / count : 0
    const clamped = Math.max(-1, Math.min(1, sample))
    out[offsetResult] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff
    offsetResult++
    offsetBuffer = nextOffsetBuffer
  }
  return out
}

function encodeWavBytes(chunks: Int16Array[], sampleRate: number): Uint8Array {
  let totalSamples = 0
  for (const chunk of chunks) totalSamples += chunk.length

  const dataByteLength = totalSamples * 2
  const buffer = new ArrayBuffer(44 + dataByteLength)
  const view = new DataView(buffer)

  const writeAscii = (offset: number, str: string): void => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i))
    }
  }

  writeAscii(0, 'RIFF')
  view.setUint32(4, 36 + dataByteLength, true)
  writeAscii(8, 'WAVE')
  writeAscii(12, 'fmt ')
  view.setUint32(16, 16, true) // PCM header size
  view.setUint16(20, 1, true) // PCM format
  view.setUint16(22, 1, true) // Mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true) // Byte rate
  view.setUint16(32, 2, true) // Block align
  view.setUint16(34, 16, true) // Bits per sample
  writeAscii(36, 'data')
  view.setUint32(40, dataByteLength, true)

  let offset = 44
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      view.setInt16(offset, chunk[i], true)
      offset += 2
    }
  }

  return new Uint8Array(buffer)
}

interface ChannelPipeline {
  stream: MediaStream
  context: AudioContext
  processor: ScriptProcessorNode
  source: MediaStreamAudioSourceNode
  silentGain: GainNode
}

export class LiveAudioMonitor {
  private pipelines: ChannelPipeline[] = []
  private stopped = false

  async start(opts: LiveAudioMonitorOptions): Promise<void> {
    this.stopped = false
    let primaryStream: MediaStream

    if (opts.mode === 'system-loopback' || opts.mode === 'window-capture') {
      const requestLoopback = async (sourceId: string): Promise<MediaStream> => {
        await window.copilotAPI.prepareAudioCaptureSource(sourceId)
        return navigator.mediaDevices.getDisplayMedia({
          audio: true,
          video: { width: 1, height: 1, frameRate: 1 }
        })
      }

      if (opts.mode === 'window-capture' && opts.captureSourceId) {
        try {
          primaryStream = await requestLoopback(opts.captureSourceId)
          if (primaryStream.getAudioTracks().length === 0) {
            primaryStream.getTracks().forEach((t) => t.stop())
            primaryStream = await requestLoopback('')
          }
        } catch {
          primaryStream = await requestLoopback('')
        }
      } else {
        primaryStream = await requestLoopback('')
      }

      if (primaryStream.getAudioTracks().length === 0) {
        primaryStream.getTracks().forEach((t) => t.stop())
        throw new Error('未能获取到系统音频轨道，请确认 Windows 11 音频输出正常或尝试切换其他声源。')
      }
    } else {
      const deviceConstraint =
        opts.inputDeviceId && opts.inputDeviceId !== 'default'
          ? { deviceId: { exact: opts.inputDeviceId } }
          : {}
      primaryStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...deviceConstraint,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false
        }
      })
    }

    // Abort cleanly if stop() was called while awaiting media permissions/streams
    if (this.stopped) {
      primaryStream.getTracks().forEach((t) => t.stop())
      return
    }

    // Detect unexpected primary audio source termination (closed window / unplugged output device)
    for (const track of primaryStream.getAudioTracks()) {
      track.addEventListener('ended', () => {
        if (this.stopped) return
        this.stop()
        opts.onSourceEnded?.('监听声源已中断（会议窗口已关闭或音频设备变更），已自动停止监听')
      })
    }

    this.attachVadChannel(primaryStream, 'interviewer', opts, true)

    if (opts.enableMic) {
      try {
        const micConstraint =
          opts.micDeviceId && opts.micDeviceId !== 'default'
            ? { deviceId: { exact: opts.micDeviceId } }
            : {}
        const micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            ...micConstraint,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          }
        })
        if (this.stopped) {
          micStream.getTracks().forEach((t) => t.stop())
          return
        }
        this.attachVadChannel(micStream, 'user', opts, false)
      } catch (err) {
        if (!this.stopped) {
          opts.onError(
            `麦克风启动失败（主声源继续工作）：${err instanceof Error ? err.message : '权限被拒绝'}`
          )
        }
      }
    }
  }

  private attachVadChannel(
    stream: MediaStream,
    speaker: 'interviewer' | 'user',
    opts: LiveAudioMonitorOptions,
    emitLevel: boolean
  ): void {
    const context = new AudioContext()
    if (context.state === 'suspended') {
      void context.resume()
    }
    const audioOnlyStream = new MediaStream(stream.getAudioTracks())
    const source = context.createMediaStreamSource(audioOnlyStream)
    const processor = context.createScriptProcessor(2048, 1, 1)
    const silentGain = context.createGain()
    silentGain.gain.value = 0

    let isSpeaking = false
    let speechStartAt = 0
    let lastSpeechAt = 0
    let noiseFloorRms = 0.0035
    let activeChunks: Int16Array[] = []
    let trailingSilentCount = 0
    let preRollChunks: Int16Array[] = []
    const maxPreRollSamples = Math.round((PRE_ROLL_MS / 1000) * TARGET_SAMPLE_RATE)
    let lastLevelEmitAt = 0

    const flushSegment = (): void => {
      if (activeChunks.length === 0) return
      // Keep at most 2 trailing silent chunks (~80ms) to minimize upload size & ASR latency
      const trimCount = Math.max(0, trailingSilentCount - 2)
      const chunksToSend =
        trimCount > 0 && trimCount < activeChunks.length
          ? activeChunks.slice(0, activeChunks.length - trimCount)
          : activeChunks
      activeChunks = []
      trailingSilentCount = 0
      isSpeaking = false

      let sampleCount = 0
      for (const c of chunksToSend) sampleCount += c.length
      const durationMs = Math.round((sampleCount / TARGET_SAMPLE_RATE) * 1000)
      if (durationMs < MIN_SPEECH_MS) return

      const wavBytes = encodeWavBytes(chunksToSend, TARGET_SAMPLE_RATE)
      opts.onSpeechSegment({ wavBytes, durationMs, speaker })
    }

    processor.onaudioprocess = (event) => {
      if (this.stopped) return
      const channelData = event.inputBuffer.getChannelData(0)

      // Calculate RMS loudness
      let sumSquares = 0
      for (let i = 0; i < channelData.length; i++) {
        const s = channelData[i]
        sumSquares += s * s
      }
      const rms = Math.sqrt(sumSquares / channelData.length)
      const now = performance.now()

      if (emitLevel && now - lastLevelEmitAt > 60) {
        lastLevelEmitAt = now
        opts.onLevel(Math.min(1, rms * 10))
      }

      // Adaptive noise floor with hysteresis handles both quiet speakers and noisy meeting rooms
      const startThreshold = Math.max(MIN_SPEECH_RMS, noiseFloorRms * 2.8)
      const sustainThreshold = Math.max(MIN_SUSTAIN_RMS, noiseFloorRms * 2.0)

      if (!isSpeaking) {
        if (rms < startThreshold) {
          noiseFloorRms = Math.max(0.0015, Math.min(0.03, noiseFloorRms * 0.94 + rms * 0.06))
        }
      } else if (rms < noiseFloorRms) {
        // Slowly follow downward shifts in ambient noise even during speech
        noiseFloorRms = Math.max(0.0015, noiseFloorRms * 0.97 + rms * 0.03)
      }

      const pcm16 = downsampleTo16k(channelData, context.sampleRate)
      const isVoiceFrame = isSpeaking ? rms >= sustainThreshold : rms >= startThreshold

      if (isVoiceFrame) {
        if (!isSpeaking) {
          isSpeaking = true
          speechStartAt = now
          activeChunks = [...preRollChunks, pcm16]
          preRollChunks = []
        } else {
          activeChunks.push(pcm16)
        }
        trailingSilentCount = 0
        lastSpeechAt = now

        if (now - speechStartAt >= MAX_SEGMENT_MS) {
          flushSegment()
        }
      } else if (isSpeaking) {
        activeChunks.push(pcm16)
        trailingSilentCount += 1
        const elapsedSpeech = now - speechStartAt
        const silenceDuration = now - lastSpeechAt

        // Split cleanly at a brief breath once utterance is long (>3.6s), or at normal 450ms pause
        if (
          silenceDuration >= SILENCE_HANGOVER_MS ||
          (elapsedSpeech >= SOFT_SPLIT_AFTER_MS && silenceDuration >= SOFT_SPLIT_PAUSE_MS)
        ) {
          flushSegment()
        }
      } else {
        preRollChunks.push(pcm16)
        let preSamples = 0
        for (const c of preRollChunks) preSamples += c.length
        while (preSamples > maxPreRollSamples && preRollChunks.length > 1) {
          const removed = preRollChunks.shift()
          if (removed) preSamples -= removed.length
        }
      }
    }

    source.connect(processor)
    processor.connect(silentGain)
    silentGain.connect(context.destination)

    this.pipelines.push({ stream, context, processor, source, silentGain })
  }

  stop(): void {
    this.stopped = true
    for (const p of this.pipelines) {
      try {
        p.processor.onaudioprocess = null
        p.source.disconnect()
        p.processor.disconnect()
        p.silentGain.disconnect()
        p.stream.getTracks().forEach((t) => t.stop())
        void p.context.close()
      } catch {
        // Ignore teardown errors
      }
    }
    this.pipelines = []
  }
}
