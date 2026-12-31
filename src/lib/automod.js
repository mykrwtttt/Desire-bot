const URL_RE=/\b(?:https?|ftp):\/\/[^\s<>()]+|\bwww\.[^\s<>()]+/i;
const INVITE_RE=/(?:discord(?:app)?\.com\/invite|discord\.gg|dsc\.gg|discadia\.com\/invite)\/[A-Za-z0-9-]+/i;
// Bare domains with a real TLD (example.com, youtube.com/@me, bit.ly/x).
// File names (photo.jpg, notes.txt) and decimals (1.2) do not match.
const BARE_DOMAIN_RE=/\b(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:com|net|org|io|gg|me|co|in|dev|app|xyz|site|online|link|ly|be|tv|edu|gov|info|biz|club|live|store|tech|ai|uk|us|ca|au|de|fr|jp|br|ru|cn|kr|it|es|nl|se|no|fi|dk|pl|id|ph|vn|th|my|sg|ae|sa|pk|bd|lk|np)(?:[/?#][^\s<>()]*)?\b/i;
const SCAM_RE=/\bfree\s+(nitro|robux|v-?bucks|crypto|bitcoin|ethereum|steam\s+gift)\b|\b(crypto|bitcoin|ethereum|nitro)\s+giveaway\b|\bclaim\s+your\s+(free\s+)?(nitro|prize|reward)\b/i;
const NSFW_RE=/(?:https?:\/\/)?[^\s]*(?:pornhub|xvideos|xnxx|onlyfans)\.[^\s]*/i;

// Strict link rule (da): no member links anywhere (#promotion removed).
// Every channel/forum/thread deletes any link — educational,
// resource, invite (including Desire's own) and masked links included.
// Staff/owner and bot/webhook messages are exempt in the module layer.
export function hasLink(content = '') {
  if (!content) return false;
  // Cheap candidate gate: no dot / slash / obfuscated-dot word means no
  // link shape is possible, so skip every normalisation replace.
  if (!/[./]/.test(content) && !/\bdot\b/i.test(content) &&
      !/hxxps?/i.test(content)) return false;
  let flat = String(content).normalize('NFKC')
    .replace(/[\u200b-\u200f\ufeff]/g, '')
    // Discord mentions / channel links / custom emoji are not web links.
    .replace(/<@[!&]?\d+>|<#\d+>|<a?:[A-Za-z0-9_]+:\d+>/g, ' ')
    .replace(/\bhxxps?:\/\//gi, 'https://')
    .replace(/\bdiscord\s*(?:dot|\.)\s*gg\b/gi, 'discord.gg')
    .replace(/d\s*i\s*s\s*c\s*o\s*r\s*d\s*\.\s*g\s*g/gi, 'discord.gg')
    .replace(/discord\s*\.\s*gg/gi, 'discord.gg')
    // example dot com / example .com obfuscation -> example.com.
    // A normal sentence ("done. In the morning") must never
    // become a fake domain, so a space after the dot only counts
    // with the word "dot", never with a bare full stop.
    .replace(/\b([a-z0-9-]+)\s+dot\s+([a-z]{2,})\b/gi, '$1.$2')
    .replace(/\b([a-z0-9-]+)\s+\.([a-z]{2,})\b/gi, '$1.$2');
  return URL_RE.test(flat) || INVITE_RE.test(flat) || BARE_DOMAIN_RE.test(flat);
}

export function checkContent(content, ownInviteCode = '', { channelKey = '' } = {}){
  const reasons=[]; if(!content) return reasons;
  if(hasLink(content) && !['help','partner','resources','advice'].includes(channelKey))
    reasons.push('link not allowed');
  // Keyword gates keep ordinary chat off the heavier regexes.
  if(/nitro|robux|v-?bucks|crypto|bitcoin|ethereum|steam|giveaway|prize|reward/i.test(content)) {
    const flat=content.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,'');
    if(SCAM_RE.test(flat)) reasons.push('scam or fake giveaway');
  }
  if(/pornhub|xvideos|xnxx|onlyfans/i.test(content) && NSFW_RE.test(content))
    reasons.push('nsfw link');
  if(content.includes('@')) {
    const mentions=content.match(/<@[!&]?\d+>|@everyone|@here/g)||[];
    if(new Set(mentions).size>3)
      reasons.push(`mention spam (${new Set(mentions).size} mentions)`);
  }
  if(content.length>=20 && /(.)\1{19,}/s.test(content))
    reasons.push('repeated characters');
  // caps allowed — expression, not spam (da's rule)
  return reasons;
}
export function isFlooding(ts,now,{max=5,windowMs=5_000}={}){return ts.filter(t=>now-t<=windowMs).length>max;}
export const contentKey=(c)=>(c||'').trim().toLowerCase().replace(/\s+/g,' ').slice(0,200);
