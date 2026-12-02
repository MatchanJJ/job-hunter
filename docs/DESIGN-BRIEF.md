# Job Hunter — Design Brief

| | |
| --- | --- |
| Status | v1.0 · 2026-11-29 |
| Surfaces | Web (sign-up, settings, admin) · Telegram messages · Google Sheet |

## 1. What it should feel like

A friend who already did the boring part. People open the web app twice (sign-up, then the odd settings change) and live in Telegram every day. So the web pages should be **quick, calm and obviously safe** (they're pasting an API key and connecting Google), and the Telegram messages should be **scannable in two seconds** on a phone.

Three words: **clear, trustworthy, light.** Not corporate, and not playful to the point of feeling like a toy.

## 2. Audience realities

- Filipino CS/IT students and fresh grads, mostly on Android phones and often on mobile data. Pages must be light, about ≤ 150 KB JS on onboarding routes.
- Many have never made an API key. That step needs the most hand-holding.
- They're wary of "connect your Google account". Say exactly what the app can and can't touch.

## 3. Voice & copy

- Plain English, short sentences, second person ("you"). No jargon: say "AI key", not "LLM API credential"; "your sheet", not "spreadsheet resource".
- Say what happens next, with a time: "First matches arrive after tomorrow's 8 AM run."
- Errors say what went wrong **and** what to do: "That key didn't work. Copy it again from Groq."
- Times in Philippine time, 12-hour format ("8 AM", "8 PM").
- Money stays as the employer wrote it (e.g. "$600/month"). Never convert.

**Trust lines (use verbatim):**
- Under the Google button: "Job Hunter can only see the one spreadsheet it creates for you — not the rest of your Drive."
- Under the key field: "Your key is encrypted and only used to score jobs for you. Nobody can see it — not even the admin."
- Privacy page lead: "The admin can see whether your setup is working. The admin can't see your profile, your matches or what you applied to."

## 4. Visual direction (web)

| Token | Value |
| --- | --- |
| Layout | Single column, max width 480 px, centered; 16 px side padding on mobile |
| Type | System UI stack (`ui-sans-serif, system-ui, …`); base 16 px; headings 24/20 px semibold |
| Colors | Ink `#0F172A`, muted `#475569`, surface `#FFFFFF`, subtle bg `#F8FAFC`, border `#E2E8F0`, accent `#2563EB`, success `#16A34A`, warning `#D97706`, danger `#DC2626` |
| Radius / shadow | 12 px cards, 10 px inputs and buttons; one soft shadow on cards only |
| Color roles | Black and white carries the UI: primary buttons, selected tabs, progress, step markers and switches are ink on surface (near-black in light mode, near-white in dark). Blue is an accent only: links, focus rings, text selection, the score slider and value, small badges, and the example Telegram alert. Green, amber and red keep their status meanings |
| Buttons | Full width on mobile, 48 px tall, one primary per screen. Primary is ink with surface text; secondary is surface with a 1 px border |
| Dark mode | Follows the system (`prefers-color-scheme`), same hues adjusted for contrast |
| Icons | Emoji in Telegram only. On web, small inline SVG checks and warnings, no icon library |
| Accessibility | WCAG AA contrast, labels on every input, focus rings visible, errors announced (`aria-live`) |

The palette is a starting point. If Mark has a portfolio palette, swap the accent color and keep the rest.

## 5. Screens

Each onboarding screen has a progress label ("Step 2 of 4"), a title, one short line of explanation, the form, and one primary button.

**Landing `/`**
- Title: "Get job matches from OnlineJobs.ph, sent to your Telegram."
- Three bullets: "We check OnlineJobs.ph every morning" · "AI scores each job against your profile" · "Strong matches go straight to Telegram".
- Invite code field (pre-filled from `?invite=`), then the [Continue with Google] button, then the Google trust line.
- Footer: Privacy.

**Step 1 — AI key** (label "Step 1 of 4")
- Title: "Add your free AI key".
- A Groq / Gemini segmented control, with Groq preselected and badged "easiest".
- A key field (password type, with a show/hide eye), the key trust line, and the "How do I get a free key? (2 min)" link to `/help/llm-keys`.
- Button: [Test & save]. While testing: "Checking your key…".
- Below it: "+ Add a backup key (optional)" for the other provider.

**Step 2 — Profile & filters**
- Profile textarea, empty for new users, with a guide line above it ("In 3–6 sentences: your course and year, skills, 1–3 projects, hours (PH time), the roles you want, your minimum pay, and what you don't want.") and a filled-in example as its placeholder. While it's empty, a [Start from the template] button inserts this template:
  > I'm a [course/year] at [school]. Skills: [your stack]. Projects: [1–3 projects]. Available [X] hours/week, [days/times, PH time]. Looking for: [remote part-time / internship / junior] roles in [areas]. Minimum pay: [amount]. Not interested in: [e.g. cold calling, data entry].
- Keywords as chips (1–5), with the hint "Your first 2 keywords are always searched.", the placeholder "e.g. react, then press Enter", and tappable examples (react, web developer, python, wordpress, flutter, data analyst).
- "Hide jobs with these words in the title" as chips (0–20), with the placeholder "e.g. cold call, then press Enter" and tappable examples (cold call, sales agent, telemarket, appointment setter, data entry, customer service).
- A tapped example is added like a typed one and leaves the examples; the examples hide at the limit.
- Min score slider, 50–95, default 75, with the helper "75 = only strong matches get an instant alert. Everything still shows in your 8 PM digest."
- Button: [Save & continue].

**Step 3 — Google Sheet**
- Title: "Your tracker sheet". Body: "We'll create a 'Job Hunter' sheet in your Google Drive and keep it updated. Edits you make there will be overwritten — use the Telegram buttons to change a job's status."
- Button: [Create my sheet]. Then a ✓ "Sheet ready" with an [Open sheet] link and [Continue].

**Step 4 — Telegram**
- Title: "Connect Telegram". Body: "Tap the button, then press **Start** in Telegram."
- Button: [Open Telegram]. Status line: "Waiting for you in Telegram…", then ✓ "Linked as @ana".

**Done**
- Title: "You're set 🎉" (the only emoji on the web). Body: "Your first matches arrive after tomorrow's 8 AM run. Your digest comes at 8 PM."
- Links: Settings · Open my sheet.

**Settings, Admin:** layout as in `APP-FLOW.md` §5–6, as cards. A status pill on each card: green "Working", amber "Needs attention", grey "Not set".

## 6. Telegram message design

The parse mode is HTML. Each message leads with a bold title and keeps to one fact per line. No more than 2 emoji per message.

**Alert**
```
<b>Web Developer (React)</b>
⭐ 82 · strong
Part Time · $600/month · 20 h/wk
Matches React, Next.js; asks for 2 yrs experience.
⚠️ Red flags: unpaid trial
<a href="https://www.onlinejobs.ph/jobseekers/job/...">Open listing</a>
[ Applied ] [ Save ] [ Skip ]
```
After a tap, the keyboard is replaced with one disabled-looking button, "✓ Applied" (or "✓ Saved" / "✓ Skipped"), and the toast reads "Marked as applied".

**Digest (8 PM)**
```
<b>Today: 14 jobs scored</b>
1. <a href="…">Web Developer (React)</a> · 82
2. <a href="…">Python Automation VA</a> · 77
…
Use /top for the best of the week.
```
Empty day: "No new matches today — your next search runs at 8 AM."

**Weekly (Sunday 6 PM)**
```
<b>Your week</b>
Found 63 · Strong 9 · Applied 4 · Saved 3 · Skipped 11
<b>Keywords</b>
react — 21 jobs, 5 strong, avg 61
python — 14 jobs, 2 strong, avg 55
<b>Try</b> + "next.js", + "automation" · <b>Drop</b> − "intern"
(why: one line)
```

**Notices:** start with ⚠️, then one sentence on what broke, one on what still works, and a link to fix it. Admin alerts start with 🚨.

**Welcome after linking:** "Linked! I'll message you when a strong match shows up. First search: tomorrow 8 AM. Commands: /top /stats /pause /help".

## 7. Google Sheet design

- Tab `jobs`, header row frozen and bold, light grey header fill, filter turned on.
- Column widths: Title wide; Reasons and Red flags wrap. Link is a `=HYPERLINK(url,"Open")` formula.
- Conditional formatting on Score: ≥ 75 green, 50–74 amber, < 50 none. Status `applied` makes the row bold.
- Dates are written as `YYYY-MM-DD HH:mm` Asia/Manila.

## 8. Don'ts

- No dark patterns, and no fake urgency in alerts.
- Never show a full key or token, even to its owner (last 4 only).
- No marketing emails, and no messages except alerts, the digest, the weekly report, notices and replies.
- No images in Telegram messages. They're slow on mobile data.
