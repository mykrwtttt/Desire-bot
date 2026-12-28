# Desire Bot — Node.js (discord.js) for HostMyBot

Custom Desire bot: server ka sab kuch ek hi bot manage karta hai — welcome,
levels, automod, tickets, sticky, supporter, buddy, streak **aur real
music**. **Sab Desire ke liye hardcoded hai** — guild, channels/roles by
name, setup-on-boot. Sirf bot token host env/secret se aata hai; `/setup`
se owner kabhi bhi override kar sakta hai.
HostMyBot free default is 256MB RAM / 50% CPU / 512MB storage, so the stack
is kept light (see Music).

## Features (src/modules/, one file per feature)

- **welcome**: welcome/leave DM embed (Desire dark `#232428`, ━ separator)
  + log; autorole `member` + `updates` on join. Leave DM is best-effort
  (Discord may block DMs after leaving); the log always happens.
- **levels**: 15–25 XP/message, 60s cooldown, level-ups in #lvl, roles at
  lvl 5 / lvl 10 / lvl 25 (`mod`). `/level [user]`.
- **automod**: invite links, mention spam, flood, repeats (caps allowed).
  Flagged message delete + log. Staff exempt.
- **social**: `/ping`, `/daily` IST streak +25 XP,
  `/buddy set|show|remove` mutual accept.
- **tickets**: `/report [reason]` private channel (user + mod/admin + owner), grey
  close button, no panel, one open ticket per user.
- **sticky**: #intro + #pic sticky embeds, reposted (debounced).
- **supporter**: exact target — **50 messages in #help threads + 3 posts in
  #learn** = `supporter` role. `/supporter` progress.
- **music**: real playback, below.
- **setup** (owner only): `/setup show|channel|role|value|feature|xp-exclude|clear`
  — cmds/logs/lvl/help/learn/intro/pic/welcome/lounge/focus/ticket-category
  channels, member/updates/supporter/lvl5/lvl10/mod/admin roles, values
  (automod-delete, invite, owner-id, music queue/idle, supporter targets,
  daily-xp, xp-cooldown, sticky texts), feature on/off. Set na ho to
  channel/role name match fallback chalta hai (cmds, lvl, help, ...).

## Music

`/music play|join|pause|resume|skip|queue|nowplaying|loop|shuffle|remove|stop|leave`
(commands run in #cmds like everything else).

- `play <name>` = YouTube search; YouTube links and playlists work too
  (YouTube only — other links get a clean refusal)
  (playlist capped at 50, queue capped by `MUSIC_MAX_QUEUE`, default 100).
- Bot joins **your** voice channel, or **#lounge** if you're not in voice
  (`LOUNGE_CHANNEL_ID` env, else channel named `lounge`). **#focus stays
  silent** — music there is refused. Auto-leaves when the channel empties
  (60s) or the queue ends (`MUSIC_IDLE_LEAVE_SEC`, default 120).
- Stack, chosen light for 256MB: **yt-dlp** extractor (search + stream,
  YouTube; `scripts/fetch-ytdlp.mjs` fetches the latest standalone yt-dlp,
  the bgutil PO-token plugin, and the bgutil-pot provider binary on
  install) + **@discordjs/voice** + **opusscript** (wasm opus, no native
  build) + **ffmpeg-static** (transcode; prism-media finds it itself).
  No discord-player/play-dl — heavier, and play-dl's YouTube stream is
  currently broken. `node_modules` ≈ 112MB of the 512MB storage.
- Honest limits: YouTube can block datacenter IPs or change extraction —
  yt-dlp is the most maintained extractor, but if a song fails the bot
  skips/reports instead of crashing. Keep yt-dlp updated (reinstall).
  One stream at a time per server; no volume control (keeps CPU low).

## Adding upcoming features

1. Copy `src/modules/_template.js.example` → `src/modules/<name>.js`
   (hooks: `register`, `onMessage`, `onThreadCreate`, `onVoiceState`,
   `onCommand`, `onButton`; ctx = client/config/db/embed/roleOf/log/isStaff/isOwner).
2. Add one import + line in `src/modules/index.js`.
3. Add its slash definition in `src/lib/commands.js`.
Turn any feature off without code change: `DISABLE_FEATURES=music,sticky`.

## Setup (pehle ye karo)

1. Bot ko server me add karo, `normal bot` role do (roles it grants se
   upar rakho). Permissions: View/Send/Embed/Read History, Manage Messages,
   Manage Channels, Manage Roles, Connect + Speak (music).
   Developer Portal me **Server Members** + **Message Content** intents ON.
2. Host env me sirf `DISCORD_TOKEN` dalo (kabhi chat/files me ni).
3. Discord me owner `/setup show` chalao, fir jo channel/role name-match
   se ni mila wo `/setup channel ...` / `/setup role ...` se pick karo.
   `/setup value invite <link>`, automod delete chahiye to
   `/setup value automod-delete true` (pehle logs dekho).
4. Test: `/ping /level /daily /buddy /supporter` cmds me, `/report`
   ticket open/close, join/leave log, sticky intro/pic, `/music play`.
   Purane bots tab tak rakho jab tak har feature verify na ho; listing/bump
   bots kabhi mat hatao iske liye.

## GitHub Actions temp test (try karne ke liye)

Repo secret `DISCORD_TOKEN` add karo (Settings → Secrets and variables →
Actions; optional `OWNER_ID`), fir Actions tab → **temp-test bot** →
Run workflow → duration. Bot utni der online rahega, `/setup` wahi se
try karo. Ye permanent hosting ni hai: run khatam = bot offline, aur
`data/` save ni rehta, isliye setup/XP har run fresh hoga.

## HostMyBot deploy

Folder upload karo bina `node_modules/`, `bin/`, `.env`, `data/`.
Startup `src/index.js`, install `npm install`, Node ≥ 18, env me sirf
`DISCORD_TOKEN`. Baaki sab `/setup` se.

## Data

Stateless boot: server hi source of truth hai. Token daal ke naye host
pe chalao to rules/sticky embeds history scan se mil jate hai, levels
level-roles se seed hote hai, supporter counts help/resources forums
scan karke rebuild hote hai, open tickets channels se rediscover hote
hai. `data/db.json` sirf streak, buddy, warnings aur exact XP ke liye
chahiye; `data/config.json` /setup settings ke liye. Dono backup rakho,
par data kho bhi jaye to server setup dobara ban jata hai.
Music startup pe known YouTube video resolve karke self-test karta hai
aur result #bot-logs me bhejta hai; play/resolve har failure pe saare
clients aur format ladder (bestaudio/best -> best -> worstaudio/worst)
try karta hai.
Music queue is in-memory only (restart = queue clear, by design).

## Tests

```sh
npm test   # XP, automod, streak, buddy, supporter, commands, queue, music, setup
```

## Hardcoded Desire setup (2026-12-28)
Guild 1586045686862970973, channels/roles by name, invite, bump sticky — sab hardcoded.
Naye host pe: files copy karo, sirf `DISCORD_TOKEN` set karo. Bot boot pe khud
setup-on-boot chalata hai: missing 《 category 》/channels/roles banata hai, topics,
permissions, slowmode (progress+bump 5s), forum tags/guidelines, order fix karta hai.
Kuch delete ni karta, dobara chalana safe hai.
GitHub Actions temporary hosting: `.github/workflows/desire-bot.yml`
(schedule har 6 ghante, ek run ~5h50m, data actions/cache me persist).
Bot invite permissions chahiye: Manage Channels, Manage Roles, Manage Messages,
Send Messages, Embed Links, Attach Files, Read Message History, Connect, Speak.
Developer Portal intents: Server Members + Message Content ON.

## Music / YouTube bot-check

Datacenter IPs (GitHub Actions) often get YouTube's "Sign in to confirm you're not a bot". YouTube only, via yt-dlp, no cookies: the bot spawns the bundled bgutil PO-token provider on `127.0.0.1:4416` at startup (plugin in `bin/yt-dlp-plugins`, both fetched latest on postinstall; `POT_PROVIDER_URL` overrides with an external provider), rotates player clients `web -> mweb -> android_vr -> tv_downgraded -> web_embedded` on bot-check/403, uses `--js-runtimes node` and `--impersonate chrome` on the standalone binary, and checks for a yt-dlp nightly update at startup. If every client fails, members get a clean English error embed and the raw error goes to #bot-logs. A hard-flagged IP may still block YouTube itself — a PO token helps traffic look legitimate, it does not guarantee bypassing the check.
