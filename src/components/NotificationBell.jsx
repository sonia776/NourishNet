import { useEffect, useRef, useState } from 'react'
import {
  clearAllNotifications,
  deleteNotification,
  markAllNotificationsRead,
  markNotificationRead,
  setNotificationRole,
  useNotifications
} from './donationStore.js'

function formatRelativeTime(ts, hindi) {
  if (!ts) return ''
  const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000))
  if (mins < 1) return hindi ? 'अभी' : 'Just now'
  if (mins < 60) return hindi ? `${mins} मिनट पहले` : `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return hindi ? `${hrs} घंटे पहले` : `${hrs}h ago`
  return new Date(ts).toLocaleDateString()
}

function NotificationBell({ role = 'All', language = 'en' }) {
  const hindi = language === 'hi'
  const t = (en, hi) => (hindi ? hi : en)

  const notifications = useNotifications()
  const [open, setOpen] = useState(false)
  const [browserPerm, setBrowserPerm] = useState(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? window.Notification.permission
      : 'unsupported'
  )

  const wrapRef = useRef(null)

  useEffect(() => {
    setNotificationRole(role)
  }, [role])

  useEffect(() => {
    if (!open) return
    const handleOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [open])

  const unreadCount = notifications.filter((n) => !n.isRead).length

  const requestDesktopAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return
    try {
      const result = await window.Notification.requestPermission()
      setBrowserPerm(result)
    } catch {
      // Ignore permission rejection
    }
  }

  return (
    <div className="notif-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`notif-bell-btn ${open ? 'active' : ''}`}
        onClick={() => setOpen((prev) => !prev)}
        aria-label={t('Notifications', 'सूचनाएँ')}
      >
        🔔
        {unreadCount > 0 && <span className="notif-badge">{unreadCount > 9 ? '9+' : unreadCount}</span>}
      </button>

      {open && (
        <div className="notif-dropdown" role="dialog" aria-label="Notifications">
          <div className="notif-dropdown-head">
            <strong>{t(`${role} Alerts`, `${role} सूचनाएँ`)}</strong>
            <div className="notif-head-actions">
              {unreadCount > 0 && (
                <button
                  type="button"
                  className="notif-mark-all"
                  onClick={() => markAllNotificationsRead(role)}
                >
                  {t('Mark all read', 'सभी पढ़ा चिह्नित करें')}
                </button>
              )}
              {notifications.length > 0 && (
                <button
                  type="button"
                  className="notif-clear-all"
                  onClick={() => clearAllNotifications(role)}
                >
                  {t('Clear all', 'सभी हटाएँ')}
                </button>
              )}
            </div>
          </div>

          {browserPerm === 'default' && (
            <div className="notif-push-bar">
              <span>{t('Want instant desktop alerts?', 'डेस्कटॉप अलर्ट चालू करें?')}</span>
              <button type="button" onClick={requestDesktopAlerts}>
                {t('Enable', 'चालू करें')}
              </button>
            </div>
          )}

          {notifications.length === 0 ? (
            <p className="notif-empty">
              {t(
                'No alerts yet. Pickup, NGO acceptance, and delivery updates will appear here.',
                'अभी कोई सूचना नहीं है। पिकअप और डिलीवरी अपडेट यहाँ दिखेंगे।'
              )}
            </p>
          ) : (
            <ul className="notif-list">
              {notifications.map((n) => (
                <li
                  key={n.id}
                  className={`notif-item ${n.isRead ? 'is-read' : 'is-unread'}`}
                  onClick={() => markNotificationRead(n.id)}
                >
                  <div className="notif-item-top">
                    <strong>{n.title}</strong>
                    <div className="notif-item-meta">
                      <span>{formatRelativeTime(n.createdAt, hindi)}</span>
                      <button
                        type="button"
                        className="notif-delete-btn"
                        aria-label={t('Delete notification', 'सूचना हटाएँ')}
                        title={t('Delete notification', 'सूचना हटाएँ')}
                        onClick={(e) => {
                          e.stopPropagation()
                          deleteNotification(n.id)
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                  <p>{n.message}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

export default NotificationBell
