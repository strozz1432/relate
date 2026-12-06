# Relate

Import the chat between two people from Telegram, WhatsApp, Instagram or TikTok and see how the
relationship developed over time: a health score with seven underlying metrics, the significant
events, and the messages behind every claim. Chats from several apps can be combined into one
timeline. Understands Russian, English and mixed-language chat in context.

Self-hosted: you run it on your own computer or server, and your messages stay in your own
database, encrypted.

## Run it

Requires Node 20+.

```bash
npm install
cp .env.example .env.local   # then add your Anthropic credentials, see below
npm run dev                  # http://localhost:3000
```

For production: `npm run build && npm start`.

### How the app reaches Claude

The AI analysis, the AI Analyst and written reports run on the server, by one of two routes:

- **Claude Code (no API key).** If the Claude Code program is installed and signed in on this
  computer, the app calls it directly and uses that account, for example a Claude Max plan.
  Requests count against the plan's usage limits. This route is for running the app yourself on
  your own machine, not for hosting it for other people.
- **Anthropic API.** Set `ANTHROPIC_API_KEY` in `.env.local`, or sign in once with
  `ant auth login`. The key is only read on the server and never reaches the browser. When a key
  is present this route is used.

**Each bubble pays for itself.** A "love bubble" is one relationship, owned by one account and
shared with whoever that account invites. Its owner saves their own key under Settings > AI
access; it is checked, stored encrypted and used for everything read in that bubble. The key
can be for:

- **Claude**: an Anthropic API key, or a Claude subscription token from `claude setup-token`.
- **Another AI service**: OpenAI, Google Gemini, OpenRouter, xAI Grok, DeepSeek, Mistral or Groq.
  You paste the key, the app lists the models that key can use, and you pick one. These are
  reached over the common chat-completions protocol (`src/lib/analysis/providers.ts`).

The server's own credentials (the two routes above) are used for one account only: the first
one created on the server, which is the person running it. There is no setting that shares
them. Everyone else is asked for their own key when they create their bubble and cannot create
one without it, so opening sign-up to other people never spends your credits. Permission to send message text names the company it goes to, and is asked again
if a bubble switches to a different company.

The prompts and the scoring were built and tuned with Claude. Other models get the same
instructions and their output is checked against the same schema, but weaker models read tone
less well. The client for other services is tested against a stand-in server, not yet against
every service listed.

With neither, the app still runs: you can import, browse, and load the demo conversation, and the
screens that need the AI say so.

Before a run you choose how carefully to read: Fast (Haiku), Balanced (Sonnet) or Thorough
(Opus), with a time estimate for each. Through Claude Code the default is Fast for the analysis
and Balanced for the analyst and reports; through the API the default is Thorough. `AI_TIER`
overrides the default. See `.env.example` for the other switches.

## Using it

1. Create an account, connect your AI key (a bubble cannot be created without one, see above)
   and answer the setup questions.
2. On **Import**, choose the export from the app you use, pick the chat and say which participant
   is you. Or load the demo conversation. Each app's steps are on the Import page:
   - **Telegram**: the folder or `result.json` from "Export chat history" (JSON or HTML).
   - **WhatsApp**: the `.zip` or `.txt` from "Export chat" (iPhone or Android, without media).
   - **Instagram**: the `.zip` or folder from "Download your information" (Messages, format JSON).
   - **TikTok**: the `.zip` or `user_data` file from "Download your data" (Direct messages, JSON).

   Importing a second app into the same bubble adds it: messages from all apps are put in time
   order and read as one conversation. Importing the same chat again brings it up to date.
3. Start the analysis. It reads the history in chronological batches and can be stopped and
   resumed. Re-importing a newer export only analyses the new days.
4. Explore **Overview**, **Timeline**, **AI Analyst** and **Reports**.

The graph is striped with **stages**: after a reading, the AI looks through the events already
found for moments the couple's status changed (friends, dating, exclusive, engaged, married, a
break) and marks a stage from each one until the next. Ups and downs in mood are not stages, and
finding none is a normal result. It is not shown messages for this. Stages are an interpretation:
each can be removed, and detection can be run again (`src/lib/analysis/stages.ts`).

**Private thoughts** are worries one person writes for themselves. They are locked with a second
password: the key is derived from it and never stored, so the text cannot be read by the partner,
from the database, or by whoever runs the server, and a forgotten password cannot be recovered
(the thoughts can only be erased). Each thought lowers the score on its day and fades over a week.
Everyone in the bubble sees that dip; only the author sees a marker on it, which opens with the
password. The author can ask the AI for help with one thought; only that thought is sent
(`src/lib/thoughts.ts`, `src/lib/analysis/thought-help.ts`).

Every page also has the bubble's **heart**: a small character that floats on the page, can be
dragged anywhere and laughs when pressed. It starts as a baby and grows into a toddler and a kid
through every scored day of the history, shrinks back after hard stretches, and can be named and
dressed from the menu that appears on hover. Its size is computed from the daily scores
(`src/lib/pet.ts`), not stored, so it always agrees with the graph. The drawings are in
`public/heart/`.

## What is real and what is not

- The app reads **export files**. It never signs in to Telegram, WhatsApp, Instagram or TikTok,
  and it has no live connection to WhatsApp, Instagram or TikTok: those give apps no way to read
  personal chats, so they are brought up to date by importing a newer export.
- The one live source is the optional **Telegram bot** (Settings): if you connect your own bot
  through Telegram Business, Telegram passes it new messages from the chats you allowed, the app
  keeps the one chat you pick, and reads the new days once a day. It needs `TELEGRAM_BOT_TOKEN`.
- The WhatsApp reader is tested on made-up iPhone and Android exports in English, Russian and
  German date formats. The Instagram and TikTok readers follow those apps' documented download
  formats and are tested on made-up files only; if a real download does not import, please open
  an issue with the file's structure (not your messages).
- The **demo conversation** is synthetic and comes with a hand-written analysis
  (`src/lib/demo`). It is labelled as demo data on every screen. Its scores are still produced by
  the real scoring algorithm.
- Nothing else is hardcoded. With no analysed data the dashboard says so instead of showing
  placeholder numbers.
- Voice messages are analysed only if the export carries a transcript for them, which Telegram's
  own export does not. WhatsApp, Instagram and TikTok exports never carry one.

## How it works

```
src/lib/importers/   chat sources -> normalised messages (Telegram, WhatsApp, Instagram, TikTok)
src/lib/store.ts     data layer: every query is scoped to one account's conversation
src/lib/analysis/    AI: batch analysis engine, prompts and schema, AI Analyst, clients for Claude and other services
src/lib/scoring/     deterministic scoring algorithm (documented in docs/SCORING.md)
src/lib/reports/     weekly and monthly reports
src/lib/insights.ts  deterministic period summaries shared by dashboard, reports and analyst
src/app/api/         HTTP API
src/app/(app)/       the signed-in screens
src/components/      interface
```

**Analysis pipeline.** Days that need analysis are grouped into chronological batches (up to 400
messages, 30,000 characters or 20 days), and several batches run at once. Each request carries
the running notes of the latest earlier batch that has finished, plus the last few messages
before it, so context carries across the whole history. The
model returns, per day, evidence for each metric (-3 to +3 with a note), tones and behaviours,
plus significant events; every event and behaviour must cite message ids, and anything citing a
message that was not in the batch is discarded. Results are stored per batch, so a run can be
stopped, resumed, or continued after a later import.

**Scores.** The AI does not set scores. A fixed algorithm turns the evidence into the seven metrics
and the overall score, and records the reason for every movement. See
[docs/SCORING.md](docs/SCORING.md).

**Sensitive conclusions.** Events carry an evidence type (stated directly, one person's
allegation, hypothetical, joke, or the AI's interpretation) and a confidence. Allegations and
interpretations count half, jokes count nothing. Possible dishonesty, infidelity discussions,
breakup talk and boundary violations are always flagged for your review, and every event can be
corrected or dismissed, which recalculates the scores at once.

## Privacy and security

- **Storage:** a SQLite database in `./data` (set `DATA_DIR` to move it). Message text, event
  explanations, day summaries, score explanations, reports and analyst threads are encrypted with
  AES-256-GCM. The key comes from `DATA_ENCRYPTION_KEY`, or is generated into
  `data/encryption.key` on first run. Keep the key out of backups of the database, and do not
  lose it: without it the data cannot be read.
- **Accounts:** email and password, hashed with scrypt. Sessions are random tokens stored hashed,
  in an HttpOnly, SameSite cookie. State-changing requests from other origins are rejected.
- **Access:** each account owns one bubble; all queries are scoped to it. Other accounts see a
  bubble only if its owner invited them with a link (view only, or able to edit), and the owner
  can remove them. Accounts confirm they are 18 or older.
- **Sent to the AI service (Anthropic unless the bubble connected another):** only when you start an analysis, ask the analyst a question or have a
  report written, and only after you tick the consent box: the relevant message text, both first
  names and your setup answers. Not sent: email, password, account identifiers from the chat apps.
- **Deleting:** Settings can delete the conversation (messages, analysis, events, scores, reports,
  analyst threads) or the whole account. Rows are removed and the database file is compacted.
- Only import conversations you have the right to analyse. The app never accesses anyone's
  account on any chat app.

## Limits to know about

- The analysis runs inside the Node server process. Use `npm start` on a normal server; on a
  serverless host the background job would be cut off (it resumes, but a queue would be the
  proper fix).
- SQLite and local accounts keep it self-contained. To move to Postgres/Supabase, replace
  `src/lib/db`, `src/lib/store.ts` and `src/lib/auth`; nothing else touches SQL.
- Reports are written on request. The only scheduled work is the daily reading for bubbles
  that use the Telegram bot.
- Message search in the AI Analyst is exact substring matching, not semantic search.

## Running it for other people

Set these in `.env.local` on the server (see `.env.example`):

- `SIGNUP_MODE=invite` limits new accounts to the first one and people holding an invite link.
  Leave it unset to let anyone register; they bring their own Claude key (see above).
- `COFFEE_URL=https://...` shows a "Buy us a coffee" link in the header.
- Put the app behind HTTPS (for example with Caddy) and keep `data/` out of anything public.

This is a tool for looking at your own relationship. It is not therapy, and its reading of a
chat can be wrong: every event can be corrected or dismissed, and scores recalculate.
