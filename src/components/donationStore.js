// Shared real-time store for Donor, NGO, Volunteer, Route Map, Impact, and Admin screens.
// Syncs with the FastAPI + SQLite backend (and keeps localStorage as instant cache/offline fallback).
import { useSyncExternalStore } from 'react'

export const API_BASE = (import.meta.env.VITE_AI_API_URL || 'http://localhost:8000').replace(/\/$/, '')

const DONATIONS_KEY = 'replate-donations'
const CAPACITY_KEY = 'replate-ngo-capacity'
const NOTIFS_KEY = 'replate-notifications'
const NOTIFIED_IDS_KEY = 'replate-browser-notified-ids'
const DISMISSED_PREFIX = 'replate-dismissed-notifs:'
const READ_PREFIX = 'replate-read-notifs:'
const DISMISSED_NGO_REQS_PREFIX = 'replate-dismissed-ngo-reqs:'
const ARCHIVED_DONATIONS_PREFIX = 'replate-archived-donations:'
const ARCHIVED_NGO_DONATIONS_PREFIX = 'replate-archived-ngo-donations:'
const NGO_REQUESTS_KEY = 'replate-ngo-requests'
const DEFAULT_CAPACITY = 100

// Conservative rule-based safe pickup windows (in hours) from cooking/prep time.
// AI must never declare food safe/unsafe from an image; validated rules govern safety.
export const SAFETY_RULES = {
  'Cooked Food': {
    'Room Temperature': 2,
    'Hot Box / Insulated': 4,
    'Refrigerated / Chilled': 12
  },
  'Packed Food': {
    'Room Temperature': 12,
    'Hot Box / Insulated': 12,
    'Refrigerated / Chilled': 24
  },
  'Raw Food': {
    'Room Temperature': 8,
    'Hot Box / Insulated': 8,
    'Refrigerated / Chilled': 24
  }
}

export const SAFE_HOURS = {
  'Cooked Food': 4,
  'Packed Food': 24,
  'Raw Food': 12
}

export function getSafeHours(category, storage = 'Hot Box / Insulated') {
  const byCategory = SAFETY_RULES[category]
  if (!byCategory) return SAFE_HOURS['Cooked Food']
  return byCategory[storage] ?? SAFE_HOURS[category] ?? 4
}

export function formatDateTimeLocal(ms) {
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function calculateSafeDeadline(cookingTime, category, storage) {
  if (!cookingTime || !category) return null
  const cookedMs = new Date(cookingTime).getTime()
  if (Number.isNaN(cookedMs)) return null
  const hours = getSafeHours(category, storage)
  const safeUntilMs = cookedMs + hours * 3600000
  return {
    hours,
    safeUntilMs,
    safeUntilLocal: formatDateTimeLocal(safeUntilMs)
  }
}

const listeners = new Set()

function read(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key))
    return value ?? fallback
  } catch {
    return fallback
  }
}

let donations = read(DONATIONS_KEY, [])
let capacity = read(CAPACITY_KEY, DEFAULT_CAPACITY)
let notifications = read(NOTIFS_KEY, [])
let ngoRequests = read(NGO_REQUESTS_KEY, [])
let activeNotifRole = 'All'
let activeUserEmail = ''
let activeUserUid = ''
let activeUserSince = 0
let seenNotifIds = new Set([
  ...notifications.map((n) => n.id),
  ...(Array.isArray(read(NOTIFIED_IDS_KEY, [])) ? read(NOTIFIED_IDS_KEY, []) : [])
])
const initializedNotifRoles = new Set()
let dismissedNgoRequestIds = []
let archivedDonationIds = []
let archivedNgoDonationIds = []
let syncStatus = { connected: false, lastSyncedAt: null }
let pollTimer = null

function getDismissedKey(email) {
  const clean = (email || '').trim().toLowerCase()
  return clean ? `${DISMISSED_PREFIX}${clean}` : `${DISMISSED_PREFIX}anon`
}

function getDismissedSet(email) {
  const arr = read(getDismissedKey(email), [])
  return new Set(Array.isArray(arr) ? arr.map((id) => Number(id)) : [])
}

function addDismissedIds(email, ids) {
  if (!ids?.length) return
  const existing = getDismissedSet(email)
  ids.forEach((id) => existing.add(Number(id)))
  save(getDismissedKey(email), Array.from(existing).slice(-500))
}

function getReadKey(email) {
  const clean = (email || '').trim().toLowerCase()
  return clean ? `${READ_PREFIX}${clean}` : `${READ_PREFIX}anon`
}

function getReadSet(email) {
  const arr = read(getReadKey(email), [])
  return new Set(Array.isArray(arr) ? arr.map((id) => Number(id)) : [])
}

function addReadIds(email, ids) {
  if (!ids?.length) return
  const existing = getReadSet(email)
  ids.forEach((id) => existing.add(Number(id)))
  save(getReadKey(email), Array.from(existing).slice(-500))
}

function getScopedIdList(prefix, email) {
  const clean = (email || '').trim().toLowerCase()
  if (!clean) return []
  const arr = read(`${prefix}${clean}`, [])
  return Array.isArray(arr) ? arr.map((id) => Number(id)) : []
}

function addScopedId(prefix, email, id) {
  const clean = (email || '').trim().toLowerCase()
  if (!clean || id === undefined || id === null) return []
  const existing = new Set(getScopedIdList(prefix, clean))
  existing.add(Number(id))
  const next = Array.from(existing).slice(-500)
  save(`${prefix}${clean}`, next)
  return next
}

export function matchesOwner(recordEmail, recordUid, profile) {
  const userEmail = (profile?.email || '').trim().toLowerCase()
  const userUid = (profile?.uid || '').trim()
  const recEmail = (recordEmail || '').trim().toLowerCase()
  const recUid = (recordUid || '').trim()

  if (recEmail && userEmail) return recEmail === userEmail
  if (recUid && userUid) return recUid === userUid
  return false
}

export function setActiveUser(profile) {
  const nextEmail = (profile?.email || '').trim().toLowerCase()
  const nextUid = (profile?.uid || '').trim()
  const nextRole = profile?.role || 'All'
  const createdMs = profile?.createdAt ? new Date(profile.createdAt).getTime() : 0
  const nextSince = Number.isFinite(createdMs) ? createdMs : 0

  const userChanged = nextEmail !== activeUserEmail || nextUid !== activeUserUid
  activeUserEmail = nextEmail
  activeUserUid = nextUid
  activeUserSince = nextSince
  if (nextRole) {
    activeNotifRole = nextRole
  }

  if (userChanged) {
    notifications = []
    save(NOTIFS_KEY, [])
    dismissedNgoRequestIds = getScopedIdList(DISMISSED_NGO_REQS_PREFIX, nextEmail)
    archivedDonationIds = getScopedIdList(ARCHIVED_DONATIONS_PREFIX, nextEmail)
    archivedNgoDonationIds = getScopedIdList(ARCHIVED_NGO_DONATIONS_PREFIX, nextEmail)
    capacity = Number(profile?.roleDetails?.dailyCapacity) > 0
      ? Number(profile.roleDetails.dailyCapacity)
      : DEFAULT_CAPACITY
    initializedNotifRoles.clear()
    emit()
    if (nextEmail || nextUid) {
      refreshFromBackend(activeNotifRole)
    }
  }
}

function emit() {
  listeners.forEach((listener) => listener())
}

function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

function setDonationsLocal(next) {
  save(DONATIONS_KEY, next)
  donations = next
  emit()
  return true
}

export async function refreshFromBackend(roleOverride) {
  const roleToFetch = roleOverride || activeNotifRole || 'All'
  const notifParams = new URLSearchParams({ role: roleToFetch })
  if (activeUserEmail) notifParams.set('email', activeUserEmail)

  const capUrl = activeUserEmail
    ? `${API_BASE}/api/ngo-capacity?email=${encodeURIComponent(activeUserEmail)}`
    : `${API_BASE}/api/ngo-capacity`

  try {
    const reqUrl = activeUserEmail
      ? `${API_BASE}/api/ngo-requests?email=${encodeURIComponent(activeUserEmail)}`
      : `${API_BASE}/api/ngo-requests`

    const [donRes, capRes, notifRes, reqRes, archRes, archNgoRes] = await Promise.all([
      fetch(`${API_BASE}/api/donations`),
      fetch(capUrl),
      activeUserEmail
        ? fetch(`${API_BASE}/api/notifications?${notifParams.toString()}`)
        : Promise.resolve(null),
      fetch(reqUrl),
      activeUserEmail
        ? fetch(`${API_BASE}/api/donations/archived?email=${encodeURIComponent(activeUserEmail)}`)
        : Promise.resolve(null),
      activeUserEmail
        ? fetch(`${API_BASE}/api/donations/archived-ngo?email=${encodeURIComponent(activeUserEmail)}`)
        : Promise.resolve(null)
    ])

    if (donRes.ok) {
      const data = await donRes.json()
      if (Array.isArray(data.donations)) {
        // Seed backend if browser had local donations and backend DB is empty
        if (data.donations.length === 0 && donations.length > 0) {
          for (const item of donations) {
            await fetch(`${API_BASE}/api/donations`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(item)
            }).catch(() => {})
          }
          const retry = await fetch(`${API_BASE}/api/donations`)
          if (retry.ok) {
            const retryData = await retry.json()
            donations = retryData.donations || donations
            save(DONATIONS_KEY, donations)
          }
        } else {
          donations = data.donations
          save(DONATIONS_KEY, donations)
        }
      }
    }

    if (capRes.ok) {
      const capData = await capRes.json()
      if (typeof capData.capacity === 'number') {
        capacity = capData.capacity
        save(CAPACITY_KEY, capacity)
      }
    }

    if (reqRes.ok) {
      const reqData = await reqRes.json()
      if (Array.isArray(reqData.requests)) {
        const localDismissed = new Set(dismissedNgoRequestIds)
        ngoRequests = activeUserEmail
          ? reqData.requests.filter((r) => !localDismissed.has(Number(r.id)))
          : reqData.requests
        save(NGO_REQUESTS_KEY, ngoRequests)
      }
    }

    if (archRes && archRes.ok && activeUserEmail) {
      const archData = await archRes.json()
      if (Array.isArray(archData.archivedIds)) {
        const mergedArch = new Set([
          ...getScopedIdList(ARCHIVED_DONATIONS_PREFIX, activeUserEmail),
          ...archData.archivedIds.map((x) => Number(x))
        ])
        archivedDonationIds = Array.from(mergedArch).slice(-500)
        save(`${ARCHIVED_DONATIONS_PREFIX}${activeUserEmail}`, archivedDonationIds)
      }
    }

    if (archNgoRes && archNgoRes.ok && activeUserEmail) {
      const archNgoData = await archNgoRes.json()
      if (Array.isArray(archNgoData.archivedIds)) {
        const mergedNgoArch = new Set([
          ...getScopedIdList(ARCHIVED_NGO_DONATIONS_PREFIX, activeUserEmail),
          ...archNgoData.archivedIds.map((x) => Number(x))
        ])
        archivedNgoDonationIds = Array.from(mergedNgoArch).slice(-500)
        save(`${ARCHIVED_NGO_DONATIONS_PREFIX}${activeUserEmail}`, archivedNgoDonationIds)
      }
    }

    if (!activeUserEmail) {
      notifications = []
      save(NOTIFS_KEY, [])
    } else if (notifRes && notifRes.ok) {
      const notifData = await notifRes.json()
      if (Array.isArray(notifData.notifications)) {
        const dismissedSet = getDismissedSet(activeUserEmail)
        const readSet = getReadSet(activeUserEmail)
        const visibleNotifs = notifData.notifications
          .filter(
            (n) =>
              !dismissedSet.has(Number(n.id)) &&
              String(n.targetRole || '').toLowerCase() !== 'all' &&
              !String(n.title || '').includes('Contact Message')
          )
          .map((n) => ({
            ...n,
            isRead: Boolean(n.isRead) || readSet.has(Number(n.id))
          }))

        const baselineKey = `${roleToFetch}:${activeUserEmail || 'anon'}`
        const wasRoleInitialized = initializedNotifRoles.has(baselineKey)
        initializedNotifRoles.add(baselineKey)
        const nowMs = Date.now()

        // Trigger Chrome desktop notification ONLY for fresh live alerts arriving after initial load
        if (
          wasRoleInitialized &&
          typeof window !== 'undefined' &&
          'Notification' in window &&
          window.Notification.permission === 'granted'
        ) {
          visibleNotifs.forEach((n) => {
            const isRecent = nowMs - Number(n.createdAt || 0) <= 120000
            if (!n.isRead && !seenNotifIds.has(n.id) && isRecent) {
              try {
                new window.Notification(n.title, { body: n.message })
              } catch {
                // Ignore Notification constructor errors in restricted contexts
              }
            }
          })
        }

        visibleNotifs.forEach((n) => seenNotifIds.add(n.id))
        save(NOTIFIED_IDS_KEY, Array.from(seenNotifIds).slice(-300))
        notifications = visibleNotifs
        save(NOTIFS_KEY, notifications)
      }
    }

    syncStatus = { connected: donRes.ok, lastSyncedAt: Date.now() }
    emit()
  } catch {
    syncStatus = { ...syncStatus, connected: false }
    emit()
  }
}

function ensurePolling() {
  if (pollTimer !== null) return
  refreshFromBackend()
  pollTimer = setInterval(() => {
    if (listeners.size > 0) {
      refreshFromBackend()
    }
  }, 3000)
}

// Keeps two open tabs (for example NGO and Volunteer) in sync
window.addEventListener('storage', () => {
  donations = read(DONATIONS_KEY, [])
  capacity = read(CAPACITY_KEY, DEFAULT_CAPACITY)
  emit()
})

function subscribe(listener) {
  listeners.add(listener)
  ensurePolling()
  return () => {
    listeners.delete(listener)
  }
}

export function useDonations() {
  return useSyncExternalStore(subscribe, () => donations)
}

export function useCapacity() {
  return useSyncExternalStore(subscribe, () => capacity)
}

export function useSyncStatus() {
  return useSyncExternalStore(subscribe, () => syncStatus)
}

export function setNotificationRole(role) {
  const nextRole = role || 'All'
  if (activeNotifRole !== nextRole) {
    activeNotifRole = nextRole
    refreshFromBackend(nextRole)
  }
}

export function useNotifications() {
  return useSyncExternalStore(subscribe, () => notifications)
}

export function useNgoRequests() {
  return useSyncExternalStore(subscribe, () => ngoRequests)
}

export function useDismissedNgoRequestIds() {
  return useSyncExternalStore(subscribe, () => dismissedNgoRequestIds)
}

export function useArchivedDonationIds() {
  return useSyncExternalStore(subscribe, () => archivedDonationIds)
}

export function useArchivedNgoDonationIds() {
  return useSyncExternalStore(subscribe, () => archivedNgoDonationIds)
}

export function dismissNgoRequest(reqId) {
  const numId = Number(reqId)
  dismissedNgoRequestIds = addScopedId(DISMISSED_NGO_REQS_PREFIX, activeUserEmail, numId)
  ngoRequests = ngoRequests.filter((r) => Number(r.id) !== numId)
  save(NGO_REQUESTS_KEY, ngoRequests)
  emit()

  if (activeUserEmail) {
    fetch(
      `${API_BASE}/api/ngo-requests/${numId}/dismiss?email=${encodeURIComponent(activeUserEmail)}`,
      { method: 'POST' }
    ).catch(() => {})
  }
  return true
}

export function archiveDonationForDonor(donationId) {
  const numId = Number(donationId)
  archivedDonationIds = addScopedId(ARCHIVED_DONATIONS_PREFIX, activeUserEmail, numId)
  emit()

  if (activeUserEmail) {
    fetch(
      `${API_BASE}/api/donations/${numId}/archive?email=${encodeURIComponent(activeUserEmail)}`,
      { method: 'POST' }
    ).catch(() => {})
  }
  return true
}

export function archiveDonationForNgo(donationId) {
  const numId = Number(donationId)
  archivedNgoDonationIds = addScopedId(ARCHIVED_NGO_DONATIONS_PREFIX, activeUserEmail, numId)
  emit()

  if (activeUserEmail) {
    fetch(
      `${API_BASE}/api/donations/${numId}/archive-ngo?email=${encodeURIComponent(activeUserEmail)}`,
      { method: 'POST' }
    ).catch(() => {})
  }
  return true
}

export function addNgoRequest(req) {
  const fullReq = {
    ...req,
    id: req.id || Date.now(),
    status: 'Open',
    createdAt: Date.now()
  }

  ngoRequests = [fullReq, ...ngoRequests]
  save(NGO_REQUESTS_KEY, ngoRequests)
  emit()

  fetch(`${API_BASE}/api/ngo-requests`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fullReq)
  })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (data?.request) {
        ngoRequests = ngoRequests.map((r) => (r.id === fullReq.id ? data.request : r))
        save(NGO_REQUESTS_KEY, ngoRequests)
        emit()
        refreshFromBackend()
      }
    })
    .catch(() => {})

  return true
}

export function updateNgoRequest(id, changes) {
  ngoRequests = ngoRequests.map((r) => (r.id === id ? { ...r, ...changes } : r))
  save(NGO_REQUESTS_KEY, ngoRequests)
  emit()

  fetch(`${API_BASE}/api/ngo-requests/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(changes)
  })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (data?.request) {
        ngoRequests = ngoRequests.map((r) => (r.id === id ? data.request : r))
        save(NGO_REQUESTS_KEY, ngoRequests)
        emit()
        refreshFromBackend()
      }
    })
    .catch(() => {})

  return true
}

export function deleteNgoRequest(id) {
  ngoRequests = ngoRequests.filter((r) => r.id !== id)
  save(NGO_REQUESTS_KEY, ngoRequests)
  emit()

  fetch(`${API_BASE}/api/ngo-requests/${id}`, { method: 'DELETE' }).catch(() => {})
  return true
}

export async function markNotificationRead(id) {
  addReadIds(activeUserEmail, [id])
  notifications = notifications.map((n) => (n.id === id ? { ...n, isRead: true } : n))
  save(NOTIFS_KEY, notifications)
  emit()

  try {
    const qs = activeUserEmail ? `?email=${encodeURIComponent(activeUserEmail)}` : ''
    await fetch(`${API_BASE}/api/notifications/${id}/read${qs}`, { method: 'POST' })
  } catch {
    // Offline fallback
  }
}

export async function markAllNotificationsRead(role = 'All') {
  addReadIds(
    activeUserEmail,
    notifications.map((n) => n.id)
  )
  notifications = notifications.map((n) => ({ ...n, isRead: true }))
  save(NOTIFS_KEY, notifications)
  emit()

  try {
    const params = new URLSearchParams({ role })
    if (activeUserEmail) params.set('email', activeUserEmail)
    await fetch(`${API_BASE}/api/notifications/read-all?${params.toString()}`, {
      method: 'POST'
    })
  } catch {
    // Offline fallback
  }
}

export async function deleteNotification(id) {
  addDismissedIds(activeUserEmail, [id])
  notifications = notifications.filter((n) => n.id !== id)
  save(NOTIFS_KEY, notifications)
  emit()

  try {
    const qs = activeUserEmail ? `?email=${encodeURIComponent(activeUserEmail)}` : ''
    await fetch(`${API_BASE}/api/notifications/${id}${qs}`, { method: 'DELETE' })
  } catch {
    // Offline fallback
  }
}

export async function clearAllNotifications(role = 'All') {
  addDismissedIds(
    activeUserEmail,
    notifications.map((n) => n.id)
  )
  notifications = []
  save(NOTIFS_KEY, notifications)
  emit()

  try {
    const params = new URLSearchParams({ role })
    if (activeUserEmail) params.set('email', activeUserEmail)
    await fetch(`${API_BASE}/api/notifications?${params.toString()}`, {
      method: 'DELETE'
    })
  } catch {
    // Offline fallback
  }
}

export function setCapacity(value) {
  const num = Math.max(0, Number(value) || 0)
  capacity = num
  save(CAPACITY_KEY, num)
  emit()

  fetch(`${API_BASE}/api/ngo-capacity`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ capacity: num, email: activeUserEmail || '' })
  }).catch(() => {})
}

const makeOTP = () => String(Math.floor(1000 + Math.random() * 9000))

export function addDonation(donation) {
  const fullItem = {
    ...donation,
    id: donation.id || Date.now(),
    status: 'Available',
    pickupOTP: makeOTP(),
    deliveryOTP: makeOTP(),
    createdAt: Date.now()
  }

  const ok = setDonationsLocal([fullItem, ...donations])

  fetch(`${API_BASE}/api/donations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fullItem)
  })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (data?.donation) {
        donations = donations.map((d) => (d.id === fullItem.id ? data.donation : d))
        save(DONATIONS_KEY, donations)
        emit()
        refreshFromBackend()
      }
    })
    .catch(() => {})

  return ok
}

export function updateDonation(id, changes) {
  const ok = setDonationsLocal(
    donations.map((item) => (item.id === id ? { ...item, ...changes } : item))
  )

  fetch(`${API_BASE}/api/donations/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(changes)
  })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (data?.donation) {
        donations = donations.map((d) => (d.id === id ? data.donation : d))
        save(DONATIONS_KEY, donations)
        emit()
        refreshFromBackend()
      }
    })
    .catch(() => {})

  return ok
}

export function deleteDonation(id) {
  const ok = setDonationsLocal(donations.filter((item) => item.id !== id))

  fetch(`${API_BASE}/api/donations/${id}`, {
    method: 'DELETE'
  }).catch(() => {})

  return ok
}

export async function syncUserProfileToBackend(profileData) {
  if (!profileData?.uid) return
  try {
    await fetch(`${API_BASE}/api/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(profileData)
    })
  } catch {
    // Offline fallback
  }
}

// The earlier of: donor pickup deadline, or rule-based safe time from cooking time + storage
export function getSafeUntil(item) {
  const hours = getSafeHours(item.category, item.storage)
  const safeByCooking = new Date(item.cookingTime).getTime() + hours * 3600000
  const deadlineMs = item.pickupDeadline ? new Date(item.pickupDeadline).getTime() : safeByCooking
  return Math.min(safeByCooking, deadlineMs)
}

// Shrinks a photo so that it fits cleanly in DB / browser storage
export function compressImage(file, maxSize = 600) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const scale = Math.min(1, maxSize / Math.max(img.width, img.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(img.width * scale)
      canvas.height = Math.round(img.height * scale)
      const context = canvas.getContext('2d')
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(img, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(url)
      resolve(canvas.toDataURL('image/jpeg', 0.7))
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Could not read image'))
    }
    img.src = url
  })
}
