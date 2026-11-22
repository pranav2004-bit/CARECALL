import { useSyncExternalStore } from 'react';

/**
 * Hindi and Kannada for the screens seniors use most: navigation, Home, SOS and medicines.
 * Keys are the English text, so anything without a translation simply stays in English.
 * The choice is kept on this device. Translations should be reviewed by a native speaker
 * before the pilot.
 */
export const LANGS = [
  ['en', 'English'],
  ['hi', 'हिन्दी'],
  ['kn', 'ಕನ್ನಡ'],
];

const DICT = {
  hi: {
    Language: 'भाषा',
    Home: 'होम',
    'Health assistant': 'स्वास्थ्य सहायक',
    Assistant: 'सहायक',
    Visits: 'विज़िट',
    Medicines: 'दवाइयाँ',
    'Health monitor': 'स्वास्थ्य निगरानी',
    Health: 'स्वास्थ्य',
    'Health records': 'स्वास्थ्य रिकॉर्ड',
    'Pharmacy & equipment': 'फ़ार्मेसी और उपकरण',
    'Care plans': 'केयर प्लान',
    'Profile & family': 'प्रोफ़ाइल और परिवार',
    'SOS — get emergency help': 'SOS — आपातकालीन मदद',
    'Hello, {name}': 'नमस्ते, {name}',
    'I’m not feeling well': 'मेरी तबीयत ठीक नहीं है',
    'Describe symptoms to the health assistant': 'स्वास्थ्य सहायक को अपने लक्षण बताएँ',
    'Book a visit': 'विज़िट बुक करें',
    'Doctor, nurse, physio or tests at home': 'घर पर डॉक्टर, नर्स, फ़िज़ियो या जाँच',
    'Add a reading': 'रीडिंग जोड़ें',
    'BP, sugar, oxygen or heart rate': 'बीपी, शुगर, ऑक्सीजन या धड़कन',
    'Order medicines': 'दवाइयाँ मँगाएँ',
    'Delivered to your door': 'आपके घर तक पहुँचाई जाएँगी',
    'Upcoming visits': 'आने वाली विज़िट',
    'All visits': 'सभी विज़िट',
    'Today’s medicines': 'आज की दवाइयाँ',
    Manage: 'बदलें',
    'Your latest readings': 'आपकी हाल की रीडिंग',
    'Trends & risk': 'रुझान और जोखिम',
    'Care plan': 'केयर प्लान',
    'Pay per visit': 'हर विज़िट का भुगतान',
    'Medicines taken this week': 'इस हफ़्ते ली गई दवाइयाँ',
    'Care manager': 'केयर मैनेजर',
    'View plan': 'प्लान देखें',
    'Explore care plans': 'केयर प्लान देखें',
    'No upcoming visits': 'कोई आने वाली विज़िट नहीं',
    'Book a doctor, nurse or therapist to come home.': 'डॉक्टर, नर्स या थेरेपिस्ट को घर बुलाएँ।',
    'Finding the nearest professional': 'सबसे नज़दीकी विशेषज्ञ खोज रहे हैं',
    'No medicines scheduled today.': 'आज कोई दवा निर्धारित नहीं है।',
    Taken: 'ली गई',
    'Mark taken': 'ले ली',
    Missed: 'छूट गई',
    Skipped: 'छोड़ी गई',
    Due: 'समय हो गया',
    Upcoming: 'आगे',
    'Skip this dose': 'यह खुराक छोड़ें',
    'Send an SOS?': 'SOS भेजें?',
    'Help is on the way': 'मदद आ रही है',
    'Your family, care manager and the CareCall emergency desk will be alerted immediately by app, SMS, WhatsApp and phone call.':
      'आपके परिवार, केयर मैनेजर और CareCall आपातकालीन डेस्क को तुरंत ऐप, SMS, WhatsApp और फ़ोन कॉल से सूचना दी जाएगी।',
    'What’s happening? (optional)': 'क्या हो रहा है? (वैकल्पिक)',
    'e.g. Fell in the bathroom, chest pain': 'जैसे: बाथरूम में गिर गए, सीने में दर्द',
    'Send SOS now': 'अभी SOS भेजें',
    'Sending SOS…': 'SOS भेजा जा रहा है…',
    'Call 112 directly': 'सीधे 112 पर कॉल करें',
    'Your current location is shared if your browser allows it.': 'ब्राउज़र अनुमति दे तो आपकी मौजूदा जगह साझा की जाती है।',
    'SOS sent.': 'SOS भेज दिया गया।',
    'The nearest ambulance has been alerted, and your family and the emergency desk are following up.':
      'सबसे नज़दीकी एम्बुलेंस को सूचना दे दी गई है, और आपका परिवार व आपातकालीन डेस्क संपर्क में हैं।',
    'Your family and the emergency desk have been alerted and will arrange an ambulance if needed.':
      'आपके परिवार और आपातकालीन डेस्क को सूचना दे दी गई है। ज़रूरत हो तो वे एम्बुलेंस भेजेंगे।',
    'Stay where you are if it is safe.': 'सुरक्षित हो तो वहीं रहें।',
    'Call ambulance (108)': 'एम्बुलेंस बुलाएँ (108)',
    'Track this alert': 'इस अलर्ट को देखें',
    'Your medicines': 'आपकी दवाइयाँ',
    Today: 'आज',
    'Last 30 days': 'पिछले 30 दिन',
    Schedule: 'समय-सारणी',
    'Add medicine': 'दवा जोड़ें',
  },
  kn: {
    Language: 'ಭಾಷೆ',
    Home: 'ಮುಖಪುಟ',
    'Health assistant': 'ಆರೋಗ್ಯ ಸಹಾಯಕ',
    Assistant: 'ಸಹಾಯಕ',
    Visits: 'ಭೇಟಿಗಳು',
    Medicines: 'ಔಷಧಿಗಳು',
    'Health monitor': 'ಆರೋಗ್ಯ ಮೇಲ್ವಿಚಾರಣೆ',
    Health: 'ಆರೋಗ್ಯ',
    'Health records': 'ಆರೋಗ್ಯ ದಾಖಲೆಗಳು',
    'Pharmacy & equipment': 'ಔಷಧಾಲಯ ಮತ್ತು ಉಪಕರಣಗಳು',
    'Care plans': 'ಆರೈಕೆ ಯೋಜನೆಗಳು',
    'Profile & family': 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಕುಟುಂಬ',
    'SOS — get emergency help': 'SOS — ತುರ್ತು ಸಹಾಯ',
    'Hello, {name}': 'ನಮಸ್ಕಾರ, {name}',
    'I’m not feeling well': 'ನನಗೆ ಹುಷಾರಿಲ್ಲ',
    'Describe symptoms to the health assistant': 'ಆರೋಗ್ಯ ಸಹಾಯಕರಿಗೆ ನಿಮ್ಮ ಲಕ್ಷಣಗಳನ್ನು ತಿಳಿಸಿ',
    'Book a visit': 'ಭೇಟಿ ಕಾಯ್ದಿರಿಸಿ',
    'Doctor, nurse, physio or tests at home': 'ಮನೆಯಲ್ಲೇ ವೈದ್ಯರು, ನರ್ಸ್, ಫಿಸಿಯೋ ಅಥವಾ ಪರೀಕ್ಷೆಗಳು',
    'Add a reading': 'ಅಳತೆ ಸೇರಿಸಿ',
    'BP, sugar, oxygen or heart rate': 'ಬಿಪಿ, ಸಕ್ಕರೆ, ಆಮ್ಲಜನಕ ಅಥವಾ ಹೃದಯ ಬಡಿತ',
    'Order medicines': 'ಔಷಧಿಗಳನ್ನು ಆರ್ಡರ್ ಮಾಡಿ',
    'Delivered to your door': 'ನಿಮ್ಮ ಮನೆ ಬಾಗಿಲಿಗೆ ತಲುಪಿಸಲಾಗುತ್ತದೆ',
    'Upcoming visits': 'ಮುಂಬರುವ ಭೇಟಿಗಳು',
    'All visits': 'ಎಲ್ಲಾ ಭೇಟಿಗಳು',
    'Today’s medicines': 'ಇಂದಿನ ಔಷಧಿಗಳು',
    Manage: 'ನಿರ್ವಹಿಸಿ',
    'Your latest readings': 'ನಿಮ್ಮ ಇತ್ತೀಚಿನ ಅಳತೆಗಳು',
    'Trends & risk': 'ಪ್ರವೃತ್ತಿ ಮತ್ತು ಅಪಾಯ',
    'Care plan': 'ಆರೈಕೆ ಯೋಜನೆ',
    'Pay per visit': 'ಪ್ರತಿ ಭೇಟಿಗೆ ಪಾವತಿ',
    'Medicines taken this week': 'ಈ ವಾರ ತೆಗೆದುಕೊಂಡ ಔಷಧಿಗಳು',
    'Care manager': 'ಆರೈಕೆ ವ್ಯವಸ್ಥಾಪಕರು',
    'View plan': 'ಯೋಜನೆ ನೋಡಿ',
    'Explore care plans': 'ಆರೈಕೆ ಯೋಜನೆಗಳನ್ನು ನೋಡಿ',
    'No upcoming visits': 'ಮುಂಬರುವ ಭೇಟಿಗಳಿಲ್ಲ',
    'Book a doctor, nurse or therapist to come home.': 'ವೈದ್ಯರು, ನರ್ಸ್ ಅಥವಾ ಚಿಕಿತ್ಸಕರನ್ನು ಮನೆಗೆ ಕರೆಸಿ.',
    'Finding the nearest professional': 'ಹತ್ತಿರದ ತಜ್ಞರನ್ನು ಹುಡುಕುತ್ತಿದ್ದೇವೆ',
    'No medicines scheduled today.': 'ಇಂದು ಯಾವುದೇ ಔಷಧಿ ನಿಗದಿಯಾಗಿಲ್ಲ.',
    Taken: 'ತೆಗೆದುಕೊಂಡಿದೆ',
    'Mark taken': 'ತೆಗೆದುಕೊಂಡೆ',
    Missed: 'ತಪ್ಪಿಹೋಗಿದೆ',
    Skipped: 'ಬಿಟ್ಟಿದೆ',
    Due: 'ಸಮಯವಾಗಿದೆ',
    Upcoming: 'ಮುಂದಿನದು',
    'Skip this dose': 'ಈ ಡೋಸ್ ಬಿಡಿ',
    'Send an SOS?': 'SOS ಕಳುಹಿಸಬೇಕೆ?',
    'Help is on the way': 'ಸಹಾಯ ಬರುತ್ತಿದೆ',
    'Your family, care manager and the CareCall emergency desk will be alerted immediately by app, SMS, WhatsApp and phone call.':
      'ನಿಮ್ಮ ಕುಟುಂಬ, ಆರೈಕೆ ವ್ಯವಸ್ಥಾಪಕರು ಮತ್ತು CareCall ತುರ್ತು ಡೆಸ್ಕ್‌ಗೆ ಆ್ಯಪ್, SMS, WhatsApp ಮತ್ತು ಫೋನ್ ಕರೆಯ ಮೂಲಕ ತಕ್ಷಣ ತಿಳಿಸಲಾಗುತ್ತದೆ.',
    'What’s happening? (optional)': 'ಏನಾಗುತ್ತಿದೆ? (ಐಚ್ಛಿಕ)',
    'e.g. Fell in the bathroom, chest pain': 'ಉದಾ: ಸ್ನಾನಗೃಹದಲ್ಲಿ ಬಿದ್ದೆ, ಎದೆ ನೋವು',
    'Send SOS now': 'ಈಗ SOS ಕಳುಹಿಸಿ',
    'Sending SOS…': 'SOS ಕಳುಹಿಸಲಾಗುತ್ತಿದೆ…',
    'Call 112 directly': 'ನೇರವಾಗಿ 112ಕ್ಕೆ ಕರೆ ಮಾಡಿ',
    'Your current location is shared if your browser allows it.': 'ಬ್ರೌಸರ್ ಅನುಮತಿಸಿದರೆ ನಿಮ್ಮ ಈಗಿನ ಸ್ಥಳವನ್ನು ಹಂಚಿಕೊಳ್ಳಲಾಗುತ್ತದೆ.',
    'SOS sent.': 'SOS ಕಳುಹಿಸಲಾಗಿದೆ.',
    'The nearest ambulance has been alerted, and your family and the emergency desk are following up.':
      'ಹತ್ತಿರದ ಆಂಬುಲೆನ್ಸ್‌ಗೆ ತಿಳಿಸಲಾಗಿದೆ. ನಿಮ್ಮ ಕುಟುಂಬ ಮತ್ತು ತುರ್ತು ಡೆಸ್ಕ್ ಸಂಪರ್ಕದಲ್ಲಿದ್ದಾರೆ.',
    'Your family and the emergency desk have been alerted and will arrange an ambulance if needed.':
      'ನಿಮ್ಮ ಕುಟುಂಬ ಮತ್ತು ತುರ್ತು ಡೆಸ್ಕ್‌ಗೆ ತಿಳಿಸಲಾಗಿದೆ. ಅಗತ್ಯವಿದ್ದರೆ ಅವರು ಆಂಬುಲೆನ್ಸ್ ವ್ಯವಸ್ಥೆ ಮಾಡುತ್ತಾರೆ.',
    'Stay where you are if it is safe.': 'ಸುರಕ್ಷಿತವಾಗಿದ್ದರೆ ಇದ್ದಲ್ಲೇ ಇರಿ.',
    'Call ambulance (108)': 'ಆಂಬುಲೆನ್ಸ್‌ಗೆ ಕರೆ ಮಾಡಿ (108)',
    'Track this alert': 'ಈ ಎಚ್ಚರಿಕೆಯನ್ನು ನೋಡಿ',
    'Your medicines': 'ನಿಮ್ಮ ಔಷಧಿಗಳು',
    Today: 'ಇಂದು',
    'Last 30 days': 'ಕಳೆದ 30 ದಿನಗಳು',
    Schedule: 'ವೇಳಾಪಟ್ಟಿ',
    'Add medicine': 'ಔಷಧಿ ಸೇರಿಸಿ',
  },
};

const KEY = 'cc_lang';
function initial() {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && (saved === 'en' || DICT[saved])) return saved;
  } catch {
    /* storage blocked */
  }
  return 'en';
}

let lang = initial();
const listeners = new Set();
if (typeof document !== 'undefined') document.documentElement.lang = lang;

export function setLang(next) {
  lang = next === 'en' || DICT[next] ? next : 'en';
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    /* storage blocked: the choice lasts until reload */
  }
  document.documentElement.lang = lang;
  listeners.forEach((fn) => fn());
}

export function t(text, vars) {
  if (!text) return text;
  const out = DICT[lang]?.[text] ?? text;
  return vars ? out.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '') : out;
}

const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function useLang() {
  return useSyncExternalStore(subscribe, () => lang, () => 'en');
}

/** Re-renders the component when the language changes. */
export function useT() {
  useLang();
  return t;
}

/** Exposed for tests: every key must exist in both languages. */
export const _dictionaries = DICT;
