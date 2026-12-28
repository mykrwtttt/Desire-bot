import {readFileSync,writeFileSync,mkdirSync,renameSync,existsSync} from 'node:fs';
import {dirname} from 'node:path';
// Tiny JSON store. Fine for one small server; back up data/db.json.
// If HostMyBot disk is not persistent, move this to an external DB later.
const FILE=process.env.DATA_FILE||'data/db.json';
const empty=()=>({users:{},buddy:{pairs:{},pending:{}},sticky:{},rules:{},tickets:{},warnings:{},forums:{},bumpMsgs:[]});
let db=empty(),timer=null;
try{ if(existsSync(FILE)) db={...empty(),...JSON.parse(readFileSync(FILE,'utf8'))}; }
catch(e){ console.error('db load failed, starting empty:',e.message); }
export function getDb(){return db;}
export function user(id){ return db.users[id]??={xp:0,lastXpAt:0,streak:0,lastDaily:null,helpMessages:0,learnPosts:0,supporterGranted:false}; }
export function save(){
  clearTimeout(timer);
  timer=setTimeout(()=>{
    try{ mkdirSync(dirname(FILE),{recursive:true});
      writeFileSync(FILE+'.tmp',JSON.stringify(db,null,2));
      renameSync(FILE+'.tmp',FILE);
    }catch(e){ console.error('db save failed:',e.message); }
  },500);
}
