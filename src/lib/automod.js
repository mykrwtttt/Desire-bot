const INVITE_RE=/(?:discord(?:app)?\.com\/invite|discord\.gg|dsc\.gg|discadia\.com\/invite)\/[A-Za-z0-9-]+/i;
const URL_RE=/https?:\/\/[^\s<>()]+|www\.[^\s<>()]+/i;
const SELF_PROMO_RE=/\b(join|check out|visit|follow|subscribe to|support)\s+(my|our)\s+(server|channel|project|page|profile|community|discord|youtube|instagram)\b|\bmy\s+(server|channel|project|discord)\b.*\b(join|link|check)\b/i;
const SCAM_RE=/\bfree\s+(nitro|robux|v-?bucks|crypto|bitcoin|ethereum|steam\s+gift)\b|\b(crypto|bitcoin|ethereum|nitro)\s+giveaway\b|\bclaim\s+your\s+(free\s+)?(nitro|prize|reward)\b/i;
const NSFW_RE=/https?:\/\/[^\s]*(pornhub|xvideos|xnxx|onlyfans)\.[^\s]*/i;
// Normal educational/context links stay allowed in these channels.
// Discord invites and clear self-promotion belong in #promotion only.
export const LINK_CONTEXT_CHANNELS = ['resources', 'help', 'advice'];

export function checkContent(content, ownInviteCode = '', { channelKey = '' } = {}){
  const reasons=[]; if(!content) return reasons;
  const flat=content.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,'')
    .replace(/\bdiscord\s*(?:dot|\.)\s*gg\b/gi,'discord.gg')
    .replace(/d\s*i\s*s\s*c\s*o\s*r\s*d\s*\.\s*g\s*g/gi,'discord.gg')
    .replace(/discord\s*\.\s*gg/gi,'discord.gg');
  const invite=flat.match(INVITE_RE);
  const ownInvite = invite && ownInviteCode &&
    invite[0].toLowerCase().endsWith('/'+ownInviteCode.toLowerCase());
  if(invite && !ownInvite && channelKey !== 'promotion')
    reasons.push('discord invite link outside #promotion');
  if(channelKey !== 'promotion' && URL_RE.test(flat) && SELF_PROMO_RE.test(flat))
    reasons.push('self-promotion link outside #promotion');
  if(SCAM_RE.test(flat)) reasons.push('scam or fake giveaway');
  if(NSFW_RE.test(flat)) reasons.push('nsfw link');
  const mentions=content.match(/<@[!&]?\d+>|@everyone|@here/g)||[];
  if(mentions.length>3) reasons.push(`mention spam (${mentions.length} mentions)`);
  if(/(.)\1{19,}/s.test(content)) reasons.push('repeated characters');
  // caps allowed — expression, not spam (da's rule)
  return reasons;
}
export function isFlooding(ts,now,{max=5,windowMs=5_000}={}){return ts.filter(t=>now-t<=windowMs).length>max;}
export const contentKey=(c)=>(c||'').trim().toLowerCase().replace(/\s+/g,' ').slice(0,200);
