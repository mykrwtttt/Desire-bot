import {test} from 'node:test';
import assert from 'node:assert/strict';
import {xpForLevel,levelFromXp,levelProgress,xpGain,canGainXp} from '../src/lib/xp.js';
import {checkContent,isFlooding} from '../src/lib/automod.js';
import {nextStreak,istDateString} from '../src/lib/social.js';
import {bumpSupporter,supporterProgress} from '../src/lib/supporter.js';
import {GuildQueue,formatDuration} from '../src/lib/queue.js';
import {parseQuery,autocompleteChoices} from '../src/lib/musicQuery.js';
import {trackFromVideo} from '../src/lib/youtube.js';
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
     'profile','leaderboard','xp','setlevel','level','partner','report','streak','supporter',
     'nowplaying','loop','shuffle','translate','Translate to English','warnings','embed','quest','quest-list','quest-test','coins','guild','announce']);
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
  assert.equal(parseQuery('sc: lofi').kind,'unsupported');
  assert.deepEqual(parseQuery('https://www.youtube.com/watch?v=dQw4w9WgXcQ'),{kind:'url',source:'youtube',target:'dQw4w9WgXcQ'});
  assert.deepEqual(parseQuery('https://www.youtube.com/playlist?list=PLabc123'),{kind:'playlist',source:'youtube',target:'PLabc123'});
  assert.equal(parseQuery('https://soundcloud.com/a/b').kind,'unsupported');
  assert.equal(parseQuery('https://example.com/x').kind,'unsupported');
  const tracks=[trackFromVideo({id:'dQw4w9WgXcQ',title:'B',duration:{seconds:125}},'u1')];
  assert.equal(tracks[0].source,'youtube');
  const choices=autocompleteChoices(tracks);
  assert.match(choices[0].name,/B · 2:05 · YouTube/);
  assert.equal(choices[0].value,'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.ok(choices.every(c=>c.name.length<=100&&c.value.length<=100));
});

import {musicFailText} from '../src/lib/youtube.js';
test('music fail text is YouTube only',()=>{assert.match(musicFailText(),/YouTube/);});

import {MUSIC_PAUSED,MUSIC_PAUSED_TEXT} from '../src/lib/musicQuery.js';
import musicModule from '../src/modules/music.js';
test('music paused: commands say Working on it, no play attempt',async()=>{
  assert.equal(MUSIC_PAUSED,true);
  assert.match(MUSIC_PAUSED_TEXT,/^Working on it\./);
  const ctx={embed:(title,desc)=>({title,desc}),config:{guildId:'g1'}};
  for(const commandName of musicModule.commands){
    let payload=null;
    const interaction={commandName,guild:{id:'g1'},
      // Any play/search attempt would read options first; make it blow up.
      options:{getString(){throw new Error('must not read options while paused');},
               getInteger(){throw new Error('must not read options while paused');}},
      reply:async(p)=>{payload=p;}};
    await musicModule.onCommand(interaction,ctx);
    assert.equal(payload.flags,64,commandName);
    assert.equal(payload.embeds[0].title,'music',commandName);
    assert.equal(payload.embeds[0].desc,MUSIC_PAUSED_TEXT,commandName);
  }
  // Autocomplete suggests nothing and does not search.
  let choices=null;
  await musicModule.onAutocomplete({options:{getFocused(){throw new Error('must not search while paused');}},
    respond:async(c)=>{choices=c;}},ctx);
  assert.deepEqual(choices,[]);
  // !prefix music commands route to the same paused reply.
  let sent=null;
  const handled=await musicModule.onMessage(
    {content:'!play lofi beats',guild:{id:'g1'},member:{},author:{id:'u1'},
     channel:{send:async(p)=>{sent=p; return {edit:async()=>{}};}}},ctx);
  assert.equal(handled,false);
  assert.equal(sent.embeds[0].desc,MUSIC_PAUSED_TEXT);
});

test('internal settings (hardcoded Desire defaults)',()=>{
  const cfg={channels:{cmds:{id:'',name:'cmds'}},
    roles:{member:{id:'',name:'member'}},disabledFeatures:[],xpExcludeIds:['9'],
    automodDelete:false,invite:'',ownerId:'',musicMaxQueue:100,musicIdleLeaveSec:120,
    supporterHelpTarget:50,supporterLearnTarget:3,xpCooldownSec:60,
    stickyBumpTitle:'x'};
  // fill rest of channel/role keys like real config
  for(const k of ['lvl','help','resources','intro','progress','advice','promotion','bump','partner','chat','news','rules','welcome','lounge','focus','ticket-category','mod-logs','join-logs','message-logs','voice-logs','bot-logs','transcripts','storage']) cfg.channels[k]={id:'',name:k};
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

import {STRUCTURE,ROLES,styledCategory,normalizeName,isRemovedDailyChannel} from '../src/lib/structure.js';
test('structure hardcoded Desire',()=>{
  assert.deepEqual(STRUCTURE.map(g=>g.category),['start','social','self improvement','voice','staff','tickets']);
  const ticketsCat=STRUCTURE.at(-1);
  assert.equal(ticketsCat.private,true); assert.deepEqual(ticketsCat.channels,[]); // only tickets go here
  const names=STRUCTURE.flatMap(g=>g.channels.map(c=>c.name));
  for(const n of ['entrance','news','intro','ranks','lvl','bump','chat','cmds','advice','quest','progress','help','resources','partner','promotion','lounge','focus','mod-logs','join-logs','message-logs','voice-logs','bot-logs','transcripts','storage'])
    assert.ok(names.includes(n),n);
  assert.equal(normalizeName('﹒entrance'),'entrance');
  assert.equal(normalizeName('﹒mod-logs'),'mod-logs');
  assert.equal(normalizeName('~   𝘁𝗶𝗰𝗸𝗲𝘁𝘀'),'tickets');
  const social=STRUCTURE.find(g=>g.category==='social');
  assert.deepEqual(social.channels.map(c=>c.name),['chat','cmds','guild']);
  const guildCh=social.channels.at(-1);
  assert.equal(guildCh.perms.send,false); assert.equal(guildCh.perms.view,true);
  assert.equal(guildCh.perms.appCommands,false);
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

import {stickyShouldRepost,parseDuration,formatUptime,purgeBatches,DISBOARD_BOT_ID} from '../src/lib/moderation.js';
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
});

import {progressBar,pct} from '../src/lib/ui.js';
test('ui + help fields',()=>{
  assert.equal(progressBar(0,10),'▱'.repeat(12));
  assert.equal(progressBar(10,10),'▰'.repeat(12));
  assert.equal(pct(1,4),25);
});
test('track thumbnail kept',()=>{
  const t=trackFromVideo({id:'dQw4w9WgXcQ',title:'A',thumbnails:[{url:'https://i.ytimg.com/x.jpg'}]},'u1');
  assert.equal(t.thumbnail,'https://i.ytimg.com/x.jpg');
});

import {nextProgressStreak,streakNoticeKind,markStreakNotice,streakNoticeText} from '../src/lib/streak.js';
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
test('streak notice only in progress, started then already-counted once',()=>{
  const rec={};
  // No streak message in help/partner/resources (inProgress=false).
  assert.equal(streakNoticeKind(rec,'2026-12-28',false),null);
  // First progress post of the day confirms the streak.
  assert.equal(streakNoticeKind(rec,'2026-12-28',true),'started');
  markStreakNotice(rec,'2026-12-28','started');
  // One repeat the same day gets already-counted, then silence (no spam).
  assert.equal(streakNoticeKind(rec,'2026-12-28',true),'already');
  markStreakNotice(rec,'2026-12-28','already');
  assert.equal(streakNoticeKind(rec,'2026-12-28',true),null);
  // Next day starts fresh.
  assert.equal(streakNoticeKind(rec,'2026-12-29',true),'started');
  assert.match(streakNoticeText('started',{count:1,best:1,reset:false},'@da'),/streak has started.*Day 1/);
  assert.match(streakNoticeText('already',{count:1,best:1},'@da'),/Already counted for today[\s\S]*Day 2/);
});

import {COMMANDS} from '../src/lib/commands.js';
import {effectiveStreak} from '../src/lib/streak.js';
test('slash choices within Discord 25 cap',()=>{
  const walk=(opts)=>{for(const o of opts||[]){assert.ok(!o.choices||o.choices.length<=25,o.name);walk(o.options);}};
  for(const c of COMMANDS) walk(c.options);
});
test('effective streak stale',()=>{
  assert.equal(effectiveStreak({count:5,lastDate:'2026-12-27'},'2026-12-28'),0); // pre-epoch never counts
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

import {findOwnEmbed,ticketOwnerFromChannel,isTicketChannel,mergeSupporterCounts} from '../src/lib/stateless.js';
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
  const lvl=COMMANDS.find(c=>c.name==='level');
  assert.deepEqual(lvl.options.map(o=>o.name),
    ['set','add','remove','reset','reset-all','test']);
  assert.equal(lvl.default_member_permissions,'8');
  assert.equal(COMMANDS.find(c=>c.name==='setup'),undefined); // removed, hardcoded defaults
  for (const n of ['welcome-test','leave-test','partner-test','support-test','test'])
    assert.equal(COMMANDS.find(x=>x.name===n),undefined,n+' removed');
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


import {countContribution,countBump,isBumpSuccess,nextStage,dueAction,pickHelpers,rankMatches,isChoiceRole,LIFECYCLE_FORUMS,WAIT_MS,FIRST_PROMPT_MS,promptSpec,forceTargetError} from '../src/lib/forum.js';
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
  assert.equal(nextStage('partner','no'),'partner-done'); // found/no longer: role off + post closed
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
  // partner loop wiring: post gives role, No/found removes it,
  // auto-close keeps it (closeThread alone never touches the role)
  const fsrc=readFileSync(new URL('../src/modules/forum.js',import.meta.url),'utf8');
  assert.match(fsrc,/addLooking\(owner, ctx, 'Posted in #partner'\)/);
  assert.match(fsrc,/partnerDone\(thread\.guild, ctx, st\.owner/);
  assert.match(fsrc,/Auto-close keeps the looking-for-partner role/);
  assert.doesNotMatch(fsrc.slice(fsrc.indexOf('async function closeThread'),fsrc.indexOf('async function sweep')),/removeLooking|partnerDone/);
  const ssrc=readFileSync(new URL('../src/modules/social.js',import.meta.url),'utf8');
  assert.doesNotMatch(ssrc,/buddy/i);
});

import {WELCOME_DELETE_MS,cleanWelcomeText} from '../src/lib/welcomeText.js';
import {readFileSync} from 'node:fs';
test('plain welcome, DM guide, leave DM only, join button',()=>{
  assert.equal(WELCOME_DELETE_MS,30*60_000);
  assert.equal(cleanWelcomeText('Hi\n\nA small, real community. People here actually know each other.'),'Hi');
  assert.doesNotMatch(APP_DESCRIPTION,/small.*community|know each other/i);
  const src=readFileSync(new URL('../src/modules/welcome.js',import.meta.url),'utf8');
  assert.doesNotMatch(src,/A small, real community\. People here actually know each other/);
  assert.match(src,/label: 'Join again'/);
  const leave=src.slice(src.indexOf('async function sendLeave'),src.indexOf('sendWelcomeFn'));
  assert.doesNotMatch(leave,/channelOf|ch\.send/); // DM only, never #chat
  assert.doesNotMatch(src,/Save this link/);
  const welcome=src.slice(src.indexOf('async function sendWelcome'),src.indexOf('async function sendLeave'));
  // da flow: mention on top, WELCOME TO DESIRE panel below,
  // same in DM.
  assert.equal((welcome.match(/ch\.send\(/g)||[]).length,1);
  assert.equal((welcome.match(/member\.send\(/g)||[]).length,1);
  assert.match(welcome,/content: `\$\{member\}`/);
  assert.match(welcome,/welcomeCardPng/);
  assert.match(welcome,/attachment:\/\/welcome\.png/); // photo embed only
  assert.doesNotMatch(welcome,/footer:/); // no text repeating the card
  assert.doesNotMatch(welcome,/setTimeout|\.delete\(/);
  assert.match(welcome,/memberCount: g\.memberCount/); // count on card
  assert.doesNotMatch(welcome,/you are member/);
  assert.equal(cleanWelcomeText('Welcome, you are member **#18**.\n\n👋 Give us your intro in <#123>.'),'');
  assert.equal(cleanWelcomeText('Stay consistent.\n\nGive us your intro in <#123>.'),'Stay consistent.');
});

import {RULES_BUTTONS,serverMapText,guideText,splitEmbedText} from '../src/lib/rulesGuide.js';
test('rules map/guide buttons open accurate ephemeral content',()=>{
  const mention=(k)=>`<#${k}>`;
  const map=serverMapText(mention,'---');
  for(const ch of ['entrance','news','intro','ranks','lvl','bump','chat','cmds','advice','quest','progress','help','resources','partner','promotion','lounge','focus'])
    assert.match(map,new RegExp(`<#${ch}>`));
  assert.doesNotMatch(map,/bot-logs|mod-logs|storage|#learn|#pic/); // no staff, no old names
  const guide=guideText(mention,'---');
  for(const f of ['features & commands','what posting earns you','roles & ranks','Partner','Ranks','Rank E','SS** at 85'])
    assert.match(guide,new RegExp(f.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
  for(const c of ['help, partner, bump and mentions','After 2 days, the bot asks if it is resolved','mentions 2–3 helpers, online first, best match first','No reply for 7 days — the post closes','selected looking for a partner in onboarding','your role is removed and the post closes','the post closes, but your role stays','Bump 5 times and the bot gives you supporter','Vote on Top.gg'])
    assert.ok(guide.includes(c),c);
  assert.doesNotMatch(guide,/buddy/i);
  for(const c of ['/quest','/quest-list','/profile show','/profile edit','/coins balance','/coins shop','/coins buy','/guild create','/guild join','/guild leave','/guild info','/guild invite','/leaderboard','/streak show','/streak leaderboard','/partner looking','/partner found','/supporter','/report','/translate','/help','/ping','/stats','/play','/skip','/stop','/pause','/resume','/queue','/volume','/nowplaying','/loop','/shuffle'])
    assert.ok(guide.includes(c),c);
  for(const r of ['@help helper','@resources helper','@partner helper','@supporter','@looking for partner','5 successful bumps','10 helpful replies'])
    assert.ok(guide.includes(r),r);
  // da trim: no level-role / member-role explanation in the guide.
  assert.doesNotMatch(guide,/@lvl|@member/);
  for(const ch of ['progress','help','resources','partner','promotion','advice','bump','chat','intro','cmds','quest','lvl','ranks'])
    assert.match(guide,new RegExp(`<#${ch}>`));
  // Quest system explained in full in the guide (da, 2026-12-30) —
  // the morning guide embed in #quest is gone, this is its home.
  for(const c of ['daily quest — how Desire works','tap as many goals as you like','Start quest',"today's list",'/quest-list','next quest that has not started','Every morning','More goals picked = more tasks','Total load matches your rank','SS** about 6 hours in total','no proof, no XP','+50 XP and +20 coins','-20 XP','15–25 XP','level you up only **once a day**','Chat gives no XP','quest tasks and completion bonus, bump +10, vote +15','/coins shop','Bought once, editing is free','/guild create'])
    assert.ok(guide.includes(c),c);
  // Trimmed guide: every split chunk still fits Discord's 4096
  // embed limit with real channel mentions.
  const realGuide=guideText(()=>'<#1586045686862970973>','━'.repeat(12));
  const chunks=splitEmbedText(realGuide,'━'.repeat(12));
  assert.ok(chunks.length>=1,'guide chunks');
  for(const c of chunks) assert.ok(c.length<=4096,'chunk fits embed');
  assert.doesNotMatch(guide,/Start here|Silent focus/); // map explains channels, guide explains features
  const src=readFileSync(new URL('../src/modules/rules.js',import.meta.url),'utf8');
  assert.match(src,/setCustomId\(RULES_BUTTONS\.map\)/);
  assert.match(src,/setCustomId\(RULES_BUTTONS\.guide\)/);
  assert.doesNotMatch(src,/ButtonStyle\.Link/); // old broken link buttons gone
  assert.match(src,/flags: 64/);
  assert.equal(RULES_BUTTONS.map,'rules:map'); assert.equal(RULES_BUTTONS.guide,'rules:guide');
  assert.equal(RULES_BUTTONS.ticket,'rules:ticket');
  assert.match(src,/setCustomId\(RULES_BUTTONS\.ticket\)/);
  assert.match(src,/showModal/);
  // Entrance card: da's exact text, banner embed below it, buttons
  // Ticket / Server map / Guide, same message edited in place.
  assert.match(src,/# Welcome to the server\./);
  assert.match(src,/### ━━━ SERVER RULES/);
  assert.match(src,/\*\*08\. Listen to staff\.\*\*/);
  assert.match(src,/### ━━━ BEFORE YOU START/);
  assert.match(src,/\*\*Break a rule, face the consequences\. Simple\.\*\*/);
  assert.ok(src.indexOf('ENTRANCE_TEXT') < src.indexOf('entrance-banner.jpg'),
    'banner below the text');
  // One embed, no author/logo line, banner as its image = same width.
  assert.match(src,/ctx\.embed\('', ENTRANCE_TEXT,[\s\S]*?color: ENTRANCE_EMBED_COLOR/);
  const btnOrder=[...src.matchAll(/setLabel\('(Ticket|Server map|Guide)'\)/g)].map(m=>m[1]);
  assert.deepEqual(btnOrder,['Ticket','Server map','Guide']);
  assert.match(src,/msg\.edit\(payload\)/); // editable, no delete + repost
  assert.match(src,/isOwnEntranceCard/);
  const tsrc=readFileSync(new URL('../src/modules/tickets.js',import.meta.url),'utf8');
  assert.match(tsrc,/onModal/); assert.match(tsrc,/ticket:create/);
  assert.match(tsrc,/checkCooldown\?\.\('report'/);
  const bsrc=readFileSync(new URL('../src/modules/bootsetup.js',import.meta.url),'utf8');
  assert.doesNotMatch(bsrc,/setPositions/); // da channel order preserved
  assert.doesNotMatch(bsrc,/ch\.setParent\(cat\.id/);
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
  assert.doesNotMatch(bs,/'lvl 5':/); // old level roles deleted, rank roles now
  assert.match(bs,/guild\.roles\.fetch\(\)/); // no duplicate rank roles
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

import {streakFromDates,mergeStreak,mergeHelperCounts,unseenBumps,missedJoins,forumPromptState} from '../src/lib/catchup.js';
test('offline catch-up merges are idempotent, no duplicates',()=>{
  // Streak rebuilt from history dates
  assert.deepEqual(streakFromDates(['2026-12-26','2026-12-27','2026-12-28'],'2026-12-28'),
    {count:1,lastDate:'2026-12-28',best:1}); // pre-epoch history ignored
  assert.equal(streakFromDates(['2026-12-20','2026-12-21'],'2026-12-28').count,0); // stale run
  const rec={progressStreak:{count:1,lastDate:'2026-12-27',best:5}};
  assert.equal(mergeStreak(rec,['2026-12-26','2026-12-27','2026-12-28'],'2026-12-28').changed,true);
  assert.deepEqual(rec.progressStreak,{count:1,lastDate:'2026-12-28',best:1}); // epoch: Day 1 only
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
  const f=readFileSync(new URL('../src/modules/forum.js',import.meta.url),'utf8');
  assert.match(f,/forumPromptState/);
});


import {translateToEnglish,glossPakka,buildTranslateEmbed,isHinglish,normalizeHinglish,glossLeftovers,isEnglishEnough} from '../src/lib/translate.js';
import translateModule,{_setTranslatorForTest,TRANSLATE_CONTEXT_NAME} from '../src/modules/translate.js';
test('translate: on-demand only, no auto-translate replace',async()=>{
  // module must not hook messages at all: originals/profiles/replies untouched
  assert.equal(translateModule.onMessage,undefined);
  assert.deepEqual(translateModule.commands,['translate',TRANSLATE_CONTEXT_NAME]);
  const slash=COMMANDS.find(c=>c.name==='translate');
  assert.deepEqual(slash.options.map(o=>[o.name,o.required,o.max_length]),[['text',true,1000]]);
  const ctxCmd=COMMANDS.find(c=>c.name===TRANSLATE_CONTEXT_NAME);
  assert.equal(ctxCmd.type,3); // message context menu
  assert.equal(ctxCmd.description,undefined); assert.equal(ctxCmd.options,undefined);
  assert.deepEqual(validateCommands(COMMANDS),[]);
  const idx=readFileSync(new URL('../src/index.js',import.meta.url),'utf8');
  assert.match(idx,/isMessageContextMenuCommand/);
  assert.match(idx,/'translate', 'Translate to English'/); // anywhere, incl #chat
  const mod=readFileSync(new URL('../src/modules/translate.js',import.meta.url),'utf8');
  assert.doesNotMatch(mod,/createWebhook|\.delete\(|onMessage/);
});
test('translate: hinglish quality kept (sl=hi, pakka gloss)',async()=>{
  assert.equal(isHinglish('aaj padhai ni hui kal pakka karunga'),true);
  assert.equal(isHinglish('hello guys how are you today'),false);
  const fake=async()=>[[['bro how are you','bhai kya haal hai']]];
  assert.equal(await translateToEnglish('bhai kya haal hai',fake),'bro how are you');
  const urls=[]; let calls=0;
  const echoThenReal=async(url)=>{urls.push(url); calls++;
    return calls===1 ? [[['aaj padhai ni hui kal pakka karunga','x']]]
                     : [[['I did not study today, I will definitely do it tomorrow','x']]];};
  assert.equal(await translateToEnglish('aaj padhai ni hui kal pakka karunga',echoThenReal),
    'I did not study today, I will definitely do it tomorrow');
  assert.match(urls[0],/sl=hi/);
  assert.equal(glossPakka('kal pakkaaa karunga pakki baat'),'kal definitely karunga definitely baat');
  assert.ok(decodeURIComponent(urls[0]).includes('definitely'));
  assert.equal(normalizeHinglish('samaj ayaa merko feature kafi pasand ayaa'),
    'samajh aaya mujhko feature kaafi pasand aaya');
  assert.equal(glossLeftovers('mera bhai aaj busy hai'),'my bro today busy is');
  assert.equal(isEnglishEnough('I really liked the feature'),true);
  assert.equal(isEnglishEnough('Samaj??'),false);
  const pakkaEcho=async()=>[[['I will pakka do it tomorrow','x']]];
  assert.equal(await translateToEnglish('kal pakka karunga',pakkaEcho),'I will definitely do it tomorrow');
});
test('translate: beautiful embed + slash/context replies ephemeral',async()=>{
  const e=buildTranslateEmbed('bhai kya haal hai','bro how are you',
    {authorName:'friend',url:'https://discord.com/channels/1/2/3'});
  assert.equal(e.title,'translation'); // no emoji in title
  assert.doesNotMatch(e.title,/🌐/);
  assert.deepEqual(e.fields.map(f=>f.name),['Original','English']); // no emoji field names
  assert.equal(e.fields[0].value,'bhai kya haal hai');
  assert.equal(e.fields[1].value,'bro how are you');
  assert.match(e.description,/friend.*jump to message/);
  assert.match(e.footer.text,/Only you can see this/);
  assert.equal(e.timestamp,undefined);
  // already-English / failed translation is honest, original still shown
  assert.match(buildTranslateEmbed('hello there',null).fields[1].value,/already looks like English/);
  assert.match(buildTranslateEmbed('hello there','hello there').fields[1].value,/already looks like English/);
  assert.ok(buildTranslateEmbed('x'.repeat(2000),'y'.repeat(2000)).fields.every(f=>f.value.length<=1024));
  // handler: slash text + context target, both ephemeral, mentions never ping
  const ctx={embed:(title,description,opts={})=>({title,description,...opts})};
  _setTranslatorForTest(async t=>'EN: '+t);
  const mk=(extra={})=>{ const calls={reply:[],defer:[],edit:[]};
    return {calls,options:{getString:()=>'bhai <@42> kya haal hai'},
      reply:async p=>calls.reply.push(p), deferReply:async p=>calls.defer.push(p),
      editReply:async p=>calls.edit.push(p), ...extra}; };
  const a=mk(); await translateModule.onCommand(a,ctx);
  assert.deepEqual(a.calls.defer,[{flags:64}]);
  assert.equal(a.calls.edit[0].embeds[0].fields[1].value,'EN: bhai <@42> kya haal hai');
  assert.deepEqual(a.calls.edit[0].allowedMentions,{parse:[]});
  const b=mk({targetMessage:{content:'merko feature pasand ayaa',
    author:{username:'da'},url:'https://discord.com/channels/1/2/9'}});
  await translateModule.onCommand(b,ctx);
  assert.match(b.calls.edit[0].embeds[0].description,/da.*jump to message/);
  const c=mk({targetMessage:{content:'',author:{username:'da'},url:'x'}});
  await translateModule.onCommand(c,ctx);
  assert.equal(c.calls.reply[0].flags,64);
  assert.match(c.calls.reply[0].embeds[0].description,/no text to translate/);
  _setTranslatorForTest(null);
});

import {config as botConfig} from '../src/config.js';
test('config imports without DISCORD_TOKEN (tests need no token)',()=>{
  assert.equal(typeof botConfig.token,'string');
  assert.ok(botConfig.guildId);
});


import {STREAK_EPOCH,migrateStreakEpoch,effectiveBest} from '../src/lib/streak.js';
test('streak epoch: launch day cannot be Day 2',()=>{
  assert.equal(STREAK_EPOCH,'2026-12-28');
  // Pre-epoch yesterday + epoch today = Day 1 (history rebuild path).
  assert.deepEqual(streakFromDates(['2026-12-27','2026-12-28'],'2026-12-28'),
    {count:1,lastDate:'2026-12-28',best:1});
  // Epoch day + next day = Day 2.
  assert.deepEqual(streakFromDates(['2026-12-28','2026-12-29'],'2026-12-29'),
    {count:2,lastDate:'2026-12-29',best:2});
  assert.deepEqual(streakFromDates(['2026-12-26','2026-12-27'],'2026-12-28'),
    {count:0,lastDate:null,best:0});
  // Live path from a pre-epoch stored record.
  assert.equal(nextProgressStreak({progressStreak:{count:1,lastDate:'2026-12-27',best:5}},'2026-12-28').count,1);
  // Stored inflated 2 on epoch day self-corrects even without migration.
  const r=nextProgressStreak({progressStreak:{count:2,lastDate:'2026-12-28',best:2}},'2026-12-28');
  assert.equal(r.count,1); assert.equal(r.best,1); assert.equal(r.alreadyToday,true);
  assert.equal(effectiveStreak({count:2,lastDate:'2026-12-28'},'2026-12-28'),1);
  assert.equal(effectiveBest({count:2,lastDate:'2026-12-28',best:9},'2026-12-28'),1);
  // Migration repairs stored data, idempotent.
  const rec={progressStreak:{count:2,lastDate:'2026-12-28',best:2},streakNotice:{date:'2026-12-28',started:true}};
  assert.equal(migrateStreakEpoch(rec,'2026-12-28'),true);
  assert.deepEqual(rec.progressStreak,{count:1,lastDate:'2026-12-28',best:1});
  assert.equal(rec.streakNotice,undefined); // corrected day re-announces
  assert.equal(migrateStreakEpoch(rec,'2026-12-28'),false);
  const old={progressStreak:{count:3,lastDate:'2026-12-27',best:3},lastStreakHash:'x'};
  assert.equal(migrateStreakEpoch(old,'2026-12-28'),true);
  assert.deepEqual(old.progressStreak,{count:0,lastDate:null,best:0});
  assert.equal(old.lastStreakHash,undefined);
  const legit={progressStreak:{count:2,lastDate:'2026-12-29',best:2}};
  assert.equal(migrateStreakEpoch(legit,'2026-12-29'),false);
  // Catch-up re-run cannot re-inflate.
  const m={progressStreak:{count:2,lastDate:'2026-12-28',best:2}};
  mergeStreak(m,['2026-12-27','2026-12-28'],'2026-12-28');
  assert.equal(m.progressStreak.count,1);
  mergeStreak(m,['2026-12-27','2026-12-28'],'2026-12-28');
  assert.equal(m.progressStreak.count,1);
});

test('automod: own invite allowed, others blocked; app commands usable in chat',()=>{
  assert.ok(checkContent('join us discord.gg/ZUUQAH487w','ZUUQAH487w').length); // own invite also blocked outside promotion
  assert.ok(checkContent('join discord.gg/abc123','ZUUQAH487w').length);
  const chat=STRUCTURE.flatMap(g=>g.channels).find(c=>c.name==='chat');
  const progress=STRUCTURE.flatMap(g=>g.channels).find(c=>c.name==='progress');
  assert.equal(chat.perms.appCommands,true);
  assert.equal(progress.perms.appCommands,true);
  // Answered forum posts restore to wait/helpers, never auto-close stage.
  const msgs=[{author:{id:'bot'},createdTimestamp:2,embeds:[{title:'no problem'}]},
    {author:{id:'bot'},createdTimestamp:1,embeds:[{title:'is your issue resolved?'}]}];
  assert.equal(forumPromptState(msgs,'bot').stage,'wait');
});

test('staff force/test forum prompts',()=>{
  // Shared spec: sweep, force and preview all read the same prompt.
  assert.equal(promptSpec('partner').stage,'partner');
  assert.equal(promptSpec('partner').title,'are you still looking for a partner?');
  assert.equal(promptSpec('help').stage,'resolved');
  assert.equal(promptSpec('help').title,'is your issue resolved?');
  // Wrong forum / not a thread / archived / locked are rejected cleanly.
  assert.match(forceTargetError('partner',null),/#partner post/);
  assert.match(forceTargetError('partner',{isThread:true,parentForum:'help'}),/not in #partner/);
  assert.match(forceTargetError('help',{isThread:true,parentForum:'partner'}),/not in #help/);
  assert.match(forceTargetError('help',{isThread:true,parentForum:'help',archived:true}),/archived/);
  assert.match(forceTargetError('help',{isThread:true,parentForum:'help',locked:true}),/locked/);
  assert.equal(forceTargetError('partner',{isThread:true,parentForum:'partner'}),null);
  // Forced prompt = prompt fired now: timers run from askedAt.
  const now=10*WAIT_MS;
  assert.equal(dueAction({stage:'partner',forum:'partner',askedAt:now},now+WAIT_MS-1),null);
  assert.equal(dueAction({stage:'partner',forum:'partner',askedAt:now},now+WAIT_MS),'close');
  assert.equal(dueAction({stage:'resolved',forum:'help',askedAt:now},now+WAIT_MS),'close');
  // Module wiring: staff gate, test preview posts nothing, duplicate force
  // disables the old prompt, commands registered staff-visible.
  const f=readFileSync(new URL('../src/modules/forum.js',import.meta.url),'utf8');
  assert.match(f,/commands: \[\]/);
  assert.match(f,/promptId/);
  assert.match(f,/edit\(\{ components: \[\] \}\)/);
  const c=readFileSync(new URL('../src/lib/commands.js',import.meta.url),'utf8');
  assert.match(c,/COMMAND_ACCESS\[c\.name\]\?\.permission/);
  const idx=readFileSync(new URL('../src/index.js',import.meta.url),'utf8');
  assert.doesNotMatch(idx,/partner-test|support-test/);
});

import {profileData} from '../src/lib/profile.js';
import profileModule from '../src/modules/profile.js';
import {addWarning,warningsToShow,clearWarnings,WARNING_CAP} from '../src/lib/warnings.js';
import {announceTargetError,ANNOUNCE_PINGS} from '../src/lib/announce.js';
import moderationModule from '../src/modules/moderation.js';
test('profile, warnings, announce commands',async()=>{
  // Definitions: valid, staff-gated where needed, no @everyone ping choice.
  assert.deepEqual(validateCommands(COMMANDS),[]);
  const warnings=COMMANDS.find(c=>c.name==='warnings');
  assert.deepEqual(warnings.options.map(o=>o.name),['show','clear']);
  assert.equal(warnings.default_member_permissions,'8192');
  const announce=COMMANDS.find(c=>c.name==='announce');
  assert.equal(announce.default_member_permissions,'8192');
  assert.deepEqual(announce.options.find(o=>o.name==='ping').choices.map(c=>c.value),['none','updates']);
  assert.deepEqual(ANNOUNCE_PINGS,['none','updates']);
  assert.ok(COMMANDS.find(c=>c.name==='profile'));
  assert.equal(COMMANDS.find(c=>c.name==='partner-test'),undefined);

  // Profile aggregation: rank/streak/supporter/helpers/looking/bumps.
  const db={users:{
    u1:{xp:300,helpMessages:50,learnPosts:3,bumps:5,supporterGranted:true,
      progressStreak:{count:2,lastDate:'2027-01-10',best:4}},
    u2:{xp:100},u3:{xp:300}}};
  const d=profileData(db,'u1',{today:'2027-01-10',
    held:{supporter:true,lookingPartner:true,helpers:['help-helper','partner-helper']}});
  assert.equal(d.level,2); assert.equal(d.rank,1); assert.equal(d.total,3);
  assert.equal(d.streak,2); assert.equal(d.bestStreak,4);
  assert.equal(d.supporter.isSupporter,true); assert.equal(d.bumps,5);
  assert.deepEqual(d.helpers,['help helper','partner helper']);
  assert.equal(d.lookingForPartner,true);
  const none=profileData(db,'ghost',{today:'2026-12-29'});
  assert.equal(none.hasData,false); assert.equal(none.level,0);
  assert.equal(none.streak,0); assert.equal(none.supporter.isSupporter,false);
  assert.equal(db.users.ghost,undefined); // lookup creates nothing

  // Profile module: self default, bot target handled cleanly.
  const pctx={getDb:()=>db,config:{supporterHelpTarget:50,supporterLearnTarget:3},
    embed:(title,description,opts={})=>({title,description,...opts}),SEP:'---',
    roleOf:(g,k)=>({id:'r-'+k})};
  const member={displayName:'Da',roles:{cache:{has:id=>['r-supporter','r-help-helper'].includes(id)}}};
  let payload=null;
  await profileModule.onCommand({
    user:{id:'u1',username:'da',displayAvatarURL:()=>'ava'},
    guild:{members:{cache:new Map([['u1',member]]),fetch:async()=>member}},
    options:{getSubcommand:()=>'show',getUser:()=>null},reply:async p=>{payload=p;}},pctx);
  assert.deepEqual(payload.embeds,[]); // photo only (da format audit)
  assert.equal(payload.files[0].name,'hunter-card.png');
  await profileModule.onCommand({
    user:{id:'u1',username:'da'},
    guild:{members:{cache:new Map(),fetch:async()=>null}},
    options:{getSubcommand:()=>'show',getUser:()=>({id:'b1',username:'botty',bot:true,displayAvatarURL:()=>'b'})},
    reply:async p=>{payload=p;}},pctx);
  assert.equal(payload.flags,64);
  assert.match(payload.embeds[0].description,/Bots do not have/);

  // Warnings persist bounded, show newest slice, clear removes.
  const wdb={warnings:{}};
  for(let i=0;i<WARNING_CAP+5;i++) addWarning(wdb,'u1',{by:'mod1',reason:'r'+i,at:i});
  assert.equal(wdb.warnings.u1.length,WARNING_CAP);
  assert.equal(wdb.warnings.u1[0].reason,'r5'); // oldest dropped
  const shown=warningsToShow(wdb,'u1',3);
  assert.equal(shown.total,WARNING_CAP); assert.equal(shown.hidden,WARNING_CAP-3);
  assert.equal(shown.shown.at(-1).reason,'r'+(WARNING_CAP+4));
  assert.equal(clearWarnings(wdb,'u1'),WARNING_CAP);
  assert.deepEqual(warningsToShow(wdb,'u1'),{total:0,shown:[],hidden:0});

  // Announce validation.
  const okArgs={guildId:'g1',targetGuildId:'g1',isText:true,canSend:true,canEmbed:true,ping:'none',hasUpdatesRole:false};
  assert.equal(announceTargetError(okArgs),null);
  assert.match(announceTargetError({...okArgs,targetGuildId:'g2'}),/not in this server/);
  assert.match(announceTargetError({...okArgs,isText:false}),/text channel/);
  assert.match(announceTargetError({...okArgs,canSend:false}),/cannot post/);
  assert.match(announceTargetError({...okArgs,ping:'everyone'}),/none or updates/);
  assert.match(announceTargetError({...okArgs,ping:'updates'}),/updates role/);
  assert.equal(announceTargetError({...okArgs,ping:'updates',hasUpdatesRole:true}),null);

  // Moderation handler: staff gate, warnings show/clear, announce post.
  const logs=[]; let saved=0;
  const mdb={warnings:{u9:[{by:'mod1',reason:'spam links',at:1}]}};
  const news={id:'news1',name:'news',guildId:'g1',isTextBased:()=>true,
    permissionsFor:()=>({has:()=>true}),
    send:async p=>{news.sent=p; return {url:'https://discord.com/channels/g1/news1/1'};}};
  const mctx={embed:(title,description,opts={})=>({title,description,...opts}),SEP:'---',
    getDb:()=>mdb,save:()=>{saved++;},isOwner:()=>false,
    isStaff:m=>!!m?.staff,channelOf:(g,k)=>k==='news'?news:null,
    roleOf:(g,k)=>k==='updates'?{id:'upd1'}:null,
    log:async(g,title,desc,kind)=>logs.push({title,desc,kind})};
  const staff={id:'mod1',staff:true,user:{tag:'mod#1'},permissions:{has:()=>true},
    roles:{cache:new Map(),highest:{position:5}}};
  const guild={id:'g1',members:{me:{id:'bot'},fetch:async()=>null}};
  const mkInteraction=(commandName,opts,member=staff)=>{
    const calls={defer:[],edit:[]};
    return {calls,commandName,guild,member,channel:news,
      options:{getUser:()=>opts.user||null,getInteger:()=>null,getBoolean:()=>null,
        getString:k=>opts[k]??null,getChannel:()=>opts.channel||null,
        getSubcommand:()=>opts.subcommand||null},
      deferReply:async p=>calls.defer.push(p),
      editReply:async p=>{calls.edit.push(p); return {delete:async()=>{}};}};
  };
  const targetUser={id:'u9',tag:'bad#9',username:'bad'};
  let ix=mkInteraction('warnings',{user:targetUser,subcommand:'show'});
  await moderationModule.onCommand(ix,mctx);
  assert.deepEqual(ix.calls.defer,[{flags:64}]);
  assert.match(ix.calls.edit[0].embeds[0].description,/spam links/);
  assert.match(ix.calls.edit[0].embeds[0].description,/by \*\*staff\*\*/); assert.doesNotMatch(ix.calls.edit[0].embeds[0].description,/<@/); // no mention inside embed
  ix=mkInteraction('warnings',{user:targetUser,subcommand:'clear'});
  await moderationModule.onCommand(ix,mctx);
  assert.equal(mdb.warnings.u9,undefined); assert.ok(saved>0);
  assert.ok(logs.some(l=>l.title==='warnings cleared'&&l.kind==='mod'));
  // Non-staff denied, nothing cleared/posted.
  mdb.warnings.u9=[{by:'mod1',reason:'again',at:2}];
  const plain={id:'u2',staff:false,user:{tag:'u#2'},permissions:{has:()=>false},
    roles:{cache:new Map(),highest:{position:1}}};
  ix=mkInteraction('warnings',{user:targetUser,subcommand:'clear'},plain);
  await moderationModule.onCommand(ix,mctx);
  assert.match(ix.calls.edit[0].embeds[0].description,/Staff only/);
  assert.equal(mdb.warnings.u9.length,1);
  // Announce defaults to #news, updates ping mentions role once outside embed.
  ix=mkInteraction('announce',{message:'Hello [site](https://example.com)',ping:'updates'});
  await moderationModule.onCommand(ix,mctx);
  assert.equal(news.sent.content,'<@&upd1>');
  assert.deepEqual(news.sent.allowedMentions,{parse:[],roles:['upd1']});
  assert.match(news.sent.embeds[0].description,/\[site\]\(https:\/\/example\.com\)/);
  assert.match(ix.calls.edit[0].embeds[0].description,/Jump to announcement/);
  assert.ok(logs.some(l=>l.title==='announcement'&&l.kind==='mod'));
  // Announce to another guild rejected, no post.
  news.sent=null;
  ix=mkInteraction('announce',{message:'hi',ping:'none',
    channel:{id:'x',name:'x',guildId:'other',isTextBased:()=>true,
      permissionsFor:()=>({has:()=>true}),send:async()=>{throw new Error('must not post');}}});
  await moderationModule.onCommand(ix,mctx);
  assert.match(ix.calls.edit[0].embeds[0].description,/not in this server/);
  assert.equal(news.sent,null);
});

import {COMMAND_ACCESS,Cooldowns,canUseCommand,cooldownKey,withNoMentions,NO_MENTIONS,PERM} from '../src/lib/access.js';
import forumModule from '../src/modules/forum.js';
test('command permission matrix, cooldowns, mention safety',async()=>{
  // Every registered command has an access row; visibility matches gate.
  assert.deepEqual(Object.keys(COMMAND_ACCESS).sort(),COMMANDS.map(c=>c.name).sort());
  for(const c of COMMANDS)
    assert.equal(c.default_member_permissions,COMMAND_ACCESS[c.name].permission,c.name);
  const memberWith=(bits=[])=>({id:'u1',permissions:{has:b=>bits.includes(String(b))},
    roles:{cache:new Map()}});
  const plain=memberWith();
  const mod=memberWith([PERM.ManageMessages,PERM.ModerateMembers,PERM.KickMembers]);
  const permOnly=memberWith([PERM.BanMembers,PERM.ManageMessages]);
  const admin=memberWith([PERM.Administrator]);
  const gates={isOwner:m=>m?.id==='owner',isStaff:m=>m===mod||m===admin,
    hasAdminRole:m=>m?.id==='adminrole'};
  const adminRole={...memberWith(),id:'adminrole'};
  const owner={...memberWith(),id:'owner'};
  for(const [name,access] of Object.entries(COMMAND_ACCESS)){
    assert.equal(canUseCommand(name,plain,gates),access.tier==='member',`member ${name}`);
    assert.equal(canUseCommand(name,admin,gates),true,`admin ${name}`);
    assert.equal(canUseCommand(name,owner,gates),true,`owner ${name}`);
    assert.equal(canUseCommand(name,adminRole,gates),true,`admin role ${name}`);
    if(access.tier==='admin') assert.equal(canUseCommand(name,mod,gates),false,`mod not admin ${name}`);
  }
  // Mod role carries ManageMessages/Moderate/Kick, not Ban/ManageChannels:
  // handler gate must match the real permission, prefix included.
  for(const name of ['purge','kick','timeout','untimeout','warn','warnings','announce'])
    assert.equal(canUseCommand(name,mod,gates),true,`mod ${name}`);
  for(const name of ['ban','slowmode','lock','unlock','247'])
    assert.equal(canUseCommand(name,mod,gates),false,`mod lacks perm ${name}`);
  // A stray permission without staff role is not staff.
  assert.equal(canUseCommand('ban',permOnly,gates),false);
  assert.equal(canUseCommand('announce',permOnly,gates),false);
  assert.equal(canUseCommand('nope',admin,gates),false);
  assert.equal(canUseCommand('help',null,gates),false);

  // Cooldowns: second use blocked, expiry frees, groups cannot be dodged.
  const cd=new Cooldowns({maxEntries:3});
  assert.equal(cd.check('k',10,1000),0);
  assert.equal(cd.check('k',10,2000),9);
  assert.equal(cd.check('k',10,11000),0);
  assert.equal(cooldownKey('partner',{userId:'u1',subcommand:'looking'}),
    cooldownKey('partner',{userId:'u1',subcommand:'found'}));
  assert.equal(cooldownKey('play',{userId:'u1'}),cooldownKey('skip',{userId:'u1'}));
  assert.equal(cooldownKey('translate',{userId:'u1'}),
    cooldownKey('Translate to English',{userId:'u1'}));
  assert.notEqual(cooldownKey('ban',{userId:'m1',targetId:'a'}),
    cooldownKey('ban',{userId:'m1',targetId:'b'})); // urgent other target
  assert.equal(COMMAND_ACCESS.partner.cooldown,300);
  assert.equal(COMMAND_ACCESS.report.cooldown,60);
  assert.ok(COMMAND_ACCESS.announce.cooldown>=30);
  // Bounded cleanup.
  const bounded=new Cooldowns({maxEntries:2});
  bounded.check('a',100,0); bounded.check('b',100,0); bounded.check('c',100,0);
  assert.ok(bounded.size<=2);

  // Mention injection: member text can never ping through bot payloads.
  assert.deepEqual(withNoMentions({content:'@everyone <@&1> <@2>'}).allowedMentions,NO_MENTIONS);
  assert.deepEqual(withNoMentions({allowedMentions:{parse:[],roles:['r1']}}).allowedMentions,
    {parse:[],roles:['r1']});
  // Source audit: every module send/reply carries allowedMentions, forum
  // helper mentions are outside-only, welcome is one channel embed + one DM guide.
  const forumSrc=readFileSync(new URL('../src/modules/forum.js',import.meta.url),'utf8');
  assert.doesNotMatch(forumSrc,/embeds: \[ctx\.embed\(title, picked\.length \? `\$\{mentions\}/);
  assert.match(forumSrc,/allowedMentions: userMentions\(picked\.map/);
  assert.doesNotMatch(forumSrc,/interaction\.user\.id !== st\.owner && !ctx\.isStaff/);
  const welcomeSrc=readFileSync(new URL('../src/modules/welcome.js',import.meta.url),'utf8');
  const sendWelcome=welcomeSrc.slice(welcomeSrc.indexOf('async function sendWelcome'),
    welcomeSrc.indexOf('async function sendLeave'));
  assert.equal((sendWelcome.match(/ch\.send\(/g)||[]).length,1); // simple: one image + mention
  assert.equal((sendWelcome.match(/member\.send\(/g)||[]).length,1); // one DM guide
  assert.doesNotMatch(sendWelcome,/Welcome \$\{member\}/); // no inside repeat
  assert.match(sendWelcome,/content: `\$\{member\}`/); // mention on top
  const cardSrc=readFileSync(new URL('../src/lib/playerCard.js',import.meta.url),'utf8');
  assert.match(cardSrc,/WELCOME_TEMPLATE_B64/);
  assert.match(cardSrc,/'Member #'/);
  const streakSrc=readFileSync(new URL('../src/lib/streak.js',import.meta.url),'utf8');
  assert.doesNotMatch(streakSrc,/started.*\$\{author\}/);
  const indexSrc=readFileSync(new URL('../src/index.js',import.meta.url),'utf8');
  assert.match(indexSrc,/ctx\.canUse\(command, interaction\.member\)/);
  assert.match(indexSrc,/ctx\.checkCooldown\(command/);
  assert.match(indexSrc,/interaction\.guild\.id !== config\.guildId/);
  const ticketsSrc=readFileSync(new URL('../src/modules/tickets.js',import.meta.url),'utf8');
  assert.match(ticketsSrc,/dailyCap\(trec, 'ticketDay', istDateString\(\), 3\)/);
  assert.match(ticketsSrc,/10 \* 60_000|600_000|10 \* 60 \* 1000/);

  // Prefix staff command: member denied, no side effect.
  let sent=null;
  const pctx={config:{guildId:'g1'},embed:(title,description)=>({title,description}),
    canUse:()=>false,checkCooldown:()=>0,isOwner:()=>false,isStaff:()=>false,
    client:{ws:{ping:1}},log:async()=>{}};
  const handled=await moderationModule.onMessage({
    content:'!ban <@u9> spam',guild:{id:'g1'},member:plain,author:{id:'u1'},
    mentions:{members:{first:()=>({id:'u9'})}},
    channel:{id:'c1',name:'chat',send:async p=>{sent=p;}}},pctx);
  assert.equal(handled,false);
  assert.match(sent.embeds[0].description,/Staff only/);
  assert.deepEqual(sent.allowedMentions,{parse:[]});

  // Forum button: staff who is not the post owner cannot answer.
  let buttonReply=null;
  const fctx={getDb:()=>({forums:{t1:{owner:'owner1',stage:'resolved',askedAt:Date.now()}}}),
    embed:(title,description)=>({title,description}),isStaff:()=>true,
    channelId:()=>'help1',save:()=>{}};
  const ok=await forumModule.onButton({
    customId:'forum:resolved:yes',user:{id:'staff1'},member:mod,
    channel:{id:'t1',ownerId:'owner1',parentId:'help1'},
    reply:async p=>{buttonReply=p;}},fctx);
  assert.equal(ok,true);
  assert.match(buttonReply.embeds[0].description,/Only the post owner/);
  assert.deepEqual(buttonReply.allowedMentions,{parse:[]});
});

import {ticketEmbedText,cleanTicketReason} from '../src/lib/ticket.js';
import ticketsModule from '../src/modules/tickets.js';
test('ticket category last/private, polished embed rules, claim/close gates',async()=>{
  const text=ticketEmbedText({SEP:'---',reason:'help <@123456789> @everyone',ownerName:'da',status:'Open'});
  assert.match(text,/Status.*Open/); assert.match(text,/Opened by.*da/);
  assert.match(text,/do not mention or ping staff or support/i);
  assert.match(text,/as fast as they can/);
  assert.match(text,/delay help/);
  assert.match(text,/ban from creating tickets/);
  assert.doesNotMatch(text,/<@\d+>|@everyone/); // no mention inside embed
  assert.equal(cleanTicketReason('@here <@&123>'),'@ here @mention');
  const claimed=ticketEmbedText({SEP:'---',reason:'x',ownerName:'da',status:'Claimed',claimedByName:'mod1'});
  assert.match(claimed,/Claimed by.*mod1/); assert.doesNotMatch(claimed,/<@/);
  const tsrc=readFileSync(new URL('../src/modules/tickets.js',import.meta.url),'utf8');
  assert.match(tsrc,/styledCategory\('tickets'\)/);
  assert.match(tsrc,/parent: parent\?\.id/);
  assert.match(tsrc,/ticket_claim/); assert.match(tsrc,/ticket_close/);
  assert.match(tsrc,/content: `\$\{interaction\.user\}`/); // single outside mention
  const bsrc=readFileSync(new URL('../src/modules/bootsetup.js',import.meta.url),'utf8');
  assert.equal((bsrc.match(/channels\.create/g)||[]).length,1); assert.doesNotMatch(bsrc,/setParent|\.delete\(/);
  // Claim gate: member denied, staff claims and embed updates in place.
  const db={tickets:{c1:{userId:'owner1',open:true,reason:'help me',claimedBy:null}}};
  const base={getDb:()=>db,save:()=>{},SEP:'---',config:{ownerId:''},
    client:{user:{id:'bot1'}},embed:(title,description)=>({title,description}),
    log:async()=>{}};
  let reply=null;
  await ticketsModule.onButton({customId:'ticket_claim',user:{id:'owner1',username:'da'},
    member:{},channel:{id:'c1',name:'ticket-da'},guild:{ownerId:'gowner',members:{cache:new Map()}},
    reply:async p=>{reply=p;}}, {...base,isStaff:()=>false});
  assert.match(reply.embeds[0].description,/Only staff can claim/);
  assert.equal(db.tickets.c1.claimedBy,null);
  let updated=null;
  await ticketsModule.onButton({customId:'ticket_claim',user:{id:'staff1',username:'mod1',tag:'mod1#1'},
    member:{},channel:{id:'c1',name:'ticket-da'},
    guild:{ownerId:'gowner',members:{cache:new Map([['owner1',{user:{username:'da'}}]])}},
    update:async p=>{updated=p;},reply:async p=>{reply=p;}}, {...base,isStaff:()=>true});
  assert.equal(db.tickets.c1.claimedBy,'staff1');
  assert.match(updated.embeds[0].description,/Claimed by.*mod1/);
  assert.deepEqual(updated.allowedMentions,{parse:[]});
  assert.equal(updated.components[0].components[0].data.disabled,true); // claim locked
  assert.equal(updated.components[0].components[1].data.custom_id,'ticket_close');
});

import {SEP as UI_SEP,cleanTitle,bullets,section,polishedBody,field,UI_BUTTONS,actionButton,linkButton,channelButton,buttonRow,rankLines,maskLink} from '../src/lib/ui.js';
import {KEPT_LOG_CHANNELS,OBSOLETE_CHANNELS,LOG_ROUTES,routeFor,LOG_KIND_CHANNEL,isObsoleteStaffChannel,AutomodDeleteGuard,transcriptLines,transcriptHeader,transcriptPlan,transcriptFileName} from '../src/lib/logs.js';
import {embed as buildEmbed} from '../src/core/helpers.js';
test('embed polish: shared style, no title emoji/timestamp/footer, buttons',()=>{
  assert.equal(UI_SEP,'━'.repeat(12));
  assert.equal(cleanTitle('🎧 music failed'),'music failed');
  assert.equal(cleanTitle('⏸️ Paused'),'Paused');
  assert.equal(bullets(['a','b']),'» a\n\n» b');
  assert.match(polishedBody([section('Head','body')]),new RegExp(`^${UI_SEP}`));
  assert.equal(field('⏱️ Duration','3:00').name,'Duration');
  assert.equal(rankLines(['a','b']),'**1.** a\n\n**2.** b');
  assert.equal(maskLink('Vote','https://x.test'),'[Vote](https://x.test)');
  assert.equal(maskLink('Vote',null),'Vote');
  const e=buildEmbed('🎧 title','desc',{fields:[{name:'🔊 Volume',value:'50%'}],footer:'Desire · keep going'});
  assert.equal(e.data.title,'title');
  assert.equal(e.data.fields[0].name,'Volume');
  assert.equal(e.data.timestamp,undefined);
  assert.equal(e.data.footer,undefined); // bot-name footer never renders
  assert.equal(e.data.author.name,'Desire');
  // Button specs: unique action ids, dead links never render.
  const ids=[UI_BUTTONS.guide,UI_BUTTONS.map,UI_BUTTONS.streak('u1'),UI_BUTTONS.leaderboard,UI_BUTTONS.profile('u1')];
  assert.equal(new Set(ids).size,ids.length);
  assert.equal(linkButton('x',null),null);
  assert.equal(channelButton('x','g1',null),null);
  assert.match(channelButton('x','g1','c1').url,/channels\/g1\/c1/);
  assert.equal(buttonRow([actionButton('a','A'),null]).length,1);
});
test('logs routing matrix: one event, one correct channel',()=>{
  for(const ev of ['ban','kick','timeout','untimeout','warn','warnings cleared','purge','slowmode','lock','unlock','announcement','automod flag','ticket opened','ticket claimed','ticket closed'])
    assert.equal(routeFor(ev),'mod',ev);
  assert.equal(routeFor('message deleted'),'message');
  assert.equal(routeFor('message edited'),'message');
  assert.equal(routeFor('member joined'),'join');
  assert.equal(routeFor('member left'),'join');
  assert.equal(routeFor('voice joined'),'voice');
  assert.equal(routeFor('voice moved'),'voice');
  assert.equal(routeFor('command error'),'bot');
  assert.equal(routeFor('offline catch-up'),'bot');
  assert.equal(LOG_KIND_CHANNEL.mod,'mod-logs');
  assert.equal(LOG_KIND_CHANNEL.message,'message-logs');
  // Kept vs deleted: storage stays (da), only logs/report obsolete.
  assert.deepEqual(KEPT_LOG_CHANNELS,['mod-logs','message-logs','join-logs','voice-logs','bot-logs','transcripts','storage']);
  assert.deepEqual(OBSOLETE_CHANNELS,['logs','report']);
  const staffNames=STRUCTURE.find(g=>g.category==='staff').channels.map(c=>c.name);
  assert.deepEqual(staffNames,KEPT_LOG_CHANNELS);
  assert.ok(STRUCTURE.find(g=>g.category==='staff').channels.every(c=>c.staffOnly&&c.perms.view===false));
  // Cleanup guard: exact obsolete in staff only.
  assert.equal(isObsoleteStaffChannel({name:'logs',parentId:'staff1'},'staff1'),true);
  assert.equal(isObsoleteStaffChannel({name:'report',parentId:'staff1'},'staff1'),true);
  assert.equal(isObsoleteStaffChannel({name:'storage',parentId:'staff1'},'staff1'),false);
  assert.equal(isObsoleteStaffChannel({name:'transcripts',parentId:'staff1'},'staff1'),false);
  assert.equal(isObsoleteStaffChannel({name:'mod-logs',parentId:'staff1'},'staff1'),false);
  assert.equal(isObsoleteStaffChannel({name:'logs',parentId:'other'},'staff1'),false);
  assert.equal(isObsoleteStaffChannel({name:'ticket-da',parentId:'staff1'},'staff1'),false);
  assert.equal(isObsoleteStaffChannel({name:'chat',parentId:'staff1'},'staff1'),false);
  // Automod/purge dedupe guard consumes once.
  const g=new AutomodDeleteGuard(); g.mark('m1',1000);
  assert.equal(g.consume('m1',2000),true);
  assert.equal(g.consume('m1',2000),false);
  g.mark('m2',1000); assert.equal(g.consume('m2',1000+61_000),false); // expired
  // No dead channel references in routing code.
  const helpers=readFileSync(new URL('../src/core/helpers.js',import.meta.url),'utf8');
  assert.doesNotMatch(helpers,/channelOf\(guild, 'report'\)|byName\('logs'\)/);
  const tickets=readFileSync(new URL('../src/modules/tickets.js',import.meta.url),'utf8');
  assert.doesNotMatch(tickets,/channelOf\(guild, 'report'\)/);
  assert.match(tickets,/saveTranscript/);
  const boot=readFileSync(new URL('../src/modules/bootsetup.js',import.meta.url),'utf8');
  assert.equal((boot.match(/channels\.create/g)||[]).length,1); assert.doesNotMatch(boot,/\.delete\(/);
});
test('transcripts: header, short embed chunks, long file, sanitised',()=>{
  const msgs=[{author:'da',content:'help <@123> @everyone',attachments:['https://cdn.test/a.png'],embeds:1},
              {author:'mod',content:'on it',attachments:[],embeds:0}];
  const lines=transcriptLines(msgs);
  assert.match(lines[0],/^da: help @mention @ everyone \[attachment\] https:\/\/cdn\.test\/a\.png \[embed x1\]$/);
  assert.doesNotMatch(lines.join('\n'),/<@\d+>|@everyone/);
  assert.deepEqual(transcriptLines([]),['(no messages in this ticket)']);
  const header=transcriptHeader({ticketName:'ticket-da',ownerName:'da',claimedByName:'mod',
    closedByName:'mod',reason:'help',count:2});
  assert.match(header,/Ticket.*ticket-da/); assert.match(header,/Claimed by.*mod/);
  assert.match(header,/Messages saved.*2/);
  const short=transcriptPlan(msgs);
  assert.equal(short.mode,'embed'); assert.ok(short.chunks.length>=1);
  assert.ok(short.chunks.every(c=>c.length<=1800));
  const long=transcriptPlan(Array.from({length:200},(_,i)=>({author:'da',content:'x'.repeat(40)+' '+i})));
  assert.equal(long.mode,'file'); assert.ok(long.text.length>3500);
  assert.equal(transcriptFileName('ticket-Da!'),'ticket-da-transcript.txt');
});
test('ticket close saves transcript first; failure keeps ticket open',async()=>{
  const db={tickets:{c1:{userId:'owner1',open:true,reason:'help me',claimedBy:'staff1'}}};
  const sent=[]; const logs=[];
  const transcriptCh={isTextBased:()=>true,send:async p=>{sent.push(p);
    return {url:'https://discord.com/channels/g1/transcripts/9'};}};
  const mkCtx=(ch)=>({getDb:()=>db,save:()=>{},SEP:'---',config:{ownerId:''},
    client:{user:{id:'bot1'}},embed:(title,description)=>({title,description}),
    channelOf:(g,k)=>k==='transcripts'?ch:null,
    buttons:(row)=>row,isStaff:()=>true,
    log:async(g,title,desc,kind)=>logs.push({title,desc,kind})});
  const channel={id:'c1',name:'ticket-da',delete:async()=>{channel.deleted=true;},
    messages:{fetch:async()=>new Map([['m1',{author:{username:'da'},member:{displayName:'da'},
      content:'need help',attachments:new Map(),embeds:[]}]])}};
  const guild={id:'g1',ownerId:'gowner',members:{cache:new Map([
    ['owner1',{user:{username:'da'}}],['staff1',{user:{username:'mod1'}}]])}};
  let edited=null;
  const ix={customId:'ticket_close',user:{id:'staff1',username:'mod1',tag:'mod1#1'},
    member:{},channel,guild,deferReply:async()=>{},editReply:async p=>{edited=p;},
    reply:async p=>{edited=p;}};
  // Failure: no transcripts channel -> ticket stays open, error logged.
  await ticketsModule.onButton(ix,mkCtx(null));
  assert.equal(db.tickets.c1.open,true);
  assert.ok(logs.some(l=>l.title==='transcript failed'&&l.kind==='bot'));
  assert.match(edited.embeds[0].description,/stays open/);
  // Success: transcript saved, mod summary links it, ticket closes.
  logs.length=0;
  await ticketsModule.onButton(ix,mkCtx(transcriptCh));
  assert.equal(db.tickets.c1.open,false);
  assert.equal(sent.length,1);
  assert.deepEqual(sent[0].allowedMentions,{parse:[]});
  assert.match(sent[0].embeds[0].description,/need help/);
  assert.match(sent[0].embeds[0].description,/Claimed by.*mod1/);
  const summary=logs.find(l=>l.title==='ticket closed');
  assert.equal(summary.kind,'mod');
  assert.match(summary.desc,/jump to transcript/);
  assert.doesNotMatch(summary.desc,/need help/); // summary only, no duplicate transcript
});
test('ui buttons have handlers: streak/leaderboard/profile ephemeral',async()=>{
  const db={users:{u1:{xp:300,progressStreak:{count:1,lastDate:'2026-12-28',best:1}}}};
  const ctx={getDb:()=>db,config:{supporterHelpTarget:50,supporterLearnTarget:3},
    embed:(title,description,opts={})=>({title,description,...opts}),SEP:'---',
    roleOf:()=>null,buttons:(row)=>row,channelButtons:()=>[],
    client:{users:{cache:new Map([['u1',{id:'u1',username:'da',displayAvatarURL:()=>'ava'}]]),
      fetch:async()=>({id:'u1',username:'da',displayAvatarURL:()=>'ava'})}}};
  const guild={id:'g1',members:{cache:new Map(),fetch:async()=>null}};
  for(const customId of ['ui:streak:u1','ui:leaderboard','ui:profile:u1']){
    let payload=null;
    const handled=await profileModule.onButton({customId,user:{id:'u1',username:'da'},
      guild,reply:async p=>{payload=p;}},ctx);
    assert.equal(handled,true,customId);
    assert.equal(payload.flags,64,customId);
    assert.deepEqual(payload.allowedMentions,{parse:[]});
    assert.ok((payload.embeds?.[0]?.description?.includes('---') || payload.embeds?.[0]?.description?.includes('━')) || payload.files?.[0]?.name==='hunter-card.png' || payload.files?.[0]?.name==='leaderboard.png' || payload.files?.[0]?.name==='streak-card.png',customId);
  }
  assert.equal(await profileModule.onButton({customId:'ticket_close'},ctx),false);
});
test('preserved surfaces: entrance wording, bump sticky, progress photo sticky',()=>{
  const rules=readFileSync(new URL('../src/modules/rules.js',import.meta.url),'utf8');
  assert.match(rules,/\*\*01\. Respect everyone\.\*\* No hate/);
  assert.match(rules,/\*\*Break a rule, face the consequences\. Simple\.\*\*/);
  assert.match(rules,/attachment:\/\/entrance-banner\.jpg/);
  const sticky=readFileSync(new URL('../src/modules/sticky.js',import.meta.url),'utf8');
  assert.match(sticky,/progress-sticky\.png/);
  assert.doesNotMatch(sticky,/Post real proof of today's work here/);
  // Server map never exposes staff/transcripts/storage/tickets.
  const map=serverMapText((k)=>'#'+k,'---');
  assert.doesNotMatch(map,/transcripts|storage|mod-logs|tickets/);
});

import {HELP_PAGES,helpPagesFor,helpPage,helpComponents,helpCustomId,parseHelpCustomId,resolveHelpPress,HELP_TTL_MS} from '../src/lib/help.js';
test('paginated help: pages, visibility, buttons, invoker-only, expiry',()=>{
  // Page order/count per visibility level.
  assert.deepEqual(helpPagesFor(0).map(p=>p.id),
    ['overview','member','progress','support','utility','music']);
  assert.deepEqual(helpPagesFor(1).map(p=>p.id),
    ['overview','member','progress','support','utility','music','staff']);
  assert.deepEqual(helpPagesFor(2).map(p=>p.id),
    ['overview','member','progress','support','utility','music','staff','admin']);
  // Members never see staff/admin commands, overview included.
  for(let i=0;i<helpPagesFor(0).length;i++){
    const v=helpPage(0,i);
    assert.doesNotMatch(v.description,/\/purge|\/ban|\/xp|\/welcome-test|Staff|Admin/,v.id);
    assert.equal(v.footer,`${i+1} of 6 • Desire`);
    assert.match(v.title,/^Help — /);
    assert.doesNotMatch(v.title,/[\p{Extended_Pictographic}]/u);
    assert.doesNotMatch(v.description,/<@[!&]?\d+>|@everyone|@here/);
  }
  assert.match(helpPage(1,6).description,/\/purge/);
  assert.doesNotMatch(helpPage(1,6).description,/\/xp/); // staff, not admin
  assert.match(helpPage(2,7).description,/\/xp/);
  assert.match(helpPage(0,5).description,/paused for now/); // music truthful
  // Prev/Home disabled on first page, Next disabled on last.
  const first=helpComponents({ownerId:'111',level:0,page:0,issuedAt:1000});
  assert.equal(first[0][0].kind,'select');
  assert.deepEqual(first[0][0].options.map(o=>o.value),helpPagesFor(0).map(p=>p.id));
  assert.equal(first[0][0].options[0].default,true);
  assert.deepEqual(first[1].map(b=>[b.label,b.disabled]),
    [['Previous',true],['Home',true],['Next',false]]);
  const last=helpComponents({ownerId:'111',level:2,page:7,issuedAt:1000});
  assert.deepEqual(last[1].map(b=>[b.label,b.disabled]),
    [['Previous',false],['Home',false],['Next',true]]);
  // Press resolution: next/prev/home/select, clamped at both ends.
  const st=(action,page=0,ownerId='111',issuedAt=1000)=>
    parseHelpCustomId(helpCustomId({ownerId,level:0,page,issuedAt,action}));
  assert.equal(resolveHelpPress(st('next'),{userId:'111',currentLevel:0,now:2000}).page,1);
  assert.equal(resolveHelpPress(st('prev'),{userId:'111',currentLevel:0,now:2000}).page,0);
  assert.equal(resolveHelpPress(st('home',4),{userId:'111',currentLevel:0,now:2000}).page,0);
  assert.equal(resolveHelpPress(st('select'),{userId:'111',currentLevel:0,selectValue:'music',now:2000}).page,5);
  assert.equal(resolveHelpPress(st('next',5),{userId:'111',currentLevel:0,now:2000}).page,5);
  // Invoker-only, expiry, garbage state, demoted staff cannot keep browsing.
  assert.equal(resolveHelpPress(st('next'),{userId:'222',currentLevel:0,now:2000}).error,'not-yours');
  assert.equal(resolveHelpPress(st('next',0,'111',1000),{userId:'111',currentLevel:0,now:1000+HELP_TTL_MS+1}).error,'expired');
  assert.equal(resolveHelpPress(parseHelpCustomId('help:v1:bad'),{userId:'111',now:2000}).error,'expired');
  assert.equal(resolveHelpPress(st('select',6),{userId:'111',currentLevel:0,selectValue:'staff',now:2000}).error,'expired');
  // Footer renders through the shared embed builder, still no timestamp.
  const e=buildEmbed(helpPage(0,0).title,helpPage(0,0).description,{footer:helpPage(0,0).footer});
  assert.equal(e.data.footer.text,'1 of 6 • Desire');
  assert.equal(e.data.timestamp,undefined);
  assert.equal(e.data.author.name,'Desire');
});
test('paginated help module: invoker-only buttons edit same message',async()=>{
  const mod=(await import('../src/modules/moderation.js')).default;
  const ctx={SEP:'---',isAdmin:m=>m.admin,isStaff:m=>m.staff||m.admin,
    embed:(title,description,opts={})=>({title,description,footer:opts.footer}),
    buttons:(...rows)=>rows,channelButtons:()=>[]};
  const member={id:'111',staff:false,admin:false};
  const guild={id:'g1'};
  // Initial /help payload: overview, page footer, select + nav rows.
  let payload=null;
  await mod.run('help',{},{guild,member,channel:{id:'c1'},reply:async p=>{payload=p;}},ctx);
  assert.equal(payload.files[0].name,'help.png'); // HELP panel overview
  assert.equal(payload.embeds[0].title,'');
  assert.equal(payload.embeds[0].footer,'1 of 6 • Desire');
  assert.deepEqual(payload.allowedMentions,{parse:[]});
  assert.equal(payload.components[0][0].kind,'select');
  const nextId=payload.components[1][2].customId;
  // Invoker presses Next: same message updates to Member page.
  let updated=null;
  const press={customId:nextId,user:{id:'111'},member,guild,values:[],
    update:async p=>{updated=p;},reply:async()=>{throw new Error('should update');}};
  assert.equal(await mod.onButton(press,ctx),true);
  assert.equal(updated.embeds[0].title,'Help — Member');
  assert.equal(updated.embeds[0].footer,'2 of 6 • Desire');
  // Someone else presses: ephemeral denial, no update.
  let denied=null;
  const other={...press,user:{id:'222'},member:{id:'222',staff:false,admin:false},
    update:async()=>{throw new Error('should not update');},
    reply:async p=>{denied=p;}};
  assert.equal(await mod.onButton(other,ctx),true);
  assert.equal(denied.flags,64);
  assert.match(denied.embeds[0].description,/someone else/);
  // Staff member gets the Staff page in the menu.
  let staffPayload=null;
  await mod.run('help',{},{guild,member:{id:'333',staff:true,admin:false},
    channel:{id:'c1'},reply:async p=>{staffPayload=p;}},ctx);
  assert.equal(staffPayload.embeds[0].footer,'1 of 7 • Desire');
  assert.ok(staffPayload.components[0][0].options.some(o=>o.value==='staff'));
  assert.ok(!staffPayload.components[0][0].options.some(o=>o.value==='admin'));
});
test('no meta/instruction wording in user-visible bot text',async()=>{
  const banned=/clean pages?|visually clean|clean showcase|showcase|like other bots|user asked|as requested|pagination|paginated|one clean|browse|this menu|help menu|announcement embed|welcome embed|leave embed|in one card|say hello properly|ask properly/i;
  // Every help category at every visibility level, incl. select labels.
  for(const level of [0,1,2]) for(let i=0;i<helpPagesFor(level).length;i++){
    const v=helpPage(level,i);
    assert.doesNotMatch(`${v.title}\n${v.description}\n${v.footer}`,banned,v.id);
    assert.doesNotMatch(v.description,/\bpages?\b/i,v.id);
  }
  const comps=helpComponents({ownerId:'111',level:2,page:0,issuedAt:1000});
  assert.equal(comps[0][0].placeholder,'Choose a category');
  assert.doesNotMatch(JSON.stringify(comps),banned);
  assert.match(helpPage(0,0).description,/Welcome to Desire/);
  assert.match(helpPage(0,0).description,/Choose a category below to see its commands/);
  // Source scan of shipped strings (comments and the translate/sticky
  // Hinglish dictionaries are not user-visible copy).
  const {readdirSync}=await import('node:fs');
  const root=new URL('../src/',import.meta.url);
  const files=readdirSync(root,{recursive:true}).filter(f=>String(f).endsWith('.js'));
  for(const f of files){
    if(String(f).endsWith('lib/translate.js')||String(f).endsWith('modules/sticky.js')) continue;
    const src=readFileSync(new URL(f,root),'utf8')
      .split('\n').filter(l=>!l.trim().startsWith('//')).join('\n');
    assert.doesNotMatch(src,banned,String(f));
  }
});
import {ButtonGuard,buttonKey} from '../src/lib/buttonGuard.js';
test('button spam guard: rapid clicks register once, latest select wins',async()=>{
  const g=new ButtonGuard();
  const press=(interactionId,customId,extra={})=>g.acquire({interactionId,customId,
    userId:'u1',messageId:'m1',channelId:'c1',now:1000,...extra});
  // Same interaction delivered twice: second ignored.
  const a=press('i1','ui:profile:u1'); assert.equal(a.ok,true);
  assert.equal(press('i1','ui:profile:u1').reason,'duplicate');
  // Alternating quick buttons on same message while busy: dropped.
  assert.equal(press('i2','ui:leaderboard').reason,'busy');
  assert.equal(press('i3','rules:map').reason,'busy');
  a.release(1000);
  // Cooldown after: rapid re-press dropped, later press allowed.
  assert.equal(press('i4','ui:profile:u1').reason,'cooldown');
  assert.equal(g.acquire({interactionId:'i5',customId:'ui:profile:u1',userId:'u1',
    messageId:'m1',channelId:'c1',now:1000+3001}).ok,true);
  // Ticket claim/close share one lock across users and actions.
  const g2=new ButtonGuard();
  const claim=g2.acquire({interactionId:'t1',customId:'ticket_claim',userId:'s1',messageId:'m9',channelId:'ticket1',now:0});
  assert.equal(claim.ok,true);
  assert.equal(g2.acquire({interactionId:'t2',customId:'ticket_close',userId:'owner',messageId:'m9',channelId:'ticket1',now:0}).reason,'busy');
  assert.equal(g2.acquire({interactionId:'t3',customId:'ticket_claim',userId:'s2',messageId:'m9',channelId:'ticket1',now:0}).reason,'busy');
  claim.release(0);
  assert.equal(g2.acquire({interactionId:'t4',customId:'ticket_close',userId:'owner',messageId:'m9',channelId:'ticket1',now:100}).reason,'cooldown');
  // Forum Yes/No share one lock per thread.
  const g3=new ButtonGuard();
  assert.equal(g3.acquire({interactionId:'f1',customId:'forum:resolved:yes',userId:'o1',messageId:'m2',channelId:'th1',now:0}).ok,true);
  assert.equal(g3.acquire({interactionId:'f2',customId:'forum:resolved:no',userId:'o1',messageId:'m2',channelId:'th1',now:0}).reason,'busy');
  // Help rapid Next/select: queued, latest only survives.
  const g4=new ButtonGuard();
  const h1=g4.acquire({interactionId:'h1',customId:'help:v1:u1:0:0:next',userId:'u1',messageId:'mh',channelId:'c1',now:0,payload:{id:'h1'}});
  assert.equal(h1.ok,true);
  const q1=g4.acquire({interactionId:'h2',customId:'help:v1:u1:0:1:select',userId:'u1',messageId:'mh',channelId:'c1',now:0,payload:{id:'h2',values:['music']}});
  const q2=g4.acquire({interactionId:'h3',customId:'help:v1:u1:0:1:select',userId:'u1',messageId:'mh',channelId:'c1',now:0,payload:{id:'h3',values:['support']}});
  assert.equal(q1.queued,true); assert.equal(q2.queued,true);
  assert.deepEqual(h1.release(0),{id:'h3',values:['support']}); // latest only
  // Key grouping sanity.
  assert.equal(buttonKey({customId:'ticket_close',channelId:'x'}).key,'ticket:x');
  assert.match(buttonKey({customId:'help:v1:u:0:0:next',userId:'u',messageId:'m'}).key,/^help:m:u$/);
  // Dispatcher actually uses the guard for every button/select.
  const idx=readFileSync(new URL('../src/index.js',import.meta.url),'utf8');
  assert.match(idx,/buttonGuard\.acquire/);
  assert.match(idx,/acquireQueued/);
});

import {PROMOTION_COOLDOWN_MS,promotionCheck,recordPromotion,recordPromotionViolation,rebuildPromotionFromHistory,formatPromotionWait,isPromotionThreadStarter,markPromotionThreadStarter} from '../src/lib/promotion.js';
import {FORUMS} from '../src/lib/forum.js';
test('advice forum + promotion replace daily, link rules, 24h cooldown',()=>{
  const self=STRUCTURE.find(g=>g.category==='self improvement');
  assert.deepEqual(self.channels.map(c=>c.name),
    ['advice','quest','progress','help','resources','partner','promotion']);
  const advice=self.channels[0], promotion=self.channels.at(-1);
  assert.equal(advice.type,'forum');
  assert.deepEqual(advice.tags,['study','fitness','habits','life','second opinion']);
  assert.match(advice.guidelines,/second opinions/);
  assert.match(advice.guidelines,/No links here/);
  assert.match(advice.guidelines,/medical, legal or emergency/);
  assert.equal(advice.perms.send,true); assert.equal(advice.perms.threads,true);
  assert.equal(promotion.type,'text'); assert.equal(promotion.slowmode,30);
  assert.match(promotion.topic,/One post every 24 hours/);
  assert.equal(isRemovedDailyChannel({name:'daily',parentId:'self'},'self'),true);
  assert.equal(isRemovedDailyChannel({name:'daily',parentId:'other'},'self'),false);
  assert.equal(isRemovedDailyChannel({name:'advice',parentId:'self'},'self'),false);
  // Advice is discussion only: no lifecycle prompt/helper mention system.
  assert.equal(FORUMS.includes('advice'),false);
  assert.equal(LIFECYCLE_FORUMS.includes('advice'),false);
  // Daily command/module gone everywhere user-facing.
  assert.equal(COMMANDS.some(c=>c.name==='daily'),false);
  const idx=readFileSync(new URL('../src/modules/index.js',import.meta.url),'utf8');
  assert.doesNotMatch(idx,/daily/);
  for(let i=0;i<helpPagesFor(2).length;i++)
    assert.doesNotMatch(helpPage(2,i).description,/\/daily|#daily/);
  assert.match(helpPage(0,3).description,/#promotion — one post every 24 hours/);
  const guide=guideText((k)=>`<#${k}>`,'---');
  assert.doesNotMatch(guide,/\/daily|<#daily>/);
  const sticky=readFileSync(new URL('../src/modules/sticky.js',import.meta.url),'utf8');
  assert.match(sticky,/One post every 24 hours/);
  assert.match(sticky,/'promotion'/);
  // Strict link policy: ANY link only in #promotion.
  assert.ok(checkContent('join discord.gg/abc123','',{channelKey:'chat'}).length);
  assert.deepEqual(checkContent('join discord.gg/abc123','',{channelKey:'promotion'}),[]);
  assert.ok(checkContent('free course https://example.com/course','',{channelKey:'resources'}).length);
  assert.ok(checkContent('this helped me https://example.com/guide','',{channelKey:'advice'}).length);
  assert.ok(checkContent('free nitro giveaway https://example.com','',{channelKey:'promotion'}).length);
  assert.ok(checkContent('join https://discord.gg/ZUUQAH487w','ZUUQAH487w',{channelKey:'chat'}).length);
  // 24h cooldown: first allowed, rapid second blocked, expiry allowed.
  const db={}, now=1_800_000_000_000;
  assert.equal(promotionCheck(db,'u1',now).allowed,true);
  recordPromotion(db,'u1',now,'m1');
  const second=promotionCheck(db,'u1',now+1000);
  assert.equal(second.allowed,false);
  assert.equal(second.remainingMs,PROMOTION_COOLDOWN_MS-1000);
  assert.equal(promotionCheck(db,'u1',now+PROMOTION_COOLDOWN_MS).allowed,true);
  assert.equal(formatPromotionWait(90*60_000),'1h 30m');
  // Persistence shape survives JSON round-trip (restart-safe store).
  const restored=JSON.parse(JSON.stringify(db));
  assert.equal(promotionCheck(restored,'u1',now+1000).allowed,false);
  // Repeat abuse logs only on second extra attempt in same window.
  assert.equal(recordPromotionViolation(db,'u1',now+2000).shouldLog,false);
  assert.equal(recordPromotionViolation(db,'u1',now+3000).shouldLog,true);
  assert.equal(recordPromotionViolation(db,'u1',now+4000).shouldLog,false);
  // History rebuild after data loss, latest wins, old posts ignored.
  const db2={};
  assert.equal(rebuildPromotionFromHistory(db2,[
    {id:'a',authorId:'u2',createdTimestamp:now-1000},
    {id:'b',authorId:'u2',createdTimestamp:now-500},
    {id:'c',authorId:'u3',createdTimestamp:now-PROMOTION_COOLDOWN_MS-1},
    {id:'d',author:{id:'bot',bot:true},createdTimestamp:now},
  ],now),2);
  assert.equal(promotionCheck(db2,'u2',now).allowed,false);
  assert.equal(promotionCheck(db2,'u3',now).allowed,true);
  // Thread starter allowed once, then cooldown applies in same thread.
  const db3={}; recordPromotion(db3,'u4',now,'',{threadId:'t1',threadStarterUsed:false});
  assert.equal(isPromotionThreadStarter(db3,'u4','t1'),true);
  markPromotionThreadStarter(db3,'u4','m9');
  assert.equal(isPromotionThreadStarter(db3,'u4','t1'),false);
  assert.equal(promotionCheck(db3,'u4',now+1000).allowed,false);
  // Wiring: staff exempt, notice, delete, thread handling, catch-up.
  const auto=readFileSync(new URL('../src/modules/automod.js',import.meta.url),'utf8');
  for(const s of ['promotionCheck','recordPromotion','rebuildPromotionFromHistory','onThreadCreate','isStaff(msg.member)','One post every 24 hours','promotion cooldown abuse'])
    assert.ok(auto.includes(s),s);
  const boot=readFileSync(new URL('../src/modules/bootsetup.js',import.meta.url),'utf8');
  assert.equal((boot.match(/channels\.create/g)||[]).length,1); // only ﹒guild exception (da)
  assert.doesNotMatch(boot,/\.delete\(/);
});

import {formatLog,formatBanner,redactSecrets,createLogger} from '../src/lib/logger.js';
test('colored console logger: clean, secret-safe, plain fallback',()=>{
  const now=new Date('2026-12-28T19:00:00Z'); // 12:30 AM IST
  const plain=formatLog('success','online','Desire bot online as Desire#4226',[],{color:false,now});
  assert.equal(plain,'[00:30:00 IST] ✓ ONLINE     Desire bot online as Desire#4226');
  assert.doesNotMatch(plain,/\x1b\[/);
  const colored=formatLog('warn','setup','check channels',[],{color:true,now});
  assert.match(colored,/\x1b\[33m⚠\x1b\[0m/);
  assert.match(colored,/\x1b\[35mSETUP/);
  assert.match(formatBanner({color:false}),/DESIRE · self improvement bot/);
  assert.doesNotMatch(formatBanner({color:false}),/\x1b\[/);
  const secret='abcdefghijklmnopqrstuvwx.abcdef.abcdefghijklmnopqrstuvwxyz123';
  const safe=formatLog('error','bot',`failed DISCORD_TOKEN=${secret}`,[new Error(`Bearer ${secret}`)],{color:false,now});
  assert.doesNotMatch(safe,new RegExp(secret.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
  assert.match(safe,/\[redacted\]/);
  assert.equal(redactSecrets('TOKEN=abc123'),'TOKEN=[redacted]');
  // Non-TTY / NO_COLOR fallback writes plain readable lines.
  let out=''; const stream={isTTY:true,write:s=>{out+=s;}};
  createLogger({stream,errorStream:stream,env:{NO_COLOR:'1'},now:()=>now})
    .info('features','automod, sticky');
  assert.doesNotMatch(out,/\x1b\[/); assert.match(out,/FEATURES/);
  out=''; const tty={isTTY:true,write:s=>{out+=s;}};
  createLogger({stream:tty,errorStream:tty,env:{},now:()=>now})
    .success('commands','registered');
  assert.match(out,/\x1b\[32m✓\x1b\[0m/);
  // No raw console.* left in bot code.
  for(const f of ['src/index.js','src/modules/bootsetup.js','src/modules/catchup.js','src/modules/automod.js']){
    const src=readFileSync(new URL('../'+f,import.meta.url),'utf8');
    assert.doesNotMatch(src,/console\.(log|warn|error)/,f);
  }
});


import {hasLink} from '../src/lib/automod.js';
import {hasProgressPhoto,isProgressPhoto} from '../src/lib/streak.js';
test('strict links: every channel except promotion, photo-only streak',()=>{
  const linkSamples=[
    'see https://example.com/course','see http://example.com','www.example.com/x',
    'join discord.gg/abc123','join discord dot gg/abc123',
    '[click here](https://example.com)','<https://example.com>',
    'youtube.com/@me','bit.ly/abc123','example.com','hxxps://example.com',
    'example dot com','check instagram.com/desire',
  ];
  for(const ch of ['chat','resources','help','advice','progress','intro','partner','cmds','bump','rules','news','lvl',''])
    for(const sample of linkSamples)
      assert.ok(checkContent(sample,'ZUUQAH487w',{channelKey:ch})
        .includes('link outside #promotion'),`${ch}: ${sample}`);
  for(const sample of linkSamples)
    assert.deepEqual(checkContent(sample,'',{channelKey:'promotion'}),[],sample);
  // Plain text, mentions, channel links, file names, decimals stay.
  for(const ok of ['hello bhai, aaj padhai hui','<@123456> <#1586045687546646541> dekho',
    'photo.jpg bhej diya','version 1.2 hai','notes.txt padh liya','Day 1 done'])
    assert.deepEqual(checkContent(ok,'',{channelKey:'chat'}),[],ok);
  assert.equal(hasLink('https://example.com'),true);
  assert.equal(hasLink('koi link ni hai'),false);
  // Wiring: edit check, staff exempt, notice, mod-log once.
  const auto=readFileSync(new URL('../src/modules/automod.js',import.meta.url),'utf8');
  assert.match(auto,/MessageUpdate/);
  assert.match(auto,/link outside #promotion/);
  assert.match(auto,/Links are allowed only in #promotion/);
  assert.match(auto,/isStaff\(msg\.member\)/);
  // No contradictory wording left.
  // Entrance text is da's exact wording (no link line there); the
  // link rule itself stays in structure/guide/help/sticky + automod.
  for(const f of ['src/lib/structure.js','src/lib/rulesGuide.js','src/lib/help.js','src/modules/sticky.js','src/modules/rules.js']){
    const src=readFileSync(new URL('../'+f,import.meta.url),'utf8');
    assert.doesNotMatch(src,/useful links|educational\/context|self-promotion links/,f);
    if(f!=='src/modules/rules.js')
      assert.match(src,/only in (?:#promotion|\$\{mention)|except #promotion|Links belong here only/,f);
  }
  // Photo-only streak matrix.
  const att=(name,contentType,size=50000)=>({name,contentType,size});
  assert.equal(isProgressPhoto(att('a.png','image/png')),true);
  assert.equal(isProgressPhoto(att('a.jpg','image/jpeg')),true);
  assert.equal(isProgressPhoto(att('a.webp','image/webp')),true);
  assert.equal(isProgressPhoto(att('a.gif','image/gif')),false); // gif is not proof
  assert.equal(isProgressPhoto(att('a.mp4','video/mp4')),false);
  assert.equal(isProgressPhoto(att('a.pdf','application/pdf')),false);
  assert.equal(isProgressPhoto(att('a.png','')),true); // extension fallback
  assert.equal(hasProgressPhoto({attachments:new Map([['1',att('a.mp4','video/mp4')]])}),false);
  assert.equal(hasProgressPhoto({attachments:new Map([['1',att('a.jpg','image/jpeg')]])}),true);
  assert.equal(hasProgressPhoto({content:'Day 1 done',attachments:new Map()}),false);
  const streakSrc=readFileSync(new URL('../src/modules/streak.js',import.meta.url),'utf8');
  assert.match(streakSrc,/hasProgressPhoto\(msg\)/);
  assert.match(streakSrc,/Only a photo counts for the streak/);
  assert.doesNotMatch(streakSrc,/isMeaningful/);
  const catchSrc=readFileSync(new URL('../src/modules/catchup.js',import.meta.url),'utf8');
  assert.match(catchSrc,/hasProgressPhoto\(m\)/);
  assert.match(catchSrc,/streakPhotoOnlyMigrated/);
  const stickySrc=readFileSync(new URL('../src/modules/sticky.js',import.meta.url),'utf8');
  assert.match(stickySrc,/progress-sticky\.webp/);
  // Progress sticky is da's finished REAL PROOF ONLY image now,
  // sent as-is (fake-proof wording lives on his image itself).
  assert.match(stickySrc,/PROGRESS_STICKY_B64/);
});

import {DeleteScheduler,AutomodLogBatcher,formatAutomodLogGroup,retryAfterMs} from '../src/lib/automodQueue.js';
import automodModule,{__automodTest} from '../src/modules/automod.js';

test('automod delete scheduler: 100 burst, bounded parallel, dedupe, retry 429',async()=>{
  const sleeps=[];
  const q=new DeleteScheduler({concurrency:10,perChannel:3,maxAttempts:4,
    sleep:async ms=>{sleeps.push(ms);},random:()=>0});
  let active=0,maxActive=0,attempted=0,first=true;
  const jobs=[];
  for(let i=0;i<100;i++){
    jobs.push(q.enqueue({id:`m${i}`,channelId:`c${i%7}`,delete:async()=>{
      attempted++; active++; maxActive=Math.max(maxActive,active);
      await new Promise(r=>setTimeout(r,1));
      active--;
      if(i===0&&first){first=false;const e=new Error('rate limited');e.status=429;e.retryAfter=0.25;throw e;}
    }}));
  }
  const dup=q.enqueue({id:'m1',channelId:'c1',delete:async()=>{attempted+=100;}});
  const results=await Promise.all(jobs); await dup;
  assert.equal(results.filter(r=>r.ok).length,100);
  assert.equal(attempted,101);
  assert.ok(maxActive<=10&&maxActive>1,`maxActive ${maxActive}`);
  assert.deepEqual(sleeps,[250]);
  assert.equal(retryAfterMs({rawError:{retry_after:1.5}}),1500);
  const st=q.stats();
  assert.equal(st.deleted,100); assert.equal(st.deduped,1); assert.equal(st.retries,1);
  assert.equal(st.pending,0); assert.equal(st.active,0);
  q.prune(Date.now()+61_000);
  assert.equal(q.stats().tracked,0);
});

test('automod delete scheduler: busy channel does not block others, gone is ok',async()=>{
  const q=new DeleteScheduler({concurrency:2,perChannel:1,sleep:async()=>{}});
  let release; const gate=new Promise(r=>{release=r;});
  const order=[];
  const a=q.enqueue({id:'a',channelId:'busy',delete:async()=>{await gate;order.push('a');}});
  const b=q.enqueue({id:'b',channelId:'busy',delete:async()=>{order.push('b');}});
  const c=q.enqueue({id:'c',channelId:'free',delete:async()=>{
    order.push('c'); const e=new Error('Unknown Message'); e.code=10008; throw e;}});
  await c;
  assert.deepEqual(order,['c']);
  release(); await Promise.all([a,b]);
  assert.deepEqual(order,['c','a','b']);
  assert.equal(q.stats().gone,1);
});

test('automod log batcher: burst groups, failure never throws',async()=>{
  const sent=[];
  const batcher=new AutomodLogBatcher({windowMs:60_000,maxBatch:25,
    send:async group=>{sent.push(group); if(sent.length===2) throw new Error('log down');}});
  for(let i=0;i<100;i++) batcher.add({guildId:'g',channelId:`c${i%4}`,
    memberTag:`u${i%10}`,reasons:['link outside #promotion'],
    content:`https://example.com/${i}`,edited:false});
  await new Promise(r=>setTimeout(r,10));
  await batcher.flush();
  assert.ok(sent.length<=8,`batched sends ${sent.length}`);
  assert.equal(sent.flat().length,100);
  assert.match(formatAutomodLogGroup(sent[0]),/Messages deleted|Member/);
  assert.equal(batcher.metrics.failed,1);
  batcher.reset();
});

test('automod module burst: log/notice never block deletes, staff/promotion safe',async()=>{
  __automodTest.reset();
  let deleteCalls=0,dmCalls=0;
  const guild={id:'g1'};
  const ctx={
    config:{invite:'https://discord.gg/ZUUQAH487w'},SEP:'---',
    embed:(t,d)=>({title:t,description:d}),
    channelId:(_g,key)=>key==='promotion'?'promo':'',
    isStaff:m=>!!m?.staff,
    automodDeletes:{mark(){}},
    log:async()=>{await new Promise(()=>{});},
    getDb:()=>({}),save(){},
  };
  const makeMsg=(i,{channelId='chat',staff=false,userId=null}={})=>{
    const member={id:userId||`u${i%10}`,staff,guild,
      send:async()=>{dmCalls++;}};
    return {id:`burst${i}`,guild,content:`join https://example.com/${i}`,
      author:{id:member.id,tag:`user${i%10}`},member,
      channel:{id:channelId,guild,parentId:'',isTextBased:()=>true,
        send:async()=>null},
      createdTimestamp:Date.now(),
      delete:async()=>{deleteCalls++;}};
  };
  const started=performance.now();
  const handled=[];
  for(let i=0;i<100;i++)
    handled.push(await automodModule.onMessage(
      makeMsg(i,{channelId:`chat${i%5}`}),ctx));
  const handlerMs=performance.now()-started;
  assert.ok(handled.every(h=>h===false));
  assert.ok(handlerMs<1000,`100 handlers took ${handlerMs}ms`);
  await new Promise(r=>setTimeout(r,50));
  assert.equal(deleteCalls,100);
  assert.ok(dmCalls<=10,`notice cooldown: ${dmCalls} DMs for 10 users`);
  const st=__automodTest.deleteScheduler.stats();
  assert.equal(st.deleted,100); assert.equal(st.pending,0);
  assert.ok(st.avgDetectionMs<5,`avg detection ${st.avgDetectionMs}ms`);
  assert.equal(await automodModule.onMessage(makeMsg(1000,{staff:true,userId:'staff1'}),ctx),true);
  assert.equal(await automodModule.onMessage(
    makeMsg(1001,{channelId:'promo',userId:'promo1'}),ctx),true);
  await new Promise(r=>setTimeout(r,20));
  assert.equal(deleteCalls,100);
  __automodTest.reset();
});

import templateReplyModule from '../src/modules/templateReply.js';
test('template reply: wired, fixed text only, cooldown, no AI',()=>{
  assert.equal(templateReplyModule.name,'templateReply');
  assert.equal(typeof templateReplyModule.onMessage,'function');
  const idx=readFileSync(new URL('../src/modules/index.js',import.meta.url),'utf8');
  assert.match(idx,/import templateReply from '.\/templateReply\.js'/);
  assert.match(idx,/templateReply\]/); // last in MODULES, after profile
  const src=readFileSync(new URL('../src/modules/templateReply.js',import.meta.url),'utf8');
  assert.match(src,/welcome to the server/); // welcome-reply template trigger
  assert.match(src,/I am the Desire bot/);
  assert.match(src,/COOLDOWN_MS = 60_000/);
  assert.doesNotMatch(src,/(?<![\w.])fetch\(|https?:\/\//); // no external brain (messages.fetch is Discord)
});

import {STATUS_ROTATION,STATUS_INTERVAL_MS,presenceAt,startPresenceRotation} from '../src/lib/presence.js';
test('status rotation: lines, 3min interval, streaming badge kept',()=>{
  assert.ok(STATUS_ROTATION.some(s=>s.includes('/help')));
  assert.ok(STATUS_ROTATION.some(s=>/streak/i.test(s)));
  assert.ok(STATUS_ROTATION.some(s=>/silent focus/i.test(s)));
  assert.ok(STATUS_ROTATION.some(s=>s.includes('discord.gg/ZUUQAH487w')));
  assert.equal(STATUS_INTERVAL_MS,3*60*1000);
  for(let i=0;i<STATUS_ROTATION.length;i++){
    const p=presenceAt(i);
    assert.equal(p.status,'online');
    assert.equal(p.activities[0].name,STATUS_ROTATION[i]);
    assert.equal(p.activities[0].type,1);
    assert.equal(p.activities[0].url,'https://twitch.tv/mykrwt');
    assert.ok(p.activities[0].name.length<=128);
  }
  assert.equal(presenceAt(STATUS_ROTATION.length).activities[0].name,STATUS_ROTATION[0]); // wraps
  // Applies first line immediately; stop() clears the timer.
  const seen=[]; const fake={user:{setPresence:(p)=>seen.push(p.activities[0].name)}};
  const rot=startPresenceRotation(fake,STATUS_INTERVAL_MS);
  assert.deepEqual(seen,[STATUS_ROTATION[0]]);
  rot.stop();
  const idx=readFileSync(new URL('../src/index.js',import.meta.url),'utf8');
  assert.match(idx,/startPresenceRotation\(c\)/);
});

test('streak card: panel image inside embed everywhere (da)',()=>{
  for(const f of ['streak.js','profile.js']){
    const mod=readFileSync(new URL('../src/modules/'+f,import.meta.url),'utf8');
    assert.match(mod,/streakFrameCardPng/);
    assert.match(mod,/image: 'attachment:\/\/streak-card\.png'/);
    assert.match(mod,/color: PANEL_COLORS\.streak/);
  }
  const streak=readFileSync(new URL('../src/modules/streak.js',import.meta.url),'utf8');
  assert.equal((streak.match(/PANEL_COLORS\.streak/g)||[]).length,2);
});

import {rankUpCardPng} from '../src/lib/playerCard.js';
import {announceRankUp} from '../src/modules/ranks.js';
test('rank-up card + announcement: mention, filled template photo',async()=>{
  const png=rankUpCardPng({username:'mykrwt',level:5,oldRank:'E',rank:'D',xp:240,xpNext:5880});
  assert.deepEqual([...png.subarray(0,8)],[0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]);
  assert.equal(png.readUInt32BE(16),1600);
  assert.equal(png.readUInt32BE(20),800); // rank-up panel
  assert.ok(rankUpCardPng({}).length>1000); // odd input still renders
  let sent=null;
  const ch={name:'﹒ranks',isTextBased:()=>true,send:async(p)=>{sent=p;return{id:'m1'};}};
  const guild={id:'g1',channels:{cache:new Map([['c1',ch]])}};
  const ctx={channelOf:()=>ch};
  const user={id:'u1',username:'mykrwt',
    displayAvatarURL:()=>'https://invalid.example/avatar.png'};
  const msg=await announceRankUp(guild,ctx,user,
    {oldRank:'E',rank:'D',level:5,xp:1390});
  assert.equal(msg.id,'m1');
  assert.equal(sent.content,'<@u1>'); // mention only, photo below
  assert.deepEqual(sent.allowedMentions,{parse:[],users:['u1']});
  assert.equal(sent.files[0].name,'rank-up.png');
  assert.ok(Buffer.isBuffer(sent.files[0].attachment));
  // Triggers wired: progress XP, quest reward, admin XP.
  for(const f of ['src/modules/levels.js','src/modules/game.js']){
    const src=readFileSync(new URL('../'+f,import.meta.url),'utf8');
    assert.match(src,/announceRankUp/,f);
  }
});

import {resetAllLevels,testRankData} from '../src/modules/levels.js';
test('level reset-all: XP 0, reward roles off, Rank E, nickname sync',async()=>{
  assert.deepEqual(testRankData(0),{oldRank:'E',rank:'D',level:5,xp:1387});
  assert.equal(testRankData(5,'S').oldRank,'A');
  const roles={lvl5:{id:'r5',name:'lvl 5'},lvl10:{id:'r10',name:'lvl 10'}};
  const rankRoles=['E','D','C','B','A','S','SS'].map(r=>({id:'rank'+r,name:'rank '+r}));
  const mkMember=(id,name,held)=>{ const m={id,displayName:name,nickname:name+' [D Rank]',
    user:{id,bot:false,tag:name+'#1'},
    guild:null,
    roles:{cache:new Map(held.map(r=>[r.id,r])),
      add:async(r)=>{m.roles.cache.set(r.id,r);},
      remove:async(r)=>{m.roles.cache.delete(r.id);}},
    setNickname:async(n)=>{m.nickname=n; m.displayName=n;}};
    return m; };
  const a=mkMember('u1','alpha',[roles.lvl5,rankRoles[1]]);
  const b=mkMember('u2','beta',[roles.lvl5,roles.lvl10,rankRoles[2]]);
  const roleCache=new Map(rankRoles.map(r=>[r.id,r]));
  roleCache.find=(fn)=>[...roleCache.values()].find(fn); // discord.js Collection
  const guild={id:'g1',ownerId:'owner',
    roles:{cache:roleCache},
    members:{cache:new Map([['u1',a],['u2',b]]),
      fetch:async()=>guild.members.cache}};
  a.guild=guild; b.guild=guild;
  const db={users:{u1:{xp:2000,seededFromRole:5},u2:{xp:9000},ghost:{xp:500}}};
  const ctx={getDb:()=>db,save:()=>{},log:async()=>{},
    roleOf:(g,k)=>roles[k]||null,
    user:(id)=>db.users[id]??={xp:0}};
  const r=await resetAllLevels(guild,ctx,'da#1');
  assert.equal(r.members,2);
  assert.equal(db.users.u1.xp,0); assert.equal(db.users.u2.xp,0);
  assert.equal(db.users.ghost.xp,0);
  assert.equal(db.users.u1.seededFromRole,undefined);
  assert.ok(!a.roles.cache.has('r5') && !b.roles.cache.has('r10'));
  assert.ok(a.roles.cache.has('rankE') && !a.roles.cache.has('rankD'));
  assert.ok(b.roles.cache.has('rankE') && !b.roles.cache.has('rankC'));
  assert.equal(a.nickname,'alpha [E Rank]');
  assert.equal(b.nickname,'beta [E Rank]');
});

import {cleanupRanksCard} from '../src/modules/ranks.js';
test('ranks cleanup: old pinned card deleted, announcements kept',async()=>{
  let deleted=[];
  const mk=(id,title,author='bot1')=>({id,author:{id:author},
    embeds:title?[{title}]:[],delete:async()=>{deleted.push(id);}});
  const card=mk('c1','Ranks'), ann=mk('a1',null), memberMsg=mk('m1','Ranks','u9');
  const ch={name:'﹒ranks',isTextBased:()=>true,messages:{
    fetchPins:async()=>({items:[{message:card}]}),
    fetch:async(arg)=>typeof arg==='string'?card:new Map(
      [['c1',card],['a1',ann],['m1',memberMsg]])}};
  const guild={id:'g1',channels:{cache:new Map([['r1',ch]])}};
  const db={ranks:{g1:'c1'}};
  const ctx={channelOf:()=>ch,getDb:()=>db,save:()=>{},
    client:{user:{id:'bot1'}}};
  assert.equal(await cleanupRanksCard(guild,ctx),1);
  assert.deepEqual(deleted,['c1']);
  assert.equal(db.ranks.g1,undefined);
});

test('per-panel embed colors; chat/news banners retired (da 2026-12-30)',async()=>{
  const {PANEL_COLORS,ENTRANCE_EMBED_COLOR}=await import('../src/lib/ui.js');
  const keys=['welcome','quest','questList','rankUp','levelUp','streak',
    'shop','guildInfo','topGuilds','leaderboard','supporter','help',
    'stats','coins','bump','intro','progress','guildInvite','cmds',
    'advice','helpForum','resources','partner','frame'];
  for(const k of keys) assert.equal(typeof PANEL_COLORS[k],'number',k);
  // Each picture its own color — no single shared stripe.
  assert.ok(new Set(Object.values(PANEL_COLORS)).size>=20);
  assert.equal(ENTRANCE_EMBED_COLOR,0x808080); // entrance stays grey
  const sticky=readFileSync(new URL('../src/modules/sticky.js',import.meta.url),'utf8');
  assert.doesNotMatch(sticky,/NEWS_BANNER_B64|CHAT_BANNER_B64/);
  assert.match(sticky,/RETIRED_BANNERS = \{ chat: 'chat-banner\.webp',\s+news: 'news-banner\.webp' \}/);
  assert.match(sticky,/removeRetiredBanner/);
  const assets=await import('../src/lib/cardAssets.js');
  assert.equal(assets.NEWS_BANNER_B64,undefined);
  assert.equal(assets.CHAT_BANNER_B64,undefined);
});
