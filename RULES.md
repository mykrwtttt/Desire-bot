# Desire — System Rules

The complete rulebook for the Desire Discord server and its bot.
Every system, exactly as it works. If code and this file ever
disagree, this file is what the system is supposed to do — fix
the code, or change this file first with the owner's approval.

Desire is a gamified self-improvement server: **build your
streak, make friends, level up together.** One loop drives
everything — do your daily quest, post proof, earn XP, rank up.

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
- Everything below uses this timezone: quest posting, quest
  day, streak day, midnight reset, proof grace, XP day, and
  streak-rescue DMs.

## 2. Daily quest

- Each member's quest list is built from the goal roles they
  picked in onboarding. There are 8 goals: **study, workout,
  business, coding, reading, habits, language, art.**
- Goals are locked after onboarding. A member changing their
  own goal roles gets reverted automatically. Only staff can
  change goals, with `/quest-change`, which updates the locked
  goals and the roles together.
- The quest message is posted in the quest channel **just
  after midnight in the member's timezone**, so they get the
  whole day to finish it. `/quest` in the commands channel
  shows the same list any time.
- Every task is home-doable and provable with one photo.
  Workout tasks are home bodyweight. No task requires a phone
  rule (no "no scrolling" tasks).
- Quest length grows with rank (roughly: E 2h, D 2.5h, C 3h,
  B 3h50m, A 4h20m, S 5h10m, SS 6h of work).
- A quest first opened at 8 PM or later in the member's
  timezone is a grace day: no missed-day penalty that night.

### Ticking tasks and quest XP

- **No proof, no XP.** Each photo task ticks when the member
  posts a matching proof photo in the progress channel,
  captioned with the task name. The photo is checked against
  that member's actual task for the day; a match reacts ✅ and
  ticks the task, a mismatch reacts ❌ with a short reason.
- Help and focus tasks tick by themselves when done.
- Finishing the whole list pays a completion bonus on top of
  the per-task XP. XP is the only currency — no coins, no shop.
- Proof posted in the first 2 hours after the member's
  midnight still counts for the previous day if that day was
  unfinished.
- Deleting a proof message un-ticks the task and takes its
  XP back.

### Missed days

- Missing everything for a day costs **-20 XP** (never below 0).
- Doing even one task avoids the penalty.
- The first/grace quest day has no penalty.

## 3. XP and ranks

- XP comes from quests and from progress photos. Chat gives
  no XP.
- Progress-photo XP pays once per member's day, 15–25 XP, at
  a hidden point later in the day. Daily XP gain is capped.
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
  channel. That channel is photo/video only; other messages
  are deleted for everyone and the sender gets a simple DM.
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

### Rescue DMs

Exactly three DMs inside the rescue week — never daily spam.
They are sent at **8 PM in the member's timezone**, on rescue
day 1, day 4, and day 7 (the final day). Each DM carries its
banner image and the member's real streak, best, and deadline
— no placeholder numbers. A closed DM is never retried.

1. **Day 1 — "STILL ALIVE"** (Saitama banner)
   > Hey. No proof from you today — yet.
   >
   > Your N-day streak is being held for you, not broken. One
   > progress photo and it becomes **Day N+1**.
   >
   > You have until **the deadline**. No rush tonight, just do
   > not disappear.

2. **Day 4 — "GETTING COLD"** (Todoroki banner)
   > N days of showing up, and now silence?
   >
   > It is still yours. One small proof photo brings it back
   > to **Day N+1** — it does not need to be a perfect day,
   > just a real one.
   >
   > Save it by **the deadline**.

3. **Day 7 — "LAST CHANCE"** (Luffy banner)
   > This is it. Your **Day N** streak is gone forever after
   > midnight.
   >
   > One photo before then and it lives on at **Day N+1**.
   > That is all it takes.
   >
   > Your best streak of **B days** stays saved either way —
   > but this one does not have to end tonight.

(The progress channel is a clickable mention in the real DM.)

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

Exactly 12 slash commands. Commands belong in the commands
channel only; bumps belong in the bump channel.

Member: `/quest`, `/profile`, `/leaderboard`, `/streak`
(show / leaderboard), `/help`, `/report`.

Staff: `/warn` (give / show / clear), `/ban` (ban / unban),
`/timeout` (set / remove), `/purge <amount>` (delete that many messages in the channel).

Admin: `/xp` (add / remove / set / reset-all),
`/quest-change`.

Paired actions live as sub-options inside one merged command,
never as separate commands. There are no prefix commands.

## 7. Server shape

- Categories are bold (`~ 𝗯𝗼𝗹𝗱`), channels are `﹒name`.
- The entrance channel sits uncategorized on top and holds
  rules, guide, and tickets in one pinned embed. The rules
  text never changes without the owner.
- Start: news, intro, ranks, bump, quest.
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
  guilds, coins/shop, profile editing, translate, template
  replies, verification/captcha, anti-raid, temp voice,
  reminders, suggestions, starboard, auto-threads, birthdays,
  backups/alerts.
