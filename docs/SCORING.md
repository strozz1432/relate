# How the scores are calculated

The scoring algorithm lives in `src/lib/scoring/algorithm.ts`. It is deterministic: the AI never
sets a score. The AI extracts evidence from the messages (with message references), and this
algorithm turns that evidence into numbers. The same evidence always gives the same scores, and
every point of movement is stored as a "factor" that the app shows under "Why it moved".

## Inputs

For each calendar day between the first and last analysed message:

1. **Daily evidence** from the AI: for each of the seven metrics, either nothing, or a whole number
   from -3 to +3 with a one-sentence note. Most ordinary days leave most metrics empty.
2. **Significant events** on that day (AI-detected or added by you), each with a category,
   severity 1 to 5, confidence 0 to 1, and an evidence type.
3. **Message count** for the day, counted directly from the import.

## The seven metrics

Each metric starts at 65 and normally runs from 0 to 100. It can go past 100, up to 110, when things
are exceptionally good for a sustained stretch; the app marks that with a flame.

| Metric | What raises it | What lowers it |
| --- | --- | --- |
| Affection | Love, warmth, compliments, care | Coldness, affection withheld |
| Trust | Openness, kept promises, nothing going wrong | Suspicion, broken promises, alleged lies |
| Communication | Engaged, responsive conversation | One-word replies, dodging, silence |
| Calm (conflict, inverted) | Calm days, conflict handled well | Hostility, escalation, open conflicts |
| Emotional connection | Intimacy, support, shared plans | Withdrawal, feeling unheard |
| Repair (reconciliation) | Apologies, forgiveness, fixes | Conflicts left unresolved |
| Intimacy | Flirting, desire, sexual talk both enjoy | Reaching for it and being earnestly turned away |

The overall score is a weighted average: affection 18%, trust 18%, connection 18%,
communication 13%, calm 13%, repair 10%, intimacy 10%.

## Step 1: daily evidence pulls a metric toward a level

Each strength of evidence has a target level:

| Evidence | +1 | +2 | +3 | -1 | -2 | -3 |
| --- | --- | --- | --- | --- | --- | --- |
| Target | 74 | 88 | 108 | 50 | 36 | 20 |

A day's evidence closes part of the gap between the metric and that target:

```
move = 0.12 x volume x recurrence x (target - current)
```

- Positive evidence only ever raises a metric and negative evidence only ever lowers it. A string
  of +2 days settles near 88; only sustained +3 days carry a metric past 100.
- **volume** = sqrt(messages that day / 20), kept between 0.25 and 1. Three messages count for
  less than fifty.
- **recurrence** applies to negative evidence only, and is how a one-off is told apart from a
  pattern. It looks at the previous 14 days for the same metric: no earlier negative day gives
  0.45 (isolated), one gives 0.8, two or more gives 1.2 (recurring).

So the worst possible single day, on a metric at 80, moves it by at most
0.12 x 1 x 0.45 x (20 - 80) = -3.2 points on that metric, and well under 1 point on the overall score.

## Step 2: significant events add a bounded impulse

Each event category has fixed effects, listed in `EVENT_EFFECTS`. For example an argument is
calm -6, communication -2, connection -2; a reconciliation is repair +11, calm +8, connection +5,
trust +4. Those are the values at severity 5, confidence 100%, stated directly. The actual effect
is scaled:

```
points = base x (severity / 5) x confidence x evidence factor
```

| Evidence type | Factor |
| --- | --- |
| Stated directly, or added by you | 1.0 |
| One person's allegation | 0.4 |
| The AI's interpretation of tone | 0.3 |
| Hypothetical discussion | 0.1 |
| Joke | 0 |

An unconfirmed suspicion therefore moves trust well under half as much as an admitted fact, and a
joke about cheating moves nothing. Near the ends of the scale the effect shrinks further
(multiplied by headroom / 40, capped at 1), so no single event can push a metric off the scale.

## Step 3: unresolved conflict persists, repair gives some back

An argument, serious disagreement, breakup discussion or boundary violation of severity 4 or more
(with confidence x evidence factor of at least 0.4) opens a conflict. While it is open:

- calm loses 0.25 and repair loses 0.15 each following day, for up to 6 days;
- an apology closes open conflicts of severity 4 or less and returns 40% of the calm they cost;
- a reconciliation closes all open conflicts and returns 60%;
- a conflict that reaches 6 days without either expires with a one-off repair penalty of 1.

## Step 4: silence

From the third consecutive day without any messages, communication loses 0.6 per day, up to 12
points per silence.

## Step 5: things settle

Hard moments fade. On a day with messages, if there has been no negative evidence or negative
event for a metric in the previous 7 days (and, for calm, no open conflict), the metric closes 6%
of its gap to a resting level: 85 for calm, 82 for trust, 68 for affection, communication,
connection and repair, 65 for intimacy. Calm and trust rest highest because they are mostly shown
by nothing going wrong. This only ever raises a metric, and does not apply during the first 7 days
of the history.

## Corrections

Dismissing an event, changing its category, severity or evidence type, or adding your own event
re-runs the whole calculation immediately. A dismissed event has no effect.

## What the scores are not

They are an informed summary of one chat history. They cannot see calls, time spent together, or
anything said elsewhere, and they depend on an AI's reading of tone, which can be wrong. The app
shows the evidence behind every number so you can check it.
