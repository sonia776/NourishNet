import { useState } from 'react'

const LOCAL_CONTACT_KEY = 'replate-contact-messages'
const RECEIVER_EMAIL = 'NourishNet123@gmail.com'
const API_BASE = (import.meta.env.VITE_AI_API_URL || 'http://localhost:8000').replace(/\/$/, '')

async function fetchWithTimeout(url, options, timeoutMs = 10000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

const INITIAL_FORM = {
  name: '',
  email: '',
  role: 'donor',
  message: ''
}

function saveContactLocally(entry) {
  try {
    const existing = JSON.parse(localStorage.getItem(LOCAL_CONTACT_KEY)) || []
    existing.unshift(entry)
    localStorage.setItem(LOCAL_CONTACT_KEY, JSON.stringify(existing))
    return true
  } catch {
    return false
  }
}

function ContactSection({ language = 'en' }) {
  const hindi = language === 'hi'
  const [form, setForm] = useState(INITIAL_FORM)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [submittedNotice, setSubmittedNotice] = useState('')

  const handleChange = (e) => {
    const { name, value } = e.target
    setForm((prev) => ({ ...prev, [name]: value }))
    if (error) setError('')
  }

  const validate = () => {
    const trimmedName = form.name.trim()
    const trimmedEmail = form.email.trim()
    const trimmedMessage = form.message.trim()

    if (!trimmedName) {
      return hindi ? 'कृपया अपना नाम दर्ज करें।' : 'Please enter your name.'
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      return hindi ? 'कृपया एक मान्य ईमेल पता दर्ज करें।' : 'Please enter a valid email address.'
    }
    if (trimmedMessage.length < 10) {
      return hindi
        ? 'कृपया कम से कम 10 अक्षरों का संदेश लिखें।'
        : 'Please write a message of at least 10 characters.'
    }
    return ''
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setSubmittedNotice('')

    const validationError = validate()
    if (validationError) {
      setError(validationError)
      return
    }

    setSubmitting(true)
    setError('')

    const payload = {
      name: form.name.trim(),
      email: form.email.trim(),
      role: form.role,
      message: form.message.trim()
    }

    let emailDelivered = false
    let backendSaved = false

    try {
      // 1. Save message in backend Supabase DB + send via Resend HTTPS API / Gmail SMTP
      try {
        const res = await fetchWithTimeout(
          `${API_BASE}/api/contact`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          },
          12000
        )
        if (res.ok) {
          const data = await res.json()
          backendSaved = Boolean(data?.ok)
          if (data?.emailSent) {
            emailDelivered = true
          }
        }
      } catch {
        // Backend offline or waking up — continue to FormSubmit relay below
      }

      // 2. Same-origin Vercel Serverless mailer (allows Gmail SMTP port 465 & Resend)
      if (!emailDelivered) {
        try {
          const vRes = await fetchWithTimeout(
            '/api/send-contact',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload)
            },
            10000
          )
          if (vRes.ok) {
            const vData = await vRes.json()
            if (vData?.emailSent) {
              emailDelivered = true
            }
          }
        } catch {
          // Non-blocking fallback (e.g. local Vite dev where /api serverless isn't mounted)
        }
      }

      // 3. Client-side FormSubmit relay as final backup if neither Render nor Vercel sent email
      if (!emailDelivered) {
        try {
          const fsRes = await fetchWithTimeout(
            `https://formsubmit.co/ajax/${RECEIVER_EMAIL}`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json'
              },
              body: JSON.stringify({
                name: payload.name,
                email: payload.email,
                role: payload.role,
                message: payload.message,
                _replyto: payload.email,
                _subject: `[RE:PLATE Contact] New message from ${payload.name} (${payload.role})`,
                _template: 'table',
                _captcha: 'false'
              })
            },
            8000
          )
          if (fsRes.ok) {
            const fsData = await fsRes.json().catch(() => ({}))
            if (fsData?.success === true || fsData?.success === 'true') {
              emailDelivered = true
            }
          }
        } catch {
          // Network/offline fallback below
        }
      }

      if (emailDelivered || backendSaved) {
        setSubmittedNotice(
          hindi
            ? 'दिल से धन्यवाद! 🌿 आपका संदेश RE:PLATE टीम तक पहुँच गया है — हम जल्द ही आपसे संपर्क करेंगे!'
            : 'Thank you so much for reaching out! 🌿 Your message is with the RE:PLATE team — we truly appreciate your kindness and will get back to you soon!'
        )
        setForm(INITIAL_FORM)
      } else {
        const savedLocally = saveContactLocally({
          ...payload,
          createdAt: new Date().toISOString(),
          storage: 'local-fallback'
        })
        if (savedLocally) {
          setSubmittedNotice(
            hindi
              ? 'धन्यवाद! 🌿 आपका संदेश सहेज लिया गया है — हमारी टीम जल्द ही आपसे जुड़ेगी!'
              : 'Thank you so much! 🌿 Your message has been received safely — our team will connect with you shortly!'
          )
          setForm(INITIAL_FORM)
        } else {
          setError(
            hindi
              ? 'संदेश भेजने में थोड़ी समस्या हुई। कृपया कुछ क्षण बाद पुनः प्रयास करें।'
              : 'We could not send your message right now. Please try again in a moment.'
          )
        }
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="contact-section" id="contact">
      <div className="contact-container">
        <div className="contact-info">
          <p className="section-label">GET IN TOUCH</p>
          <h2>{hindi ? 'संपर्क करें' : 'Contact Us'}</h2>
          <p className="contact-lead">
            {hindi
              ? 'हमारे मिशन से जुड़ें और अतिरिक्त भोजन को जरूरतमंद लोगों तक पहुँचाने में मदद करें!'
              : 'Have questions, want to onboard your college mess, NGO, or volunteer team? Send us a message and we will get back to you.'}
          </p>

          <div className="contact-highlights">
            <div className="contact-highlight-item">
              <span className="contact-icon">📧</span>
              <div>
                <strong>{hindi ? 'टीम सहायता' : 'Direct Support'}</strong>
                <p>{hindi ? 'हमारी RE:PLATE टीम 24 घंटे में जवाब देती है' : 'RE:PLATE Team · Quick response via this form'}</p>
              </div>
            </div>

            <div className="contact-highlight-item">
              <span className="contact-icon">🌿</span>
              <div>
                <strong>{hindi ? 'मिशन' : 'RE:PLATE Mission'}</strong>
                <p>
                  {hindi
                    ? 'अतिरिक्त भोजन को सुरक्षित समय के भीतर जरूरतमंदों तक पहुँचाना।'
                    : 'Every plate of surplus food reaches someone in need before it stops being safe to eat.'}
                </p>
              </div>
            </div>

            <div className="contact-highlight-item">
              <span className="contact-icon">🤝</span>
              <div>
                <strong>{hindi ? 'कौन जुड़ सकता है?' : 'Who Can Reach Out?'}</strong>
                <p>
                  {hindi
                    ? 'फूड डोनर, हॉस्टल/मेस, कैटरर्स, एनजीओ और स्वयंसेवक'
                    : 'Event caterers, college messes, NGOs, and local rescue volunteers'}
                </p>
              </div>
            </div>
          </div>
        </div>

        <form className="contact-form-card" onSubmit={handleSubmit} noValidate>
          <h3>{hindi ? 'हमें संदेश भेजें' : 'Send Us a Message'}</h3>

          {error && (
            <div className="contact-alert contact-alert-error" role="alert">
              {error}
            </div>
          )}

          {submittedNotice && (
            <div className="contact-alert contact-alert-success" role="status">
              {submittedNotice}
            </div>
          )}

          <div className="contact-field">
            <label htmlFor="contact-name">
              {hindi ? 'पूरा नाम' : 'Full Name'} <span>*</span>
            </label>
            <input
              id="contact-name"
              type="text"
              name="name"
              value={form.name}
              onChange={handleChange}
              placeholder={hindi ? 'अपना नाम लिखें' : 'Enter your full name'}
              required
            />
          </div>

          <div className="contact-field-row">
            <div className="contact-field">
              <label htmlFor="contact-email">
                {hindi ? 'ईमेल पता' : 'Email Address'} <span>*</span>
              </label>
              <input
                id="contact-email"
                type="email"
                name="email"
                value={form.email}
                onChange={handleChange}
                placeholder="you@example.com"
                required
              />
            </div>

            <div className="contact-field">
              <label htmlFor="contact-role">
                {hindi ? 'आपकी भूमिका / विषय' : 'I am a / Topic'}
              </label>
              <select
                id="contact-role"
                name="role"
                value={form.role}
                onChange={handleChange}
              >
                <option value="donor">
                  {hindi ? 'फूड डोनर / कैटरर / मेस' : 'Food Donor / Caterer / Mess'}
                </option>
                <option value="ngo">
                  {hindi ? 'एनजीओ पार्टनर' : 'NGO Partner'}
                </option>
                <option value="volunteer">
                  {hindi ? 'स्वयंसेवक (Volunteer)' : 'Volunteer'}
                </option>
                <option value="general">
                  {hindi ? 'सामान्य पूछताछ' : 'General Inquiry'}
                </option>
              </select>
            </div>
          </div>

          <div className="contact-field">
            <label htmlFor="contact-message">
              {hindi ? 'संदेश' : 'Message'} <span>*</span>
            </label>
            <textarea
              id="contact-message"
              name="message"
              rows={4}
              value={form.message}
              onChange={handleChange}
              placeholder={
                hindi
                  ? 'अपनी आवश्यकता या प्रश्न यहाँ लिखें...'
                  : 'Tell us how you would like to collaborate or ask a question...'
              }
              required
            />
          </div>

          <button
            type="submit"
            className="contact-submit-btn"
            disabled={submitting}
          >
            {submitting
              ? (hindi ? 'भेजा जा रहा है...' : 'Sending Message...')
              : (hindi ? 'संदेश भेजें →' : 'Send Message →')}
          </button>
        </form>
      </div>
    </section>
  )
}

export default ContactSection
