import { Languages } from 'lucide-react';
import { LANGS, setLang, useLang, useT } from '../lib/i18n.js';

/** English / हिन्दी / ಕನ್ನಡ switch, remembered on this device. */
export default function LanguagePicker({ compact = false }) {
  const lang = useLang();
  const t = useT();
  return (
    <div className="row wrap" role="radiogroup" aria-label={t('Language')} style={{ '--gap': '6px' }}>
      {!compact && (
        <span className="row small muted" style={{ '--gap': '6px' }}>
          <Languages size={16} /> {t('Language')}
        </span>
      )}
      {LANGS.map(([code, name]) => (
        <button
          key={code}
          type="button"
          role="radio"
          aria-checked={lang === code}
          lang={code}
          className={`btn sm ${lang === code ? 'primary' : 'ghost'}`}
          onClick={() => setLang(code)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
