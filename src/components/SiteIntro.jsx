import './SiteIntro.css';

const BRAND_LETTERS = ['R', 'E', ':', 'P', 'L', 'A', 'T', 'E'];

export default function SiteIntro({ phase, onSkip }) {
  if (phase === 'done') return null;

  const isRevealing = phase === 'reveal';

  return (
    <div
      className={`site-intro-overlay ${isRevealing ? 'is-revealing' : ''}`}
      onClick={onSkip}
      role="presentation"
    >
      <div className="site-intro-backdrop" />
      <div className="site-intro-portal-ring" aria-hidden="true" />

      <div className="site-intro-stage">
        <div className="site-intro-plate-orbit" aria-hidden="true">
          <span className="site-intro-plate-arc" />
        </div>

        <div className="site-intro-brand" aria-label="RE:PLATE">
          <span className="site-intro-leaf" aria-hidden="true">
            🌿
          </span>
          <span className="site-intro-wordmark">
            {BRAND_LETTERS.map((char, index) => (
              <span
                key={`${char}-${index}`}
                className={`site-intro-char ${char === ':' ? 'is-colon' : ''}`}
                style={{ '--char-index': index }}
              >
                {char}
              </span>
            ))}
          </span>
        </div>
      </div>

      <button
        type="button"
        className="site-intro-skip"
        onClick={(e) => {
          e.stopPropagation();
          onSkip();
        }}
      >
        Skip →
      </button>
    </div>
  );
}
