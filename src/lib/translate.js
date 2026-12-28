// Auto-translate detection + free translation (no API key).
// Pure English is ignored; non-English script or known non-English /
// Hinglish marker words trigger translation to English.

const NON_ENGLISH = new Set(('hai hain nahi nahin kya kyun kyu kaise kab kahan mera meri mere tum aap hum ' +
  'kar karo karta karti raha rahi rahe gaya gayi gaye hoga hogi chahiye matlab samajh bhai yaar ' +
  'acha accha thik theek bilkul bahut bohot zyada kam abhi phir fir lekin aur bhi toh to se mein me ' +
  'ka ki ke ko ne par pe wala wali wale raha hu hoon tha thi the hota hoti sakta sakti ' +
  'hola gracias buenos días dias cómo como estás estas quiero porque pero también tambien ' +
  'bonjour merci comment pourquoi parce que je tu nous vous les des une est sont ' +
  'hallo danke warum weil und ist nicht ich du wir sie das der die den ' +
  'ciao grazie perché perche come stai voglio anche questo quello ' +
  'olá obrigado obrigada porque você voce não nao sim muito ' +
  'merhaba teşekkür neden çünkü ben sen biz siz çok').split(/\s+/));
const ENGLISH = new Set(('the a an and or but if then so because is are was were be been am i you he she we they ' +
  'my your his her our their me him us them this that these those it its to of in on at for with from by ' +
  'not no yes do does did can could will would should have has had what when where why how who ' +
  'hello hi hey thanks thank please good morning night today tomorrow bro guys anyone someone').split(/\s+/));

export function stripNoise(text = '') {
  return String(text)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/<[@#][!&]?\d+>/g, ' ')
    .replace(/<a?:\w+:\d+>/g, ' ');
}

export function needsTranslation(text = '') {
  const clean = stripNoise(text).trim();
  if (!clean) return false;
  const letters = clean.match(/\p{L}/gu) || [];
  if (letters.length < 2) return false;
  // Any substantial non-Latin script (Hindi, Chinese, Arabic, Cyrillic…)
  const nonLatin = letters.filter(c => !/[\u0041-\u005A\u0061-\u007A\u00C0-\u024F]/.test(c)).length;
  if (nonLatin >= 2 && nonLatin / letters.length > 0.15) return true;
  const words = clean.toLowerCase().match(/[a-zà-ÿ']+/g) || [];
  if (!words.length) return false;
  const foreign = words.filter(w => NON_ENGLISH.has(w)).length;
  const english = words.filter(w => ENGLISH.has(w)).length;
  if (foreign >= 2) return true;
  if (foreign === 1 && english <= 2) return true;
  // Accented words that are not English markers
  if (words.some(w => /[à-ÿ]/.test(w) && !ENGLISH.has(w)) && english === 0) return true;
  return false;
}

async function fetchJson(url, ms = 6000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { 'user-agent': 'DesireBot/2.0' } });
    if (!r.ok) throw new Error(`http ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

export async function translateToEnglish(text, fetchImpl = fetchJson) {
  const q = encodeURIComponent(String(text).slice(0, 1500));
  // 1) Google translate free endpoint (no key)
  try {
    const data = await fetchImpl(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=${q}`);
    const out = Array.isArray(data?.[0]) ? data[0].map(s => s?.[0] || '').join('').trim() : '';
    if (out) return out;
  } catch {}
  // 2) MyMemory free fallback (no key)
  try {
    const data = await fetchImpl(`https://api.mymemory.translated.net/get?q=${q}&langpair=autodetect|en`);
    const out = data?.responseData?.translatedText?.trim();
    if (out && !/INVALID|QUERY LENGTH|MYMEMORY WARNING/i.test(out)) return out;
  } catch {}
  // 3) LibreTranslate public fallback
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 6000);
    const r = await fetch('https://libretranslate.com/translate', {
      method: 'POST', signal: ctl.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ q: String(text).slice(0, 1500), source: 'auto', target: 'en', format: 'text' }),
    }).finally(() => clearTimeout(t));
    if (r.ok) { const d = await r.json(); if (d?.translatedText?.trim()) return d.translatedText.trim(); }
  } catch {}
  return null;
}

export function buildTranslatedContent(original, translation) {
  const orig = String(original || '').trim();
  const trans = String(translation || '').trim();
  const quoted = trans.split('\n').map(l => `> ${l}`).join('\n');
  return `${orig}\n\n🌐 **English**\n${quoted}`.slice(0, 2000);
}
