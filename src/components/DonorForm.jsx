import { useEffect, useRef, useState } from 'react'
import {
  useDonations,
  useNgoRequests,
  useDismissedNgoRequestIds,
  useArchivedDonationIds,
  updateNgoRequest,
  dismissNgoRequest,
  addDonation,
  updateDonation,
  archiveDonationForDonor,
  compressImage,
  calculateSafeDeadline,
  formatDateTimeLocal,
  getSafeUntil,
  matchesOwner
} from './donationStore.js'
import SafeCountdown, { useNow } from './SafeCountdown.jsx'
import './DonorForm.css'

const API_BASE = (import.meta.env.VITE_AI_API_URL || 'http://localhost:8000').replace(/\/$/, '')

function InlineNgoOfferForm({
  req,
  donorOrg,
  donorEmail,
  donorUid,
  donorPhone,
  defaultLocation,
  t,
  onSuccess,
  onCancel
}) {
  const [foodName, setFoodName] = useState('')
  const [quantity, setQuantity] = useState(String(req.quantity || ''))
  const [category, setCategory] = useState(
    req.category && req.category !== 'Any' ? req.category : 'Cooked Food'
  )
  const [dietary, setDietary] = useState(
    req.dietary && req.dietary !== 'Any' ? req.dietary : 'Vegetarian'
  )
  const [storage, setStorage] = useState('Hot Box / Insulated')
  const [cookingTime, setCookingTime] = useState(() => formatDateTimeLocal(Date.now()))
  const [location, setLocation] = useState(defaultLocation)
  const [photoPreview, setPhotoPreview] = useState('')
  const [error, setError] = useState('')

  const safetyCalc = calculateSafeDeadline(cookingTime, category, storage)
  const isExpired = Boolean(safetyCalc && safetyCalc.safeUntilMs <= Date.now())

  const handlePhoto = async (e) => {
    const file = e.target.files?.[0]
    setError('')
    if (!file) {
      setPhotoPreview('')
      return
    }
    try {
      setPhotoPreview(await compressImage(file))
    } catch {
      setError(t('Could not read photo. Please choose another image.', 'फोटो पढ़ी नहीं जा सकी।'))
    }
  }

  const handleInlineSubmit = (e) => {
    e.preventDefault()
    setError('')

    if (!photoPreview) {
      setError(t('Please attach a food photo.', 'कृपया भोजन की फोटो अपलोड करें।'))
      return
    }
    if (!safetyCalc || safetyCalc.safeUntilMs <= Date.now()) {
      setError(t('Safe window has expired; unsafe food cannot be sent.', 'सुरक्षित समय समाप्त हो चुका है।'))
      return
    }

    const newDonation = {
      id: Date.now(),
      foodName: foodName.trim(),
      quantity: Number(quantity),
      category,
      dietary,
      storage,
      donorOrg,
      donorEmail,
      donorUid,
      donorPhone,
      notes: `Direct offer for ${req.ngoName} (${req.location})`,
      location: location.trim(),
      cookingTime,
      pickupDeadline: safetyCalc.safeUntilLocal,
      photoURL: photoPreview,
      targetNgo: req.ngoName,
      targetNgoEmail: (req.ngoEmail || '').trim().toLowerCase(),
      ngoRequestId: req.id,
      status: 'Available'
    }

    if (!addDonation(newDonation)) {
      setError(t('Could not save donation.', 'दान सेव नहीं हो सका।'))
      return
    }

    updateNgoRequest(req.id, {
      status: 'Food Offer Sent',
      acceptedByDonor: donorOrg,
      acceptedByDonorEmail: donorEmail,
      acceptedByDonorUid: donorUid,
      acceptedAt: Date.now()
    })

    onSuccess(req.ngoName)
  }

  return (
    <form className="inline-offer-form" onSubmit={handleInlineSubmit}>
      <div className="inline-offer-head">
        <strong>🍱 {t(`Send Food Details to ${req.ngoName}`, `${req.ngoName} को भोजन विवरण भेजें`)}</strong>
        <button type="button" className="qty-chip" onClick={onCancel}>
          ✕ {t('Close', 'बंद करें')}
        </button>
      </div>

      {error && <p className="vol-error">{error}</p>}

      <div className="inline-offer-grid">
        <input
          type="text"
          placeholder={t('Food Name (e.g. Dal, Rice & Roti)', 'भोजन का नाम (जैसे: दाल, चावल, रोटी)')}
          value={foodName}
          onChange={(e) => setFoodName(e.target.value)}
          required
        />
        <input
          type="number"
          min="1"
          placeholder={t('Plates', 'थालियाँ')}
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          required
        />
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="Cooked Food">{t('Cooked Food', 'पका भोजन')}</option>
          <option value="Packed Food">{t('Packed Food', 'पैक भोजन')}</option>
          <option value="Raw Food">{t('Raw Food', 'कच्चा भोजन')}</option>
        </select>
        <select value={dietary} onChange={(e) => setDietary(e.target.value)}>
          <option value="Vegetarian">{t('Vegetarian', 'शाकाहारी')}</option>
          <option value="Non-Vegetarian">{t('Non-Vegetarian', 'मांसाहारी')}</option>
          <option value="Jain">{t('Jain', 'जैन')}</option>
        </select>
        <select value={storage} onChange={(e) => setStorage(e.target.value)}>
          <option value="Hot Box / Insulated">{t('Hot Box / Insulated', 'हॉट बॉक्स')}</option>
          <option value="Refrigerated / Chilled">{t('Refrigerated', 'फ्रिज / ठंडा')}</option>
          <option value="Room Temperature">{t('Room Temperature', 'सामान्य तापमान')}</option>
        </select>
        <input
          type="datetime-local"
          value={cookingTime}
          onChange={(e) => setCookingTime(e.target.value)}
          required
        />
      </div>

      <input
        type="text"
        placeholder={t('Pickup Address', 'पिकअप पता')}
        value={location}
        onChange={(e) => setLocation(e.target.value)}
        required
      />

      <input type="file" accept="image/*" onChange={handlePhoto} required={!photoPreview} />

      {photoPreview && (
        <img src={photoPreview} alt="Preview" className="inline-offer-thumb" />
      )}

      {safetyCalc && (
        <p className={`food-meta ${isExpired ? 'vol-error' : ''}`}>
          {isExpired
            ? `⛔ ${t('Expired cooking time', 'सुरक्षित समय समाप्त')}`
            : `🛡️ ${t(`Safe for ${safetyCalc.hours}h until ${new Date(safetyCalc.safeUntilMs).toLocaleTimeString()}`, `${safetyCalc.hours} घंटे सुरक्षित`)}`}
        </p>
      )}

      <button type="submit" disabled={isExpired}>
        📤 {t(`Send Food Offer to ${req.ngoName} →`, `${req.ngoName} को भोजन भेजें →`)}
      </button>
    </form>
  )
}

function DonorForm({ language = 'en', profile }) {
  const hindi = language === 'hi'
  const t = (en, hi) => (hindi ? hi : en)

  const donorEmail = (profile?.email || '').trim().toLowerCase()
  const donorUid = (profile?.uid || '').trim()
  const donorPhone = (profile?.phone || '').trim()
  const defaultLocation = profile?.roleDetails?.pickupAddress || profile?.city || ''
  const donorOrg =
    profile?.roleDetails?.organizationName ||
    profile?.name ||
    t('RE:PLATE Donor', 'RE:PLATE डोनर')

  const [itemCount, setItemCount] = useState(1)
  const [foodItems, setFoodItems] = useState([{ name: '', plates: '' }])
  const [category, setCategory] = useState('Cooked Food')
  const [dietary, setDietary] = useState('Vegetarian')
  const [storage, setStorage] = useState('Hot Box / Insulated')
  const [photoPreview, setPhotoPreview] = useState('')
  const [cookingTime, setCookingTime] = useState('')
  const [location, setLocation] = useState(defaultLocation)
  const [pickupDeadline, setPickupDeadline] = useState('')
  const [deadlineCustomized, setDeadlineCustomized] = useState(false)
  const [notes, setNotes] = useState('')

  const [selectedCategory, setSelectedCategory] = useState('All')
  const [search, setSearch] = useState('')
  const [feedback, setFeedback] = useState({ text: '', isError: false })
  const [matchesById, setMatchesById] = useState({})
  const [fulfillingReq, setFulfillingReq] = useState(null)
  const [openInlineOfferId, setOpenInlineOfferId] = useState(null)
  const formPanelRef = useRef(null)

  const donations = useDonations()
  const ngoRequests = useNgoRequests()
  const dismissedNgoReqIds = useDismissedNgoRequestIds()
  const archivedDonationIds = useArchivedDonationIds()
  const now = useNow()

  const handleItemCountChange = (rawVal) => {
    const count = Math.max(1, Math.min(15, Number(rawVal) || 1))
    setItemCount(count)
    setFoodItems((prev) => {
      const next = prev.slice(0, count)
      while (next.length < count) {
        next.push({ name: '', plates: '' })
      }
      return next
    })
  }

  const handleFoodItemChange = (index, field, value) => {
    setFoodItems((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, [field]: value } : row))
    )
  }

  const totalFormPlates = foodItems.reduce((sum, row) => sum + (Number(row.plates) || 0), 0)

  // Strictly scope donations to THIS logged-in Donor's email/UID (ALL donations count toward stats!)
  const myDonations = donations.filter((item) =>
    matchesOwner(item.donorEmail, item.donorUid, profile)
  )
  const archivedSet = new Set(archivedDonationIds.map(Number))
  const visibleDonations = myDonations.filter((item) => !archivedSet.has(Number(item.id)))

  // Show Open NGO requirements + requests accepted/handled by THIS Donor (excluding permanently dismissed cards)
  const dismissedNgoReqSet = new Set(dismissedNgoReqIds.map(Number))
  const visibleNgoRequests = ngoRequests.filter((req) => {
    if (dismissedNgoReqSet.has(Number(req.id))) return false
    if (!req.status || req.status === 'Open') return true
    return matchesOwner(req.acceptedByDonorEmail, req.acceptedByDonorUid, profile)
  })

  // Auto-calculate rule-based safe pickup deadline from cookingTime + category + storage
  const safetyCalc = calculateSafeDeadline(cookingTime, category, storage)
  const isRuleExpired = Boolean(safetyCalc && safetyCalc.safeUntilMs <= now)

  useEffect(() => {
    if (!deadlineCustomized && safetyCalc?.safeUntilLocal) {
      setPickupDeadline(safetyCalc.safeUntilLocal)
    }
  }, [cookingTime, category, storage, deadlineCustomized, safetyCalc?.safeUntilLocal])

  const totalPlates = myDonations.reduce((sum, item) => sum + Number(item.quantity || 0), 0)
  const activeCount = myDonations.filter(
    (item) =>
      ['Available', 'Accepted', 'Assigned', 'Picked Up'].includes(item.status || 'Available') &&
      getSafeUntil(item) > now
  ).length
  const deliveredCount = myDonations.filter((item) => item.status === 'Delivered').length

  const handlePhotoChange = async (e) => {
    const file = e.target.files[0]
    setFeedback({ text: '', isError: false })

    if (!file) {
      setPhotoPreview('')
      return
    }
    try {
      const compressed = await compressImage(file)
      setPhotoPreview(compressed)
    } catch {
      setPhotoPreview('')
      setFeedback({
        text: t('Could not read this photo. Please choose another image.', 'यह फोटो पढ़ी नहीं जा सकी। कृपया दूसरी फोटो चुनें।'),
        isError: true
      })
    }
  }

  const handleFindNgoMatches = async (item) => {
    const existing = matchesById[item.id]
    if (existing?.open) {
      setMatchesById((prev) => ({ ...prev, [item.id]: { ...existing, open: false } }))
      return
    }

    setMatchesById((prev) => ({
      ...prev,
      [item.id]: { open: true, loading: true, matches: [], error: '' }
    }))

    try {
      const res = await fetch(`${API_BASE}/api/match-ngos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(item)
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json()
      setMatchesById((prev) => ({
        ...prev,
        [item.id]: { open: true, loading: false, matches: (data.matches || []).slice(0, 6), error: '' }
      }))
    } catch {
      setMatchesById((prev) => ({
        ...prev,
        [item.id]: {
          open: true,
          loading: false,
          matches: [],
          error: t('Could not reach matching engine.', 'मैचिंग इंजन से संपर्क नहीं हो सका।')
        }
      }))
    }
  }

  const handleAcceptNgoRequest = (req) => {
    updateNgoRequest(req.id, {
      status: 'Donor Accepted',
      acceptedByDonor: donorOrg,
      acceptedByDonorEmail: donorEmail,
      acceptedByDonorUid: donorUid,
      acceptedAt: Date.now()
    })
    setOpenInlineOfferId(req.id)
    setFeedback({
      text: t(
        `Accepted ${req.ngoName}'s requirement! Fill in the quick form inside the card to send your food offer.`,
        `${req.ngoName} की आवश्यकता स्वीकार हो गई! अब उसी कार्ड में फॉर्म भरकर भोजन प्रस्ताव भेजें।`
      ),
      isError: false
    })
  }

  const handleDeclineNgoRequest = (req) => {
    updateNgoRequest(req.id, {
      status: 'Donor Declined',
      acceptedByDonor: donorOrg,
      acceptedByDonorEmail: donorEmail,
      acceptedByDonorUid: donorUid,
      acceptedAt: Date.now()
    })
    if (openInlineOfferId === req.id) {
      setOpenInlineOfferId(null)
    }
    setFeedback({
      text: t(`Declined requirement from ${req.ngoName}.`, `${req.ngoName} की आवश्यकता अस्वीकार की गई।`),
      isError: false
    })
  }

  const handleAssignDonationToNgo = (item, match) => {
    updateDonation(item.id, {
      targetNgo: match.ngoName,
      targetNgoEmail: (match.ngoEmail || '').trim().toLowerCase(),
      ngoRequestId: match.ngoRequestId || null,
      rejected: false,
      rejectedByEmail: '',
      rejectedByUid: ''
    })
    if (match.ngoRequestId) {
      updateNgoRequest(match.ngoRequestId, {
        status: 'Food Offer Sent',
        acceptedByDonor: donorOrg,
        acceptedByDonorEmail: donorEmail,
        acceptedByDonorUid: donorUid,
        acceptedAt: Date.now()
      })
    }
    setFeedback({
      text: t(
        `Sent "${item.foodName}" as a direct food offer to ${match.ngoName}! Notification sent to their NGO account.`,
        `"${item.foodName}" का प्रस्ताव सीधे ${match.ngoName} को भेज दिया गया है! उनके NGO खाते पर सूचना भी भेज दी गई है।`
      ),
      isError: false
    })
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    setFeedback({ text: '', isError: false })

    if (!photoPreview) {
      setFeedback({
        text: t('Please upload a food photo before submitting.', 'सबमिट करने से पहले कृपया भोजन की फोटो अपलोड करें।'),
        isError: true
      })
      return
    }

    if (!safetyCalc) {
      setFeedback({
        text: t('Please enter cooking time and food category for safety calculation.', 'सुरक्षा गणना के लिए पकाने का समय और श्रेणी दर्ज करें।'),
        isError: true
      })
      return
    }

    if (safetyCalc.safeUntilMs <= Date.now()) {
      setFeedback({
        text: t(
          '⛔ Unsafe / Expired Food: This food has exceeded its conservative safe window and cannot be listed for rescue.',
          '⛔ असुरक्षित / समय समाप्त: यह भोजन अपने सुरक्षित समय से अधिक पुराना हो चुका है और इसे दान के लिए सूचीबद्ध नहीं किया जा सकता।'
        ),
        isError: true
      })
      return
    }

    const effectiveDeadlineMs = pickupDeadline
      ? Math.min(new Date(pickupDeadline).getTime(), safetyCalc.safeUntilMs)
      : safetyCalc.safeUntilMs

    if (effectiveDeadlineMs <= Date.now()) {
      setFeedback({
        text: t('Pickup deadline must be in the future.', 'पिकअप अंतिम समय भविष्य का होना चाहिए।'),
        isError: true
      })
      return
    }

    const cleanedItems = foodItems.map((row) => ({
      name: row.name.trim(),
      plates: Number(row.plates)
    }))
    if (cleanedItems.some((row) => !row.name || !Number.isFinite(row.plates) || row.plates < 1)) {
      setFeedback({
        text: t(
          'Please enter a food name and valid plate count (at least 1) for every item.',
          'कृपया हर भोजन आइटम का नाम और कम से कम 1 थाली दर्ज करें।'
        ),
        isError: true
      })
      return
    }

    const combinedFoodName =
      cleanedItems.length === 1
        ? cleanedItems[0].name
        : cleanedItems.map((row) => `${row.name} (${row.plates})`).join(', ')
    const finalQty = cleanedItems.reduce((sum, row) => sum + row.plates, 0)

    const newDonation = {
      id: Date.now(),
      foodName: combinedFoodName,
      quantity: finalQty,
      category,
      dietary,
      storage,
      donorOrg,
      donorEmail,
      donorUid,
      donorPhone,
      notes: notes.trim(),
      location: location.trim(),
      cookingTime,
      pickupDeadline: pickupDeadline || safetyCalc.safeUntilLocal,
      photoURL: photoPreview,
      targetNgo: fulfillingReq ? fulfillingReq.ngoName : '',
      targetNgoEmail: fulfillingReq ? (fulfillingReq.ngoEmail || '').trim().toLowerCase() : '',
      ngoRequestId: fulfillingReq ? fulfillingReq.id : null,
      status: 'Available'
    }

    if (!addDonation(newDonation)) {
      setFeedback({
        text: t('Could not save the donation. Browser storage is full.', 'दान सेव नहीं हो सका। ब्राउज़र स्टोरेज भर गया है।'),
        isError: true
      })
      return
    }

    setFeedback({
      text: t(
        'Food donation published! Ranked automatically by remaining safe pickup time.',
        'भोजन दान प्रकाशित हो गया! शेष सुरक्षित समय के अनुसार प्राथमिकता तय की गई है।'
      ),
      isError: false
    })

    setItemCount(1)
    setFoodItems([{ name: '', plates: '' }])
    setCategory('Cooked Food')
    setDietary('Vegetarian')
    setStorage('Hot Box / Insulated')
    setPhotoPreview('')
    setCookingTime('')
    setLocation(defaultLocation)
    setPickupDeadline('')
    setDeadlineCustomized(false)
    setNotes('')
    setFulfillingReq(null)
    e.target.reset()
  }

  const filteredDonations = visibleDonations
    .filter((item) => {
      const matchesSearch =
        item.foodName.toLowerCase().includes(search.toLowerCase()) ||
        (item.location || '').toLowerCase().includes(search.toLowerCase())
      const matchesCategory =
        selectedCategory === 'All' || item.category === selectedCategory
      return matchesSearch && matchesCategory
    })
    .sort((a, b) => {
      const aExp = getSafeUntil(a) <= now
      const bExp = getSafeUntil(b) <= now
      if (aExp !== bExp) return aExp ? 1 : -1
      return getSafeUntil(a) - getSafeUntil(b)
    })

  return (
    <div className="donor-dashboard">
      {/* DONOR SUMMARY STATS */}
      <div className="donor-stats">
        <div>
          <span>📦</span>
          <strong>{myDonations.length}</strong>
          {t('Total Listings', 'कुल लिस्टिंग')}
        </div>
        <div>
          <span>⏳</span>
          <strong>{activeCount}</strong>
          {t('Safe & Active', 'सक्रिय व सुरक्षित')}
        </div>
        <div>
          <span>🍽️</span>
          <strong>{totalPlates}</strong>
          {t('Plates Shared', 'कुल थालियाँ')}
        </div>
        <div>
          <span>✅</span>
          <strong>{deliveredCount}</strong>
          {t('Delivered', 'सफल डिलीवरी')}
        </div>
      </div>

      <div className="donor-form">
        <div className="donor-form-panel" ref={formPanelRef}>
          <h2>{t('Donate Surplus Food', 'अतिरिक्त भोजन दान करें')} 🍱</h2>
          <p className="donor-subtitle">
            {t(
              `Posting as ${donorOrg} (${donorEmail || 'Verified Account'}). Enter your dish details, plates, and cooking time below.`,
              `${donorOrg} (${donorEmail || 'सत्यापित खाता'}) के रूप में पोस्ट करें। भोजन, मात्रा और समय का विवरण नीचे भरें।`
            )}
          </p>

          {feedback.text && (
            <div className={`donor-banner ${feedback.isError ? 'is-error' : 'is-success'}`}>
              {feedback.text}
            </div>
          )}

          {fulfillingReq && (
            <div className="donor-fulfill-banner">
              <span>
                🎯 {t(`Publishing food offer for: ${fulfillingReq.ngoName} (${fulfillingReq.quantity} plates)`, `${fulfillingReq.ngoName} (${fulfillingReq.quantity} थालियाँ) के लिए प्रस्ताव भर रहे हैं`)}
              </span>
              <button type="button" className="qty-chip" onClick={() => setFulfillingReq(null)}>
                ✕ {t('Clear', 'हटाएँ')}
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <label>{t('Food Photo', 'भोजन की फोटो')}</label>
            <div className="donor-photo-field">
              <input
                type="file"
                accept="image/*"
                onChange={handlePhotoChange}
                required={!photoPreview}
              />

              {photoPreview && (
                <div className="donor-photo-preview">
                  <img src={photoPreview} alt={t('Food preview', 'भोजन पूर्वावलोकन')} />
                  <p>
                    📸 {t('Photo attached and ready for submission.', 'फोटो अपलोड हो गई है और सबमिट के लिए तैयार है।')}
                  </p>
                </div>
              )}
            </div>

            <label htmlFor="donor-item-count">
              {t('How many food items?', 'कितने भोजन आइटम?')}
            </label>
            <div className="donor-qty-wrap">
              <div className="donor-item-count-row">
                <input
                  id="donor-item-count"
                  type="number"
                  min="1"
                  max="15"
                  value={itemCount}
                  onChange={(e) => handleItemCountChange(e.target.value)}
                  required
                />
                <div className="donor-qty-chips">
                  {[1, 2, 3, 4, 5].map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      className={`qty-chip ${itemCount === cnt ? 'is-selected' : ''}`}
                      onClick={() => handleItemCountChange(cnt)}
                    >
                      {cnt} {cnt === 1 ? t('item', 'आइटम') : t('items', 'आइटम')}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <label>{t('Food Items & Plates', 'भोजन और थालियाँ')}</label>
            <div className="donor-food-items-box">
              {foodItems.map((entry, idx) => (
                <div className="donor-food-item-row" key={idx}>
                  <span className="donor-item-index">#{idx + 1}</span>
                  <input
                    type="text"
                    placeholder={t(`Food item ${idx + 1} (e.g. Dal Tadka)`, `भोजन ${idx + 1} (जैसे: दाल तड़का)`)}
                    value={entry.name}
                    onChange={(e) => handleFoodItemChange(idx, 'name', e.target.value)}
                    required
                  />
                  <input
                    type="number"
                    min="1"
                    className="donor-item-plates-input"
                    placeholder={t('Plates', 'थालियाँ')}
                    value={entry.plates}
                    onChange={(e) => handleFoodItemChange(idx, 'plates', e.target.value)}
                    required
                  />
                </div>
              ))}
              <div className="donor-total-plates-pill">
                🍽️ {t('Total Plates', 'कुल थालियाँ')}: <strong>{totalFormPlates}</strong>
              </div>
            </div>

            <label>{t('Dietary Category', 'आहार श्रेणी')}</label>
            <select value={dietary} onChange={(e) => setDietary(e.target.value)}>
              <option value="Vegetarian">{t('Vegetarian (Veg)', 'शाकाहारी (Veg)')}</option>
              <option value="Non-Vegetarian">{t('Non-Vegetarian', 'मांसाहारी')}</option>
              <option value="Jain">{t('Jain (No Onion/Garlic)', 'जैन')}</option>
            </select>

            <label>{t('Food Category', 'भोजन प्रकार')}</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              required
            >
              <option value="Cooked Food">{t('Cooked Food (Fresh Meals)', 'पका हुआ भोजन')}</option>
              <option value="Packed Food">{t('Packed Food (Sealed)', 'पैक भोजन')}</option>
              <option value="Raw Food">{t('Raw Food (Produce / Dry)', 'कच्चा / सूखा भोजन')}</option>
            </select>

            <label>{t('Storage Condition', 'भंडारण स्थिति')}</label>
            <select value={storage} onChange={(e) => setStorage(e.target.value)}>
              <option value="Hot Box / Insulated">{t('Hot Box / Insulated Container', 'हॉट बॉक्स / इंसुलेटेड')}</option>
              <option value="Refrigerated / Chilled">{t('Refrigerated / Chilled', 'फ्रिज / ठंडा')}</option>
              <option value="Room Temperature">{t('Room Temperature (Covered)', 'सामान्य तापमान (ढका हुआ)')}</option>
            </select>

            <label>{t('Cooking Time', 'पकाने का समय')}</label>
            <input
              type="datetime-local"
              value={cookingTime}
              onChange={(e) => setCookingTime(e.target.value)}
              required
            />

            {/* RULE-BASED FOOD SAFETY PREVIEW */}
            {safetyCalc && (
              <>
                <label>{t('Safety Engine Rule', 'सुरक्षा नियम')}</label>
                <div className={`safety-rule-box ${isRuleExpired ? 'is-expired' : ''}`}>
                  {isRuleExpired ? (
                    <>
                      <strong>⛔ {t('Unsafe / Expired Food', 'असुरक्षित / समय समाप्त')}</strong>
                      <p>
                        {t(
                          `${category} (${storage}) has a ${safetyCalc.hours}-hour safe rule and expired at ${new Date(safetyCalc.safeUntilMs).toLocaleString()}. Unsafe food cannot be listed.`,
                          `${category} (${storage}) का ${safetyCalc.hours} घंटे का सुरक्षित समय ${new Date(safetyCalc.safeUntilMs).toLocaleString()} को समाप्त हो चुका है।`
                        )}
                      </p>
                    </>
                  ) : (
                    <>
                      <strong>🛡️ {t(`Conservative Safe Window: ${safetyCalc.hours} hours`, `सुरक्षित अवधि: ${safetyCalc.hours} घंटे`)}</strong>
                      <p>
                        {t(
                          `Based on ${category} + ${storage}, safe to distribute until ${new Date(safetyCalc.safeUntilMs).toLocaleString()}.`,
                          `${category} + ${storage} नियम के अनुसार ${new Date(safetyCalc.safeUntilMs).toLocaleString()} तक सुरक्षित।`
                        )}
                      </p>
                    </>
                  )}
                </div>
              </>
            )}

            <label>{t('Safe Pickup Deadline', 'पिकअप अंतिम समय')}</label>
            <div className="donor-qty-wrap">
              <input
                type="datetime-local"
                value={pickupDeadline}
                max={safetyCalc?.safeUntilLocal || undefined}
                onChange={(e) => {
                  setPickupDeadline(e.target.value)
                  setDeadlineCustomized(true)
                }}
                required
              />
              {deadlineCustomized && safetyCalc?.safeUntilLocal && (
                <button
                  type="button"
                  className="qty-chip"
                  onClick={() => {
                    setDeadlineCustomized(false)
                    setPickupDeadline(safetyCalc.safeUntilLocal)
                  }}
                >
                  ↺ {t('Reset to Safety Rule Deadline', 'सुरक्षा नियम समय पर रीसेट करें')}
                </button>
              )}
            </div>

            <label>{t('Pickup Address', 'पिकअप का पता')}</label>
            <input
              type="text"
              placeholder={t('Enter full pickup address', 'पूरा पिकअप पता दर्ज करें')}
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              required
            />

            <label>{t('Notes / Containers (Optional)', 'नोट्स / बर्तन (वैकल्पिक)')}</label>
            <input
              type="text"
              placeholder={t('e.g. 3 steel vessels, Gate 2', 'जैसे: 3 स्टील बर्तन, गेट 2')}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />

            <button type="submit" disabled={isRuleExpired}>
              {isRuleExpired
                ? t('Cannot Publish Expired Food', 'समय समाप्त भोजन प्रकाशित नहीं हो सकता')
                : t('Publish Food Donation →', 'भोजन दान प्रकाशित करें →')}
            </button>
          </form>
        </div>

        <div className="donor-right-column">
          {/* LIVE NGO FOOD REQUIREMENTS */}
          <section className="ngo-requests-panel">
            <h2>{t('Live NGO Food Requirements', 'NGO की भोजन आवश्यकताएँ')} 🏛️</h2>
            <p className="donor-subtitle">
              {t(
                'NGOs below have requested food. Click Accept to fill and send them a food offer.',
                'नीचे दिए NGOs ने भोजन की माँग भेजी है। उन्हें भोजन प्रस्ताव भेजने के लिए Accept पर क्लिक करें।'
              )}
            </p>

            {visibleNgoRequests.length === 0 ? (
              <p className="donor-empty">
                {t('No open NGO food requirements right now.', 'अभी किसी NGO की खुली भोजन माँग नहीं है।')}
              </p>
            ) : (
              <div className="ngo-req-cards">
                {visibleNgoRequests.map((req) => {
                  const showInline =
                    openInlineOfferId === req.id ||
                    (req.status === 'Donor Accepted' &&
                      matchesOwner(req.acceptedByDonorEmail, req.acceptedByDonorUid, profile) &&
                      openInlineOfferId !== `closed-${req.id}`)

                  return (
                    <article className="food-card ngo-req-card" key={req.id}>
                      <button
                        type="button"
                        className="card-dismiss-x"
                        aria-label={t('Remove NGO request from dashboard', 'इस अनुरोध को डैशबोर्ड से हटाएँ')}
                        title={t('Remove permanently from your dashboard', 'अपने डैशबोर्ड से स्थायी रूप से हटाएँ')}
                        onClick={() => {
                          if (openInlineOfferId === req.id) setOpenInlineOfferId(null)
                          dismissNgoRequest(req.id)
                        }}
                      >
                        ✕
                      </button>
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
                            ? `🍱 ${t('Food Offer Sent', 'भोजन प्रस्ताव भेजा गया')}`
                            : req.status === 'Donor Accepted'
                              ? `🤝 ${t('Accepted — Send Food', 'स्वीकृत — भोजन भेजें')}`
                              : req.status === 'Donor Declined'
                                ? `❌ ${t('Declined', 'अस्वीकार')}`
                                : `📢 ${t('Needs Food', 'भोजन चाहिए')}`}
                        </span>
                        <span className="badge-pill">{req.dietary}</span>
                        <span className="badge-pill badge-neutral">{req.category}</span>
                      </div>

                      <h3>{req.ngoName}</h3>
                      <p>🍽️ {t('Needs', 'आवश्यकता')}: <strong>{req.quantity}</strong> {t('plates', 'प्लेट')}</p>
                      <p>📍 {t('Deliver to', 'पता')}: {req.location}</p>
                      {req.neededBy && (
                        <p className="food-meta">⏰ {t('Needed by', 'समय सीमा')}: {new Date(req.neededBy).toLocaleString()}</p>
                      )}
                      {req.contactPhone && <p className="food-meta">📱 {req.contactPhone}</p>}
                      {req.notes && <p className="food-notes">📝 {req.notes}</p>}
                      {req.acceptedByDonor && matchesOwner(req.acceptedByDonorEmail, req.acceptedByDonorUid, profile) && (
                        <p className="ngo-impact-tag">
                          🏠 {req.status === 'Donor Declined' ? t('Declined by you', 'आपके द्वारा अस्वीकृत') : t('Your Commitment', 'आपकी स्वीकृति')}:{' '}
                          <strong>{req.acceptedByDonor}</strong>
                        </p>
                      )}

                      {req.status !== 'Food Offer Sent' && (
                        <div className="food-card-actions">
                          <button
                            type="button"
                            onClick={() => handleAcceptNgoRequest(req)}
                          >
                            🤝 {req.status === 'Donor Accepted'
                              ? t('Fill Food Offer Form', 'भोजन फॉर्म भरें')
                              : t('Accept', 'स्वीकार करें')}
                          </button>

                          <button
                            type="button"
                            className="delete-btn"
                            onClick={() => handleDeclineNgoRequest(req)}
                          >
                            {t('Decline', 'अस्वीकार')}
                          </button>
                        </div>
                      )}

                      {showInline && req.status !== 'Food Offer Sent' && (
                        <InlineNgoOfferForm
                          req={req}
                          donorOrg={donorOrg}
                          donorEmail={donorEmail}
                          donorUid={donorUid}
                          donorPhone={donorPhone}
                          defaultLocation={defaultLocation}
                          t={t}
                          onCancel={() => setOpenInlineOfferId(`closed-${req.id}`)}
                          onSuccess={(ngoName) => {
                            setOpenInlineOfferId(null)
                            setFeedback({
                              text: t(
                                `Food offer sent to ${ngoName}! Once the NGO accepts it, Volunteers will automatically get the pickup alert.`,
                                `${ngoName} को भोजन प्रस्ताव भेज दिया गया है! NGO द्वारा स्वीकार करते ही स्वयंसेवक को पिकअप अलर्ट मिल जाएगा।`
                              ),
                              isError: false
                            })
                          }}
                        />
                      )}
                    </article>
                  )
                })}
              </div>
            )}
          </section>

          <div className="donation-list">
            <h2>{t('Your Food Donations', 'आपके भोजन दान')} 🍽️</h2>

            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
            >
              <option value="All">{t('All Categories', 'सभी श्रेणियाँ')}</option>
              <option value="Cooked Food">{t('Cooked Food', 'पका भोजन')}</option>
              <option value="Packed Food">{t('Packed Food', 'पैक भोजन')}</option>
              <option value="Raw Food">{t('Raw Food', 'कच्चा भोजन')}</option>
            </select>

            <input
              type="text"
              placeholder={t('Search by food or location...', 'भोजन या स्थान खोजें...')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />

            {filteredDonations.length === 0 ? (
              <p className="donor-empty">
                {t(
                  'No food donations listed under your account yet. Use the form on the left to add surplus food.',
                  'आपके खाते में अभी कोई भोजन दान नहीं है। नया दान जोड़ने के लिए बाईं ओर का फॉर्म भरें।'
                )}
              </p>
            ) : (
              filteredDonations.map((item) => {
                const expired = getSafeUntil(item) <= now
                return (
                  <div className="food-card" key={item.id}>
                    <button
                      type="button"
                      className="card-dismiss-x"
                      aria-label={t('Remove donation card from dashboard', 'दान कार्ड डैशबोर्ड से हटाएँ')}
                      title={t('Remove from dashboard (keeps your donated plates & impact totals)', 'डैशबोर्ड से हटाएँ (आपकी कुल दान की थालियाँ और प्रभाव गिनती सुरक्षित रहेगी)')}
                      onClick={() => archiveDonationForDonor(item.id)}
                    >
                      ✕
                    </button>
                    <img src={item.photoURL} alt={item.foodName} />

                    <div className="food-card-badges">
                      <span className="badge-pill">{item.dietary || 'Vegetarian'}</span>
                      <span className="badge-pill badge-neutral">{item.category}</span>
                      {item.storage && <span className="badge-pill badge-neutral">{item.storage}</span>}
                    </div>

                    <h3>{item.foodName}</h3>
                    <p>🍽️ <strong>{item.quantity}</strong> {t('plates', 'प्लेट')} · 📍 {item.location}</p>
                    {item.notes && <p className="food-notes">📝 {item.notes}</p>}

                    <SafeCountdown item={item} now={now} hindi={hindi} />

                    <p className="food-meta">
                      {t('Cooked', 'पकाया')}: {new Date(item.cookingTime).toLocaleString()}
                    </p>
                    <p className="food-meta">
                      {t('Safe Cutoff', 'सुरक्षित सीमा')}: {new Date(getSafeUntil(item)).toLocaleString()}
                    </p>

                    <p className={`ngo-status ${expired && item.status !== 'Delivered' ? 'expired' : (item.status || 'Available').replace(' ', '-').toLowerCase()}`}>
                      {t('Status', 'स्थिति')}:{' '}
                      <strong>
                        {expired && item.status !== 'Delivered'
                          ? t('Expired — Pickup Blocked', 'समय समाप्त — पिकअप बंद')
                          : item.status || 'Available'}
                      </strong>
                    </p>

                    {item.acceptedBy && (
                      <p className="ngo-impact-tag">
                        🏛️ {t('Accepted by NGO', 'स्वीकार करने वाला NGO')}: <strong>{item.acceptedBy}</strong>
                      </p>
                    )}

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
                                {t('is coming to pick up your food.', 'आपका भोजन लेने आ रहे हैं।')}
                              </>
                            )}
                            {item.status === 'Picked Up' && (
                              <>
                                {t('Picked up by', 'पिकअप किया गया')}: <strong>{volunteerDisplay}</strong>
                                {item.acceptedBy ? ` → ${item.acceptedBy}` : ''}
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

                    {item.status === 'Assigned' && !expired && (() => {
                      const volunteerDisplay = (
                        item.volunteerName ||
                        (item.volunteerEmail ? item.volunteerEmail.split('@')[0] : '') ||
                        t('Assigned Volunteer', 'निर्धारित स्वयंसेवक')
                      ).trim()
                      return (
                        <div className="ngo-otp">
                          <p style={{ margin: 0 }}>
                            {t('Pickup OTP', 'पिकअप OTP')}:{' '}
                            <strong>{item.pickupOTP}</strong>
                          </p>
                          <small style={{ display: 'block', marginTop: '4px', opacity: 0.9 }}>
                            🔒 {t(
                              `Share this OTP with ${volunteerDisplay} when they arrive for pickup — do not share with anyone else.`,
                              `पिकअप के समय यह OTP केवल ${volunteerDisplay} को ही बताएँ — किसी और से साझा न करें।`
                            )}
                          </small>
                        </div>
                      )
                    })()}

                    {!expired && item.status !== 'Delivered' && (
                      <div className="donor-match-wrap">
                        <button
                          type="button"
                          className="qty-chip"
                          onClick={() => handleFindNgoMatches(item)}
                        >
                          🎯 {matchesById[item.id]?.open
                            ? t('Hide NGO Matches', 'NGO मिलान छिपाएँ')
                            : t('View Best NGO Matches', 'सर्वश्रेष्ठ NGO मिलान देखें')}
                        </button>

                        {matchesById[item.id]?.open && (
                          <div className="donor-match-box">
                            {matchesById[item.id].loading && (
                              <p className="food-meta">{t('Ranking live NGO requirements by diet, quantity & distance...', 'आहार, मात्रा और दूरी के आधार पर NGOs रैंक हो रहे हैं...')}</p>
                            )}
                            {matchesById[item.id].error && (
                              <p className="vol-error">{matchesById[item.id].error}</p>
                            )}
                            {!matchesById[item.id].loading &&
                              !matchesById[item.id].error &&
                              matchesById[item.id].matches?.length === 0 && (
                                <p className="food-meta">
                                  {t(
                                    'No live NGO food requirements posted yet. Once an NGO submits a requirement, best matches will rank here.',
                                    'अभी किसी NGO ने भोजन आवश्यकता नहीं भेजी है। NGO द्वारा मांग भेजते ही यहाँ रैंकिंग दिखेगी।'
                                  )}
                                </p>
                              )}
                            {!matchesById[item.id].loading && matchesById[item.id].matches?.map((m, idx) => (
                              <div className="donor-match-row" key={m.ngoUid || idx}>
                                <div className="donor-match-top">
                                  <strong>
                                    #{idx + 1} {m.ngoName}
                                    {m.isRequirement && ` (${t('Needs', 'चाहिए')}: ${m.targetQuantity} ${t('plates', 'प्लेट')})`}
                                  </strong>
                                  <span className={`match-score-pill ${m.eligible ? 'is-good' : 'is-ineligible'}`}>
                                    {m.eligible ? `${m.score}% Match` : t('Ineligible', 'अनुपयुक्त')}
                                  </span>
                                </div>
                                <p className="food-meta">
                                  {m.distanceKm !== null ? `📍 ~${m.distanceKm} km · ` : ''}
                                  {m.reasons?.slice(0, 3).join(' · ')}
                                </p>
                                {m.eligible && (
                                  <button
                                    type="button"
                                    className="qty-chip"
                                    style={{ marginTop: '6px' }}
                                    onClick={() => handleAssignDonationToNgo(item, m)}
                                  >
                                    {item.targetNgo === m.ngoName
                                      ? `✅ ${t('Offered to This NGO', 'इस NGO को भेजा गया')}`
                                      : `🤝 ${t('Send Offer to This NGO', 'इस NGO को प्रस्ताव भेजें')}`}
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="food-card-actions">
                      <button
                        type="button"
                        onClick={() => updateDonation(item.id, { status: 'Picked Up' })}
                        disabled={expired || ['Picked Up', 'Delivered'].includes(item.status)}
                      >
                        {expired && item.status !== 'Delivered'
                          ? t('Expired', 'समय समाप्त')
                          : ['Picked Up', 'Delivered'].includes(item.status)
                            ? item.status
                            : t('Mark Picked Up', 'पिकअप हो गया')}
                      </button>

                      <button
                        type="button"
                        onClick={() => archiveDonationForDonor(item.id)}
                        className="delete-btn"
                        title={t('Remove from dashboard without reducing donated plate or impact counts', 'दान थालियाँ या प्रभाव गिनती कम किए बिना कार्ड हटाएँ')}
                      >
                        {t('Remove Card', 'कार्ड हटाएँ')}
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

export default DonorForm
