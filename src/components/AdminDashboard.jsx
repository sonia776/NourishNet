import { useEffect, useState } from 'react'
import { useDonations, deleteDonation, getSafeUntil } from './donationStore.js'
import { useNow } from './SafeCountdown.jsx'

const API_BASE = (import.meta.env.VITE_AI_API_URL || 'http://localhost:8000').replace(/\/$/, '')

function readLocalUsers() {
  try {
    const map = JSON.parse(localStorage.getItem('replate-user-profiles')) || {}
    return Object.values(map)
  } catch {
    return []
  }
}

function AdminDashboard({ language = 'en' }) {
  const hindi = language === 'hi'
  const t = (en, hi) => (hindi ? hi : en)

  const donations = useDonations()
  const now = useNow()

  const [users, setUsers] = useState(readLocalUsers)
  const [statusFilter, setStatusFilter] = useState('All')
  const [roleFilter, setRoleFilter] = useState('All')

  useEffect(() => {
    let active = true
    fetch(`${API_BASE}/api/users`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !Array.isArray(data?.users)) return
        const byUid = new Map()
        readLocalUsers().forEach((u) => {
          if (u?.uid) byUid.set(u.uid, u)
        })
        data.users.forEach((u) => {
          if (u?.uid) byUid.set(u.uid, u)
        })
        setUsers(Array.from(byUid.values()))
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  const getEffectiveStatus = (item) => {
    if (item.status === 'Delivered') return 'Delivered'
    if (getSafeUntil(item) <= now) return 'Expired'
    if (item.rejected) return 'Rejected'
    return item.status || 'Available'
  }

  const filteredDonations = donations.filter((item) => {
    if (statusFilter === 'All') return true
    return getEffectiveStatus(item) === statusFilter
  })

  const filteredUsers = users.filter((u) => {
    if (roleFilter === 'All') return true
    return (u.role || '').toLowerCase() === roleFilter.toLowerCase()
  })

  const deliveredMeals = donations
    .filter((d) => d.status === 'Delivered')
    .reduce((sum, d) => sum + Number(d.quantity || 0), 0)

  const expiredCount = donations.filter((d) => getEffectiveStatus(d) === 'Expired').length

  return (
    <div className="extra-page">
      <div className="extra-page-head">
        <div>
          <h2>🛡️ {t('RE:PLATE Admin Monitoring Dashboard', 'RE:PLATE एडमिन मॉनिटरिंग डैशबोर्ड')}</h2>
          <p>
            {t(
              'Monitor registered Donors, NGOs, and Volunteers, audit OTP & photo handovers, and track rescued impact.',
              'पंजीकृत डोनर, NGO और स्वयंसेवकों की निगरानी करें और OTP व फोटो डिलीवरी की जाँच करें।'
            )}
          </p>
        </div>
      </div>

      {/* ADMIN OVERVIEW STATS */}
      <div className="impact-kpi-grid">
        <div className="impact-kpi-card">
          <span>👥</span>
          <strong>{users.length}</strong>
          <h3>{t('Registered Users', 'पंजीकृत उपयोगकर्ता')}</h3>
          <small>
            {users.filter((u) => u.role === 'Donor').length} D · {users.filter((u) => u.role === 'NGO').length} N · {users.filter((u) => u.role === 'Volunteer').length} V
          </small>
        </div>

        <div className="impact-kpi-card">
          <span>📦</span>
          <strong>{donations.length}</strong>
          <h3>{t('Total Donations', 'कुल भोजन दान')}</h3>
          <small>{t('Across all statuses', 'सभी स्थितियों में')}</small>
        </div>

        <div className="impact-kpi-card">
          <span>🍽️</span>
          <strong>{deliveredMeals}</strong>
          <h3>{t('Delivered Meals', 'पहुँचाई गई थालियाँ')}</h3>
          <small>{t('Verified deliveries', 'सत्यापित डिलीवरी')}</small>
        </div>

        <div className="impact-kpi-card">
          <span>⛔</span>
          <strong>{expiredCount}</strong>
          <h3>{t('Expired / Blocked', 'समय समाप्त / रोके गए')}</h3>
          <small>{t('Prevented unsafe pickups', 'असुरक्षित पिकअप से बचाया')}</small>
        </div>
      </div>

      {/* DONATIONS & VERIFICATION AUDIT */}
      <section className="extra-panel">
        <div className="ngo-section-head">
          <h3>🍽️ {t('All Donations & Verification Audit', 'सभी भोजन दान व सत्यापन रिकॉर्ड')}</h3>
          <div className="ngo-filter-pills">
            {['All', 'Available', 'Accepted', 'Assigned', 'Picked Up', 'Delivered', 'Expired'].map((st) => (
              <button
                key={st}
                type="button"
                className={statusFilter === st ? 'filter-pill active' : 'filter-pill'}
                onClick={() => setStatusFilter(st)}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {filteredDonations.length === 0 ? (
          <p className="donor-empty">{t('No donations match this filter.', 'इस फ़िल्टर के लिए कोई दान नहीं मिला।')}</p>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>{t('Food Item', 'भोजन')}</th>
                  <th>{t('Plates', 'थालियाँ')}</th>
                  <th>{t('Donor / Location', 'डोनर / स्थान')}</th>
                  <th>{t('Status', 'स्थिति')}</th>
                  <th>{t('OTP / Proof', 'OTP / प्रमाण')}</th>
                  <th>{t('Action', 'कार्रवाई')}</th>
                </tr>
              </thead>
              <tbody>
                {filteredDonations.map((item) => {
                  const effStatus = getEffectiveStatus(item)
                  return (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.foodName}</strong>
                        <div className="food-meta">{item.category} · {item.dietary || 'Vegetarian'}</div>
                      </td>
                      <td>{item.quantity}</td>
                      <td>
                        <div>{item.donorOrg || 'Donor'}</div>
                        <div className="food-meta">📍 {item.location}</div>
                      </td>
                      <td>
                        <span className={`urgency-badge ${effStatus === 'Delivered' ? 'urgency-ok' : effStatus === 'Expired' ? 'urgency-high' : 'urgency-mid'}`}>
                          {effStatus}
                        </span>
                      </td>
                      <td>
                        <div className="food-meta">Pickup: {item.pickupOTP} · Deliv: {item.deliveryOTP}</div>
                        {item.proofPhoto && <span className="badge-pill">📸 Proof Attached</span>}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="admin-del-btn"
                          onClick={() => deleteDonation(item.id)}
                        >
                          {t('Remove', 'हटाएँ')}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* USERS DIRECTORY */}
      <section className="extra-panel">
        <div className="ngo-section-head">
          <h3>👥 {t('Registered Users Directory', 'पंजीकृत उपयोगकर्ता सूची')} ({filteredUsers.length})</h3>
          <div className="ngo-filter-pills">
            {['All', 'Donor', 'NGO', 'Volunteer'].map((r) => (
              <button
                key={r}
                type="button"
                className={roleFilter === r ? 'filter-pill active' : 'filter-pill'}
                onClick={() => setRoleFilter(r)}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        {filteredUsers.length === 0 ? (
          <p className="donor-empty">{t('No users recorded yet.', 'अभी कोई उपयोगकर्ता रिकॉर्ड नहीं है।')}</p>
        ) : (
          <div className="ngo-grid">
            {filteredUsers.map((u) => {
              const rd = u.roleDetails || {}
              return (
                <article className="ngo-card" key={u.uid}>
                  <div className="food-card-badges">
                    <span className="badge-pill">{u.role}</span>
                    {u.city && <span className="badge-pill badge-neutral">📍 {u.city}</span>}
                  </div>
                  <h4>{rd.ngoName || rd.organizationName || u.name}</h4>
                  <p className="food-meta">👤 {u.name} · 📧 {u.email}</p>
                  {u.phone && <p className="food-meta">📱 {u.phone}</p>}
                  {u.role === 'NGO' && rd.dailyCapacity && (
                    <p className="food-meta">🍽️ Capacity: {rd.dailyCapacity} · {rd.dietaryPreference}</p>
                  )}
                  {u.role === 'Volunteer' && rd.vehicleType && (
                    <p className="food-meta">🛵 {rd.vehicleType} · {rd.serviceZone}</p>
                  )}
                  {u.role === 'Donor' && rd.donorCategory && (
                    <p className="food-meta">🏢 {rd.donorCategory}</p>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}

export default AdminDashboard
