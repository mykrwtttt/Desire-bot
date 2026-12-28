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
// Buddy: mutual accept. state = { pairs:{userId:buddyId}, pending:{fromId:toId} }
export function buddySet(state,from,to,now=Date.now()){
  if(from===to) return{ok:false,reason:'self'};
  state.cool ??= {};
  if (state.cool[from] && now-state.cool[from] < 3_600_000 && state.pending[from]!==to && state.pending[to]!==from)
    return{ok:false,reason:'cooldown'};
  state.cool[from]=now;
  if(state.pairs[from]) return{ok:false,reason:'already-paired',buddy:state.pairs[from]};
  if(state.pending[to]===from){ // they already asked me -> pair up
    delete state.pending[to]; delete state.pending[from];
    state.pairs[from]=to; state.pairs[to]=from;
    return{ok:true,paired:true,buddy:to};
  }
  state.pending[from]=to;
  return{ok:true,paired:false,pending:to};
}
export function buddyRemove(state,user){
  const buddy=state.pairs[user];
  if(buddy){delete state.pairs[user];delete state.pairs[buddy];}
  delete state.pending[user];
  return{removed:buddy||null};
}
