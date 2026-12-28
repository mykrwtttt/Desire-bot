const INVITE_RE=/(?:discord(?:app)?\.com\/invite|discord\.gg|dsc\.gg|discadia\.com\/invite)\/[A-Za-z0-9-]+/i;
export function checkContent(content, ownInviteCode = ''){
  const reasons=[]; if(!content) return reasons;
  const flat=content.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,'')
    .replace(/\bdiscord\s*(?:dot|\.)\s*gg\b/gi,'discord.gg')
    .replace(/d\s*i\s*s\s*c\s*o\s*r\s*d\s*\.\s*g\s*g/gi,'discord.gg')
    .replace(/discord\s*\.\s*gg/gi,'discord.gg');
  const invite=flat.match(INVITE_RE);
  if(invite && !(ownInviteCode && invite[0].toLowerCase().endsWith('/'+ownInviteCode.toLowerCase())))
    reasons.push('discord invite link');
  const mentions=content.match(/<@[!&]?\d+>|@everyone|@here/g)||[];
  if(mentions.length>3) reasons.push(`mention spam (${mentions.length} mentions)`);
  if(/(.)\1{19,}/s.test(content)) reasons.push('repeated characters');
  // caps allowed — expression, not spam (da's rule)
  return reasons;
}
export function isFlooding(ts,now,{max=5,windowMs=5_000}={}){return ts.filter(t=>now-t<=windowMs).length>max;}
export const contentKey=(c)=>(c||'').trim().toLowerCase().replace(/\s+/g,' ').slice(0,200);
