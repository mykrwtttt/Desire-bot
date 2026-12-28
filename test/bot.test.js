import {test} from 'node:test';
import assert from 'node:assert/strict';
import {xpForLevel,levelFromXp,levelProgress,xpGain,canGainXp} from '../src/lib/xp.js';
import {checkContent,isFlooding} from '../src/lib/automod.js';
import {nextStreak,buddySet,buddyRemove,istDateString} from '../src/lib/social.js';
import {bumpSupporter,supporterProgress} from '../src/lib/supporter.js';
import {GuildQueue,formatDuration} from '../src/lib/queue.js';
import {parseQuery,ytdlpTarget,tracksFromInfo} from '../src/lib/musicQuery.js';
import {applySetting,parseValue,serializeSettings,applySettingsFile} from '../src/lib/settings.js';

test('xp curve',()=>{
  assert.equal(xpForLevel(0),0); assert.equal(xpForLevel(1),100);
  assert.equal(levelFromXp(0),0); assert.equal(levelFromXp(100),1);
  assert.equal(levelProgress(100).neededForNext,155);
  assert.ok(xpGain(()=>0)===15 && xpGain(()=>0.999)===25);
  assert.ok(canGainXp(0,60_000) && !canGainXp(1_000,30_000));
});
test('automod',()=>{
  assert.deepEqual(checkContent('hello bhai, aaj padhai hui'),[]);
  assert.ok(checkContent('join discord.gg/abc123').length);
  assert.ok(checkContent('@everyone @here <@1> <@2>').length);
  assert.ok(isFlooding([0,1,2,3,4,5],5));
  assert.ok(!isFlooding([0,10_000],10_000));
});
test('streak IST',()=>{
  assert.match(istDateString(new Date('2026-12-27T20:00:00Z')),/^2026-12-28$/);
  assert.deepEqual(nextStreak(null,'2026-12-27',0),{streak:1,alreadyClaimed:false});
  assert.deepEqual(nextStreak('2026-12-27','2026-12-27',3),{streak:3,alreadyClaimed:true});
  assert.deepEqual(nextStreak('2026-12-26','2026-12-27',3),{streak:4,alreadyClaimed:false});
  assert.deepEqual(nextStreak('2026-12-20','2026-12-27',3),{streak:1,alreadyClaimed:false});
});
test('buddy mutual accept',()=>{
  const s={pairs:{},pending:{}};
  assert.equal(buddySet(s,'a','a').ok,false);
  assert.equal(buddySet(s,'a','b').paired,false);
  assert.equal(buddySet(s,'b','a').paired,true);
  assert.equal(s.pairs.a,'b');
  assert.equal(buddySet(s,'a','c').ok,false);
  assert.equal(buddyRemove(s,'a').removed,'b');
  assert.equal(s.pairs.b,undefined);
});
test('supporter help50+learn3',()=>{
  const rec={};
  for(let i=0;i<49;i++) bumpSupporter(rec,'help');
  for(let i=0;i<3;i++) bumpSupporter(rec,'learn');
  assert.equal(supporterProgress(rec).done,false);
  const r=bumpSupporter(rec,'help');
  assert.equal(r.done,true); assert.equal(r.justCompleted,true);
  assert.equal(bumpSupporter(rec,'help').justCompleted,false);
});
test('commands defined',()=>{
  assert.deepEqual(COMMANDS.map(c=>c.name),
    ['ping','help','stats','purge','ban','kick','timeout','untimeout','warn',
     'slowmode','lock','unlock','play','skip','stop','queue','pause','resume','247','volume',
     'rank','leaderboard','xp','setlevel','daily','buddy','report','streak','supporter',
     'nowplaying','loop','shuffle','welcome-test','leave-test']);
});
test('music queue',()=>{
  const q=new GuildQueue(3), t=n=>({title:n,url:'https://youtu.be/'+n});
  assert.equal(q.add([t('a'),t('b'),t('c'),t('d')]),3); // cap
  assert.equal(q.next().title,'a');
  assert.equal(q.skip().title,'b');
  q.loop='track'; assert.equal(q.next().title,'b'); // repeat
  assert.equal(q.skip().title,'c');                 // skip ignores track loop
  q.loop='off'; assert.equal(q.next(),null);
  q.add([t('x'),t('y')]); q.next(); q.loop='queue';
  assert.equal(q.next().title,'y'); assert.equal(q.next().title,'x'); // wraps
  assert.equal(q.remove(1).title,'y'); assert.equal(q.remove(9),null);
  q.clear(); assert.equal(q.size,0); assert.equal(q.loop,'off');
  assert.equal(formatDuration(0),'live'); assert.equal(formatDuration(65),'1:05');
  assert.equal(formatDuration(3661),'1:01:01');
});
test('music query parse (YouTube only)',()=>{
  assert.deepEqual(parseQuery('lofi beats'),{kind:'search',source:'youtube',target:'lofi beats'});
  assert.deepEqual(parseQuery('yt: lofi'),{kind:'search',source:'youtube',target:'lofi'});
  assert.equal(parseQuery('https://www.youtube.com/watch?v=abc').kind,'url');
  assert.equal(parseQuery('https://soundcloud.com/a/b').kind,'unsupported');
  assert.equal(ytdlpTarget(parseQuery('lofi')),'ytsearch5:lofi');
  const tracks=tracksFromInfo({entries:[
    {title:'A',id:'abc',ie_key:'Youtube',duration:10},
    {title:'B',webpage_url:'https://soundcloud.com/a/b',duration:20},
    {title:'bad'}]},'u1');
  assert.equal(tracks.length,1); // non-YouTube entries dropped
  assert.equal(tracks[0].url,'https://www.youtube.com/watch?v=abc');
  assert.equal(tracks[0].source,'youtube');
});

import {YT_CLIENTS,ytArgs,isBotCheck,isClientDead,musicFailText,verboseTailChunks,potObtainedFrom,redactVerbose} from '../src/lib/ytdlp.js';
test('yt-dlp ladder + PO token args',()=>{
  assert.deepEqual(YT_CLIENTS,['visionos','tv_samsung','mweb','web_safari','android_vr','tv_downgraded','web_embedded','ios_producer']);
  assert.ok(!YT_CLIENTS.includes('web')); // SABR-only, no direct URLs
  assert.ok(!YT_CLIENTS.includes('tv_embedded')); // not a current yt-dlp client
  assert.match(YT_FORMATS[0],/protocol\^=http/); // direct https audio first
  // web_safari is WebPO: gets fetch_pot too; trailing slash stripped
  const s=ytArgs('web_safari',{potUrl:'http://127.0.0.1:4416/'});
  assert.ok(s.join(' ').includes('player_client=web_safari;player_skip=webpage;fetch_pot=always'));
  assert.ok(!s.join(' ').includes('configs')); // config needed for format URLs
  assert.ok(!s.join(' ').includes('missing_pot')); // broken formats stay skipped
  assert.ok(s.join(' ').includes('base_url=http://127.0.0.1:4416'));
  assert.ok(!s.join(' ').includes('4416/'));
  // verbose tail: redacted, chunked, last chunks kept
  const chunks=verboseTailChunks(('[debug] line\n'.repeat(600))+' po_token='+('A'.repeat(60))+' Generating a player PO Token',3,3200);
  assert.equal(chunks.length,3);
  assert.ok(!chunks.join('').includes('A'.repeat(60)));
  assert.ok(chunks.join('').includes('<redacted>'));
  assert.ok(!redactVerbose('visitor_data='+'B'.repeat(50)).includes('B'.repeat(50)));
  assert.equal(potObtainedFrom('[youtube] [pot:bgutil:http] Generating a gvs PO Token for mweb client'),true);
  assert.equal(potObtainedFrom('PO Token Providers: bgutil:http (external)'),false);
  const a=ytArgs('web',{potUrl:'http://127.0.0.1:4416',pluginDir:'bin/yt-dlp-plugins',impersonate:true});
  assert.ok(a.join(' ').includes('--js-runtimes node'));
  assert.ok(a.join(' ').includes('youtube:player_client=web'));
  assert.ok(a.join(' ').includes('youtubepot-bgutilhttp:base_url=http://127.0.0.1:4416'));
  // player_skip=webpage only + fetch_pot=always (GVS), http only
  assert.ok(a.join(' ').includes('player_client=web;player_skip=webpage;fetch_pot=always'));
  assert.ok(!a.join(' ').includes('pot_trace'));
  assert.ok(!a.join(' ').includes('bgutilcli'));
  const c=ytArgs('mweb',{potUrl:'http://127.0.0.1:4416'});
  assert.ok(c.join(' ').includes('player_client=mweb;player_skip=webpage;fetch_pot=always'));
  const t=ytArgs('mweb',{potUrl:'http://127.0.0.1:4416',potTrace:true});
  assert.ok(t.join(' ').includes('pot_trace=true'));
  assert.ok(a.join(' ').includes('--plugin-dirs bin/yt-dlp-plugins'));
  assert.ok(a.join(' ').includes('--impersonate chrome'));
  assert.deepEqual(ytArgs('mweb'),['--js-runtimes','node','--extractor-args','youtube:player_client=mweb']);
  // SABR/no-format = dead client: skip its formats, rotate client
  assert.ok(isClientDead('Requested format is not available'));
  assert.ok(isClientDead('Some mweb client https formats have been skipped as they are missing a URL. SABR'));
  const plan=attemptPlan(['visionos','mweb'],['f1','f2']);
  assert.equal(nextAttemptIndex(plan,0,'Requested format is not available'),2);
  assert.equal(nextAttemptIndex(plan,0,'some format error'),1);
  assert.ok(isBotCheck("Sign in to confirm you're not a bot"));
  assert.ok(isBotCheck('HTTP Error 403: Forbidden'));
  assert.ok(!isBotCheck('Video unavailable'));
  assert.match(musicFailText(true),/bot-check/);
  assert.doesNotMatch(musicFailText(true)+musicFailText(false),/soundcloud/i);
});

test('internal settings (hardcoded Desire defaults)',()=>{
  const cfg={channels:{cmds:{id:'',name:'cmds'},logs:{id:'',name:'logs'}},
    roles:{member:{id:'',name:'member'}},disabledFeatures:[],xpExcludeIds:['9'],
    automodDelete:false,invite:'',ownerId:'',musicMaxQueue:100,musicIdleLeaveSec:120,
    supporterHelpTarget:50,supporterLearnTarget:3,dailyXp:25,xpCooldownSec:60,
    stickyIntroText:'',stickyProgressText:'',stickyBumpText:'x'};
  // fill rest of channel/role keys like real config
  for(const k of ['lvl','help','resources','intro','progress','daily','bump','partner','chat','news','rules','welcome','lounge','focus','ticket-category','mod-logs','join-logs','message-logs','voice-logs','bot-logs','report']) cfg.channels[k]={id:'',name:k};
  for(const k of ['updates','supporter','lvl5','lvl10','mod','admin','bump']) cfg.roles[k]={id:'',name:k};
  assert.equal(applySetting(cfg,'channel','cmds','111').ok,true);
  assert.equal(cfg.channels.cmds.id,'111');
  assert.equal(applySetting(cfg,'channel','nope','1').ok,false);
  assert.equal(applySetting(cfg,'role','member','222').ok,true);
  assert.equal(applySetting(cfg,'value','automod-delete','on').value,true);
  assert.equal(cfg.automodDelete,true);
  assert.equal(applySetting(cfg,'value','supporter-help','10').ok,true);
  assert.equal(cfg.supporterHelpTarget,10);
  assert.equal(parseValue('music-max-queue','9999').ok,false);
  assert.equal(parseValue('automod-delete','maybe').ok,false);
  assert.equal(applySetting(cfg,'feature','music',false).ok,true);
  assert.deepEqual(cfg.disabledFeatures,['music']);
  const saved=serializeSettings(cfg);
  assert.equal(saved.channels.cmds,'111'); assert.equal(saved.features.music,false);
  const cfg2=JSON.parse(JSON.stringify(cfg));
  cfg2.channels.cmds.id=''; cfg2.disabledFeatures=[]; cfg2.supporterHelpTarget=50;
  applySettingsFile(cfg2,saved);
  assert.equal(cfg2.channels.cmds.id,'111');
  assert.deepEqual(cfg2.disabledFeatures,['music']);
  assert.equal(cfg2.supporterHelpTarget,10);
});

import {dailyForDate,shouldPostDaily,istParts} from '../src/lib/daily.js';
import {STRUCTURE,ROLES,styledCategory,normalizeName} from '../src/lib/structure.js';
test('daily post IST 7am',()=>{
  assert.equal(istParts(new Date('2026-12-28T01:30:00Z')).hour,7);
  assert.equal(shouldPostDaily(null,new Date('2026-12-28T01:30:00Z')),true);
  assert.equal(shouldPostDaily('2026-12-28',new Date('2026-12-28T01:30:00Z')),false);
  assert.equal(shouldPostDaily(null,new Date('2026-12-27T20:00:00Z')),false); // 1:30 AM IST
  const d=dailyForDate('2026-12-28'); assert.ok(d.quote && d.task);
  assert.notDeepEqual(dailyForDate('2026-12-29'),d);
});
test('structure hardcoded Desire',()=>{
  assert.deepEqual(STRUCTURE.map(g=>g.category),['start','social','self improvement','voice','staff']);
  const names=STRUCTURE.flatMap(g=>g.channels.map(c=>c.name));
  for(const n of ['rules','news','intro','lvl','bump','chat','cmds','daily','progress','help','resources','partner','lounge','focus','logs','mod-logs','join-logs','message-logs','voice-logs','bot-logs','report','storage'])
    assert.ok(names.includes(n),n);
  const bump=STRUCTURE[0].channels.find(c=>c.name==='bump');
  assert.equal(bump.slowmode,5); assert.equal(bump.perms.appCommands,true); assert.equal(bump.perms.send,true); assert.equal(bump.perms.reactions,true);
  const focus=STRUCTURE[3].channels.find(c=>c.name==='focus');
  assert.equal(focus.perms.speak,false);
  assert.ok(ROLES.includes('bump'));
  assert.equal(styledCategory('start'),'《 start 》');
  assert.equal(normalizeName('《 self improvement 》'),'self improvement');
});
test('caps allowed automod',()=>{
  assert.deepEqual(checkContent('BHAI AAJ TO PADHAI KARLI FULL JOSH ME HAI SAB'),[]);
});

import {stickyShouldRepost,parseDuration,formatUptime,purgeBatches,helpText,DISBOARD_BOT_ID} from '../src/lib/moderation.js';
test('sticky loop guard',()=>{
  const now=1_000_000;
  assert.equal(stickyShouldRepost({authorId:'me',authorBot:true},'me',0,now),false); // own
  assert.equal(stickyShouldRepost({authorId:'otherbot',authorBot:true},'me',0,now),false); // other bot (solitary)
  assert.equal(stickyShouldRepost({authorId:'x',authorBot:false,webhookId:'w'},'me',0,now),false); // webhook
  assert.equal(stickyShouldRepost({authorId:DISBOARD_BOT_ID,authorBot:true},'me',0,now),true); // DISBOARD bump reply
  assert.equal(stickyShouldRepost({authorId:'human',authorBot:false},'me',0,now),true);
  assert.equal(stickyShouldRepost({authorId:'human',authorBot:false},'me',now-1000,now),false); // cooldown
  assert.equal(stickyShouldRepost({authorId:DISBOARD_BOT_ID,authorBot:true},'me',now-1000,now),false); // cooldown applies to DISBOARD too
});
test('moderation helpers',()=>{
  assert.equal(parseDuration('10m'),600_000);
  assert.equal(parseDuration('1h'),3600_000);
  assert.equal(parseDuration('7d'),604800_000);
  assert.equal(parseDuration('30'),1800_000);
  assert.equal(parseDuration('abc'),null);
  assert.equal(formatUptime(90061),'1d 1h 1m 1s');
  assert.deepEqual(purgeBatches(250),[100,100,50]);
  assert.deepEqual(purgeBatches(5000),Array(10).fill(100)); // cap 1000
  const h=helpText('---');
  for(const k of ['/purge','/ban','/play','/volume','/stats','!purge']) assert.ok(h.includes(k),k);
});

import {progressBar,pct} from '../src/lib/ui.js';
import {helpFields} from '../src/lib/moderation.js';
test('ui + help fields',()=>{
  assert.equal(progressBar(0,10),'▱'.repeat(12));
  assert.equal(progressBar(10,10),'▰'.repeat(12));
  assert.equal(pct(1,4),25);
  const fields=helpFields();
  assert.ok(fields.length>=4 && fields.every(x=>x.name&&x.value));
  assert.ok(fields.some(x=>x.value.includes('/leaderboard')));
});
test('track thumbnail kept',()=>{
  const t=tracksFromInfo({entries:[{title:'A',id:'abc',ie_key:'Youtube',thumbnail:'https://i.ytimg.com/x.jpg'}]},'u1');
  assert.equal(t[0].thumbnail,'https://i.ytimg.com/x.jpg');
});

import {nextProgressStreak} from '../src/lib/streak.js';
test('progress streak unlimited',()=>{
  let rec={};
  let r=nextProgressStreak(rec,'2026-12-28'); assert.equal(r.count,1);
  rec={progressStreak:r};
  r=nextProgressStreak(rec,'2026-12-28'); assert.equal(r.alreadyToday,true); assert.equal(r.count,1);
  rec={progressStreak:r};
  for(const d of ['2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02']){
    r=nextProgressStreak(rec,d); rec={progressStreak:r};
  }
  assert.equal(r.count,6); assert.equal(r.best,6); // Day 6, no cap at 3
  r=nextProgressStreak(rec,'2027-01-05'); assert.equal(r.count,1); assert.equal(r.reset,true); assert.equal(r.best,6);
});

import {COMMANDS} from '../src/lib/commands.js';
import {effectiveStreak} from '../src/lib/streak.js';
test('slash choices within Discord 25 cap',()=>{
  const walk=(opts)=>{for(const o of opts||[]){assert.ok(!o.choices||o.choices.length<=25,o.name);walk(o.options);}};
  for(const c of COMMANDS) walk(c.options);
});
test('effective streak stale',()=>{
  assert.equal(effectiveStreak({count:5,lastDate:'2026-12-27'},'2026-12-28'),5);
  assert.equal(effectiveStreak({count:5,lastDate:'2026-12-25'},'2026-12-28'),0);
});
import {PRESENCE,APP_DESCRIPTION} from '../src/lib/presence.js';
test('presence streaming custom status',()=>{
  assert.equal(PRESENCE.status,'online');
  assert.equal(PRESENCE.activities.length,1);
  assert.equal(PRESENCE.activities[0].name,'made with love by mykrwt');
  assert.equal(PRESENCE.activities[0].type,1); // ActivityType.Streaming
  assert.equal(PRESENCE.activities[0].url,'https://twitch.tv/mykrwt');
});

test('app description bio',()=>{assert.match(APP_DESCRIPTION,/^Serving at Desire/);assert.match(APP_DESCRIPTION,/discord\.gg\/ZUUQAH487w$/);});

import {attemptPlan,nextAttemptIndex,jsRuntimeArg,YT_FORMATS,SELF_TEST_URL} from '../src/lib/ytdlp.js';
import {findOwnEmbed,ticketOwnerFromChannel,isTicketChannel,mergeSupporterCounts} from '../src/lib/stateless.js';
test('music attempt plan clients x formats',()=>{
  const plan=attemptPlan();
  assert.equal(plan.length,24);
  assert.deepEqual(plan[0],{client:'visionos',format:YT_FORMATS[0]});
  assert.deepEqual(plan.at(-1),{client:'ios_producer',format:'worstaudio/worst'});
  assert.ok(YT_FORMATS.some(f=>f.includes('best')));
  assert.match(SELF_TEST_URL,/youtube\.com\/watch\?v=/);
  // bot-check skips remaining formats on that client; format errors rotate
  assert.equal(nextAttemptIndex(plan,0,"Sign in to confirm you're not a bot"),3);
  assert.equal(nextAttemptIndex(plan,0,'Requested format is not available'),3); // dead client: skip formats
  assert.equal(nextAttemptIndex(plan,plan.length-1,'HTTP Error 403: Forbidden'),plan.length);
  // bundled Deno is the JS runtime (Node 20 < yt-dlp's Node 22 floor)
  assert.equal(jsRuntimeArg({denoPath:'/x/bin/deno',nodePath:'/usr/bin/node'}),'deno:/x/bin/deno');
  assert.equal(jsRuntimeArg({nodePath:'/usr/bin/node'}),'node:/usr/bin/node');
  assert.ok(ytArgs('mweb',{jsRuntime:'deno:/x/bin/deno'}).join(' ').includes('--js-runtimes deno:/x/bin/deno'));
  const fetchScript=readFileSync(new URL('../scripts/fetch-ytdlp.mjs',import.meta.url),'utf8');
  assert.match(fetchScript,/deno-\$\{arch\}-unknown-linux-gnu\.zip/);
  assert.match(fetchScript,/sha256sum/);
});
test('stateless rediscovery helpers',()=>{
  const msgs=[{author:{id:'b1'},embeds:[{title:'Rules'}]},{author:{id:'x'},embeds:[{title:'Rules'}]}];
  assert.equal(findOwnEmbed(msgs,'b1',['Rules']).author.id,'b1');
  assert.equal(findOwnEmbed(msgs,'zz',['Rules']),null);
  assert.equal(isTicketChannel({name:'ticket-da'}),true);
  assert.equal(ticketOwnerFromChannel({topic:'ticket-owner:123456789'},'bot'), '123456789');
  assert.equal(ticketOwnerFromChannel({topic:'',permissionOverwrites:[{id:'bot',type:1},{id:'999999999',type:1},{id:'111111111',type:0}]},'bot'),'999999999');
  const rec={helpMessages:60,learnPosts:1};
  mergeSupporterCounts(rec,{help:5,learn:3});
  assert.deepEqual(rec,{helpMessages:60,learnPosts:3}); // never lowers
});
test('admin xp commands + settings',()=>{
  const xp=COMMANDS.find(c=>c.name==='xp'), sl=COMMANDS.find(c=>c.name==='setlevel');
  assert.deepEqual(xp.options.map(o=>o.name),['add','remove','set']);
  assert.equal(xp.default_member_permissions,'8');
  assert.equal(sl.default_member_permissions,'8');
  assert.equal(COMMANDS.find(c=>c.name==='setup'),undefined); // removed, hardcoded defaults
  for (const n of ['welcome-test','leave-test']) {
    const c=COMMANDS.find(x=>x.name===n);
    assert.ok(c, n); assert.equal(c.default_member_permissions,'8'); // admin only
    assert.deepEqual(c.options.map(o=>o.name),['user']);
    assert.equal(c.options[0].required,false);
  }
});
test('247 command + music-247 setting',()=>{
  const c=COMMANDS.find(x=>x.name==='247');
  assert.ok(c); assert.equal(c.default_member_permissions,'16');
  assert.equal(COMMANDS.find(x=>x.name==='setup'),undefined);
});

import {validateCommands,isMeaningful,contentHash,dailyCap} from '../src/lib/anticheat.js';
test('anticheat: meaningful, hash, caps, automod bypass, command validation',()=>{
  assert.equal(isMeaningful('🔥🔥🔥',{minWords:2}),false);
  assert.equal(isMeaningful('https://example.com',{minWords:2}),false);
  assert.equal(isMeaningful('finished physics chapter',{minWords:2}),true);
  assert.equal(isMeaningful('',{allowAttachment:true,hasAttachment:true}),true);
  assert.equal(contentHash('Hello   World'),contentHash('hello world'));
  const rec={}; assert.equal(dailyCap(rec,'d','2026-12-28',1),true);
  assert.equal(dailyCap(rec,'d','2026-12-28',1),false);
  assert.equal(dailyCap(rec,'d','2026-12-29',1),true);
  assert.ok(checkContent('join discord dot gg/abc123').length);
  assert.ok(checkContent('d i s c o r d . g g/abc123').length);
  assert.deepEqual(validateCommands(COMMANDS),[]);
  assert.ok(validateCommands([{name:'x',description:'a'},{name:'x',description:'b'}]).length);
});

import {probePot,potProbeBody,potTokenFrom,stderrTail,potEnv,PROBE_CONTENT_BINDING} from '../src/lib/potProvider.js';
test('PO probe: ready only when /get_pot returns a token', async () => {
  assert.deepEqual(potProbeBody(), {content_binding: PROBE_CONTENT_BINDING});
  assert.equal(potTokenFrom({po_token:'x'.repeat(30)}).length, 30);
  assert.equal(potTokenFrom({po_token:'short'}), null);
  assert.equal(potTokenFrom({}), null);
  assert.equal(potTokenFrom(null), null);
  const calls=[];
  const okFetch = async (url, opts) => { calls.push([url, JSON.parse(opts.body)]);
    return { ok:true, status:200, json: async () => ({po_token:'t'.repeat(40)}) }; };
  const ok = await probePot('http://127.0.0.1:4416', okFetch, 3);
  assert.equal(ok.ok, true); assert.equal(ok.attempts, 1);
  assert.deepEqual(calls, [['http://127.0.0.1:4416/get_pot', {content_binding: PROBE_CONTENT_BINDING}]]);
  // ping-style success without a token is NOT ready; retries then fails
  let n=0;
  const noToken = async () => { n++; return { ok:true, status:200, json: async () => ({}) }; };
  const bad = await probePot('http://127.0.0.1:4416', noToken, 2);
  assert.equal(bad.ok, false); assert.equal(n, 2); assert.match(bad.error, /no po_token/);
  const errFetch = async () => ({ ok:false, status:503, json: async () => ({error:'mint failed'}) });
  const err = await probePot('http://127.0.0.1:4416', errFetch, 1);
  assert.equal(err.ok, false); assert.match(err.error, /503.*mint failed/);
});
test('potEnv always prepends bin to PATH once', () => {
  const e=potEnv({PATH:'/usr/bin:/bin'});
  assert.ok(e.PATH.endsWith('/bin:/usr/bin:/bin') || e.PATH.includes('desire-bot-node/bin:'));
  assert.equal(potEnv(e).PATH, e.PATH);
  assert.ok(potEnv({}).PATH.length > 0);
});
test('stderr tail keeps last lines', () => {
  assert.equal(stderrTail('a\nb\nc\nd', 2), 'c\nd');
  assert.equal(stderrTail('', 5), '');
  assert.equal(stderrTail('only\n\n', 5), 'only');
});

import {countContribution,countBump,isBumpSuccess,nextStage,dueAction,pickHelpers,rankMatches,isChoiceRole,LIFECYCLE_FORUMS,WAIT_MS,FIRST_PROMPT_MS} from '../src/lib/forum.js';
test('forum roles + lifecycle', () => {
  const rec={}; let r; for(let i=0;i<10;i++) r=countContribution(rec,'help');
  assert.equal(r.earned,true); assert.equal(rec.forumHelp.help,10);
  const b={}; for(let i=0;i<5;i++) r=countBump(b); assert.equal(r.earned,true);
  assert.equal(isBumpSuccess('Bump done! Check it on DISBOARD'),true);
  assert.equal(isBumpSuccess('Please wait 2 hours, cooldown'),false);
  assert.equal(nextStage('resolved','yes'),'close');
  assert.equal(nextStage('resolved','no'),'need');
  assert.equal(nextStage('need','yes'),'helpers');
  assert.equal(nextStage('need','no'),'wait');
  assert.equal(dueAction({stage:'resolved',askedAt:0},WAIT_MS),'close');
  assert.equal(dueAction({stage:'wait',askedAt:0},WAIT_MS),'ask-resolved');
  assert.equal(dueAction({stage:'resolved',askedAt:0},1000),null);
  const picked=pickHelpers([{id:'1',online:true},{id:'2',online:false},{id:'3',online:true,bot:true},{id:'4',online:true}],'1');
  assert.deepEqual(picked.map(p=>p.id),['4']);
  // resources: no lifecycle
  assert.deepEqual(LIFECYCLE_FORUMS,['help','partner']);
  // partner flow
  assert.equal(nextStage('partner','yes'),'partners');
  assert.equal(nextStage('partner','no'),'wait');
  assert.equal(dueAction({stage:'partner',forum:'partner',askedAt:0},WAIT_MS),'close');
  assert.equal(dueAction({stage:'wait',forum:'partner',askedAt:0},WAIT_MS),'ask-partner');
  assert.equal(dueAction({stage:'partners',forum:'partner',askedAt:0},WAIT_MS),'ask-partner');
  // first prompt after 2 days, never immediate
  assert.equal(FIRST_PROMPT_MS,2*24*60*60*1000);
  assert.equal(dueAction({stage:'new',forum:'help',askedAt:0},1000),null);
  assert.equal(dueAction({stage:'new',forum:'help',askedAt:0},FIRST_PROMPT_MS-1),null);
  assert.equal(dueAction({stage:'new',forum:'help',askedAt:0},FIRST_PROMPT_MS),'ask-resolved');
  assert.equal(dueAction({stage:'new',forum:'partner',askedAt:0},FIRST_PROMPT_MS),'ask-partner');
  // choice roles only: country/interests count, level/member/helper do not
  assert.equal(isChoiceRole('india'),true); assert.equal(isChoiceRole('lvl 10'),false);
  assert.equal(isChoiceRole('member'),false); assert.equal(isChoiceRole('help helper'),false);
  const ownerRoles=['india','study','member','lvl 10','looking for partner'];
  const pool=[
    {id:'a',online:true,roles:['india','study','supporter']},
    {id:'b',online:true,roles:['india','member','lvl 10']},
    {id:'c',online:false,roles:['india','study']},
    {id:'d',online:true,bot:true,roles:['india','study']}];
  assert.deepEqual(rankMatches(pool,'owner',ownerRoles).map(p=>p.id),['a','b']); // online first, best match first
  assert.deepEqual(rankMatches(pool.map(p=>({...p,online:false})),'owner',ownerRoles).map(p=>p.id),['a','c','b']); // all offline fallback
});

import {WELCOME_DELETE_MS,cleanWelcomeText} from '../src/lib/welcomeText.js';
import {readFileSync} from 'node:fs';
test('welcome 30min, leave DM only, no tagline, blue rejoin link',()=>{
  assert.equal(WELCOME_DELETE_MS,30*60_000);
  assert.equal(cleanWelcomeText('Hi\n\nA small, real community. People here actually know each other.'),'Hi');
  assert.doesNotMatch(APP_DESCRIPTION,/small.*community|know each other/i);
  const src=readFileSync(new URL('../src/modules/welcome.js',import.meta.url),'utf8');
  assert.doesNotMatch(src,/A small, real community\. People here actually know each other/);
  assert.match(src,/\[Click here to join again\]\(/);
  const leave=src.slice(src.indexOf('async function sendLeave'),src.indexOf('sendWelcomeFn'));
  assert.doesNotMatch(leave,/channelOf|ch\.send/); // DM only, never #chat
  assert.doesNotMatch(src,/Save this link/); // DM guide, no save-the-link line
  for(const f of ['Daily goals','Silent focus','Progress','Help','Resources','Partner','Levels'])
    assert.match(src,new RegExp(f));
  assert.match(src,/Welcome to the server/);
  assert.match(src,/Give us your intro/);
});

import {RULES_BUTTONS,serverMapText,guideText} from '../src/lib/rulesGuide.js';
test('rules map/guide buttons open accurate ephemeral content',()=>{
  const mention=(k)=>`<#${k}>`;
  const map=serverMapText(mention,'---');
  for(const ch of ['rules','news','intro','lvl','bump','chat','cmds','daily','progress','help','resources','partner','lounge','focus'])
    assert.match(map,new RegExp(`<#${ch}>`));
  assert.doesNotMatch(map,/bot-logs|mod-logs|storage|#learn|#pic/); // no staff, no old names
  const guide=guideText(mention,'---');
  for(const f of ['features & commands','what posting earns you','roles & perks','Buddy','Daily','Streak','Levels','Music','Report'])
    assert.match(guide,new RegExp(f.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
  for(const c of ['/buddy set','/daily','/streak show','/rank','/leaderboard','/play','/report','/supporter','/help'])
    assert.ok(guide.includes(c),c);
  for(const r of ['@help helper','@resources helper','@partner helper','@supporter','@lvl 5','@lvl 10','@member','@looking for partner','5 successful bumps','10 helpful replies'])
    assert.ok(guide.includes(r),r);
  for(const ch of ['progress','help','resources','partner','bump','chat','intro','daily','cmds','lounge','lvl'])
    assert.match(guide,new RegExp(`<#${ch}>`));
  assert.ok(guide.length<4096,'guide fits one embed');
  assert.doesNotMatch(guide,/Start here|Silent focus/); // map explains channels, guide explains features
  const src=readFileSync(new URL('../src/modules/rules.js',import.meta.url),'utf8');
  assert.match(src,/setCustomId\(RULES_BUTTONS\.map\)/);
  assert.match(src,/setCustomId\(RULES_BUTTONS\.guide\)/);
  assert.doesNotMatch(src,/ButtonStyle\.Link/); // old broken link buttons gone
  assert.match(src,/ephemeral: true/);
  assert.equal(RULES_BUTTONS.map,'rules:map'); assert.equal(RULES_BUTTONS.guide,'rules:guide');
});

import {LEVEL_REWARDS,earnedRewardKeys,rewardSync} from '../src/lib/xp.js';
test('xp level reward roles sync add/remove, no mod escalation',()=>{
  assert.deepEqual(LEVEL_REWARDS,[[5,'lvl5'],[10,'lvl10']]);
  assert.deepEqual(earnedRewardKeys(4),[]);
  assert.deepEqual(earnedRewardKeys(5),['lvl5']);
  assert.deepEqual(earnedRewardKeys(25),['lvl5','lvl10']); // never mod
  assert.deepEqual(rewardSync(10,[]),{add:['lvl5','lvl10'],remove:[]});
  assert.deepEqual(rewardSync(10,['lvl5']),{add:['lvl10'],remove:[]});
  assert.deepEqual(rewardSync(6,['lvl5','lvl10']),{add:[],remove:['lvl10']});
  assert.deepEqual(rewardSync(0,['lvl5','lvl10']),{add:[],remove:['lvl5','lvl10']});
  assert.deepEqual(rewardSync(5,['lvl5']),{add:[],remove:[]});
  const lv=readFileSync(new URL('../src/modules/levels.js',import.meta.url),'utf8');
  assert.match(lv,/syncRewardRoles\(member, levelFromXp\(rec\.xp\), ctx\)/); // boot sync
  assert.match(lv,/syncRewardRoles\(msg\.member, after, ctx\)/); // level-up
  assert.match(lv,/syncRewardRoles\(member, levelFromXp\(rec\.xp\), ctx\)/); // /xp + /setlevel
  assert.match(lv,/level role sync failed/); // failures logged, not swallowed
  const bs=readFileSync(new URL('../src/modules/bootsetup.js',import.meta.url),'utf8');
  assert.match(bs,/'lvl 5': \[P\.UseExternalEmojis/);
  assert.match(bs,/'lvl 10': \[P\.UseExternalEmojis/);
  assert.match(bs,/mod: \[P\.ManageMessages, P\.ModerateMembers/);
  assert.match(bs,/setPermissions\(/); // existing roles gain missing perms
});

import {grantAutoRoles,syncMemberRole,AUTO_JOIN_ROLES} from '../src/lib/autorole.js';
test('auto member role join + boot sync, bots excluded',async()=>{
  assert.deepEqual(AUTO_JOIN_ROLES,['member','updates']);
  const roles={member:{id:'1',name:'member'},updates:{id:'2',name:'updates'}};
  const roleOf=(g,k)=>roles[k]||null;
  const mk=(bot,have=[])=>{const cache=new Map(have.map(id=>[id,{}]));
    return {id:bot?'b':'h',user:{bot,tag:bot?'bot#1':'human#1'},guild:{},
      roles:{cache:{has:(id)=>cache.has(id)},add:async(r)=>{cache.set(r.id,{});}}};};
  const human=mk(false);
  assert.deepEqual((await grantAutoRoles(human,roleOf)).added,['member','updates']);
  assert.deepEqual((await grantAutoRoles(human,roleOf)).added,[]); // idempotent
  assert.deepEqual((await grantAutoRoles(mk(true),roleOf)).added,[]); // bots never
  const missing=mk(false), has=mk(false,['1']), bot=mk(true);
  const res=await syncMemberRole([missing,has,bot],roleOf);
  assert.deepEqual(res,{checked:2,granted:1,errors:[]});
  const w=readFileSync(new URL('../src/modules/welcome.js',import.meta.url),'utf8');
  assert.match(w,/grantAutoRoles\(member, roleOf\)/); // join
  assert.match(w,/GuildMemberUpdate/); // screening pass
  assert.match(w,/auto member role failed/); // failures logged
  const bs=readFileSync(new URL('../src/modules/bootsetup.js',import.meta.url),'utf8');
  assert.match(bs,/syncMemberRole\(members\.values\(\), ctx\.roleOf\)/); // boot sync
  assert.match(bs,/@member granted to/);
});

import {streakFromDates,mergeStreak,mergeHelperCounts,unseenBumps,missedJoins,dailyAlreadyPosted,forumPromptState} from '../src/lib/catchup.js';
test('offline catch-up merges are idempotent, no duplicates',()=>{
  // Streak rebuilt from history dates
  assert.deepEqual(streakFromDates(['2026-12-26','2026-12-27','2026-12-28'],'2026-12-28'),
    {count:3,lastDate:'2026-12-28',best:3});
  assert.equal(streakFromDates(['2026-12-20','2026-12-21'],'2026-12-28').count,0); // stale run
  const rec={progressStreak:{count:1,lastDate:'2026-12-27',best:5}};
  assert.equal(mergeStreak(rec,['2026-12-26','2026-12-27','2026-12-28'],'2026-12-28').changed,true);
  assert.deepEqual(rec.progressStreak,{count:3,lastDate:'2026-12-28',best:5}); // best kept
  assert.equal(mergeStreak(rec,['2026-12-26','2026-12-27','2026-12-28'],'2026-12-28').changed,false); // re-run no-op
  // Helper counts max-merge, never double-counted
  const h={forumHelp:{help:12}};
  assert.deepEqual(mergeHelperCounts(h,{help:10,partner:11}).earned,['help','partner']);
  assert.equal(h.forumHelp.help,12); // live count not downgraded/doubled
  assert.equal(mergeHelperCounts(h,{help:10,partner:11}).changed,false);
  // Bumps unseen by message id only
  const msgs=[{id:'1'},{id:'2'},{id:'3'}];
  assert.deepEqual(unseenBumps(msgs,['1','3']).map(m=>m.id),['2']);
  assert.deepEqual(unseenBumps(msgs,['1','2','3']),[]);
  // Missed joins: after heartbeat, human, not welcomed; first boot = none
  const mk=(id,joined,bot=false,pending=false)=>({id,joinedTimestamp:joined,pending,user:{bot}});
  assert.deepEqual(missedJoins([mk('a',2000)],null,[]),[]);
  assert.deepEqual(missedJoins([mk('a',2000),mk('b',500),mk('c',3000,true),mk('d',3000,false,true),mk('e',3000)],1000,['e']).map(m=>m.id),['a']);
  // Daily history guard
  const noonIST=Date.parse('2026-12-28T06:30:00Z');
  assert.equal(dailyAlreadyPosted([{author:{id:'bot'},embeds:[{title:'daily'}],createdTimestamp:noonIST}],'bot','2026-12-28'),true);
  assert.equal(dailyAlreadyPosted([{author:{id:'bot'},embeds:[{title:'daily'}],createdTimestamp:noonIST}],'bot','2026-12-29'),false);
  assert.equal(dailyAlreadyPosted([{author:{id:'x'},embeds:[{title:'daily'}],createdTimestamp:noonIST}],'bot','2026-12-28'),false);
  // Forum prompt restore from history
  assert.deepEqual(forumPromptState([
    {author:{id:'bot'},embeds:[{title:'is your issue resolved?'}],createdTimestamp:100},
    {author:{id:'bot'},embeds:[{title:'do you still need help?'}],createdTimestamp:200},
    {author:{id:'u'},embeds:[{title:'is your issue resolved?'}],createdTimestamp:300}],'bot'),
    {stage:'need',askedAt:200});
  assert.equal(forumPromptState([],'bot'),null);
  // Wiring: catchup module registered, heartbeat + boot reconcile
  const idx=readFileSync(new URL('../src/modules/index.js',import.meta.url),'utf8');
  assert.match(idx,/catchup/);
  const cu=readFileSync(new URL('../src/modules/catchup.js',import.meta.url),'utf8');
  for(const s of ['syncMemberRole','syncRewardRoles','missedJoins','mergeHelperCounts','mergeStreak','unseenBumps','lastSeenAt','offline catch-up'])
    assert.match(cu,new RegExp(s));
  const d=readFileSync(new URL('../src/modules/daily.js',import.meta.url),'utf8');
  assert.match(d,/dailyAlreadyPosted/);
  const f=readFileSync(new URL('../src/modules/forum.js',import.meta.url),'utf8');
  assert.match(f,/forumPromptState/);
});

import {isElf,isZip,isCorruptBinaryError,parseShaSums,pickYtdlpCommand} from '../src/lib/ytdlp.js';
test('corrupt yt-dlp guard: magic, sha sums, command pick',()=>{
  assert.equal(isElf(Buffer.from([0x7f,0x45,0x4c,0x46,2])),true);
  assert.equal(isElf(Buffer.from('<!DOCTYPE html>')),false);
  assert.equal(isZip(Buffer.from([0x50,0x4b,0x03,0x04])),true);
  assert.equal(isZip(Buffer.from([0x7f,0x45,0x4c,0x46])),false);
  assert.ok(isCorruptBinaryError('[PYI-123:ERROR] zlib.error: Error -3 while decompressing data: incorrect header check'));
  const sums=parseShaSums('a'.repeat(64)+'  yt-dlp_linux\n'+'B'.repeat(64)+' *yt-dlp.exe\ngarbage\n');
  assert.equal(sums.get('yt-dlp_linux'),'a'.repeat(64));
  assert.equal(sums.get('yt-dlp.exe'),'b'.repeat(64));
  assert.equal(sums.size,2);
  assert.deepEqual(pickYtdlpCommand({standaloneOk:true,pipOk:true}),
    {cmd:'bin/yt-dlp-standalone',prefix:[],impersonate:true,kind:'standalone'});
  // corrupt standalone quarantined -> pip module fallback
  assert.deepEqual(pickYtdlpCommand({standaloneOk:false,pipOk:true,bundledOk:true}),
    {cmd:'python3',prefix:['-m','yt_dlp'],impersonate:true,kind:'pip'});
  assert.equal(pickYtdlpCommand({bundledOk:true}).kind,'bundled');
  assert.equal(pickYtdlpCommand({}).kind,'path');
  assert.equal(pickYtdlpCommand({configPath:'/usr/bin/yt-dlp'}).cmd,'/usr/bin/yt-dlp');
});

import {needsTranslation,buildTranslatedContent,translateToEnglish,glossPakka} from '../src/lib/translate.js';
test('auto-translate: english ignored, hinglish/other translated',async()=>{
  assert.equal(needsTranslation('hello guys how are you today'),false);
  assert.equal(needsTranslation('good morning everyone, lets study'),false);
  assert.equal(needsTranslation('https://example.com <@123> 😂'),false);
  assert.equal(needsTranslation('bhai aaj padhai nahi ho rahi hai'),true);
  assert.equal(needsTranslation('mera goal hai kal se daily padhna'),true);
  assert.equal(needsTranslation('आज मैं बहुत थका हुआ हूँ'),true);
  assert.equal(needsTranslation('我今天很累 hello'),true);
  assert.equal(needsTranslation('hola amigos cómo estás'),true);
  // regression: clipped Hinglish with no classic marker words was skipped
  assert.equal(needsTranslation('aaj padhai ni hui kal pakka karunga'),true);
  assert.equal(needsTranslation('aajjj padhai ni huiii kal pakkaaa karungaaa'),true);
  assert.equal(needsTranslation('hnnn kal kr lunga'),true);
  assert.equal(needsTranslation('subah uthke padhna hai'),true);
  // pure English stays ignored, incl. words that look like collapsed Hinglish
  assert.equal(needsTranslation('come to me please'),false);
  assert.equal(needsTranslation('lets grind today no excuses'),false);
  assert.equal(needsTranslation('main goal is to study today'),false);
  assert.equal(needsTranslation('mere words are not enough'),false);
  assert.match(buildTranslatedContent('bhai kya haal hai','bro how are you'),/bhai kya haal hai[\s\S]*English[\s\S]*> bro how are you/);
  const fake=async()=>[[['bro how are you','bhai kya haal hai']]];
  assert.equal(await translateToEnglish('bhai kya haal hai',fake),'bro how are you');
  // Hinglish forces sl=hi; an unchanged echo is not accepted as a translation
  const urls=[]; let calls=0;
  const echoThenReal=async(url)=>{urls.push(url); calls++;
    return calls===1 ? [[['aaj padhai ni hui kal pakka karunga','x']]]
                     : [[['I did not study today, I will definitely do it tomorrow','x']]];};
  assert.equal(await translateToEnglish('aaj padhai ni hui kal pakka karunga',echoThenReal),
    'I did not study today, I will definitely do it tomorrow');
  assert.match(urls[0],/sl=hi/);
  // pakka gloss: sent as "definitely", never left untranslated in output
  assert.equal(glossPakka('kal pakkaaa karunga pakki baat'),'kal definitely karunga definitely baat');
  assert.ok(decodeURIComponent(urls[0]).includes('definitely'));
  assert.ok(!/pakka/.test(decodeURIComponent(urls[0])));
  const pakkaEcho=async()=>[[['I will pakka do it tomorrow','x']]];
  assert.equal(await translateToEnglish('kal pakka karunga',pakkaEcho),'I will definitely do it tomorrow');
  const idx=readFileSync(new URL('../src/modules/index.js',import.meta.url),'utf8');
  assert.match(idx,/translate/);
  // regression: exact missed chat examples (mention/reply/code-switch)
  for (const t of ['lol krazyy haina??','mera personal','merko toh feature kafi pasand ayaa',
    'samaj ayaa quality','meri baat sun'])
    assert.equal(needsTranslation(t,{context:true}),true,t);
  assert.equal(needsTranslation('lol crazy right',{context:true}),false);
  assert.equal(needsTranslation('thanks bro nice feature',{context:true}),false);
  // echo output is glossed, never silently skipped
  const echo=async()=>[[['mera personal','x']]];
  assert.equal(await translateToEnglish('mera personal',echo),'my personal');
  // half-translated output retries next provider for clean English
  let n=0; const halfThenClean=async()=>{n++;
    return n===1?[[['merko feature pasand ayaa','x']]]:[[['I really liked the feature','x']]];};
  assert.equal(await translateToEnglish('merko toh feature kafi pasand ayaa',halfThenClean),
    'I really liked the feature');
});

import {buildTranslatedPayload,buildReplyHeader} from '../src/lib/translate.js';
import translateModule,{_setTranslatorForTest} from '../src/modules/translate.js';
test('auto-translate: pretty payload, reply header, mentions, burst order',async()=>{
  const p=buildTranslatedPayload('bhai kya haal hai','bro how are you');
  assert.equal(p.content,undefined);
  assert.equal(p.embeds.length,2); // original box + english box, matching
  assert.equal(p.embeds[0].description,'bhai kya haal hai');
  assert.match(p.embeds[0].footer.text,/Original/);
  assert.equal(p.embeds[1].description,'bro how are you');
  assert.match(p.embeds[1].footer.text,/English translation/);
  assert.equal(p.embeds[0].color,p.embeds[1].color);
  const pm=buildTranslatedPayload('<@9> lol krazyy haina','lol crazy right',{mentionTokens:['<@9>']});
  assert.equal(pm.content,'<@9>'); // mention token in content so it pings
  const h=buildReplyHeader({authorId:'42',snippet:'kal [pakka]\nkarunga',url:'https://discord.com/channels/1/2/3'});
  assert.match(h,/Replying to <@42>/);
  assert.match(h,/\[kal pakka karunga\]\(https:\/\/discord\.com\/channels\/1\/2\/3\)/);
  // fake channel/webhook: two fast hinglish msgs, first is a reply+mention
  const sent=[]; const deleted=[];
  const hook={id:'h1',send:async payload=>{sent.push(payload);return{id:'s'+sent.length,url:'https://discord.com/channels/g/c/s'+sent.length};},deleteMessage:async()=>{}};
  const channel={id:'chat1',fetchWebhooks:async()=>[Object.assign(hook,{owner:{id:'bot1'},name:'Desire Translate',token:'t'})]};
  const ctx={client:{user:{id:'bot1'}},channelId:()=>'chat1'};
  const mk=(id,content,extra={})=>({id,content,guild:{},channel,webhookId:null,stickers:new Map(),
    author:{id:'u'+id,bot:false,username:'user'+id,displayAvatarURL:()=>'https://x/a.png'},
    member:{displayName:'User '+id},attachments:new Map(),
    mentions:{users:new Map(extra.mention?[[extra.mention,{}]]:[]),roles:new Map()},
    reference:extra.ref?{messageId:extra.ref}:null,
    fetchReference:async()=>({author:{id:'u9',username:'friend'},content:'aaj padhai hui kya',url:'https://discord.com/channels/g/c/r1'}),
    delete:async()=>{deleted.push(id);}});
  _setTranslatorForTest(async t=>'EN: '+t);
  translateModule.onMessage(mk('1','bhai aaj padhai nahi hui hai',{mention:'u9',ref:'r1'}),ctx);
  translateModule.onMessage(mk('2','kal pakka karunga bhai'),ctx);
  translateModule.onMessage(mk('2','kal pakka karunga bhai'),ctx); // dedupe
  await new Promise(r=>setTimeout(r,300)); _setTranslatorForTest(null);
  assert.equal(sent.length,2);
  assert.match(sent[0].content,/Replying to <@u9>/);
  assert.ok(sent[0].allowedMentions.users.includes('u9'));
  assert.match(sent[0].embeds[0].description,/bhai aaj/);
  assert.match(sent[0].embeds[1].description,/EN:/);
  assert.deepEqual(deleted,['1','2']);
});
