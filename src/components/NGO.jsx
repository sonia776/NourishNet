import { useEffect, useState } from 'react'
import {
  useDonations,
  useCapacity,
  useNgoRequests,
  useArchivedNgoDonationIds,
  addNgoRequest,
  updateNgoRequest,
  deleteNgoRequest,
  archiveDonationForNgo,
  setCapacity,
  updateDonation,
  getSafeUntil,
  matchesOwner
} from './donationStore.js'
import SafeCountdown, { useNow } from './SafeCountdown.jsx'
import './NGO.css'

const API_BASE = (import.meta.env.VITE_AI_API_URL || 'http://localhost:8000').replace(/\/$/, '')

function NGO({ language = 'en', profile }) {
  const hindi = language === 'hi'
  const t = (en, hi) => (hindi ? hi : en)

  const donations = useDonations()
  const capacity = useCapacity()
  const ngoRequests = useNgoRequests()
  const archivedNgoDonationIds = useArchivedNgoDonationIds()
  const now = useNow()

  const ngoEmail = (profile?.email || '').trim().toLowerCase()
  const ngoUid = (profile?.uid || '').trim()
  const ngoPhone = (profile?.phone || '').trim()
  const ngoName =
    profile?.roleDetails?.ngoName ||
    profile?.name ||
    t('Partner NGO', 'सहयोगी NGO')
  const ngoDietPref = profile?.roleDetails?.dietaryPreference || t('All Preferences', 'सभी प्रकार')
  const ngoRegId = profile?.roleDetails?.registrationId || ''
  const ngoAddress = profile?.roleDetails?.ngoAddress || profile?.city || ''

  const [capacityInput, setCapacityInput] = useState(String(capacity))
  const [dietFilter, setDietFilter] = useState('All')
  const [openId, setOpenId] = useState(null)
  const [matchMap, setMatchMap] = useState({})

  useEffect(() => {
    setCapacityInput(String(capacity))
  }, [capacity])

  // NGO Food Requirement Form State
  const [reqQuantity, setReqQuantity] = useState('')
  const [reqCategory, setReqCategory] = useState('Cooked Food')
  const [reqDietary, setReqDietary] = useState('Vegetarian')
  const [reqLocation, setReqLocation] = useState(ngoAddress)
  const [reqNeededBy, setReqNeededBy] = useState('')
  const [reqPhone, setReqPhone] = useState(profile?.phone || '')
  const [reqNotes, setReqNotes] = useState('')
  const [reqFeedback, setReqFeedback] = useState('')

  const today = new Date(now).toDateString()

  // Strictly scope Sent Requirements to THIS NGO account
  const myNgoRequests = ngoRequests.filter((req) =>
    matchesOwner(req.ngoEmail, req.ngoUid, profile)
  )
  const myRequestIds = new Set(myNgoRequests.map((r) => Number(r.id)))

  const allAvailable = donations
    .filter((item) => {
      if (item.status !== 'Available' || getSafeUntil(item) <= now) return false
      if (item.rejected) {
        if (!item.rejectedByEmail || matchesOwner(item.rejectedByEmail, item.rejectedByUid, profile)) {
          return false
        }
      }
      if (item.targetNgo || item.targetNgoEmail) {
        const matchesThisNgo =
          matchesOwner(item.targetNgoEmail, '', profile) ||
          (item.ngoRequestId && myRequestIds.has(Number(item.ngoRequestId))) ||
          (!item.targetNgoEmail && !item.ngoRequestId && item.targetNgo === ngoName)
        if (!matchesThisNgo) return false
      }
      return true
    })
    .sort((a, b) => getSafeUntil(a) - getSafeUntil(b))

  const available = allAvailable
    .filter((item) => {
      if (dietFilter === 'All') return true
      return (item.dietary || 'Vegetarian') === dietFilter
    })
    .sort((a, b) => {
      const aUrgent = getSafeUntil(a) - now <= 5400000
      const bUrgent = getSafeUntil(b) - now <= 5400000
      if (aUrgent !== bUrgent) return aUrgent ? -1 : 1
      const aScore = matchMap[a.id]?.score ?? 0
      const bScore = matchMap[b.id]?.score ?? 0
      if (aScore !== bScore) return bScore - aScore
      return getSafeUntil(a) - getSafeUntil(b)
    })

  // Strictly scope Accepted, Delivered, Used Capacity, and Rejected to THIS NGO account
  // (All accepted items stay counted even if cards are dismissed from the UI)
  const accepted = donations.filter(
    (item) =>
      item.acceptedAt && matchesOwner(item.acceptedByEmail, item.acceptedByUid, profile)
  )
  const archivedNgoSet = new Set(archivedNgoDonationIds.map(Number))
  const visibleAccepted = accepted.filter((item) => !archivedNgoSet.has(Number(item.id)))
  const delivered = accepted.filter((item) => item.status === 'Delivered')
  const totalMealsDelivered = delivered.reduce((sum, item) => sum + Number(item.quantity || 0), 0)
  const rejected = donations.filter(
    (item) =>
      item.rejected &&
      item.status === 'Available' &&
      matchesOwner(item.rejectedByEmail, item.rejectedByUid, profile)
  )

  const used = accepted
    .filter(
      (item) =>
        new Date(item.acceptedAt).toDateString() === today ||
        (item.status !== 'Delivered' && getSafeUntil(item) > now)
    )
    .reduce((sum, item) => sum + Number(item.quantity), 0)

  const remaining = Math.max(0, capacity - used)
  const percent = capacity > 0 ? Math.min(100, (used / capacity) * 100) : 100

  useEffect(() => {
    let active = true
    const params = new URLSearchParams({
      ngoName: ngoName || 'Partner NGO',
      ngoAddress: ngoAddress || 'Noida',
      dietaryPreference: ngoDietPref || 'Both Veg & Non-Veg',
      remainingCapacity: String(remaining)
    })

    fetch(`${API_BASE}/api/ngo-recommendations?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !Array.isArray(data?.recommendations)) return
        const nextMap = {}
        data.recommendations.forEach((rec) => {
          nextMap[rec.donationId] = rec
        })
        setMatchMap(nextMap)
      })
      .catch(() => {})

    return () => {
      active = false
    }
  }, [donations.length, remaining, ngoName, ngoAddress, ngoDietPref])

  const handleCapacity = (e) => {
    e.preventDefault()
    setCapacity(Number(capacityInput))
  }

  const handleAccept = (item) => {
    if (getSafeUntil(item) <= Date.now() || Number(item.quantity) > remaining) {
      return
    }
    updateDonation(item.id, {
      status: 'Accepted',
      acceptedAt: Date.now(),
      acceptedBy: ngoName,
      acceptedByEmail: ngoEmail,
      acceptedByUid: ngoUid,
      acceptedByPhone: ngoPhone,
      acceptedByAddress: ngoAddress || ''
    })
    if (item.ngoRequestId) {
      updateNgoRequest(item.ngoRequestId, { status: 'NGO Confirmed' })
    }
  }

  const handlePostRequirement = (e) => {
    e.preventDefault()
    setReqFeedback('')
    if (!reqQuantity || Number(reqQuantity) <= 0 || !reqLocation.trim()) return

    addNgoRequest({
      ngoName,
      ngoEmail,
      ngoUid,
      quantity: Number(reqQuantity),
      category: reqCategory,
      dietary: reqDietary,
      location: reqLocation.trim(),
      neededBy: reqNeededBy,
      contactPhone: reqPhone.trim(),
      notes: reqNotes.trim()
    })

    setReqFeedback(
      t(
        'Food requirement sent to Donors! Donors can now see and accept your request.',
        'भोजन की आवश्यकता डोनर्स को भेज दी गई है! अब डोनर इसे स्वीकार कर सकते हैं।'
      )
    )
    setReqQuantity('')
    setReqNeededBy('')
    setReqNotes('')
  }

  const getUrgencyBadge = (item) => {
    const msLeft = getSafeUntil(item) - now
    if (msLeft < 3600000) {
      return { cls: 'urgency-high', text: t('🔥 High Urgency (<1h)', '🔥 अति आवश्यक (<1 घंटे)') }
    }
    if (msLeft < 7200000) {
      return { cls: 'urgency-mid', text: t('⏳ Priority (<2h)', '⏳ प्राथमिकता (<2 घंटे)') }
    }
    return { cls: 'urgency-ok', text: t('✅ Safe Window', '✅ सुरक्षित समय') }
  }

  const statusText = {
    Accepted: t('Waiting for volunteer', 'स्वयंसेवक का इंतज़ार'),
    Assigned: t('Volunteer on the way', 'स्वयंसेवक रास्ते में'),
    'Picked Up': t('Picked up', 'खाना ले लिया गया'),
    Delivered: t('Delivered', 'पहुँचा दिया गया')
  }

  return (
    <div className="ngo-dashboard">
      <div className="ngo-profile-strip">
        <div>
          <strong>🏛️ {ngoName}</strong>
          {ngoRegId && <span className="badge-pill badge-neutral">ID: {ngoRegId}</span>}
          <span className="badge-pill">{ngoDietPref}</span>
        </div>
        {ngoAddress && <p>📍 {ngoAddress}</p>}
      </div>

      <div className="ngo-stats">
        <div><span>🍱</span><strong>{allAvailable.length}</strong>{t('Available Nearby', 'आस-पास उपलब्ध')}</div>
        <div>
          <span>🚚</span>
          <strong>{accepted.filter((i) => i.status !== 'Delivered' && getSafeUntil(i) > now).length}</strong>
          {t('In Progress', 'प्रक्रिया में')}
        </div>
        <div>
          <span>💚</span>
          <strong>{delivered.length}</strong>
          {t('Delivered', 'पहुँचाए गए')}
        </div>
        <div>
          <span>🍽️</span>
          <strong>{totalMealsDelivered}</strong>
          {t('Meals Received', 'प्राप्त थालियाँ')}
        </div>
      </div>

      <section className="ngo-panel">
        <h2>{t('Capacity & Receiving Limit', 'क्षमता प्रबंधन')}</h2>
        <form className="ngo-capacity-form" onSubmit={handleCapacity}>
          <label htmlFor="ngo-capacity">
            {t('Plates we can accept per day', 'हम प्रतिदिन कितनी प्लेट ले सकते हैं')}
          </label>
          <input
            id="ngo-capacity"
            type="number"
            min="0"
            value={capacityInput}
            onChange={(e) => setCapacityInput(e.target.value)}
            required
          />
          <button type="submit">{t('Save', 'सेव करें')}</button>
        </form>
        <div className="ngo-bar">
          <div style={{ width: `${percent}%` }}></div>
        </div>
        <p>
          {t('Used', 'उपयोग')}: {used} / {capacity} · {t('Remaining', 'बाकी')}: {remaining} {t('plates', 'प्लेट')}
        </p>
      </section>

      {/* NGO FOOD REQUIREMENT FORM -> SENT TO DONORS */}
      <section className="ngo-panel">
        <h2>{t('Request Food / Post Requirement to Donors', 'डोनर्स को भोजन की आवश्यकता भेजें')} 📋</h2>
        <p className="food-meta" style={{ marginBottom: '12px' }}>
          {t(
            'Fill in how much food you need, where to deliver, and dietary type. All Donors will see this requirement on their dashboard.',
            'आपको कितना भोजन, कहाँ और किस प्रकार का चाहिए — यहाँ भरें। यह सभी डोनर्स को उनके डैशबोर्ड पर दिखेगा।'
          )}
        </p>

        {reqFeedback && (
          <div className="donor-banner is-success">{reqFeedback}</div>
        )}

        <form className="ngo-req-form" onSubmit={handlePostRequirement}>
          <div className="ngo-req-grid">
            <div className="ngo-req-field">
              <label htmlFor="req-qty">{t('Quantity Needed (Plates)', 'आवश्यक थालियाँ')} *</label>
              <input
                id="req-qty"
                type="number"
                min="1"
                placeholder="e.g. 80"
                value={reqQuantity}
                onChange={(e) => setReqQuantity(e.target.value)}
                required
              />
            </div>

            <div className="ngo-req-field">
              <label htmlFor="req-cat">{t('Food Category', 'भोजन श्रेणी')}</label>
              <select id="req-cat" value={reqCategory} onChange={(e) => setReqCategory(e.target.value)}>
                <option value="Cooked Food">{t('Cooked Food', 'पका हुआ भोजन')}</option>
                <option value="Packed Food">{t('Packed Food', 'पैक भोजन')}</option>
                <option value="Raw Food">{t('Raw Food', 'कच्चा / सूखा भोजन')}</option>
                <option value="Any">{t('Any Category', 'कोई भी')}</option>
              </select>
            </div>

            <div className="ngo-req-field">
              <label htmlFor="req-diet">{t('Dietary Type', 'आहार प्रकार')}</label>
              <select id="req-diet" value={reqDietary} onChange={(e) => setReqDietary(e.target.value)}>
                <option value="Vegetarian">{t('Vegetarian', 'शाकाहारी')}</option>
                <option value="Non-Vegetarian">{t('Non-Vegetarian', 'मांसाहारी')}</option>
                <option value="Jain">{t('Jain', 'जैन')}</option>
                <option value="Any">{t('Any Dietary', 'कोई भी')}</option>
              </select>
            </div>

            <div className="ngo-req-field">
              <label htmlFor="req-time">{t('Needed By Time', 'कब तक चाहिए')}</label>
              <input
                id="req-time"
                type="datetime-local"
                value={reqNeededBy}
                onChange={(e) => setReqNeededBy(e.target.value)}
              />
            </div>

            <div className="ngo-req-field ngo-req-wide">
              <label htmlFor="req-loc">{t('Where Needed (Delivery Address)', 'कहाँ चाहिए (डिलीवरी पता)')} *</label>
              <input
                id="req-loc"
                type="text"
                placeholder={t('Enter NGO center / distribution location', 'NGO केंद्र / वितरण पता लिखें')}
                value={reqLocation}
                onChange={(e) => setReqLocation(e.target.value)}
                required
              />
            </div>

            <div className="ngo-req-field">
              <label htmlFor="req-phone">{t('Contact Phone', 'संपर्क फ़ोन')}</label>
              <input
                id="req-phone"
                type="tel"
                placeholder="10-digit contact number"
                value={reqPhone}
                onChange={(e) => setReqPhone(e.target.value)}
              />
            </div>

            <div className="ngo-req-field">
              <label htmlFor="req-notes">{t('Additional Notes', 'अतिरिक्त जानकारी')}</label>
              <input
                id="req-notes"
                type="text"
                placeholder={t('e.g. Hot lunch for 80 residents', 'जैसे: 80 लोगों के लिए दोपहर का भोजन')}
                value={reqNotes}
                onChange={(e) => setReqNotes(e.target.value)}
              />
            </div>
          </div>

          <button type="submit">
            {t('Send Food Requirement to Donors →', 'डोनर्स को आवश्यकता भेजें →')}
          </button>
        </form>

        {myNgoRequests.length > 0 && (
          <div className="ngo-posted-reqs">
            <h3>{t('Your Sent Requirements', 'भेजी गई आवश्यकताएँ')} ({myNgoRequests.length})</h3>
            <div className="ngo-grid">
              {myNgoRequests.map((req) => (
                <article className="ngo-card" key={req.id}>
                  <div className="food-card-badges">
                    <span
                      className={`urgency-badge ${
                        req.status === 'Food Offer Sent' || req.status === 'Donor Accepted'
                          ? 'urgency-ok'
                          : req.status === 'Donor Declined'
                            ? 'urgency-high'
                            : 'urgency-mid'
                      }`}
                    >
                      {req.status === 'Food Offer Sent'
                        ? `🍱 ${t(`Food Offer from ${req.acceptedByDonor || 'Donor'} — Check Offers Below`, `${req.acceptedByDonor || 'डोनर'} से भोजन प्रस्ताव — नीचे देखें`)}`
                        : req.status === 'Donor Accepted'
                          ? `🤝 ${t(`Accepted by ${req.acceptedByDonor || 'Donor'}`, `${req.acceptedByDonor || 'डोनर'} द्वारा स्वीकार`)}`
                          : req.status === 'NGO Confirmed'
                            ? `✅ ${t(`Confirmed with ${req.acceptedByDonor || 'Donor'}`, `${req.acceptedByDonor || 'डोनर'} के साथ कन्फर्म`)}`
                            : req.status === 'Donor Declined'
                              ? `❌ ${t(`Declined by ${req.acceptedByDonor || 'Donor'}`, `${req.acceptedByDonor || 'डोनर'} द्वारा अस्वीकार`)}`
                              : `📢 ${t('Waiting for Donor Response', 'डोनर की प्रतीक्षा')}`}
                    </span>
                    <span className="badge-pill">{req.dietary}</span>
                    <span className="badge-pill badge-neutral">{req.category}</span>
                  </div>
                  <h4>{req.ngoName} · {req.quantity} {t('plates', 'प्लेट')}</h4>
                  <p>📍 {req.location}</p>
                  {req.neededBy && (
                    <p className="food-meta">⏰ {t('Needed by', 'समय सीमा')}: {new Date(req.neededBy).toLocaleString()}</p>
                  )}
                  {req.contactPhone && <p className="food-meta">📱 {req.contactPhone}</p>}
                  {req.notes && <p className="food-meta">📝 {req.notes}</p>}
                  {(req.acceptedByDonor || ['Donor Accepted', 'Food Offer Sent', 'NGO Confirmed', 'Delivered'].includes(req.status)) && (
                    <p className="ngo-impact-tag">
                      🏠 {req.status === 'Donor Declined' ? t('Declined by Donor', 'अस्वीकार करने वाला डोनर') : t('Accepted by Donor', 'स्वीकार करने वाला डोनर')}:{' '}
                      <strong>{req.acceptedByDonor || t('Partner Donor', 'सहयोगी डोनर')}</strong>
                    </p>
                  )}
                  <button
                    type="button"
                    className="ngo-reject"
                    onClick={() => deleteNgoRequest(req.id)}
                  >
                    {t('Remove Request', 'आवश्यकता हटाएँ')}
                  </button>
                </article>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="ngo-panel">
        <div className="ngo-section-head">
          <h2>{t('Incoming Donor Food Offers (Accept / Reject)', 'डोनर्स से आए भोजन प्रस्ताव (स्वीकार / अस्वीकार)')}</h2>
          <div className="ngo-filter-pills">
            {['All', 'Vegetarian', 'Non-Vegetarian', 'Jain'].map((diet) => (
              <button
                key={diet}
                type="button"
                className={dietFilter === diet ? 'filter-pill active' : 'filter-pill'}
                onClick={() => setDietFilter(diet)}
              >
                {diet === 'All' ? t('All Diets', 'सभी') : diet}
              </button>
            ))}
          </div>
        </div>

        {available.length === 0 && (
          <p>{t('No matching food donations available right now.', 'अभी कोई उपयुक्त भोजन दान उपलब्ध नहीं है।')}</p>
        )}

        <div className="ngo-grid">
          {available.map((item, idx) => {
            const tooBig = Number(item.quantity) > remaining
            const open = openId === item.id
            const urgency = getUrgencyBadge(item)
            const match = matchMap[item.id]

            return (
              <article className="ngo-card" key={item.id}>
                <img src={item.photoURL} alt={item.foodName} />

                <div className="food-card-badges">
                  {idx === 0 && (
                    <span className="urgency-badge urgency-high">⚡ #1 {t('Top Priority', 'सर्वोच्च प्राथमिकता')}</span>
                  )}
                  {item.targetNgo && (
                    <span className="match-score-pill is-good">
                      🎯 {t(`Offer for ${item.targetNgo}`, `${item.targetNgo} के लिए प्रस्ताव`)}
                    </span>
                  )}
                  {match && (
                    <span className={`match-score-pill ${match.eligible ? 'is-good' : 'is-ineligible'}`}>
                      🎯 {match.eligible ? `${match.score}% ${t('Match', 'मिलान')}` : t('Dietary/Cap Mismatch', 'सीमा/आहार असंगत')}
                    </span>
                  )}
                  <span className={`urgency-badge ${urgency.cls}`}>{urgency.text}</span>
                  <span className="badge-pill">{item.dietary || 'Vegetarian'}</span>
                </div>

                <h3>{item.foodName}</h3>
                <p className="food-meta">🏠 {t('From Donor', 'डोनर')}: <strong>{item.donorOrg || t('RE:PLATE Donor', 'RE:PLATE डोनर')}</strong></p>
                <p>{item.category} · <strong>{item.quantity}</strong> {t('plates', 'प्लेट')}</p>
                <p>
                  📍 {item.location}
                  {match?.distanceKm !== null && match?.distanceKm !== undefined && (
                    <span> · <strong>~{match.distanceKm} km</strong></span>
                  )}
                </p>
                {match?.reasons?.length > 0 && (
                  <p className="food-meta">🤝 {match.reasons.slice(0, 2).join(' · ')}</p>
                )}
                {item.storage && <p className="food-meta">🧊 {item.storage}</p>}

                <SafeCountdown item={item} now={now} hindi={hindi} />

                <button
                  type="button"
                  className="ngo-link"
                  onClick={() => setOpenId(open ? null : item.id)}
                >
                  {open ? t('Hide details', 'विवरण छिपाएँ') : t('View details', 'विवरण देखें')}
                </button>

                {open && (
                  <div className="ngo-details">
                    <p>{t('Cooked at', 'पकाने का समय')}: {new Date(item.cookingTime).toLocaleString()}</p>
                    <p>{t('Pickup deadline', 'पिकअप अंतिम समय')}: {new Date(item.pickupDeadline).toLocaleString()}</p>
                    <p>{t('Safe until', 'कब तक सुरक्षित')}: {new Date(getSafeUntil(item)).toLocaleString()}</p>
                    {item.notes && <p>{t('Notes', 'नोट्स')}: {item.notes}</p>}
                  </div>
                )}

                {tooBig && (
                  <p className="ngo-warning">
                    {t('Exceeds remaining capacity', 'बाकी क्षमता से अधिक')}
                  </p>
                )}

                <div className="ngo-actions">
                  <button type="button" disabled={tooBig} onClick={() => handleAccept(item)}>
                    {t('Accept', 'स्वीकार करें')}
                  </button>
                  <button
                    type="button"
                    className="ngo-reject"
                    onClick={() => {
                      updateDonation(item.id, {
                        rejected: true,
                        rejectedByEmail: ngoEmail,
                        rejectedByUid: ngoUid
                      })
                      if (item.ngoRequestId) {
                        updateNgoRequest(item.ngoRequestId, { status: 'NGO Declined' })
                      }
                    }}
                  >
                    {t('Reject', 'अस्वीकार करें')}
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      </section>

      <section className="ngo-panel">
        <h2>{t('Accepted & Tracked Donations', 'स्वीकार और ट्रैक किए गए दान')}</h2>
        {visibleAccepted.length === 0 && <p>{t('Nothing accepted yet.', 'अभी कुछ स्वीकार नहीं किया।')}</p>}
        <div className="ngo-grid">
          {visibleAccepted.map((item) => (
            <article className="ngo-card" key={item.id}>
              <button
                type="button"
                className="card-dismiss-x"
                aria-label={t('Remove donation card from dashboard', 'दान कार्ड डैशबोर्ड से हटाएँ')}
                title={t('Remove from dashboard (keeps your Meals Received & Delivered totals)', 'डैशबोर्ड से स्थायी रूप से हटाएँ (आपकी प्राप्त थालियाँ और डिलीवरी गिनती सुरक्षित रहेगी)')}
                onClick={() => archiveDonationForNgo(item.id)}
              >
                ✕
              </button>
              <h3>{item.foodName}</h3>
              <p className="food-meta">🏠 {t('From Donor', 'डोनर')}: <strong>{item.donorOrg || item.donorEmail || t('RE:PLATE Donor', 'RE:PLATE डोनर')}</strong></p>
              <p>{item.quantity} {t('plates', 'प्लेट')} · 📍 {item.location}</p>
              <p className={`ngo-status ${item.status.replace(' ', '-').toLowerCase()}`}>
                {t('Status', 'स्थिति')}: <strong>{statusText[item.status]}</strong>
              </p>
              {(item.volunteer || ['Assigned', 'Picked Up', 'Delivered'].includes(item.status)) && (() => {
                const volunteerDisplay = (
                  item.volunteerName ||
                  (item.volunteerEmail ? item.volunteerEmail.split('@')[0] : '') ||
                  t('Assigned Volunteer', 'निर्धारित स्वयंसेवक')
                ).trim()
                const volunteerPhone = (item.volunteerPhone || '').trim()
                return (
                  <div className="volunteer-arrival-badge">
                    <span>🚴</span>
                    <div>
                      {item.status === 'Assigned' && (
                        <>
                          <strong>{volunteerDisplay}</strong>{' '}
                          {t('confirmed pickup & is coming to deliver this food to your NGO.', 'ने पिकअप कन्फर्म किया है — भोजन लेकर आपके NGO आ रहे हैं।')}
                        </>
                      )}
                      {item.status === 'Picked Up' && (
                        <>
                          <strong>{volunteerDisplay}</strong>{' '}
                          {t('is coming to deliver your food.', 'आपका भोजन पहुँचाने आ रहे हैं।')}
                        </>
                      )}
                      {item.status === 'Delivered' && (
                        <>
                          {t('Delivered by', 'डिलीवर किया गया')}: <strong>{volunteerDisplay}</strong>
                        </>
                      )}
                      {volunteerPhone && (
                        <div style={{ marginTop: '3px', fontSize: '12.5px' }}>
                          📞 {t('Volunteer Contact', 'स्वयंसेवक नंबर')}:{' '}
                          <a href={`tel:${volunteerPhone}`} style={{ color: 'inherit', fontWeight: 700 }}>
                            {volunteerPhone}
                          </a>
                        </div>
                      )}
                    </div>
                  </div>
                )
              })()}
              {item.status !== 'Delivered' && (
                <SafeCountdown item={item} now={now} hindi={hindi} />
              )}
              {item.status === 'Picked Up' && item.volunteer && (() => {
                const volunteerDisplay = (
                  item.volunteerName ||
                  (item.volunteerEmail ? item.volunteerEmail.split('@')[0] : '') ||
                  t('Assigned Volunteer', 'निर्धारित स्वयंसेवक')
                ).trim()
                return (
                  <div className="ngo-otp">
                    <p style={{ margin: 0 }}>
                      {t('Delivery OTP', 'डिलीवरी OTP')}:{' '}
                      <strong>{item.deliveryOTP}</strong>
                    </p>
                    <small style={{ display: 'block', marginTop: '4px', opacity: 0.9 }}>
                      🔒 {t(
                        `Share this OTP with ${volunteerDisplay} when they arrive for delivery — do not share with anyone else.`,
                        `डिलीवरी के समय यह OTP केवल ${volunteerDisplay} को ही बताएँ — किसी और से साझा न करें।`
                      )}
                    </small>
                  </div>
                )
              })()}
              {item.status === 'Delivered' && (
                <p className="ngo-impact-tag">
                  ♻️ ~{(Number(item.quantity || 0) * 0.35).toFixed(1)} kg {t('saved', 'बचाया')} · ~{(Number(item.quantity || 0) * 0.875).toFixed(1)} kg CO₂e
                </p>
              )}
              {item.proofPhoto && (
                <img src={item.proofPhoto} alt={t('Delivery proof', 'डिलीवरी का प्रमाण')} />
              )}
            </article>
          ))}
        </div>
      </section>

      {rejected.length > 0 && (
        <section className="ngo-panel">
          <h2>{t('Rejected', 'अस्वीकृत')}</h2>
          {rejected.map((item) => (
            <p className="ngo-rejected" key={item.id}>
              {item.foodName} ({item.quantity} {t('plates', 'प्लेट')})
              <button
                type="button"
                className="ngo-link"
                onClick={() => {
                  updateDonation(item.id, {
                    rejected: false,
                    rejectedByEmail: '',
                    rejectedByUid: ''
                  })
                  if (item.ngoRequestId) {
                    updateNgoRequest(item.ngoRequestId, {
                      status: item.targetNgo ? 'Food Offer Sent' : 'Open'
                    })
                  }
                }}
              >
                {t('Undo', 'वापस लाएँ')}
              </button>
            </p>
          ))}
        </section>
      )}
    </div>
  )
}

export default NGO
