import type { FastifyBaseLogger } from 'fastify'
import { sendNotification, WebPushError } from 'web-push'
import type { PushSubscriptionRequest } from '@shared/remote/http'
import type { PushPayload, RemotePush } from '@shared/remote/types'
import type { VapidKeys } from './config'
import type { RelayStore } from './store'

/** What the service worker of the web app receives. */

export interface PushOptions {
  urgency: 'normal' | 'high'
  ttlSeconds: number
}

export interface PushSender {
  /** Resolves with the HTTP status of the push service; rejects only when the service could not be reached. */
  send(subscription: PushSubscriptionRequest, payload: PushPayload, options: PushOptions): Promise<number>
}

const PUSH_TTL_SECONDS = 60 * 60
const SEND_TIMEOUT_MS = 10_000
/** The push service forgot the subscription (unsubscribed, expired): it never comes back. */
const GONE = new Set([404, 410])

export function createWebPushSender(vapid: VapidKeys & { subject: string }): PushSender {
  return {
    async send(subscription, payload, { urgency, ttlSeconds }) {
      try {
        const result = await sendNotification(subscription, JSON.stringify(payload), {
          vapidDetails: vapid,
          TTL: ttlSeconds,
          urgency,
          timeout: SEND_TIMEOUT_MS
        })
        return result.statusCode
      } catch (err) {
        if (err instanceof WebPushError) return err.statusCode
        throw err
      }
    }
  }
}

const conversationPath = (desktopId: string, push: RemotePush): string =>
  `/d/${encodeURIComponent(desktopId)}/w/${encodeURIComponent(push.target.workspaceId)}/c/${encodeURIComponent(push.target.conversationId)}`

/** Sends the desktop notifications to every device with a push subscription. Never throws. */
export class PushNotifier {
  constructor(
    private readonly store: RelayStore,
    private readonly sender: PushSender,
    private readonly log: FastifyBaseLogger
  ) {}

  /** `skip`: devices that already show the conversation live. */
  show(desktopId: string, push: RemotePush, skip: ReadonlySet<string> = new Set()): Promise<void> {
    const payload: PushPayload = {
      tag: `${desktopId}:${push.tag}`,
      title: push.title,
      body: push.body,
      url: conversationPath(desktopId, push)
    }
    return this.fanOut(payload, { urgency: 'high', ttlSeconds: PUSH_TTL_SECONDS }, skip)
  }

  private async fanOut(payload: PushPayload, options: PushOptions, skip: ReadonlySet<string>): Promise<void> {
    const targets = this.store.devices
      .list()
      .flatMap((device) => (device.push && !skip.has(device.id) ? [{ id: device.id, push: device.push }] : []))
    await Promise.all(
      targets.map(async ({ id, push }) => {
        try {
          const status = await this.sender.send(push, payload, options)
          if (GONE.has(status)) {
            // The device may have subscribed again while this push was in flight.
            if (this.store.devices.get(id)?.push?.endpoint === push.endpoint)
              this.store.devices.update(id, { push: null })
            this.log.info({ deviceId: id, status }, 'push subscription gone: removed')
          } else if (status >= 400) {
            this.log.warn({ deviceId: id, status }, 'push rejected by the push service')
          }
        } catch (err) {
          this.log.warn({ deviceId: id, reason: err instanceof Error ? err.message : String(err) }, 'push failed')
        }
      })
    )
  }
}
