import { useRef, useState } from 'react'
import { compressImage } from './donationStore.js'

// Profile section shown in the Donor, NGO and Volunteer dashboards
function Profile({ user, profile, role, language = 'en', onLogout }) {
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

  const name = profile?.name || user.displayName || user.email.split('@')[0]
  const joined = profile?.createdAt
    ? new Date(profile.createdAt).toLocaleDateString(hindi ? 'hi-IN' : 'en-IN', {
        day: 'numeric',
        month: 'long',
        year: 'numeric'
      })
    : t('Not available', 'उपलब्ध नहीं')

  const rd = profile?.roleDetails || {}

  const details = [
    ['👤', t('Full Name', 'पूरा नाम'), name],
    ['📧', t('Email Address', 'ईमेल पता'), user.email],
    ...(profile?.phone ? [['📱', t('Phone Number', 'फ़ोन नंबर'), profile.phone]] : []),
    ...(profile?.city ? [['📍', t('City / Locality', 'शहर / क्षेत्र'), profile.city]] : []),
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
    ...(role === 'Volunteer' && rd.serviceZone
      ? [
          ['🧭', t('Pickup Area / Zone', 'पिकअप क्षेत्र'), rd.serviceZone],
          ['🛵', t('Vehicle Type', 'वाहन का प्रकार'), rd.vehicleType],
          ['⏰', t('Availability', 'उपलब्धता'), rd.availability]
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
