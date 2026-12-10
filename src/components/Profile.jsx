import { useRef, useState } from 'react'
import { compressImage } from './donationStore.js'

// Profile section shown in the Donor, NGO and Volunteer dashboards
function Profile({ user, profile, role, language = 'en', onLogout, onProfileUpdate }) {
  const hindi = language === 'hi'
  const t = (en, hi) => (hindi ? hi : en)

  const avatarKey = `replate-avatar-${user?.uid || user?.email || 'default'}`
  const fileInputRef = useRef(null)

  const [avatar, setAvatar] = useState(() => {
    try {
      return localStorage.getItem(avatarKey) || ''
    } catch {
      return ''
    }
  })
  const [photoError, setPhotoError] = useState('')
  const [isEditing, setIsEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState('')
  const [saveError, setSaveError] = useState('')

  const rd = profile?.roleDetails || {}

  const [phoneInput, setPhoneInput] = useState(profile?.phone || '')
  const [cityInput, setCityInput] = useState(profile?.city || '')
  const [zoneInput, setZoneInput] = useState(rd.serviceZone || '')
  const [vehicleInput, setVehicleInput] = useState(rd.vehicleType || 'Two-Wheeler')
  const [availabilityInput, setAvailabilityInput] = useState(rd.availability || 'Flexible / Anytime')

  const isVolunteer = role === 'Volunteer'

  const openEditForm = () => {
    const currentRd = profile?.roleDetails || {}
    setPhoneInput(profile?.phone || '')
    setCityInput(profile?.city || '')
    setZoneInput(currentRd.serviceZone || '')
    setVehicleInput(currentRd.vehicleType || 'Two-Wheeler')
    setAvailabilityInput(currentRd.availability || 'Flexible / Anytime')
    setSaveError('')
    setSaveMessage('')
    setIsEditing(true)
  }

  const handleSaveProfile = async (e) => {
    e.preventDefault()
    setSaveError('')
    setSaveMessage('')

    const cleanPhone = phoneInput.trim()
    if (!cleanPhone) {
      setSaveError(t('Please enter a valid phone number.', 'कृपया मान्य फ़ोन नंबर दर्ज करें।'))
      return
    }

    if (isVolunteer && !zoneInput.trim()) {
      setSaveError(t('Please enter your pickup area / zone.', 'कृपया अपना पिकअप क्षेत्र दर्ज करें।'))
      return
    }

    setSaving(true)
    try {
      const payload = isVolunteer
        ? {
            phone: cleanPhone,
            city: cityInput.trim(),
            roleDetails: {
              serviceZone: zoneInput.trim(),
              vehicleType: vehicleInput,
              availability: availabilityInput,
            },
          }
        : {
            phone: cleanPhone,
          }

      if (onProfileUpdate) {
        await onProfileUpdate(payload)
      }
      setIsEditing(false)
      setSaveMessage(
        t('Profile details updated successfully.', 'प्रोफ़ाइल विवरण सफलतापूर्वक अपडेट हो गया।')
      )
    } catch {
      setSaveError(
        t('Could not save profile changes. Please try again.', 'प्रोफ़ाइल अपडेट नहीं हो सकी। कृपया फिर से प्रयास करें।')
      )
    } finally {
      setSaving(false)
    }
  }

  const name = profile?.name || user.displayName || user.email.split('@')[0]
  const joined = profile?.createdAt
    ? new Date(profile.createdAt).toLocaleDateString(hindi ? 'hi-IN' : 'en-IN', {
        day: 'numeric',
        month: 'long',
        year: 'numeric'
      })
    : t('Not available', 'उपलब्ध नहीं')

  const details = [
    ['👤', t('Full Name', 'पूरा नाम'), name],
    ['📧', t('Email Address', 'ईमेल पता'), user.email],
    ['📱', t('Phone Number', 'फ़ोन नंबर'), profile?.phone || t('Not added yet', 'अभी नहीं जोड़ा गया')],
    ...(profile?.city || isVolunteer
      ? [['📍', t('City / Locality', 'शहर / क्षेत्र'), profile?.city || t('Not added yet', 'अभी नहीं जोड़ा गया')]]
      : []),
    ...(role === 'Donor' && rd.organizationName
      ? [
          ['🏢', t('Organization / Mess', 'संस्था / मेस'), rd.organizationName],
          ['🍱', t('Donor Category', 'डोनर श्रेणी'), rd.donorCategory],
          ['🗺️', t('Pickup Address', 'पिकअप पता'), rd.pickupAddress]
        ]
      : []),
    ...(role === 'NGO' && rd.ngoName
      ? [
          ['🏛️', t('NGO Name', 'एनजीओ नाम'), rd.ngoName],
          ['🪪', t('Registration / Darpan ID', 'पंजीकरण आईडी'), rd.registrationId],
          ['🍽️', t('Daily Capacity', 'दैनिक क्षमता'), `${rd.dailyCapacity} ${t('meals', 'थालियाँ')}`],
          ['🥗', t('Dietary Preference', 'आहार प्राथमिकता'), rd.dietaryPreference],
          ['🗺️', t('NGO Address', 'एनजीओ पता'), rd.ngoAddress]
        ]
      : []),
    ...(role === 'Volunteer'
      ? [
          ['🧭', t('Pickup Area / Zone', 'पिकअप क्षेत्र'), rd.serviceZone || t('Not added yet', 'अभी नहीं जोड़ा गया')],
          ['🛵', t('Vehicle Type', 'वाहन का प्रकार'), rd.vehicleType || 'Two-Wheeler'],
          ['⏰', t('Availability', 'उपलब्धता'), rd.availability || 'Flexible / Anytime']
        ]
      : []),
    ['📅', t('Member Since', 'सदस्य बने'), joined]
  ]

  const handleAvatarChange = async (e) => {
    const file = e.target.files?.[0]
    setPhotoError('')
    if (!file) return

    try {
      const compressed = await compressImage(file, 360)
      try {
        localStorage.setItem(avatarKey, compressed)
      } catch {
        // If storage is full, still display for current session
      }
      setAvatar(compressed)
    } catch {
      setPhotoError(
        t('Could not load this image. Please choose another file.', 'फोटो लोड नहीं हो सकी। कृपया दूसरी फोटो चुनें।')
      )
    }
  }

  const handleRemoveAvatar = () => {
    try {
      localStorage.removeItem(avatarKey)
    } catch {
      // Ignore
    }
    setAvatar('')
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  return (
    <div className="profile-page-wrap">
      <section className="profile-section">
        <div className="profile-cover">
          <span className="profile-cover-badge">🌿 RE:PLATE · {role}</span>
        </div>

        <div className="profile-top">
          <div className="profile-avatar-wrap">
            {avatar ? (
              <img src={avatar} alt={name} className="profile-avatar-img" />
            ) : (
              <span className="profile-avatar">{name.charAt(0).toUpperCase()}</span>
            )}

            <button
              type="button"
              className="profile-dp-btn"
              onClick={() => fileInputRef.current?.click()}
              title={t('Upload profile photo', 'प्रोफ़ाइल फोटो लगाएँ')}
            >
              📷
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="profile-file-input"
            onChange={handleAvatarChange}
          />

          <h2>{name}</h2>
          <p className="profile-email-sub">{user.email}</p>

          <div className="profile-dp-actions">
            <button
              type="button"
              className="profile-upload-pill"
              onClick={() => fileInputRef.current?.click()}
            >
              {avatar
                ? t('Change Profile Photo', 'प्रोफ़ाइल फोटो बदलें')
                : t('Upload Profile Photo', 'प्रोफ़ाइल फोटो अपलोड करें')}
            </button>

            {avatar && (
              <button
                type="button"
                className="profile-remove-pill"
                onClick={handleRemoveAvatar}
              >
                {t('Remove', 'हटाएँ')}
              </button>
            )}
          </div>

          {photoError && <p className="profile-photo-error">{photoError}</p>}
        </div>

        <div className="profile-edit-banner">
          <p className="profile-edit-note">
            {isVolunteer
              ? t(
                  'Name, email & member since are locked. You can update phone, city, zone, vehicle & availability.',
                  'नाम, ईमेल और सदस्यता तिथि बदली नहीं जा सकती। आप फ़ोन, शहर, क्षेत्र, वाहन व उपलब्धता बदल सकते हैं।'
                )
              : t(
                  'Name, email, member since & account details are locked. You can update only your phone number.',
                  'नाम, ईमेल, सदस्यता तिथि व अन्य विवरण लॉक हैं। आप केवल अपना फ़ोन नंबर बदल सकते हैं।'
                )}
          </p>
          {!isEditing && (
            <button type="button" className="profile-edit-btn" onClick={openEditForm}>
              ✏️ {isVolunteer ? t('Edit Profile', 'प्रोफ़ाइल संपादित करें') : t('Edit Phone Number', 'फ़ोन नंबर बदलें')}
            </button>
          )}
        </div>

        {saveMessage && <p className="profile-save-feedback">✅ {saveMessage}</p>}

        {isEditing && (
          <form className="profile-edit-form" onSubmit={handleSaveProfile}>
            <div className="profile-edit-grid">
              <div className="profile-edit-field">
                <label htmlFor="profile-edit-phone">
                  {t('Phone Number', 'फ़ोन नंबर')}
                </label>
                <input
                  id="profile-edit-phone"
                  type="tel"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder={t('e.g. +91 9876543210', 'जैसे: +91 9876543210')}
                  required
                />
              </div>

              {isVolunteer && (
                <>
                  <div className="profile-edit-field">
                    <label htmlFor="profile-edit-city">
                      {t('City / Locality', 'शहर / क्षेत्र')}
                    </label>
                    <input
                      id="profile-edit-city"
                      type="text"
                      value={cityInput}
                      onChange={(e) => setCityInput(e.target.value)}
                      placeholder={t('e.g. Mathura', 'जैसे: मथुरा')}
                    />
                  </div>

                  <div className="profile-edit-field">
                    <label htmlFor="profile-edit-zone">
                      {t('Pickup Area / Zone', 'पिकअप क्षेत्र')}
                    </label>
                    <input
                      id="profile-edit-zone"
                      type="text"
                      value={zoneInput}
                      onChange={(e) => setZoneInput(e.target.value)}
                      placeholder={t('e.g. North Campus, Sector 18', 'जैसे: नॉर्थ कैंपस, सेक्टर 18')}
                      required
                    />
                  </div>

                  <div className="profile-edit-field">
                    <label htmlFor="profile-edit-vehicle">
                      {t('Vehicle Type', 'वाहन का प्रकार')}
                    </label>
                    <select
                      id="profile-edit-vehicle"
                      value={vehicleInput}
                      onChange={(e) => setVehicleInput(e.target.value)}
                    >
                      <option value="Two-Wheeler">{t('Two-Wheeler', 'दोपहिया वाहन')}</option>
                      <option value="Car / Van">{t('Car / Van', 'कार / वैन')}</option>
                      <option value="Bicycle / On Foot">{t('Bicycle / On Foot', 'साइकिल / पैदल')}</option>
                    </select>
                  </div>

                  <div className="profile-edit-field">
                    <label htmlFor="profile-edit-availability">
                      {t('Availability', 'उपलब्धता')}
                    </label>
                    <select
                      id="profile-edit-availability"
                      value={availabilityInput}
                      onChange={(e) => setAvailabilityInput(e.target.value)}
                    >
                      <option value="Flexible / Anytime">{t('Flexible / Anytime', 'किसी भी समय')}</option>
                      <option value="Weekdays">{t('Weekdays', 'सप्ताह के दिन')}</option>
                      <option value="Weekends & Evenings">{t('Weekends & Evenings', 'वीकेंड व शाम')}</option>
                    </select>
                  </div>
                </>
              )}
            </div>

            {saveError && <p className="profile-save-error">⚠️ {saveError}</p>}

            <div className="profile-edit-actions">
              <button type="submit" className="profile-save-btn" disabled={saving}>
                {saving ? t('Saving...', 'सहेजा जा रहा है...') : t('Save Changes', 'बदलाव सहेजें')}
              </button>
              <button
                type="button"
                className="profile-cancel-btn"
                onClick={() => {
                  setIsEditing(false)
                  setSaveError('')
                }}
                disabled={saving}
              >
                {t('Cancel', 'रद्द करें')}
              </button>
            </div>
          </form>
        )}

        <dl className="profile-details">
          {details.map(([icon, label, value]) => (
            <div key={label} className="profile-detail-card">
              <dt>
                <span>{icon}</span> {label}
              </dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>

        <div className="profile-footer-actions">
          <button type="button" className="profile-logout" onClick={onLogout}>
            {t('Logout', 'लॉगआउट')}
          </button>
        </div>
      </section>
    </div>
  )
}

export default Profile
