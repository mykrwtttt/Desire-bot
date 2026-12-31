// Anti-cheat helpers (pure, unit-tested). English only.
// Meaningful activity: real text, not emoji/link-only spam.
export const normText = (c='') => c.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,'')
  .toLowerCase().replace(/<@[!&]?\d+>|<#\d+>/g,' ').replace(/https?:\/\/\S+/g,' ')
  .replace(/[^\p{L}\p{N} ]/gu,' ').replace(/\s+/g,' ').trim();
export const contentHash = (c='') => { const t=normText(c); let h=5381;
  for (let i=0;i<t.length;i++) h=((h<<5)+h+t.charCodeAt(i))>>>0; return t?h.toString(36):''; };
// minWords real words; attachment counts only in progress (pics are the point)
export function isMeaningful(content='', {minWords=2, hasAttachment=false, allowAttachment=false}={}) {
  const words = normText(content).split(' ').filter(w=>w.length>=2);
  // Repeated filler is not a contribution.
  if (new Set(words).size >= minWords &&
      new Set(words).size / Math.max(1, words.length) >= 0.6) return true;
  return allowAttachment && hasAttachment;
}
// Daily counter with cap, stored on user record: {date,count}
export function dailyCap(rec, key, today, cap) {
  const d = rec[key] || { date:'', count:0 };
  if (d.date !== today) { rec[key] = { date: today, count: 0 }; }
  if (rec[key].count >= cap) return false;
  rec[key].count++; return true;
}
// Per-thread cap map with size bound (perf + farming)
export function threadCap(map, key, cap, maxEntries=2000) {
  const n = (map.get(key)||0)+1;
  if (n > cap) return false;
  if (map.size >= maxEntries) map.delete(map.keys().next().value);
  map.set(key,n); return true;
}
// Command registration validation: dup names, choices cap, name/desc rules
export function validateCommands(commands) {
  const errors=[]; const seen=new Set();
  const walk=(opts,path)=>{ const names=new Set();
    for (const o of opts||[]) {
      if (names.has(o.name)) errors.push(`duplicate option ${path}/${o.name}`); names.add(o.name);
      if (o.choices && o.choices.length>25) errors.push(`choices>25 ${path}/${o.name}`);
      if (!/^[\w-]{1,32}$/.test(o.name)) errors.push(`bad option name ${o.name}`);
      walk(o.options, `${path}/${o.name}`);
    } };
  for (const c of commands) {
    if (seen.has(c.name)) errors.push(`duplicate command ${c.name}`); seen.add(c.name);
    const contextMenu = c.type === 2 || c.type === 3;
    if (contextMenu) {
      if (!c.name || c.name.length>32) errors.push(`bad context name ${c.name}`);
      if (c.description || c.options) errors.push(`context menu must not have description/options ${c.name}`);
    } else {
      if (!/^[\w-]{1,32}$/.test(c.name)) errors.push(`bad command name ${c.name}`);
      if (!c.description || c.description.length>100) errors.push(`bad description ${c.name}`);
    }
    if ((c.options||[]).length>25) errors.push(`options>25 ${c.name}`);
    walk(c.options,c.name);
  }
  return errors;
}

// Age gate for farmable rewards (audit 25/103/115): alt identity
// cannot be proven, but a throwaway account joined minutes ago
// should not instantly farm help ticks, promotion links or
// supporter bumps. Core quest flow is never gated by this. Missing
// timestamps pass: unknown age is not proof of an alt.
export function ageGate({createdTimestamp=0,joinedTimestamp=0}={},
    {minAccountMs=0,minMemberMs=0,now=Date.now()}={}) {
  if (minAccountMs && createdTimestamp && now-createdTimestamp<minAccountMs)
    return {ok:false,reason:'account-too-new',
      retryAfterMs:minAccountMs-(now-createdTimestamp)};
  if (minMemberMs && joinedTimestamp && now-joinedTimestamp<minMemberMs)
    return {ok:false,reason:'member-too-new',
      retryAfterMs:minMemberMs-(now-joinedTimestamp)};
  return {ok:true};
}
