export function istDateString(now=new Date()){
  return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
const dayNumber=(s)=>{const[y,m,d]=s.split('-').map(Number);return Math.floor(Date.UTC(y,m-1,d)/86_400_000);};
export function nextStreak(last,today,current){
  if(!last) return{streak:1,alreadyClaimed:false};
  const diff=dayNumber(today)-dayNumber(last);
  if(diff<=0) return{streak:current||1,alreadyClaimed:true};
  if(diff===1) return{streak:(current||0)+1,alreadyClaimed:false};
  return{streak:1,alreadyClaimed:false};
}
