import { useDonations, useSyncStatus, getSafeUntil, matchesOwner } from './donationStore.js'
import { useNow } from './SafeCountdown.jsx'

function ImpactDashboard({ language = 'en', profile }) {
  const hindi = language === 'hi'
  const t = (en, hi) => (hindi ? hi : en)

  const allDonations = useDonations()
  const syncStatus = useSyncStatus()
  const now = useNow()

  const role = (profile?.role || '').trim()
  const donations = allDonations.filter((d) => {
    if (role === 'Donor') return matchesOwner(d.donorEmail, d.donorUid, profile)
    if (role === 'NGO') return Boolean(d.acceptedAt) && matchesOwner(d.acceptedByEmail, d.acceptedByUid, profile)
    if (role === 'Volunteer') return matchesOwner(d.volunteerEmail, d.volunteerUid, profile)
    return false
  })

  const delivered = donations.filter((d) => d.status === 'Delivered')
  const pickedUp = donations.filter((d) => ['Picked Up', 'Delivered'].includes(d.status))
  const activeSafe = donations.filter(
    (d) => !d.rejected && d.status !== 'Delivered' && getSafeUntil(d) > now
  )
  const expiredCount = donations.filter(
    (d) => d.status !== 'Delivered' && getSafeUntil(d) <= now
  ).length

  const mealsRescued = delivered.reduce((sum, d) => sum + Number(d.quantity || 0), 0)
  const foodWeightKg = Number((mealsRescued * 0.35).toFixed(1))
  const co2eAvoidedKg = Number((foodWeightKg * 2.5).toFixed(1))

  const mealsPct = Math.min(100, Math.round((mealsRescued / 1000) * 100))
  const weightPct = Math.min(100, Math.round((foodWeightKg / 350) * 100))

  // Calculate average listing-to-delivery minutes from real timestamps when available
  const timedDeliveries = delivered.filter((d) => d.createdAt && d.deliveredAt && d.deliveredAt >= d.createdAt)
  const avgMinutes = timedDeliveries.length
    ? Math.round(
        timedDeliveries.reduce((sum, d) => sum + (d.deliveredAt - d.createdAt) / 60000, 0) /
          timedDeliveries.length
      )
    : null

  return (
    <div className="extra-page">
      <div className="extra-page-head">
        <div>
          <h2>📊 {t('RE:PLATE Live Impact Dashboard', 'RE:PLATE लाइव प्रभाव डैशबोर्ड')}</h2>
          <p>
            {t(
              'Actual recorded rescue metrics from verified pickups and deliveries, paired with transparent pilot targets.',
              'सत्यापित पिकअप और डिलीवरी से प्राप्त वास्तविक आंकड़े और पायलट लक्ष्य।'
            )}
          </p>
        </div>
        <span className={`sync-pill ${syncStatus.connected ? 'is-online' : 'is-local'}`}>
          {syncStatus.connected
            ? `🟢 ${t('Live DB Synced', 'लाइव डेटाबेस सिंक')}`
            : `🟡 ${t('Local Cache Mode', 'स्थानीय कैश मोड')}`}
        </span>
      </div>

      {/* RECORDED IMPACT METRICS */}
      <div className="impact-kpi-grid">
        <div className="impact-kpi-card">
          <span>🍽️</span>
          <strong>{mealsRescued}</strong>
          <h3>{t('Meals Rescued', 'बचाई गई थालियाँ')}</h3>
          <small>{t('From delivered donations', 'सफल डिलीवरी से')}</small>
        </div>

        <div className="impact-kpi-card">
          <span>⚖️</span>
          <strong>{foodWeightKg} kg</strong>
          <h3>{t('Food Waste Diverted', 'बचाया गया भोजन भार')}</h3>
          <small>{t('Est. ~0.35 kg per meal', 'अनुमान ~0.35 किग्रा / थाली')}</small>
        </div>

        <div className="impact-kpi-card">
          <span>🚚</span>
          <strong>{pickedUp.length} / {delivered.length}</strong>
          <h3>{t('Pickups / Deliveries', 'पिकअप / डिलीवरी')}</h3>
          <small>{t('Verified OTP handovers', 'OTP सत्यापित हैंडओवर')}</small>
        </div>

        <div className="impact-kpi-card">
          <span>🌿</span>
          <strong>{co2eAvoidedKg} kg</strong>
          <h3>{t('Est. CO₂e Avoided', 'अनुमानित CO₂e बचत')}</h3>
          <small>{t('Est. ~2.5 kg CO₂e per kg food', 'अनुमान ~2.5 किग्रा CO₂e / किग्रा')}</small>
        </div>
      </div>

      {/* PILOT TARGETS PROGRESS */}
      <div className="extra-two-col">
        <section className="extra-panel">
          <h3>🎯 {t('30-Day Pilot Targets (Progress)', '30-दिन के पायलट लक्ष्य')}</h3>
          <p className="food-meta">
            {t(
              'These are pilot targets, not guaranteed outcomes. Progress updates live from completed deliveries.',
              'ये हमारे 30-दिन के पायलट लक्ष्य हैं — प्रगति वास्तविक डिलीवरी से अपडेट होती है।'
            )}
          </p>

          <div className="target-bar-block">
            <div className="target-bar-head">
              <span>{t('Meals Rescued Target', 'भोजन थालियाँ लक्ष्य')}</span>
              <strong>{mealsRescued} / 1,000 ({mealsPct}%)</strong>
            </div>
            <div className="ngo-bar">
              <div style={{ width: `${mealsPct}%` }}></div>
            </div>
          </div>

          <div className="target-bar-block">
            <div className="target-bar-head">
              <span>{t('Food Waste Diverted Target', 'भोजन अपशिष्ट बचाव लक्ष्य')}</span>
              <strong>{foodWeightKg} / 350 kg ({weightPct}%)</strong>
            </div>
            <div className="ngo-bar">
              <div style={{ width: `${weightPct}%` }}></div>
            </div>
          </div>

          <div className="target-meta-row">
            <span>⏱️ {t('Listing-to-Pickup Target', 'पिकअप समय लक्ष्य')}: <strong>&lt; 60 min</strong></span>
            <span>
              {t('Avg Recorded Cycle', 'औसत दर्ज समय')}:{' '}
              <strong>{avgMinutes !== null ? `${avgMinutes} min` : t('Awaiting deliveries', 'डिलीवरी की प्रतीक्षा')}</strong>
            </span>
          </div>
        </section>

        <section className="extra-panel">
          <h3>📐 {t('Pipeline & Calculation Assumptions', 'प्रक्रिया व गणना आधार')}</h3>
          <ul className="assumptions-list">
            <li>
              <strong>{t('Active Safe Listings', 'सक्रिय सुरक्षित दान')}:</strong> {activeSafe.length}
            </li>
            <li>
              <strong>{t('Expired / Blocked Safely', 'समय समाप्त (सुरक्षित रूप से रोके गए)')}:</strong> {expiredCount}
            </li>
            <li>
              <strong>{t('Meal Weight Factor', 'थाली भार आधार')}:</strong> 0.35 kg {t('per rescued plate', 'प्रति थाली')}
            </li>
            <li>
              <strong>{t('Emissions Factor', 'उत्सर्जन आधार')}:</strong> 2.5 kg CO₂e {t('avoided per kg food saved', 'प्रति किग्रा भोजन बचत')}
            </li>
          </ul>
        </section>
      </div>

      {/* RECENT VERIFIED DELIVERIES (HIDDEN FOR NGO ROLE) */}
      {role !== 'NGO' && (
        <section className="extra-panel">
          <h3>✅ {t('Verified Rescue History', 'सत्यापित डिलीवरी इतिहास')} ({delivered.length})</h3>
          {delivered.length === 0 ? (
            <p className="donor-empty">
              {t(
                'No completed deliveries recorded yet. Complete a Donor → NGO → Volunteer rescue to see live impact here!',
                'अभी कोई डिलीवरी पूरी नहीं हुई है। लाइव प्रभाव देखने के लिए डोनर → NGO → स्वयंसेवक चक्र पूरा करें!'
              )}
            </p>
          ) : (
            <div className="ngo-grid">
              {delivered.map((item) => (
                <article className="ngo-card" key={item.id}>
                  {item.proofPhoto && <img src={item.proofPhoto} alt={item.foodName} />}
                  <h4>{item.foodName}</h4>
                  <p>🍽️ <strong>{item.quantity}</strong> {t('plates', 'प्लेट')} · 📍 {item.location}</p>
                  {item.acceptedBy && <p className="food-meta">🏛️ {item.acceptedBy}</p>}
                  <p className="ngo-impact-tag">
                    ♻️ ~{(Number(item.quantity || 0) * 0.35).toFixed(1)} kg · ~{(Number(item.quantity || 0) * 0.875).toFixed(1)} kg CO₂e
                  </p>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  )
}

export default ImpactDashboard
