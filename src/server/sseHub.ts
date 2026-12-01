import type { Response } from 'express'
import type { SseEventPayload } from '../shared/types.ts'

interface Subscriber {
  id: string
  sessionToken: string
  res: Response
}

class SseHub {
  private channels = new Map<string, Set<Subscriber>>()

  subscribe(showtimeId: string, sub: Subscriber): () => void {
    let set = this.channels.get(showtimeId)
    if (!set) {
      set = new Set()
      this.channels.set(showtimeId, set)
    }
    set.add(sub)

    return () => {
      const current = this.channels.get(showtimeId)
      if (!current) return
      current.delete(sub)
      if (current.size === 0) {
        this.channels.delete(showtimeId)
      }
    }
  }

  getSubscriberCount(showtimeId: string): number {
    return this.channels.get(showtimeId)?.size ?? 0
  }

  sendTo(res: Response, payload: SseEventPayload) {
    try {
      res.write(`event: ${payload.type}\n`)
      res.write(`data: ${JSON.stringify(payload)}\n\n`)
    } catch {
      // Connection closed
    }
  }

  publish(showtimeId: string, payload: SseEventPayload) {
    const subs = this.channels.get(showtimeId)
    if (!subs || subs.size === 0) return
    const frame = `event: ${payload.type}\ndata: ${JSON.stringify(payload)}\n\n`
    for (const sub of subs) {
      try {
        sub.res.write(frame)
      } catch {
        // Ignore broken pipes; cleanup runs on close event
      }
    }
  }
}

export const sseHub = new SseHub()
