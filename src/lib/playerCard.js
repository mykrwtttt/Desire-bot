// Solo Leveling system cards, clear words. Welcome card (name changes
// per player) + hunter card for /profile (photo only, no text beside).
import { Canvas, encodePng, sanitizeCardName, textWidth, CARD_W, CARD_H, SS } from './streakCard.js';
const NAVY=[7,12,28], PANEL=[10,18,42], GLOW=[96,200,255], WHITE=[240,248,255], DIM=[150,190,230];
function base(){ const cv=new Canvas(CARD_W*SS,CARD_H*SS); const S=n=>n*SS;
  cv.fill(NAVY); cv.roundRect(S(24),S(24),S(CARD_W-48),S(CARD_H-48),S(18),PANEL,GLOW);
  cv.roundRect(S(40),S(40),S(CARD_W-80),S(CARD_H-80),S(12),PANEL,[40,90,150]); return [cv,S]; }
function center(cv,S,text,y,scale,color){ const w=textWidth(text,S(scale),S(Math.round(scale*1.2)));
  cv.text((CARD_W*SS-w)/2,S(y),text,S(scale),color,S(Math.round(scale*1.2))); }
export function welcomeCardPng(name){
  const [cv,S]=base(); const n=sanitizeCardName(name);
  center(cv,S,'NOTIFICATION',90,5,DIM);
  center(cv,S,`WELCOME, ${n}`,190,9,WHITE);
  center(cv,S,'YOU ARE NOW A PLAYER.',310,6,GLOW);
  return encodePng(cv);
}
export function hunterCardPng({username,level=0,rank='E',streak=0,xp=0,coins=0,guild=''}={}){
  const [cv,S]=base(); const n=sanitizeCardName(username);
  center(cv,S,'HUNTER CARD',60,5,DIM);
  // avatar circle with initial (pfp placeholder, no decoder needed)
  cv.circle(S(150),S(240),S(85),[16,40,80]); cv.circle(S(150),S(240),S(85),[16,40,80]);
  const ini=n[0]||'P'; cv.text(S(150)-textWidth(ini,S(14))/2,S(240)-S(49),ini,S(14),GLOW);
  cv.text(S(280),S(140),n,S(9),WHITE);
  cv.text(S(280),S(230),`LEVEL ${level}   RANK ${rank}`,S(6),GLOW);
  cv.text(S(280),S(300),`STREAK DAY ${streak}   XP ${xp}`,S(5),WHITE);
  cv.text(S(280),S(360),`COINS ${coins}${guild?`   GUILD ${sanitizeCardName(guild)}`:''}`,S(5),DIM);
  center(cv,S,'DESIRE',460,4,DIM);
  return encodePng(cv);
}
