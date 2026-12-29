// Web Push on this device: the permission, the browser subscription and the copy the relay keeps of it.
import { t } from '@shared/i18n'
import { shallow } from 'zustand/shallow'
import { attempt } from './attempt'
import { STORAGE_KEYS, readFlag, write } from './lib/preferences'
import { conversationTag, pushSupport, subscriptionBody, urlBase64ToUint8Array } from './lib/webPush'
import { deletePushSubscription, pushKey, savePushSubscription } from './remote/http'
import { conversationKey, get, set, useStore } from './store'
import { notify } from './toasts'

function permission(): NotificationPermission | 'unsupported' {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration()
  return (await registration?.pushManager.getSubscription()) ?? null
}

/** Reads what the browser and the relay know about notifications on this device. */
export async function refreshNotifications(): Promise<void> {
  const support = pushSupport({
    serviceWorker: 'serviceWorker' in navigator,
    pushManager: typeof PushManager !== 'undefined',
    notification: typeof Notification !== 'undefined',
    userAgent: navigator.userAgent,
    standalone: matchMedia('(display-mode: standalone)').matches
  })
  const subscribed = support === 'supported' && (await currentSubscription().catch(() => null)) !== null
  set((s) => ({
    notifications: { ...s.notifications, support, permission: permission(), subscribed: subscribed && !!s.device?.push }
  }))
}

function setBusy(busy: boolean): void {
  set((s) => ({ notifications: { ...s.notifications, busy } }))
}

export async function enableNotifications(): Promise<void> {
  const m = t().web.settings.notifications
  setBusy(true)
  try {
    if ((await Notification.requestPermission()) !== 'granted') {
      notify(m.denied, 'error')
      return
    }
    const registration = await navigator.serviceWorker.getRegistration()
    if (!registration) {
      notify(m.noWorker, 'error')
      return
    }
    await attempt(
      async () => {
        const { publicKey } = await pushKey()
        const subscription =
          (await registration.pushManager.getSubscription()) ??
          (await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(publicKey)
          }))
        const body = subscriptionBody(subscription.toJSON())
        if (!body) throw new Error(m.enableFailed)
        await savePushSubscription(body)
        set((s) => ({ device: s.device ? { ...s.device, push: true } : s.device }))
      },
      { format: (message) => `${m.enableFailed} ${message}` }
    )
  } finally {
    setBusy(false)
    await refreshNotifications()
  }
}

export async function disableNotifications(): Promise<void> {
  setBusy(true)
  try {
    await attempt(
      async () => {
        await (await currentSubscription())?.unsubscribe()
        await deletePushSubscription()
        set((s) => ({ device: s.device ? { ...s.device, push: false } : s.device }))
      },
      { format: (message) => `${t().web.settings.notifications.disableFailed} ${message}` }
    )
  } finally {
    setBusy(false)
    await refreshNotifications()
  }
}

/** Right after pairing: offer notifications once, unless the browser cannot or the person already decided. */
export async function offerNotifications(): Promise<void> {
  await refreshNotifications()
  const { notifications } = get()
  const dismissed = readFlag(localStorage, STORAGE_KEYS.notifyPromptDismissed)
  set({
    notifyPrompt: !dismissed && notifications.support === 'supported' && notifications.permission === 'default'
  })
}

/** "Not now": the banner goes and does not come back. */
export function dismissNotifyPrompt(): void {
  write(localStorage, STORAGE_KEYS.notifyPromptDismissed, '1')
  set({ notifyPrompt: false })
}

/** Closes the notifications of a conversation (they carry its tag): the person is looking at it now. */
export async function closeNotifications(tag: string): Promise<void> {
  if (!('serviceWorker' in navigator)) return
  try {
    const registration = await navigator.serviceWorker.getRegistration()
    for (const notification of (await registration?.getNotifications({ tag })) ?? []) notification.close()
  } catch {
    // Without a worker there are no notifications to close.
  }
}

/**
 * The relay does not push to a page that is watching a conversation, so what is left of its notifications is stale:
 * they go when the conversation is on screen and visible, and again when the desktop reports activity in it.
 */
export function startNotificationReactions(): () => void {
  return useStore.subscribe(
    (s) => {
      const { route } = s
      if (route.name !== 'conversation' || !s.visible) return null
      const key = conversationKey(route.desktopId, route.workspaceId, route.conversationId)
      return {
        tag: conversationTag(route.desktopId, route.workspaceId, route.conversationId),
        status: s.conversations[key]?.conversation?.agentStatus ?? null
      }
    },
    (shown) => {
      if (shown) void closeNotifications(shown.tag)
    },
    { equalityFn: shallow, fireImmediately: true }
  )
}
