// Auto-translate detection + free translation (no API key).
// Pure English is ignored; non-English script, Hinglish markers, or other
// non-English marker words trigger translation to English.
//
// Detection is deliberately marker-based (not "unknown word" based) so
// English slang like "lets grind today no excuses" stays untouched, while
// clipped / stretched Hinglish ("aaj padhai ni hui kal pakka karunga",
// "hnnn kal kr lunga") is caught. Ambiguous short words that are also
// English (to / me / par / come / die ...) only count as weak support and
// can never trigger translation on their own.

// Strong Hinglish markers: pronouns, postpositions, verb forms, time words,
// everyday nouns and clipped chat spellings. None of these are ordinary
// English words, so a single one means the message is not pure English.
const HINGLISH = ('hai hain nahi nahin nhi ni mat kya kyun kyu kaise kab kahan kaha kidhar ' +
  'kitna kitni kitne kaun konsa konsi mera meri mujhe mujhko mai hamara hamari ' +
  'tum tumhara tumhari aap aapka aapki woh wo yeh iska uska inka unka koi kuch kisi sab sabhi ' +
  'kar karo karta karti karte karna karni karne karke kiya karunga karungi karenge karega karegi ' +
  'karoge kr rha rhi rhe raha rahi rahe hua hui hoga hogi honge hona hone hota hoti hote ' +
  'gaya gayi gaye gya gyi jaana jana jaunga jaungi aaya aayi aaye aana aaunga aaungi ' +
  'chahiye chahta chahti chahte sakta sakti sakte paya paaya mila mili milega milegi ' +
  'dunga dungi dega degi lena liya diya dunga lunga lungi lega legi liya ' +
  'padhai padhna padh padha padhi padhke likhna likha samajh samjha samjhi samajhna seekhna sikhna ' +
  'matlab bhai behen yaar dost arre arey abey oye oyee suno dekh dekho bata batao bolo bol chal chalo ruk ruko ' +
  'acha accha thik theek bilkul pakka pakki sach bahut bohot zyada thoda thodi bada badi chota choti ' +
  'bura sahi galat badhiya pareshan thaka thaki thak bhookh pyaas neend sona soya soyi jagna utha uthi ' +
  'aaj kal parso parson subah shaam raat dopahar abhi kabhi hamesha roz jaldi der ' +
  'phir lekin magar aur bhi toh mein wala wali wale liye bina saath baad pehle andar bahar upar neeche paas tak ' +
  'kyunki isliye isiliye agar sirf bas yani jaise waise aise hn hnn haan haa ppr gnta ghanta ghante ' +
  'ghar kaam naukri paisa paise khana khaana paani kitab kitaab doston logon banda bandi ' +
  'uthke uthkar karke padhkar likhkar dekhkar sunkar bolkar aakar jaakar khakar peeke soke').split(/\s+/);

// Other languages (Latin script). English-colliding words are kept out of
// this list on purpose; they live in WEAK below.
const OTHER = ('hola gracias amigos buenos días dias cómo estás estas quiero porque pero también tambien mañana manana hoy ayer noche estoy tengo quieres ' +
  'bonjour merci pourquoi parce je nous vous les des une sont aussi avec dans ' +
  'hallo danke warum weil und ist nicht ich wir sie das der den auch ' +
  'ciao grazie perché perche stai voglio anche questo quello buongiorno ' +
  'olá ola obrigado obrigada porque você voce não nao muito ' +
  'merhaba teşekkür tesekkur neden çünkü cunku çok cok günaydin ' +
  'selamat pagi terima kasih saya kamu tidak mau belajar besok kemarin ' +
  'привет спасибо').split(/\s+/);

// Weak / ambiguous: real words in another language but also ordinary
// English (or initials). They only support a decision, never make one.
const WEAK = new Set(('to me par pe se ka ki ke ko ne ho hu hi fir kam come die den est sim tu also ' +
  'nao ben sen der die das que les des une je tu nous vous ich du wir sie ciao ola').split(/\s+/));

const ENGLISH = new Set(('the a an and or but if then so because is are was were be been am i you he she we they ' +
  'my your his her our their me him us them this that these those it its to of in on at for with from by ' +
  'not no yes do does did can could will would should have has had what when where why how who ' +
  'hello hi hey thanks thank please good morning night today tomorrow bro guys anyone someone everyone ' +
  'lets let study studying focus done going come see book mega grind excuses').split(/\s+/));

// Stretched spellings: "haiii" -> "hai", "pakkaaa" -> "pakka", "hnnn" -> "hn".
const collapse = (w, keep) => w.replace(/(.)\1+/g, (m, c) => c.repeat(Math.min(m.length, keep)));
function variants(w) {
  return [w, collapse(w, 2), collapse(w, 1)];
}
// Collapsed forms that are ordinary English must never become markers:
// arre -> are, raat -> rat, baad -> bad, shaam -> sham, hallo -> halo ...
const COLLISIONS = new Set(['are', 'sham', 'han', 'aj', 'rat', 'bad', 'ha', 'ana', 'halo', 'mere', 'god']);
function markerSet(words) {
  const set = new Set();
  for (const w of words) for (const v of variants(w)) {
    if (!ENGLISH.has(v) && !COLLISIONS.has(v)) set.add(v);
  }
  return set;
}
const HINGLISH_SET = markerSet(HINGLISH);
const OTHER_SET = markerSet(OTHER);

const inSet = (set, w) => variants(w).some(v => set.has(v));

// Hindi verb endings that survive even when the root word is unknown:
// karunga / jaungi / karega / hogi / rha / padhke / karliya ...
const HINGLISH_SUFFIX = /(unga|ungi|enge|aega|aegi|ega|egi|oge|ogi|aunga|aungi|rha|rhi|rhe|raha|rahi|rahe)$/;
const HINGLISH_COMPOUND = /^(padh|likh|samajh|seekh|sikh|kar|kr|dekh|sun|bol|uth|kha|so)(ke|kar|liya|li|lo|le|diya|di|do|de|gaya|gayi|gya|gyi)$/;
const NOT_SUFFIX = new Set(['mega', 'omega', 'vega', 'sega', 'yoga', 'saga', 'logo']);

function isHinglishWord(w) {
  if (inSet(HINGLISH_SET, w)) return true;
  const c = collapse(w, 2);
  if (NOT_SUFFIX.has(c)) return false;
  return HINGLISH_SUFFIX.test(c) || HINGLISH_COMPOUND.test(c);
}

export function stripNoise(text = '') {
  return String(text)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/<[@#][!&]?\d+>/g, ' ')
    .replace(/<a?:\w+:\d+>/g, ' ');
}

function wordsOf(text) {
  return stripNoise(text).toLowerCase().match(/[a-zà-ÿ']+/g)?.map(w => w.replace(/'/g, '')) || [];
}

export function isHinglish(text = '') {
  return wordsOf(text).some(isHinglishWord);
}

export function needsTranslation(text = '') {
  const clean = stripNoise(text).trim();
  if (!clean) return false;
  const letters = clean.match(/\p{L}/gu) || [];
  if (letters.length < 2) return false;
  // Any substantial non-Latin script (Hindi, Chinese, Arabic, Cyrillic…)
  const nonLatin = letters.filter(c => !/[\u0041-\u005A\u0061-\u007A\u00C0-\u024F]/.test(c)).length;
  if (nonLatin >= 2 && nonLatin / letters.length > 0.15) return true;
  const words = wordsOf(clean);
  if (!words.length) return false;
  const hinglish = words.filter(isHinglishWord).length;
  if (hinglish >= 1) return true;
  const other = words.filter(w => !WEAK.has(w) && inSet(OTHER_SET, w)).length;
  const weak = words.filter(w => WEAK.has(w)).length;
  const english = words.filter(w => ENGLISH.has(w)).length;
  if (other >= 2) return true;
  if (other === 1 && english <= 2) return true;
  // Several weak markers with almost no English around them, e.g. a short
  // French/German fragment. Pure English ("come to me") has english >= weak.
  if (weak >= 3 && english === 0) return true;
  // Accented words that are not English markers
  if (words.some(w => /[à-ÿ]/.test(w) && !ENGLISH.has(w)) && english === 0) return true;
  return false;
}

async function fetchJson(url, ms = 4000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { 'user-agent': 'DesireBot/2.0' } });
    if (!r.ok) throw new Error(`http ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

const sameText = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

// "pakka" gloss: Google sl=hi leaves Roman "pakka" untranslated in the
// English output ("I will pakka do it tomorrow"). Gloss it to
// "definitely" before sending, and clean any leftover in the output.
export const glossPakka = (text) =>
  String(text || '').replace(/\bpakk[ai]+\b/gi, 'definitely');
export const fixPakkaGloss = glossPakka;

// Bounded LRU cache + in-flight dedupe: fast chat repeats the same lines
// ("hnn bhai", "kal pakka") and bursts must not hammer the free APIs.
const CACHE_MAX = 500;
const cache = new Map(); // key -> translation
const inflight = new Map(); // key -> Promise
export const _translateCacheSize = () => cache.size;

export async function translateToEnglish(text, fetchImpl = fetchJson) {
  if (fetchImpl !== fetchJson) return translateUncached(text, fetchImpl);
  const key = String(text).trim().toLowerCase();
  if (cache.has(key)) {
    const hit = cache.get(key);
    cache.delete(key); cache.set(key, hit); // refresh LRU position
    return hit;
  }
  if (inflight.has(key)) return inflight.get(key);
  const job = translateUncached(text, fetchImpl)
    .then(out => {
      if (out) {
        cache.set(key, out);
        if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
      }
      return out;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

async function translateUncached(text, fetchImpl) {
  const queryText = isHinglish(text) ? glossPakka(text) : String(text);
  const q = encodeURIComponent(queryText.slice(0, 1500));
  // Roman Hindi is often auto-detected as English and handed back unchanged,
  // which used to make the whole feature silently skip. Force Hindi first
  // for Hinglish, then fall back to auto-detect.
  const sources = isHinglish(text) ? ['hi', 'auto'] : ['auto'];
  // 1) Google translate free endpoint (no key)
  for (const sl of sources) {
    try {
      const data = await fetchImpl(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sl}&tl=en&dt=t&q=${q}`);
      const out = Array.isArray(data?.[0]) ? data[0].map(s => s?.[0] || '').join('').trim() : '';
      if (out && !sameText(out, text) && !sameText(out, queryText)) return fixPakkaGloss(out);
    } catch {}
  }
  // 2) MyMemory free fallback (no key)
  try {
    const pair = isHinglish(text) ? 'hi|en' : 'autodetect|en';
    const data = await fetchImpl(`https://api.mymemory.translated.net/get?q=${q}&langpair=${pair}`);
    const out = data?.responseData?.translatedText?.trim();
    if (out && !sameText(out, text) && !sameText(out, queryText) && !/INVALID|QUERY LENGTH|MYMEMORY WARNING/i.test(out)) return fixPakkaGloss(out);
  } catch {}
  // 3) LibreTranslate public fallback
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 4000);
    const r = await fetch('https://libretranslate.com/translate', {
      method: 'POST', signal: ctl.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ q: queryText.slice(0, 1500), source: isHinglish(text) ? 'hi' : 'auto', target: 'en', format: 'text' }),
    }).finally(() => clearTimeout(t));
    if (r.ok) { const d = await r.json(); if (d?.translatedText?.trim() && !sameText(d.translatedText, text) && !sameText(d.translatedText, queryText)) return fixPakkaGloss(d.translatedText.trim()); }
  } catch {}
  return null;
}

export function buildTranslatedContent(original, translation) {
  const orig = String(original || '').trim();
  const trans = String(translation || '').trim();
  const quoted = trans.split('\n').map(l => `> ${l}`).join('\n');
  return `${orig}\n\n-# 🌐 English translation\n${quoted}`.slice(0, 2000);
}

// Webhooks cannot send a native reply reference, so reply context is kept
// as a small subtext header: who was replied to + a jump link with a short
// snippet of their message. Mentions in the header ping like a real reply.
export function buildReplyHeader({ authorId, authorName, snippet, url } = {}) {
  const who = authorId ? `<@${authorId}>` : String(authorName || 'someone').slice(0, 40);
  const clean = stripNoise(String(snippet || ''))
    .replace(/[\[\]()\n\r]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  const label = clean ? `${clean}${clean.length >= 60 ? '…' : ''}` : 'message';
  return url ? `-# ↩ Replying to ${who} · [${label}](${url})`
             : `-# ↩ Replying to ${who}`;
}

// Proper look: the member's own words stay as the message (same name +
// avatar via webhook), the English sits in a quiet accent embed under it.
// Nothing is truncated away for normal chat lengths.
export function buildTranslatedPayload(original, translation, { replyHeader = '' } = {}) {
  const orig = String(original || '').trim();
  const trans = String(translation || '').trim();
  const head = replyHeader ? `${replyHeader}\n` : '';
  const content = `${head}${orig}`.slice(0, 2000);
  return {
    content,
    embeds: [{
      description: trans.slice(0, 4000),
      color: 0x3A3D42, // Desire embed accent (lib/ui.js)
      footer: { text: '🌐 English translation' },
    }],
  };
}
