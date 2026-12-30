const IST_FMT=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
export function istDateString(now=new Date()){ return IST_FMT.format(now); }
export const prevDayStr=(dateStr)=>{const d=new Date(`${dateStr}T00:00:00Z`);d.setUTCDate(d.getUTCDate()-1);return d.toISOString().slice(0,10);};
const IST_TIME_FMT=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false});
// Midnight grace (audit 96): proof posted in the first 2 hours
// after IST midnight still counts for the previous day when that
// day is unfinished, so finishing at 12:30 AM is not punished by
// the boundary. IST stays the one server timezone for everyone
// (audit 33/102): per-user timezones would split quest/streak
// days per member and break shared morning cards and penalties,
// so the grace window is the safe middle ground.
export const GRACE_HOURS=2;
export function graceDateFor(now=new Date()){
  const parts=Object.fromEntries(IST_TIME_FMT.formatToParts(now).map(p=>[p.type,p.value]));
  const hour=Number(parts.hour)%24;
  return hour<GRACE_HOURS ? prevDayStr(istDateString(now)) : null;
}
const dayNumber=(s)=>{const[y,m,d]=s.split('-').map(Number);return Math.floor(Date.UTC(y,m-1,d)/86_400_000);};
export function nextStreak(last,today,current){
  if(!last) return{streak:1,alreadyClaimed:false};
  const diff=dayNumber(today)-dayNumber(last);
  if(diff<=0) return{streak:current||1,alreadyClaimed:true};
  if(diff===1) return{streak:(current||0)+1,alreadyClaimed:false};
  return{streak:1,alreadyClaimed:false};
}
