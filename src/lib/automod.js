const INVITE_RE=/(?:discord(?:app)?\.com\/invite|discord\.gg|dsc\.gg|discadia\.com\/invite)\/[A-Za-z0-9-]+/i;
export function checkContent(content){
  const reasons=[]; if(!content) return reasons;
  if(INVITE_RE.test(content)) reasons.push('discord invite link');
  const mentions=content.match(/<@[!&]?\d+>|@everyone|@here/g)||[];
  if(mentions.length>3) reasons.push(`mention spam (${mentions.length} mentions)`);
  if(/(.)\1{19,}/s.test(content)) reasons.push('repeated characters');
  // caps allowed — expression hai, spam ni (da rule)
  return reasons;
}
export function isFlooding(ts,now,{max=5,windowMs=5_000}={}){return ts.filter(t=>now-t<=windowMs).length>max;}
export const contentKey=(c)=>(c||'').trim().toLowerCase().replace(/\s+/g,' ').slice(0,200);
