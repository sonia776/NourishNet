import { useState } from 'react'
import {
  useDonations,
  useNgoRequests,
  updateDonation,
  getSafeUntil,
  compressImage,
  matchesOwner
} from './donationStore.js'
import SafeCountdown, { useNow } from './SafeCountdown.jsx'
import './Volunteer.css'

const STEPS = ['Assigned', 'Picked Up', 'Delivered']

const KNOWN_LOCATIONS = {
  'gl bajaj': [28.4728, 77.4883],
  'galgotias college': [28.4567, 77.4979],
  galgotia: [28.3669, 77.5413],
  sharda: [28.473, 77.482],
  bennett: [28.4506, 77.5842],
  'pari chowk': [28.4646, 77.5096],
  'knowledge park': [28.4697, 77.4892],
  alpha: [28.475, 77.515],
  beta: [28.479, 77.508],
  gamma: [28.484, 77.501],
  'greater noida': [28.4744, 77.504],
  'sector 18': [28.5708, 77.3261],
  noida: [28.5355, 77.391],
  indirapuram: [28.6415, 77.3714],
  vaishali: [28.649, 77.3397],
  ghaziabad: [28.6692, 77.4538],
  gurgaon: [28.4595, 77.0266],
  gurugram: [28.4595, 77.0266],
  faridabad: [28.4089, 77.3178],
  'north campus': [28.6892, 77.2111],
  'connaught place': [28.6315, 77.2167],
  rohini: [28.7041, 77.1025],
  dwarka: [28.5921, 77.046],
  saket: [28.5245, 77.2066],
  'lajpat nagar': [28.5677, 77.2433],
  delhi: [28.6139, 77.209],
  gokuldham: [19.1706, 72.8749],
  goregaon: [19.1663, 72.8526],
  andheri: [19.1136, 72.8697],
  bandra: [19.0596, 72.8295],
  dadar: [19.0178, 72.8478],
  thane: [19.2183, 72.9781],
  'navi mumbai': [19.033, 73.0297],
  mumbai: [19.076, 72.8777],
  pune: [18.5204, 73.8567],
  indiranagar: [12.9784, 77.6408],
  koramangala: [12.9352, 77.6245],
  bengaluru: [12.9716, 77.5946],
  bangalore: [12.9716, 77.5946]
}

function hashOffset(text, salt = 0) {
  let h = 2166136261 ^ salt
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return ((h >>> 0) % 1000) / 1000 - 0.5
}

function geocodeLocal(address, fallbackCenter = [28.5355, 77.391]) {
  const clean = (address || '').trim().toLowerCase()
  for (const [key, coords] of Object.entries(KNOWN_LOCATIONS)) {
    if (clean.includes(key)) {
      return [
        Number((coords[0] + hashOffset(clean, 1) * 0.016).toFixed(5)),
        Number((coords[1] + hashOffset(clean, 2) * 0.016).toFixed(5))
      ]
    }
  }
  return [
    Number((fallbackCenter[0] + hashOffset(clean || 'replate', 3) * 0.05).toFixed(5)),
    Number((fallbackCenter[1] + hashOffset(clean || 'replate', 4) * 0.05).toFixed(5))
  ]
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180
  const r = 6371
  const dp = toRad(lat2 - lat1)
  const dl = toRad(lng2 - lng1)
  const a =
    Math.sin(dp / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dl / 2) ** 2
  return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function resolveRouteInfo(item, ngoRequests) {
  const pickupAddress = (item.location || '').trim()
  const ngoName = (item.acceptedBy || item.targetNgo || '').trim()

  const matchedReq = ngoRequests.find(
    (r) =>
      (item.ngoRequestId && Number(r.id) === Number(item.ngoRequestId)) ||
      (ngoName && (r.ngoName || '').trim().toLowerCase() === ngoName.toLowerCase())
  )

  const deliveryAddress = (
    item.acceptedByAddress ||
    item.routePreview?.deliveryAddress ||
    matchedReq?.location ||
    ''
  ).trim()

  const donorPhone = (item.donorPhone || '').trim()
  const ngoPhone = (item.acceptedByPhone || item.ngoPhone || matchedReq?.contactPhone || '').trim()

  const serverPreview = item.routePreview
  if (
    serverPreview &&
    serverPreview.distanceKm != null &&
    deliveryAddress &&
    (serverPreview.deliveryAddress || '').trim().toLowerCase() === deliveryAddress.toLowerCase()
  ) {
    return {
      pickupAddress,
      deliveryAddress,
      ngoName,
      donorPhone,
      ngoPhone,
      distanceKm: serverPreview.distanceKm,
      estimatedMinutes: serverPreview.estimatedMinutes,
      pickupLat: serverPreview.pickupLat,
      pickupLng: serverPreview.pickupLng,
      deliveryLat: serverPreview.deliveryLat,
      deliveryLng: serverPreview.deliveryLng,
      googleMapsUrl: serverPreview.googleMapsDirectionsUrl
    }
  }

  const [pLat, pLng] = geocodeLocal(pickupAddress || 'Donor Location')
  let dLat = null
  let dLng = null
  let distanceKm = null
  let estimatedMinutes = null

  if (deliveryAddress) {
    ;[dLat, dLng] = geocodeLocal(deliveryAddress, [pLat, pLng])
    const straight = haversineKm(pLat, pLng, dLat, dLng)
    distanceKm =
      pickupAddress.toLowerCase() === deliveryAddress.toLowerCase()
        ? 0.2
        : Number(Math.max(0.4, straight * 1.22).toFixed(1))
    estimatedMinutes = Math.max(4, Math.round((distanceKm / 24) * 60) + 2)
  }

  const googleMapsUrl = deliveryAddress
    ? `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(pickupAddress)}&destination=${encodeURIComponent(deliveryAddress)}&travelmode=driving`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pickupAddress || 'India')}`

  return {
    pickupAddress,
    deliveryAddress,
    ngoName,
    donorPhone,
    ngoPhone,
    distanceKm,
    estimatedMinutes,
    pickupLat: pLat,
    pickupLng: pLng,
    deliveryLat: dLat,
    deliveryLng: dLng,
    googleMapsUrl
  }
}

function PickupDeliveryMapPreview({ route, item, now, hindi }) {
  const t = (en, hi) => (hindi ? hi : en)
  const minsLeft = Math.max(0, Math.round((getSafeUntil(item) - now) / 60000))
  const hasDelivery = Boolean(route.deliveryAddress && route.deliveryLat != null)

  let px = 78
  let py = 104
  let dx = 282
  let dy = 56

  if (hasDelivery && route.pickupLat != null) {
    const minLat = Math.min(route.pickupLat, route.deliveryLat)
    const maxLat = Math.max(route.pickupLat, route.deliveryLat)
    const minLng = Math.min(route.pickupLng, route.deliveryLng)
    const maxLng = Math.max(route.pickupLng, route.deliveryLng)
    const spanLat = Math.max(0.015, maxLat - minLat)
    const spanLng = Math.max(0.015, maxLng - minLng)

    const proj = (lat, lng) => ({
      x: Math.round(68 + ((lng - minLng) / spanLng) * 224),
      y: Math.round(124 - ((lat - minLat) / spanLat) * 76)
    })

    const pPt = proj(route.pickupLat, route.pickupLng)
    const dPt = proj(route.deliveryLat, route.deliveryLng)
    if (Math.hypot(pPt.x - dPt.x, pPt.y - dPt.y) >= 45) {
      px = pPt.x
      py = pPt.y
      dx = dPt.x
      dy = dPt.y
    }
  }

  const midX = Math.round((px + dx) / 2)
  const midY = Math.round(Math.min(py, dy) - 18)
  const pathD = `M ${px} ${py} Q ${midX} ${Math.max(24, midY)} ${dx} ${dy}`
  const comfortableTime = route.estimatedMinutes != null && minsLeft > route.estimatedMinutes + 15

  return (
    <div className="vol-map-drawer">
      <div className="vol-map-drawer-head">
        <strong>🗺️ {t('Pickup → Delivery Route Map', 'पिकअप से डिलीवरी रूट मैप')}</strong>
        {route.distanceKm != null ? (
          <span className="vol-map-metric">
            📏 ~{route.distanceKm} km
          </span>
        ) : (
          <span className="vol-map-metric">{t('Pickup Pin Only', 'केवल पिकअप लोकेशन')}</span>
        )}
      </div>

      <svg viewBox="0 0 360 156" className="vol-mini-svg" role="img" aria-label="Pickup to Delivery Route Preview">
        <defs>
          <linearGradient id={`route-grad-${item.id}`} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#e67e22" />
            <stop offset="100%" stopColor="#1f6b3f" />
          </linearGradient>
        </defs>
        <rect x="0" y="0" width="360" height="156" rx="12" fill="#f3f8f0" />
        <path
          d="M0 39 H360 M0 78 H360 M0 117 H360 M90 0 V156 M180 0 V156 M270 0 V156"
          stroke="#e2ecdc"
          strokeWidth="1"
        />

        {hasDelivery ? (
          <>
            <path
              d={pathD}
              fill="none"
              stroke={`url(#route-grad-${item.id})`}
              strokeWidth="3.5"
              strokeDasharray="7 5"
              strokeLinecap="round"
            />
            <g>
              <rect x={Math.max(8, midX - 42)} y="12" width="84" height="22" rx="11" fill="#ffffff" stroke="#cde0c7" />
              <text x={Math.max(50, midX)} y="26" textAnchor="middle" fill="#164b30" fontSize="10.5" fontWeight="700">
                ~{route.distanceKm} km
              </text>
            </g>
            {/* Pickup Pin */}
            <circle cx={px} cy={py} r="13" fill="#e67e22" stroke="#ffffff" strokeWidth="2.5" />
            <text x={px} y={py + 4} textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="700">P</text>
            {/* Delivery Pin */}
            <circle cx={dx} cy={dy} r="13" fill="#1f6b3f" stroke="#ffffff" strokeWidth="2.5" />
            <text x={dx} y={dy + 4} textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="700">D</text>
          </>
        ) : (
          <>
            <circle cx="180" cy="78" r="15" fill="#e67e22" stroke="#ffffff" strokeWidth="3" />
            <text x="180" y="82" textAnchor="middle" fill="#ffffff" fontSize="12" fontWeight="700">P</text>
          </>
        )}
      </svg>

      <div className="vol-map-legend">
        <span>🟠 <strong>P:</strong> {route.pickupAddress || t('Donor Pickup', 'डोनर पिकअप')}</span>
        {hasDelivery && (
          <span>🟢 <strong>D:</strong> {route.ngoName ? `${route.ngoName} · ` : ''}{route.deliveryAddress}</span>
        )}
      </div>

      {route.estimatedMinutes != null && (
        <p className={`vol-feasibility ${comfortableTime ? 'is-ok' : 'is-tight'}`}>
          {comfortableTime
            ? `✅ ${t(`Easy fit: ~${route.estimatedMinutes} min ride vs ${minsLeft}m safe time left.`, `आसान डिलीवरी: ~${route.estimatedMinutes} मिनट यात्रा बनाम ${minsLeft} मिनट सुरक्षित समय।`)}`
            : `⚠️ ${t(`Tight window: ~${route.estimatedMinutes} min ride with ${minsLeft}m safe time left.`, `कम समय: ~${route.estimatedMinutes} मिनट यात्रा और ${minsLeft} मिनट शेष।`)}`}
        </p>
      )}

      <a
        href={route.googleMapsUrl}
        target="_blank"
        rel="noreferrer"
        className="vol-gmaps-cta"
      >
        🧭 {hasDelivery ? t('Open Pickup → Delivery Directions on Google Maps ↗', 'Google Maps पर पिकअप → डिलीवरी रूट खोलें ↗') : t('View Pickup on Google Maps ↗', 'Google Maps पर पिकअप देखें ↗')}
      </a>
    </div>
  )
}

function OTPForm({ label, buttonText, expected, onVerified, hindi, children, ready = true }) {
  const [otp, setOtp] = useState('')
  const [error, setError] = useState('')

  const handleSubmit = (e) => {
    e.preventDefault()
    if (otp !== expected) {
      setError(hindi ? 'गलत OTP, फिर कोशिश करें।' : 'Wrong OTP, please try again.')
      return
    }
    onVerified()
  }

  return (
    <form className="vol-form" onSubmit={handleSubmit}>
      {children}
      <label>
        {label}
        <input
          type="text"
          inputMode="numeric"
          maxLength="4"
          pattern="[0-9]{4}"
          placeholder="4-digit OTP"
          value={otp}
          onChange={(e) => {
            setOtp(e.target.value)
            setError('')
          }}
          required
        />
      </label>
      {error && <p className="vol-error">{error}</p>}
      <button type="submit" disabled={!ready}>{buttonText}</button>
    </form>
  )
}

function DeliveryForm({ item, hindi }) {
  const [proof, setProof] = useState(null)
  const [error, setError] = useState('')
  const t = (en, hi) => (hindi ? hi : en)

  const handlePhoto = async (e) => {
    const file = e.target.files[0]
    setProof(null)
    setError('')
    if (!file) return
    try {
      setProof(await compressImage(file))
    } catch {
      setError(t('Could not read this photo.', 'यह फोटो पढ़ी नहीं जा सकी।'))
    }
  }

  const handleDelivered = () => {
    const saved = updateDonation(item.id, {
      status: 'Delivered',
      proofPhoto: proof,
      deliveredAt: Date.now()
    })
    if (!saved) {
      setError(t('Could not save. Browser storage is full.', 'सेव नहीं हुआ। स्टोरेज भर गया है।'))
    }
  }

  return (
    <OTPForm
      label={t('Delivery OTP (ask the NGO)', 'डिलीवरी OTP (NGO से पूछें)')}
      buttonText={t('Verify & Mark Delivered', 'जाँचें और डिलीवर करें')}
      expected={item.deliveryOTP}
      onVerified={handleDelivered}
      ready={Boolean(proof)}
      hindi={hindi}
    >
      <label>
        {t('Photo proof of delivery', 'डिलीवरी की फोटो')}
        <input type="file" accept="image/*" capture="environment" onChange={handlePhoto} required />
      </label>
      {proof && <img src={proof} alt={t('Proof preview', 'फोटो पूर्वावलोकन')} />}
      {error && <p className="vol-error">{error}</p>}
    </OTPForm>
  )
}

function RouteComparisonBox({ item, route, hindi }) {
  const t = (en, hi) => (hindi ? hi : en)

  return (
    <div className="vol-route-box">
      <div className="vol-route-stop is-pickup">
        <span className="vol-stop-dot">P</span>
        <div className="vol-stop-info">
          <span className="vol-stop-label">{t('PICKUP FROM DONOR', 'डोनर पिकअप पता')}</span>
          <strong>{item.donorOrg || t('RE:PLATE Donor', 'RE:PLATE डोनर')}</strong>
          <p>📍 {route.pickupAddress || t('Address not specified', 'पता उपलब्ध नहीं')}</p>
          <p className="vol-phone-row">
            📞 {t('Donor Phone', 'डोनर फ़ोन')}:{' '}
            {route.donorPhone ? (
              <a href={`tel:${route.donorPhone}`} className="vol-phone-link">
                {route.donorPhone}
              </a>
            ) : (
              <span className="vol-phone-missing">{t('Not added in profile', 'प्रोफ़ाइल में दर्ज नहीं')}</span>
            )}
          </p>
        </div>
      </div>

      <div className="vol-distance-connector">
        <span className="vol-connector-line" />
        <span className="vol-distance-pill">
          {route.distanceKm != null
            ? `📏 ~${route.distanceKm} km`
            : t('📏 Delivery NGO address pending', '📏 NGO पता लंबित')}
        </span>
        <span className="vol-connector-line" />
      </div>

      <div className="vol-route-stop is-delivery">
        <span className="vol-stop-dot">D</span>
        <div className="vol-stop-info">
          <span className="vol-stop-label">{t('DELIVER TO NGO', 'NGO डिलीवरी पता')}</span>
          <strong>{route.ngoName || t('Partner NGO', 'सहयोगी NGO')}</strong>
          <p>
            📍{' '}
            {route.deliveryAddress ||
              t('NGO center address not added in profile yet', 'NGO प्रोफ़ाइल में पता अभी दर्ज नहीं')}
          </p>
          <p className="vol-phone-row">
            📞 {t('NGO Phone', 'NGO फ़ोन')}:{' '}
            {route.ngoPhone ? (
              <a href={`tel:${route.ngoPhone}`} className="vol-phone-link">
                {route.ngoPhone}
              </a>
            ) : (
              <span className="vol-phone-missing">{t('Not added in profile', 'प्रोफ़ाइल में दर्ज नहीं')}</span>
            )}
          </p>
        </div>
      </div>
    </div>
  )
}

function Volunteer({ language = 'en', profile }) {
  const hindi = language === 'hi'
  const t = (en, hi) => (hindi ? hi : en)
  const donations = useDonations()
  const ngoRequests = useNgoRequests()
  const now = useNow()
  const [openMapIds, setOpenMapIds] = useState({})

  const volEmail = (profile?.email || '').trim().toLowerCase()
  const volUid = (profile?.uid || '').trim()
  const volZone = profile?.roleDetails?.serviceZone || profile?.city || t('City Rescue Zone', 'शहर क्षेत्र')
  const volVehicle = profile?.roleDetails?.vehicleType || t('Two-Wheeler', 'दोपहिया')
  const volAvailability = profile?.roleDetails?.availability || t('Flexible', 'किसी भी समय')

  const toggleMap = (id) => {
    setOpenMapIds((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const requests = donations
    .filter((item) => item.status === 'Accepted' && getSafeUntil(item) > now)
    .sort((a, b) => getSafeUntil(a) - getSafeUntil(b))

  const active = donations
    .filter(
      (item) =>
        (item.status === 'Assigned' || (item.status === 'Picked Up' && item.volunteer)) &&
        matchesOwner(item.volunteerEmail, item.volunteerUid, profile)
    )
    .sort((a, b) => getSafeUntil(a) - getSafeUntil(b))

  const completed = donations.filter(
    (item) =>
      item.status === 'Delivered' &&
      matchesOwner(item.volunteerEmail, item.volunteerUid, profile)
  )
  const totalDeliveredPlates = completed.reduce((sum, item) => sum + Number(item.quantity || 0), 0)

  const routeQueue = [...active, ...requests].slice(0, 4)

  const stepNames = [
    t('Assigned', 'सौंपा गया'),
    t('Picked Up', 'ले लिया'),
    t('Delivered', 'पहुँचाया')
  ]

  const getUrgencyBadge = (item) => {
    const msLeft = getSafeUntil(item) - now
    if (msLeft < 3600000) {
      return { cls: 'urgency-high', text: t('🔥 Urgent (<1h)', '🔥 अति आवश्यक (<1 घंटे)') }
    }
    if (msLeft < 7200000) {
      return { cls: 'urgency-mid', text: t('⏳ Priority (<2h)', '⏳ प्राथमिकता (<2 घंटे)') }
    }
    return { cls: 'urgency-ok', text: t('✅ Safe Window', '✅ सुरक्षित समय') }
  }

  return (
    <div className="vol-dashboard">
      <div className="ngo-profile-strip vol-profile-hero">
        <div className="vol-hero-badges">
          <strong>🚴 {profile?.name || t('RE:PLATE Volunteer', 'RE:PLATE स्वयंसेवक')}</strong>
          <span className="badge-pill">{volVehicle}</span>
          <span className="badge-pill badge-neutral">{volAvailability}</span>
        </div>
        <p className="vol-zone-pill">📍 {t('Service Zone', 'सेवा क्षेत्र')}: <strong>{volZone}</strong></p>
      </div>

      <div className="vol-stats">
        <div><span>🔔</span><strong>{requests.length}</strong>{t('New Requests', 'नए अनुरोध')}</div>
        <div><span>🛵</span><strong>{active.length}</strong>{t('Active Pickups', 'चालू डिलीवरी')}</div>
        <div><span>🏆</span><strong>{completed.length}</strong>{t('Completed', 'पूरी हुई')}</div>
        <div><span>🍽️</span><strong>{totalDeliveredPlates}</strong>{t('Meals Delivered', 'पहुँचाई थालियाँ')}</div>
      </div>

      {/* AVAILABLE PICKUP REQUESTS (WITH DONOR -> NGO ROUTE & DISTANCE BEFORE ACCEPT) */}
      <section className="vol-panel">
        <div className="vol-section-head">
          <div>
            <h2>🔔 {t('Available Pickup Requests', 'उपलब्ध पिकअप अनुरोध')}</h2>
            <p className="vol-section-sub">
              {t(
                'Check Donor pickup address, NGO drop-off address, route distance & map before accepting.',
                'स्वीकार करने से पहले डोनर का पिकअप पता, NGO का डिलीवरी पता, दूरी और मैप देखें।'
              )}
            </p>
          </div>
          <span className="vol-count-pill">{requests.length} {t('Ready', 'तैयार')}</span>
        </div>

        {requests.length === 0 && (
          <p>{t('No pickup requests right now.', 'अभी कोई अनुरोध नहीं है।')}</p>
        )}

        <div className="vol-grid">
          {requests.map((item) => {
            const route = resolveRouteInfo(item, ngoRequests)
            const urgency = getUrgencyBadge(item)
            const mapOpen = Boolean(openMapIds[item.id])

            return (
              <article className="vol-card vol-request-card" key={item.id}>
                <div className="vol-card-media">
                  <img src={item.photoURL} alt={item.foodName} />
                  <span className={`urgency-badge vol-float-urgency ${urgency.cls}`}>{urgency.text}</span>
                </div>

                <div className="food-card-badges">
                  <span className="badge-pill">🍽️ {item.quantity} {t('plates', 'प्लेट')}</span>
                  <span className="badge-pill badge-neutral">{item.dietary || 'Vegetarian'}</span>
                  <span className="badge-pill badge-neutral">{item.category}</span>
                </div>

                <h3>{item.foodName}</h3>
                {item.storage && <p className="food-meta">🧊 {item.storage}</p>}

                <RouteComparisonBox item={item} route={route} hindi={hindi} />

                <SafeCountdown item={item} now={now} hindi={hindi} />

                <div className="vol-map-actions">
                  <button
                    type="button"
                    className="vol-map-toggle-btn"
                    onClick={() => toggleMap(item.id)}
                  >
                    {mapOpen
                      ? `🗺️ ${t('Hide Route Map', 'मैप छिपाएँ')}`
                      : `🗺️ ${t('View Map & Distance', 'मैप और दूरी देखें')}`}
                  </button>
                  <a
                    href={route.googleMapsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="vol-map-link"
                  >
                    🧭 {t('Google Maps ↗', 'Google Maps ↗')}
                  </a>
                </div>

                {mapOpen && (
                  <PickupDeliveryMapPreview route={route} item={item} now={now} hindi={hindi} />
                )}

                <button
                  type="button"
                  className="vol-accept-btn"
                  onClick={() => {
                    if (getSafeUntil(item) <= Date.now()) return
                    updateDonation(item.id, {
                      status: 'Assigned',
                      volunteer: true,
                      volunteerEmail: volEmail,
                      volunteerUid: volUid,
                      volunteerName: profile?.name || volEmail.split('@')[0] || 'RE:PLATE Volunteer',
                      volunteerPhone: profile?.phone || ''
                    })
                  }}
                >
                  ✅ {t('Accept Pickup & Start Delivery →', 'पिकअप स्वीकार करें →')}
                </button>
              </article>
            )
          })}
        </div>
      </section>

      {/* ACTIVE DELIVERIES */}
      <section className="vol-panel">
        <div className="vol-section-head">
          <div>
            <h2>🛵 {t('My Active Deliveries', 'मेरी चालू डिलीवरी')}</h2>
            <p className="vol-section-sub">
              {t(
                'Follow the Pickup → NGO route and complete Donor & NGO OTP verification.',
                'पिकअप से NGO रूट देखें और डोनर व NGO OTP सत्यापन पूरा करें।'
              )}
            </p>
          </div>
          <span className="vol-count-pill">{active.length} {t('Active', 'चालू')}</span>
        </div>

        {active.length === 0 && <p>{t('No active deliveries.', 'कोई चालू डिलीवरी नहीं है।')}</p>}

        <div className="vol-grid">
          {active.map((item) => {
            const expired = getSafeUntil(item) <= now
            const route = resolveRouteInfo(item, ngoRequests)
            const mapOpen = Boolean(openMapIds[item.id])

            return (
              <article className="vol-card vol-active-card" key={item.id}>
                <div className="vol-active-top">
                  <h3>{item.foodName}</h3>
                  <span className="badge-pill">🍽️ {item.quantity} {t('plates', 'प्लेट')}</span>
                </div>

                <ol className="vol-steps">
                  {STEPS.map((step, index) => (
                    <li key={step} className={index <= STEPS.indexOf(item.status) ? 'done' : ''}>
                      {stepNames[index]}
                    </li>
                  ))}
                </ol>

                <RouteComparisonBox item={item} route={route} hindi={hindi} />

                <SafeCountdown item={item} now={now} hindi={hindi} />

                <div className="vol-map-actions">
                  <button
                    type="button"
                    className="vol-map-toggle-btn"
                    onClick={() => toggleMap(item.id)}
                  >
                    {mapOpen
                      ? `🗺️ ${t('Hide Route Map', 'मैप छिपाएँ')}`
                      : `🗺️ ${t('View Route Map', 'रूट मैप देखें')}`}
                  </button>
                  <a
                    href={route.googleMapsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="vol-map-link"
                  >
                    🧭 {t('Directions ↗', 'दिशा देखें ↗')}
                  </a>
                </div>

                {mapOpen && (
                  <PickupDeliveryMapPreview route={route} item={item} now={now} hindi={hindi} />
                )}

                {item.status === 'Assigned' && (
                  <div className="vol-otp-box">
                    {expired ? (
                      <p className="vol-error">
                        ⛔ {t('Safe time expired — pickup is blocked to prevent unsafe food delivery.', 'सुरक्षित समय समाप्त — असुरक्षित भोजन को रोकने के लिए पिकअप बंद कर दिया गया है।')}
                      </p>
                    ) : (
                      <OTPForm
                        label={t('Pickup OTP (ask the donor)', 'पिकअप OTP (दानदाता से पूछें)')}
                        buttonText={t('Verify Pickup', 'पिकअप जाँचें')}
                        expected={item.pickupOTP}
                        onVerified={() => {
                          if (getSafeUntil(item) <= Date.now()) return
                          updateDonation(item.id, {
                            status: 'Picked Up',
                            volunteerName: item.volunteerName || profile?.name || volEmail.split('@')[0] || 'RE:PLATE Volunteer',
                            volunteerPhone: item.volunteerPhone || profile?.phone || ''
                          })
                        }}
                        hindi={hindi}
                      />
                    )}
                    <button
                      type="button"
                      className="vol-cancel"
                      onClick={() =>
                        updateDonation(item.id, {
                          status: 'Accepted',
                          volunteer: false,
                          volunteerEmail: '',
                          volunteerUid: '',
                          volunteerName: '',
                          volunteerPhone: ''
                        })
                      }
                    >
                      {expired ? t('Release Expired Task', 'समय समाप्त कार्य हटाएँ') : t('Cancel my pickup', 'पिकअप रद्द करें')}
                    </button>
                  </div>
                )}

                {item.status === 'Picked Up' && (
                  <div className="vol-otp-box">
                    {expired ? (
                      <p className="vol-error">
                        ⛔ {t('Safe time expired — unsafe food cannot be marked delivered.', 'सुरक्षित समय समाप्त — असुरक्षित भोजन डिलीवर नहीं किया जा सकता।')}
                      </p>
                    ) : (
                      <DeliveryForm item={item} hindi={hindi} />
                    )}
                  </div>
                )}
              </article>
            )
          })}
        </div>
      </section>

      {/* PRIORITY ROUTE QUEUE */}
      {routeQueue.length > 0 && (
        <section className="vol-panel vol-route-panel">
          <div className="vol-section-head">
            <div>
              <h2>🗺️ {t('Urgency-Prioritized Pickup Queue', 'प्राथमिकता पिकअप मार्ग क्रम')}</h2>
              <p className="vol-section-sub">
                {t(
                  'Stops ordered by shortest remaining safe time with pickup-to-NGO distance.',
                  'कम सुरक्षित समय वाले पिकअप पहले रखे गए हैं और डिलीवरी दूरी दिखाई गई है।'
                )}
              </p>
            </div>
            <span className="vol-count-pill">{routeQueue.length} {t('Stops', 'स्टॉप')}</span>
          </div>

          <ol className="vol-route-list">
            {routeQueue.map((stop, idx) => {
              const route = resolveRouteInfo(stop, ngoRequests)
              return (
                <li key={stop.id}>
                  <span>#{idx + 1}</span>
                  <div>
                    <strong>{stop.foodName}</strong> ({stop.quantity} {t('plates', 'प्लेट')})
                    <p className="food-meta">
                      🟠 {t('Pickup', 'पिकअप')}: {route.pickupAddress} → 🟢 {t('Deliver', 'डिलीवरी')}:{' '}
                      {route.ngoName ? `${route.ngoName} (${route.deliveryAddress || t('Address pending', 'पता लंबित')})` : route.deliveryAddress || t('Partner NGO', 'सहयोगी NGO')}
                      {route.distanceKm != null && <strong> · ~{route.distanceKm} km</strong>}
                    </p>
                    {(route.donorPhone || route.ngoPhone) && (
                      <p className="food-meta vol-phone-row">
                        {route.donorPhone && (
                          <>
                            📞 {t('Donor', 'डोनर')}:{' '}
                            <a href={`tel:${route.donorPhone}`} className="vol-phone-link">{route.donorPhone}</a>
                          </>
                        )}
                        {route.donorPhone && route.ngoPhone && ' · '}
                        {route.ngoPhone && (
                          <>
                            📞 {t('NGO', 'NGO')}:{' '}
                            <a href={`tel:${route.ngoPhone}`} className="vol-phone-link">{route.ngoPhone}</a>
                          </>
                        )}
                      </p>
                    )}
                  </div>
                  <a
                    href={route.googleMapsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="vol-map-link"
                  >
                    {t('Route Map ↗', 'रूट मैप ↗')}
                  </a>
                </li>
              )
            })}
          </ol>
        </section>
      )}

      {/* COMPLETED DELIVERIES */}
      <section className="vol-panel">
        <div className="vol-section-head">
          <div>
            <h2>🏆 {t('Completed Deliveries', 'पूरी हुई डिलीवरी')}</h2>
            <p className="vol-section-sub">
              {t('Verified food rescues delivered with photo proof & OTP.', 'फोटो प्रमाण और OTP के साथ पूरी हुई डिलीवरी।')}
            </p>
          </div>
          <span className="vol-count-pill">{completed.length}</span>
        </div>

        {completed.length === 0 && <p>{t('No completed deliveries yet.', 'अभी कोई डिलीवरी पूरी नहीं हुई है।')}</p>}
        <div className="vol-grid">
          {completed.map((item) => {
            const route = resolveRouteInfo(item, ngoRequests)
            return (
              <article className="vol-card vol-done-card" key={item.id}>
                {item.proofPhoto && <img src={item.proofPhoto} alt={t('Delivery proof', 'डिलीवरी का प्रमाण')} />}
                <div className="food-card-badges">
                  <span className="urgency-badge urgency-ok">✅ {t('Delivered', 'पहुँचाया गया')}</span>
                  <span className="badge-pill">{item.quantity} {t('plates', 'प्लेट')}</span>
                </div>
                <h3>{item.foodName}</h3>
                <p className="food-meta">🟠 {t('From', 'से')}: {route.pickupAddress}</p>
                <p className="food-meta">
                  🟢 {t('To', 'तक')}: {route.ngoName || t('Partner NGO', 'सहयोगी NGO')}
                  {route.deliveryAddress ? ` · ${route.deliveryAddress}` : ''}
                </p>
                {route.distanceKm != null && (
                  <p className="food-meta">📏 {t('Route Distance', 'दूरी')}: ~{route.distanceKm} km</p>
                )}
                <p className="food-meta">🕒 {new Date(item.deliveredAt).toLocaleString()}</p>
              </article>
            )
          })}
        </div>
      </section>
    </div>
  )
}

export default Volunteer
