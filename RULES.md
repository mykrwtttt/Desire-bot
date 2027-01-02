# Desire — System Rules

The complete rulebook for the Desire Discord server and its bot.
Every system, exactly as it works. If code and this file ever
disagree, this file is what the system is supposed to do — fix
the code, or change this file first with the owner's approval.

Desire is a self-improvement community: **fun and friends
first, self-improvement second.** Build your streak, make
friends, level up together — post one progress photo a day,
earn XP, rank up. There is no quest system (removed by the
owner, 2027-01-02).

---

## 1. Timezone system

Every time in the bot follows the member's own timezone.
Members never set anything.

- The bot reads the member's timezone automatically from their
  onboarding country/continent role (for example: India →
  India time, Europe → Berlin time, North America → New York
  time, Japan → Tokyo time).
- If no country/continent role matches, the default timezone
  is **India time (IST, Asia/Kolkata)**.
- The timezone is re-read from roles whenever the member is
  active, so changing the onboarding role changes the timezone.
- Everything below uses this timezone: streak day, midnight
  reset, midnight grace, and XP day.

## 2. Progress photos

- Post a photo in the progress channel: it counts for your
  streak, earns XP (below), and gets a ✅ reaction. That is
  all — no tasks, no matching, no bonus, no penalty.
- The progress channel is photo/video only; other messages
  are deleted for everyone and the sender gets a simple DM.
- Interest/goal roles from onboarding are plain roles.
  Members may change them; the bot never locks or reverts
  them, and they do not affect XP, streak, or rank.
- A photo in the first 2 hours after the member's midnight
  still counts for the previous day if that day had none.

## 3. XP and ranks

- XP comes only from progress photos. Chat gives no XP.
- Progress-photo XP pays once per member's day, 15–25 XP,
  on the first counted progress photo of the day. Later
  photos that day pay no XP.
- Missing a day never takes XP away. There is no penalty.
- Rank comes directly from XP. There are no levels.

| Rank | XP needed |
| --- | --- |
| E | 0 |
| D | 1,150 |
| C | 7,030 |
| B | 33,925 |
| A | 126,825 |
| S | 386,080 |
| SS | 1,192,550 |

- Rank E is given automatically on join. Rank shows in the
  member's nickname as `[E Rank]` and as a rank role; both
  sync automatically whenever XP changes.
- Rank-ups are announced in the ranks channel — that channel
  is only for rank-up announcements.

## 4. Streak

- The streak counts days with a **photo** in the progress
  channel (photo/video only, see section 2).
- First counted photo of the member's day moves the streak
  Day N → Day N+1 and shows the streak card once (it deletes
  itself after 30 minutes so the channel stays clean).
- Best streak is always saved, whatever happens.

### Streak rescue week

- A missed day does **not** break the streak. It is held for
  a **7-day rescue window**.
- One progress photo inside those 7 days continues it:
  Day N → Day N+1.
- After the full week with no photo, the next photo restarts
  at Day 1. Best streak stays saved either way.
- The streak stays visible all week and only reads 0 after
  the week ends.

### No streak DM alerts

- The rescue hold is silent. The bot sends **no streak DM
  alerts of any kind** — no rescue nudges, no
  streak-will-break warning (owner, 2027-01-02).
- Welcome/leave DMs are not streak alerts and stay.

## 5. Profile and leaderboards

- `/profile` shows the hunter card: avatar, name, rank,
  streak, and XP bar.
- `/leaderboard` shows the top 5 members by XP, with the
  viewer's own position in the footer. No pagination.
- `/streak leaderboard` shows the top 5 current streaks on
  the Saitama panel, same shape, viewer's position in the
  footer. Names and day counts are one uniform size on every
  row; huge counts stay fully visible, long names end with …

## 6. Commands

Exactly 10 slash commands. Commands belong in the commands
channel only; bumps belong in the bump channel.

Member: `/profile`, `/leaderboard`, `/streak`
(show / leaderboard), `/help`, `/report`.

Staff: `/warn` (give / show / clear), `/ban` (ban / unban),
`/timeout` (set / remove), `/purge <amount>` (delete that many messages in the channel).

Admin: `/xp` (add / remove / set / reset-all).

Paired actions live as sub-options inside one merged command,
never as separate commands. There are no prefix commands.

## 7. Server shape

- Categories are bold (`~ 𝗯𝗼𝗹𝗱`), channels are `﹒name`.
- The entrance channel sits uncategorized on top and holds
  rules, guide, and tickets in one pinned embed. The rules
  text never changes without the owner.
- Start: news, intro, ranks, bump. (The quest channel
  was deleted by the owner, 2027-01-02.)
  Social: chat, cmds.
  Self improvement: progress, advice, help, resources, partner.
  Voice: lounge, focus (silent study; screen-share allowed).
  Staff: mod-logs, join-logs, bot-logs, storage.
  Tickets: empty until a ticket opens.
- Every channel's permissions follow its purpose: harmless
  things (reactions, external emoji, threads in chat, voice
  features) stay allowed for everyone; only real spam,
  clutter, or abuse is gated. Links are allowed for anyone in
  help, partner, resources, and advice, and blocked elsewhere.
- Creating, deleting, or renaming roles/channels and changing
  permissions or onboarding is done manually by a human in
  Discord settings — never by bot code. The bot never creates
  roles or channels for setup; it only reports missing ones.
  (Ticket channels opening/closing and the nickname rank
  suffix are features, not setup.)

## 8. Cards, banners, and embeds

- One format per message: never an embed and a photo repeating
  the same words. The banner carries the title, the embed
  carries the words.
- Dark textured artwork, very little but very big text,
  readable on a phone. A big, popular anime character whose
  story matches the purpose, never depressed-looking.
- Card text never crosses its border or box.
- Every embed uses one uniform dark grey colour.
- All member-facing text is clean, professional English.
- Final banners and panels are archived in the storage
  channel. Retired images are never reused.
- New designs are shown as previews first and only installed
  after the owner approves them.

## 9. Other bot systems

- **Welcome/leave:** join gets a mention, the JOIN THE GAME
  card, and a join DM; leave gets an embed-only DM with a
  rejoin link.
- **Automod:** blocks spam and disallowed links outside the
  link-allowed channels.
- **Tickets:** `/report` and the entrance button open a
  private ticket channel; closing removes it. No transcripts
  are saved.
- **Help and partner forums:** posts get guided replies and
  helper roles (mentor, partner guide) for real contributions.
- **Supporter:** automatic role for members who support the
  server (for example by bumping/voting).
- **Sticky messages:** key channel notes stay pinned at the
  bottom where set.
- **Ping roles:** exactly four — updates, events, partnership,
  chat revive.
- **Logs:** only mod-logs, join-logs, and bot-logs.
- **Listings:** quiet routine bumps/votes only (DISBOARD,
  Discord.me, Top.gg). No outreach spam, no fake members or
  fake activity, no impersonation, ever.

## 10. Change rules

- Every change to Desire is written down here (or in the
  owner's memory files) in the same turn it is made, and is
  then frozen: it does not change again until the owner says
  so. If something saved looks wrong later, ask the owner
  instead of silently changing it.
- Bot code is only ever edited from a fresh copy of the
  GitHub main branch, and only the intended files change in
  each push.
- Features the owner rejected stay out unless he asks again:
  the quest system and streak DM alerts (removed 2027-01-02),
  guilds, coins/shop, profile editing, translate, template
  replies, verification/captcha, anti-raid, temp voice,
  reminders, suggestions, starboard, auto-threads, birthdays,
  backups/alerts.
