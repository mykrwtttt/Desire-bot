// Free translation to English (no API key) for the on-demand
// /translate command + message context menu. There is no auto-translate:
// members' messages are never deleted or reposted (da, 2026-12-28).
//
// Hinglish detection is marker-based and only decides how to ask the
// providers (force sl=hi for Roman Hindi, gloss leftovers, validate the
// output is really English). It never gates whether translation runs —
// the member explicitly asked, so every text gets a real attempt.

// Strong Hinglish markers: pronouns, postpositions, verb forms, time words,
// everyday nouns and clipped chat spellings. None of these are ordinary
// English words, so a single one means the message is not pure English.
const HINGLISH = ('hai hain haina hainna nahi nahin nhi ni mat kya kyun kyu kaise kab kahan kaha kidhar ' +
  'kitna kitni kitne kaun konsa konsi mera meri mere mujhe mujhko merko tereko humko tumko aapko isko usko mai hamara hamari ' +
  'baat baatein pasand samaj samja ayaa aayaa kafi kaafi krazy ' +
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
  'uthke uthkar karke padhkar likhkar dekhkar sunkar bolkar aakar jaakar khakar peeke soke ' +
  'aagya hogya krdiya krlia bolra karra jaara aara sunna sunn dekhna bolna yr yrr arreyr').split(/\s+/);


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

// Chat spelling -> standard Roman Hindi, so sl=hi actually understands it
// ("samaj ayaa" / "merko" / "haina" used to come back echoed or mangled).
const NORMALIZE = [
  [/\bsamaj\b/gi, 'samajh'], [/\bsamja\b/gi, 'samjha'],
  [/\bayaa+\b/gi, 'aaya'], [/\bmerko\b/gi, 'mujhko'],
  [/\btereko\b/gi, 'tujhko'], [/\bhaina+\b/gi, 'hai na'],
  [/\bkrazy+\b/gi, 'crazy'], [/\bkafi\b/gi, 'kaafi'],
  [/\baagya\b/gi, 'aa gaya'], [/\bhogya\b/gi, 'ho gaya'],
  [/\bkrdiya\b/gi, 'kar diya'], [/\bkarra\b/gi, 'kar raha'],
  [/\bbolra\b/gi, 'bol raha'], [/\bjaara\b/gi, 'ja raha'],
];
export function normalizeHinglish(text) {
  let out = glossPakka(text);
  for (const [re, rep] of NORMALIZE) out = out.replace(re, rep);
  return out;
}

// Leftover Hinglish words in an "English" output get glossed, never left
// for the reader to decode. Only unambiguous words are glossed.
const GLOSS = {
  bhai: 'bro', yaar: 'bro', yr: 'bro', mera: 'my', meri: 'my', mere: 'my',
  mujhe: 'me', mujhko: 'me', merko: 'me', tum: 'you', tumhara: 'your',
  tumhari: 'your', aap: 'you', hai: 'is', hain: 'are', haina: 'right',
  nahi: 'not', nahin: 'not', aaj: 'today', kal: 'tomorrow',
  acha: 'okay', accha: 'okay', thik: 'fine', theek: 'fine',
  bahut: 'very', bohot: 'very', kafi: 'quite', kaafi: 'quite',
  pasand: 'liked', baat: 'talk', suno: 'listen',
  samajh: 'understood', samaj: 'understood', ayaa: 'came', aaya: 'came',
  krazy: 'crazy', pakka: 'definitely', pakki: 'definitely',
};
export function glossLeftovers(text) {
  return String(text || '').replace(/[A-Za-z]+/g, (w) => {
    const g = GLOSS[w.toLowerCase()] || GLOSS[collapse(w.toLowerCase(), 2)];
    if (!g) return w;
    return /^[A-Z]/.test(w) ? g[0].toUpperCase() + g.slice(1) : g;
  });
}

// An output is good English when no Hinglish markers survive in it.
export function isEnglishEnough(text) {
  const words = wordsOf(text || '');
  if (!words.length) return false;
  return words.filter(isHinglishWord).length === 0;
}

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
  const hinglish = isHinglish(text);
  const queryText = hinglish ? normalizeHinglish(text) : String(text);
  const q = encodeURIComponent(queryText.slice(0, 1500));
  // Roman Hindi is often auto-detected as English and handed back unchanged,
  // which used to make the whole feature silently skip. Force Hindi first
  // for Hinglish, then fall back to auto-detect. Every candidate is
  // validated: an output still carrying Hinglish markers is retried on the
  // next provider, and the best glossed candidate is kept as a last resort
  // so a mention/reply message is never just skipped.
  let best = null;
  const consider = (raw) => {
    const out = String(raw || '').trim();
    if (!out || /INVALID|QUERY LENGTH|MYMEMORY WARNING/i.test(out)) return null;
    const glossed = glossLeftovers(out);
    // Clean only if the provider output itself has no Hinglish left;
    // a glossed half-translation is fallback, retry next provider first.
    if (isEnglishEnough(out) && !sameText(glossed, text)) return glossed;
    // Echo / half-translated: gloss what we can and keep as fallback.
    if (!sameText(glossed, text) && !best) best = glossed;
    else if (sameText(out, text) || sameText(out, queryText)) {
      const g = glossLeftovers(text);
      if (!sameText(g, text) && !best) best = g;
    }
    return null;
  };
  const sources = hinglish ? ['hi', 'auto'] : ['auto'];
  // 1) Google translate free endpoint (no key)
  for (const sl of sources) {
    try {
      const data = await fetchImpl(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sl}&tl=en&dt=t&q=${q}`);
      const out = Array.isArray(data?.[0]) ? data[0].map(s => s?.[0] || '').join('').trim() : '';
      const ok = consider(out);
      if (ok) return ok;
    } catch {}
  }
  // 2) MyMemory free fallback (no key)
  try {
    const pair = hinglish ? 'hi|en' : 'autodetect|en';
    const data = await fetchImpl(`https://api.mymemory.translated.net/get?q=${q}&langpair=${pair}`);
    const ok = consider(data?.responseData?.translatedText);
    if (ok) return ok;
  } catch {}
  // 3) LibreTranslate public fallback (skipped under test fetchImpl)
  if (fetchImpl === fetchJson) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 4000);
      const r = await fetch('https://libretranslate.com/translate', {
        method: 'POST', signal: ctl.signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ q: queryText.slice(0, 1500), source: hinglish ? 'hi' : 'auto', target: 'en', format: 'text' }),
      }).finally(() => clearTimeout(t));
      if (r.ok) { const d = await r.json(); const ok = consider(d?.translatedText); if (ok) return ok; }
    } catch {}
  }
  return best;
}

// Beautiful single embed for /translate: original and English in matching
// fields, no emoji in the title, no timestamp (da embed rules). Long text
// is trimmed to Discord field limits with an ellipsis, never silently cut
// mid-word without a mark. Mentions stay as text; the module sends with
// allowedMentions parse:[] so quoting someone never pings them.
const fieldText = (t, max = 1024) => {
  const clean = String(t || '').trim() || '—';
  return clean.length <= max ? clean : clean.slice(0, max - 1).trimEnd() + '…';
};
export function buildTranslateEmbed(original, translation, { authorName = null, url = null } = {}) {
  const orig = String(original || '').trim();
  const trans = String(translation || '').trim();
  const same = trans && trans.toLowerCase() === orig.toLowerCase();
  const english = !trans || same
    ? 'This already looks like English — or I could not translate it. Try a longer line.'
    : trans;
  const source = authorName
    ? (url ? `From **${authorName}** · [jump to message](${url})` : `From **${authorName}**`)
    : null;
  return {
    title: 'translation',
    description: source || undefined,
    color: 0x3A3D42, // Desire embed accent (lib/ui.js)
    fields: [
      { name: 'Original', value: fieldText(orig) },
      { name: '🌐 English', value: fieldText(english) },
    ],
    footer: { text: '🌐 English translation · only you can see this' },
  };
}
