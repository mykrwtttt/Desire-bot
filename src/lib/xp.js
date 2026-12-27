export const xpToNextLevel = (l) => 5*l*l + 50*l + 100;
export function xpForLevel(level){let t=0;for(let n=0;n<level;n++)t+=xpToNextLevel(n);return t;}
export function levelFromXp(xp){let l=0,r=Math.max(0,Math.floor(xp));while(r>=xpToNextLevel(l)){r-=xpToNextLevel(l);l++;}return l;}
export function levelProgress(xp){const total=Math.max(0,Math.floor(xp)),level=levelFromXp(total);return{level,xp:total,intoLevel:total-xpForLevel(level),neededForNext:xpForLevel(level+1)-total};}
export const xpGain=(rand=Math.random)=>15+Math.floor(rand()*11);
export const canGainXp=(last,now,cd=60_000)=>!last||now-last>=cd;
