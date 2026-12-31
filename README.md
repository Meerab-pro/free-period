# Free Period

Mark when you're busy. Send the link. It finds when your group is **actually
free** — and when there is no such time, it says so instead of inventing one.

Built for Cosmo Hacks 2026 (Tech for Student & Community Life).

**Live:** https://meerab-pro.github.io/free-period/

## There is no server

The whole group's week is packed into the link itself. Each person's week is
210 half-hour slots (07:00–22:00, seven days) stored as one bit per slot — 27
bytes — base64url'd into the address bar.

So there is **no account, no database, no login and nothing to leak**. Nothing
anyone types is sent anywhere. It works offline, and it will still work in a
year because there is no service behind it to shut down.

The trade-off is real and the app says it out loud: whoever holds the link can
see the group's busy times, and there is no way to take it back, because there
is nothing central to delete it from.

## How it picks a time

For every half hour of the week it counts how many people are busy. A gap is a
run of consecutive half hours, **within a single day**, where that count is
zero — blocks never run past midnight, because nobody means that when they ask
when you're free.

The first version ranked gaps longest-first. That is true and useless: it
answered "Sunday 07:00–22:00, 15 hours", which nobody meets in. So you now say
how long you need, and the headline is the **soonest block that fits**. The
longest shared gap is still reported, just not pretended to be the answer.

Ties break on position in the week, so the same group always gets the same
answer rather than one that depends on who typed their name first.

## What it refuses

- **One person is not a group.** With a single week filled in there is nothing
  to intersect, so it says that rather than showing you your own free time back.
- **When nothing works, it says nothing works.** It will not quietly shorten the
  meeting or drop somebody to manufacture an answer. It shows the closest blocks
  where exactly one person is busy, **names them**, and says how much of the
  block they'd have to give up — so the group decides, not the app.
- **If even that is impossible** — more than one person busy in every block — it
  offers nothing at all and says so.

## Known limits

One repeating week. No dates, holidays or one-off events. **No time zones** —
everyone's grid means their own local clock, so a group spread across time zones
gets an answer that is wrong for someone. Groups cap at 12 people to keep the
link short enough to send.

## Running it

```
python3 -m http.server 8000
```

Tests:

```
node --test tests/
```

30 unit tests covering the link packing and unpacking, damaged links, names
containing the separator characters, blocks that must not cross midnight, the
soonest-that-fits ranking, and every case where it is meant to refuse. Plus 50
headless-browser checks across two screen sizes, including a full two-person
flow through a shared link.

Two bugs the tests caught, both real:

1. A name containing a `.` split one person into two, because people are
   separated by `.` in the link and `encodeURIComponent` leaves dots alone.
2. Saving a second person on the same device **overwrote the first**, because
   the match fell back to "whoever I am" before checking the name.

## Honest credits

Plain HTML, CSS and JavaScript. No framework, no build step, no dependencies.
The idea and the code were produced with AI assistance (Claude Code). No user
testing has been done.
