// Adapted from Vibe Iter 0.4.0. See LICENSE in this directory.
export interface InteractionEvent {
  id: string
  at: number
  sequence: number
  type: string
  key?: string
  target?: string
  x?: number
  y?: number
  canvas?: number[]
  dy?: number
}
export interface SessionFrame {
  id: string
  at: number
  reason: string
  width: number
  height: number
  screenshot?: string
  version: string
  prefs?: object
}
export interface RecordingSession {
  id: string
  projectId: string
  projectPath: string
  projectName: string
  head: string
  lastSentHead?: string
  startedAt: number
  endedAt?: number
  status: 'recording' | 'finished' | 'interrupted'
  url: string
  events: InteractionEvent[]
  frames: SessionFrame[]
  notes: {
    id: string
    at: number
    text: string
    source: string
    endAt?: number
    edited?: boolean
    frameId?: string
    sent?: boolean
    selected?: boolean
  }[]
  audio?: { startedAt: number; bytes: number }
  transcript: { at: number; endAt: number; text: string }[]
  transcription?: string
}
