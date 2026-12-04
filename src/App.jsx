
import { useEffect, useState } from 'react'
import Auth from './components/Auth.jsx'
import ContactSection from './components/ContactSection.jsx'
import SiteIntro from './components/SiteIntro.jsx'
import replateHeroImg from './assets/replate-hero.jpg'
import './App.css'

const SECTION_IDS = ['home', 'about', 'how-it-works', 'impact', 'contact']

function hasVerificationQuery() {
  if (typeof window === 'undefined') return false
  const params = new URLSearchParams(window.location.search)
  return (
    params.has('verifyToken') ||
    params.get('verified') === '1' ||
    (params.get('mode') === 'verifyEmail' && params.has('oobCode'))
  )
}

function App() {
  const [showAuth, setShowAuth] = useState(() => hasVerificationQuery())
  const [language, setLanguage] = useState('en')
  const [activeSection, setActiveSection] = useState('home')
  const [introPhase, setIntroPhase] = useState(() => (hasVerificationQuery() ? 'done' : 'hold'))

  const hindi = language === 'hi'

  useEffect(() => {
    if (introPhase === 'hold') {
      const timer = setTimeout(() => setIntroPhase('reveal'), 1350)
      return () => clearTimeout(timer)
    }
    if (introPhase === 'reveal') {
      const timer = setTimeout(() => setIntroPhase('done'), 1050)
      return () => clearTimeout(timer)
    }
  }, [introPhase])

  useEffect(() => {
    if (showAuth) return

    const sections = SECTION_IDS
      .map((id) => document.getElementById(id))
      .filter(Boolean)

    if (!sections.length) return

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)

        if (visible.length > 0) {
          setActiveSection(visible[0].target.id)
        }
      },
      {
        rootMargin: '-90px 0px -45% 0px',
        threshold: [0.15, 0.4, 0.65]
      }
    )

    sections.forEach((section) => observer.observe(section))
    return () => observer.disconnect()
  }, [showAuth])

  if (showAuth) {
    return (
      <Auth language={language} onBackHome={() => setShowAuth(false)} />
    )
  }

  const appIntroClass =
    introPhase === 'hold'
      ? ' app-intro-hold'
      : introPhase === 'reveal'
        ? ' app-intro-reveal'
        : ''

  return (
    <>
      <SiteIntro phase={introPhase} onSkip={() => setIntroPhase('done')} />
      <div className={`app${appIntroClass}`}>

      {/* NAVBAR */}
      <header className="navbar">
        <a href="#home" className="logo">
          <span className="logo-leaf">🌿</span>
          <span>RE:PLATE</span>
        </a>

        <nav className="nav-links">
          <a
            className={activeSection === 'home' ? 'active' : ''}
            href="#home"
            onClick={() => setActiveSection('home')}
          >
            {hindi ? 'होम' : 'Home'}
          </a>
          <a
            className={activeSection === 'about' ? 'active' : ''}
            href="#about"
            onClick={() => setActiveSection('about')}
          >
            {hindi ? 'हमारे बारे में' : 'About'}
          </a>
          <a
            className={activeSection === 'how-it-works' ? 'active' : ''}
            href="#how-it-works"
            onClick={() => setActiveSection('how-it-works')}
          >
            {hindi ? 'कैसे काम करता है' : 'How It Works'}
          </a>
          <a
            className={activeSection === 'impact' ? 'active' : ''}
            href="#impact"
            onClick={() => setActiveSection('impact')}
          >
            {hindi ? 'प्रभाव' : 'Impact'}
          </a>
          <a
            className={activeSection === 'contact' ? 'active' : ''}
            href="#contact"
            onClick={() => setActiveSection('contact')}
          >
            {hindi ? 'संपर्क' : 'Contact'}
          </a>
        </nav>

        <div className="nav-actions">
          <button
            className="language-btn"
            onClick={() => setLanguage(hindi ? 'en' : 'hi')}
          >
            🌐 {hindi ? 'हिंदी' : 'English'} ⌄
          </button>
        </div>
      </header>

      <main>

        {/* HOME SECTION */}
        <section className="hero-section" id="home">

          <div className="hero-left">
            <div className="hero-heading">
              <h1>
                {hindi ? (
                  <>खाना बाँटें,<br />खुशियाँ फैलाएँ!</>
                ) : (
                  <>Share Food,<br />Spread <span>Happiness!</span></>
                )}
              </h1>
              <div className="heading-underline"></div>
            </div>

            <p className="hero-description">
              {hindi
                ? 'खाने की बर्बादी कम करें और RE:PLATE के साथ जरूरतमंद लोगों की मदद करें।'
                : 'Reduce food waste and help those in need with RE:PLATE.'}
            </p>

            <div className="replate-hero-showcase">
              <div className="replate-hero-image-wrap">
                <img
                  src={replateHeroImg}
                  alt={
                    hindi
                      ? 'RE:PLATE स्मार्ट फूड रेस्क्यू नेटवर्क — डोनर, स्वयंसेवक और एनजीओ को जोड़ता हुआ'
                      : 'RE:PLATE Smart Food Rescue Network connecting donors, volunteers, and NGOs'
                  }
                  className="replate-hero-image"
                />
                <span className="replate-hero-badge">
                  {hindi ? '✨ AI-संचालित फूड रेस्क्यू' : '✨ Smart Food Rescue'}
                </span>
              </div>

              <div className="replate-hero-pillars">
                <div className="hero-pillar">
                  <span>📸</span>
                  <span>{hindi ? 'स्मार्ट फूड स्कैन' : 'Smart Food Scan'}</span>
                </div>
                <div className="hero-pillar">
                  <span>⏱️</span>
                  <span>{hindi ? 'सेफ्टी टाइमर' : 'Safety Timer'}</span>
                </div>
                <div className="hero-pillar">
                  <span>🔐</span>
                  <span>{hindi ? 'OTP वेरिफाइड पिकअप' : 'OTP Verified Pickup'}</span>
                </div>
              </div>
            </div>
          </div>

          {/* WELCOME CARD */}
          <div className="hero-right">
            <div className="welcome-card">
              <h2>
                {hindi ? 'RE:PLATE में आपका स्वागत है!' : <>Welcome to <span>RE:PLATE!</span></>}
              </h2>

              <p className="welcome-subtitle">
                {hindi ? 'जुड़ें। बाँटें। परवाह करें।' : 'Connect. Share. Care.'}
              </p>

              <div className="card-divider"></div>

              <button
                className="login-main-btn"
                onClick={() => setShowAuth(true)}
              >
                <span>👤</span>
                {hindi ? 'लॉगिन / शुरू करें' : 'Login / Get Started'}
                <span>→</span>
              </button>

              <div className="or-divider">
                <span></span>
                {hindi ? 'या' : 'or'}
                <span></span>
              </div>

              <a className="explore-main-btn" href="#about">
                🌿 {hindi ? 'प्लेटफॉर्म देखें' : 'Explore Platform'}
              </a>
            </div>
          </div>

          <div className="hero-ground"></div>
        </section>

        {/* FEATURE STRIP */}
        <section className="feature-strip">
          <div className="feature-item">
            <span>♻️</span>
            <p>{hindi ? 'खाने की बर्बादी कम करें' : 'Reduce Food Waste'}</p>
          </div>

          <div className="feature-item">
            <span>👥</span>
            <p>{hindi ? 'समुदायों की मदद करें' : 'Support Communities'}</p>
          </div>

          <div className="feature-item">
            <span>🌿</span>
            <p>{hindi ? 'बदलाव लाएँ' : 'Make a Difference'}</p>
          </div>
        </section>

        {/* ABOUT SECTION */}
        <section className="about-section" id="about">
          <p className="section-label">WHO WE ARE</p>
          <h2>{hindi ? 'RE:PLATE के बारे में' : 'About RE:PLATE'}</h2>

          <p className="section-description">
            {hindi
              ? 'RE:PLATE एक फूड-शेयरिंग प्लेटफॉर्म है जो अतिरिक्त भोजन को जरूरतमंद लोगों तक पहुँचाने में मदद करता है।'
              : 'RE:PLATE is a food-sharing platform that connects food donors with people in need.'}
          </p>

          <div className="about-cards">
            <div className="about-card">
              <span>♻️</span>
              <h3>{hindi ? 'खाना बचाएँ' : 'Save Food'}</h3>
              <p>{hindi ? 'अतिरिक्त खाने को बर्बाद होने से बचाएँ।' : 'Save extra food from going to waste.'}</p>
            </div>

            <div className="about-card">
              <span>🤝</span>
              <h3>{hindi ? 'लोगों की मदद करें' : 'Help People'}</h3>
              <p>{hindi ? 'खाना जरूरतमंद लोगों तक पहुँचाएँ।' : 'Connect surplus food with people in need.'}</p>
            </div>

            <div className="about-card">
              <span>💚</span>
              <h3>{hindi ? 'खुशियाँ फैलाएँ' : 'Spread Happiness'}</h3>
              <p>{hindi ? 'खाना बाँटकर एक अच्छा बदलाव लाएँ।' : 'Make sharing food a beautiful habit.'}</p>
            </div>
          </div>
        </section>

        {/* HOW IT WORKS */}
        <section className="how-section" id="how-it-works">
          <p className="section-label">SIMPLE STEPS</p>
          <h2>{hindi ? 'RE:PLATE कैसे काम करता है?' : 'How RE:PLATE Works'}</h2>
          <p className="section-description">
            {hindi ? 'खाना बाँटना बहुत आसान है!' : 'Sharing food is simple. Just follow these three steps!'}
          </p>

          <div className="how-cards">
            <div className="how-card">
              <span>01</span>
              <h3>{hindi ? 'खाना दान करें' : 'Donate Food'}</h3>
              <p>{hindi ? 'अपने अतिरिक्त खाने की जानकारी साझा करें।' : 'Donors share details about their extra food.'}</p>
            </div>

            <div className="how-card">
              <span>02</span>
              <h3>{hindi ? 'जुड़ें' : 'Connect'}</h3>
              <p>{hindi ? 'जरूरतमंद लोग दान करने वालों से जुड़ें।' : 'People in need can connect with food donors.'}</p>
            </div>

            <div className="how-card">
              <span>03</span>
              <h3>{hindi ? 'खुशियाँ बाँटें' : 'Share Happiness'}</h3>
              <p>{hindi ? 'खाना लोगों तक पहुँचाएँ।' : 'Food reaches people instead of going to waste.'}</p>
            </div>
          </div>
        </section>

        {/* IMPACT SECTION */}
        <section className="impact-section" id="impact">
          <p className="section-label">REAL-WORLD IMPACT</p>
          <h2>{hindi ? 'हमारा प्रभाव और पायलट लक्ष्य' : 'Our Impact & Pilot Targets'}</h2>
          <p className="section-description">
            {hindi
              ? 'RE:PLATE का उद्देश्य सुरक्षित अतिरिक्त भोजन को लैंडफिल में जाने से बचाना, समय पर भूखे लोगों तक पहुँचाना और पर्यावरण पर पड़ने वाले कार्बन प्रभाव को कम करना है।'
              : 'RE:PLATE turns surplus cooked meals from weddings, college messes, and events into timely nourishment—cutting food waste, lowering emissions, and ensuring every handover is verified.'}
          </p>

          <div className="impact-metrics">
            <div className="impact-metric-card">
              <strong>1,000+</strong>
              <h3>{hindi ? 'भोजन थालियाँ बचाने का लक्ष्य' : 'Meals Rescued Target'}</h3>
              <p>{hindi ? 'पहले 30 दिनों का पायलट लक्ष्य' : '30-day pilot target across campuses & events'}</p>
            </div>

            <div className="impact-metric-card">
              <strong>350 kg</strong>
              <h3>{hindi ? 'बर्बाद होने से बचा भोजन' : 'Food Waste Diverted'}</h3>
              <p>{hindi ? 'लैंडफिल में जाने से बचाने का लक्ष्य' : '30-day pilot target kept out of landfills'}</p>
            </div>

            <div className="impact-metric-card">
              <strong>&lt; 60 min</strong>
              <h3>{hindi ? 'पिकअप रिस्पॉन्स समय' : 'Listing-to-Pickup'}</h3>
              <p>{hindi ? 'सेफ्टी टाइमर आधारित प्राथमिकता' : 'Urgency-ranked NGO matching & route batching'}</p>
            </div>

            <div className="impact-metric-card">
              <strong>~875 kg</strong>
              <h3>{hindi ? 'अनुमानित CO₂e बचत' : 'Est. CO₂e Avoided'}</h3>
              <p>{hindi ? '~2.5 kg CO₂e प्रति किग्रा भोजन आधार पर' : 'Estimated at ~2.5 kg CO₂e per kg food saved'}</p>
            </div>
          </div>

          <div className="impact-outcomes">
            <div className="impact-outcome-card">
              <span>🌍</span>
              <h3>{hindi ? 'पर्यावरण संरक्षण' : 'Lower Carbon Footprint'}</h3>
              <p>
                {hindi
                  ? 'अतिरिक्त भोजन को सड़ने से बचाकर मीथेन और ग्रीनहाउस गैस उत्सर्जन को कम करना।'
                  : 'Preventing edible cooked food from rotting in landfills directly reduces methane and CO₂e emissions.'}
              </p>
            </div>

            <div className="impact-outcome-card">
              <span>🍲</span>
              <h3>{hindi ? 'सुरक्षित और समय पर पोषण' : 'Safe, Timely Nourishment'}</h3>
              <p>
                {hindi
                  ? 'नियम-आधारित फूड सेफ्टी टाइमर यह सुनिश्चित करता है कि केवल सुरक्षित भोजन ही एनजीओ तक पहुँचे।'
                  : 'Rule-based food safety countdowns prioritize urgent pickups so food reaches communities while still safe to eat.'}
              </p>
            </div>

            <div className="impact-outcome-card">
              <span>✅</span>
              <h3>{hindi ? '100% सत्यापित हैंडओवर' : 'Verified Transparency'}</h3>
              <p>
                {hindi
                  ? 'OTP और फोटो वेरिफिकेशन से हर पिकअप और डिलीवरी का पूरा रिकॉर्ड सुरक्षित रहता है।'
                  : 'OTP confirmation and handover photo proof build trust between donors, volunteers, and partner NGOs.'}
              </p>
            </div>
          </div>

          <p className="impact-note">
            {hindi
              ? 'नोट: ऊपर दिए गए आँकड़े 30-दिन के पायलट लक्ष्य और अनुमानित गणना पर आधारित हैं।'
              : 'Note: Figures above represent our 30-day pilot targets and estimation methodology, not guaranteed live results.'}
          </p>
        </section>

        {/* CONTACT */}
        <ContactSection language={language} />

      </main>

      <footer className="footer">
        <h3>🌿 RE:PLATE</h3>
        <p>Share Food, Spread Happiness!</p>
        <p>© 2026 RE:PLATE. All Rights Reserved.</p>
      </footer>

      </div>
    </>
  )
}

export default App
