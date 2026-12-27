# Script Engine

The script engine lives in:
- `src/main/services/scriptGenerator.ts` — planning, generation, rule checker, rewrite loop, sentence-level shortening, enhancement, and language adaptation
- `src/main/services/scriptDna.ts` — 7 story formulas, niche detection (`detectNiche`), and least-recently-used rotation (`pickLeastRecent`)
- `src/main/services/scriptNiches.ts` — additional niche guides (7 more beyond grooming & car detailing)
- `src/main/services/scriptCtas.ts` — 10 closing comment CTA shapes, 12 follower bet shapes, and 28 turn phrases
- `src/main/services/scriptExamples.ts` — 3 original reference story scripts (`grooming`, `car_detailing`, `woodcarving`)

---

## End-to-End Flow

### 1. Word Budget & Speaking Speed
`wordRange(durationSec, wordsPerSec)` computes:
- `full = durationSec * wordsPerSec`
- `max = Math.floor(full * 0.97)`
- `target = Math.min(max, Math.round(full * 0.93))`
- `min = Math.min(target, Math.ceil(full * 0.84))`

This intentionally targets finishing the voiceover a few seconds before the footage ends.

Default speaking speeds (`SUPPORTED_SCRIPT_LANGUAGES`):

| Code | Language | Default `wordsPerSec` |
| :--- | :--- | :--- |
| `en` | English | `3.3` |
| `de` | German (`Deutsch`) | `2.45` |
| `es` | Spanish (`Español`) | `2.85` |
| `fr` | French (`Français`) | `2.70` |

When generating via `writeProjectScript()` (`src/main/pipelineJobs.ts`), `measuredVoiceSpeed()` overrides the default if the project history has prior voice files for the same `voiceId` and `language` with `duration >= 10s` and `words >= 20`, multiplied by `1.07` (render speed-up). `resolveWordsPerSec()` clamps explicit values to `2.4–4.0`.

### 2. Niche Detection & Rotation
- `detectNiche()` counts keyword matches across all visual beat descriptions, clip titles, and source notes (`title` + `description`).
- **9 niches:** `grooming`, `car_detailing`, `woodcarving`, `leather`, `shoes`, `caps`, `restoration`, `tattoo`, `barber`, plus fallback `general`.
- `pickLeastRecent()` chooses an unused (or least recently used) **story formula** (7 total), **comment CTA shape** (10 total), and **follower bet shape** (12 total) compared against recent project scripts.
- `avoidRepeats()` feeds the opening sentence and last 2 sentences of up to 6 recent scripts into the prompt so stories do not repeat.

### 3. Story Planning (`planStory`)
Before writing narration, the LLM is asked (temperature `0.9`) to invent 3 premises, pick the strongest one, and return a JSON `plan` with all 16 required fields:
`identity`, `name`, `tone`, `hook`, `want`, `onTheLine`, `lookMoments`, `fact`, `promise`, `problem`, `hardest`, `doubterLine`, `followLine`, `reaction`, `lastLine`, `commentAsk`.

If planning fails, generation logs a warning and continues without the plan rather than aborting.

### 4. Drafting, Editor Pass & Rewrites (`runDraftWithRewrites`)
1. **Initial draft:** `temperature: 0.9` for new generation (`0.6` for enhance/adapt). Expects JSON `{"lines":[{"stage","virtualStartSec","virtualEndSec","visualCue","narration"}]}`. Emojis are stripped and whitespace normalized.
2. **Editor pass (`pass = 0`, generate only):** Sends `EDITOR_NOTE` (tough retention editor checklist) at `temperature: 0.6`. Accepts the rewrite if `score <= best.score`.
3. **Rule-fix rewrite loop (`pass = 1..3`):** Stops early when `checkScript().score === 0`. Sends exact `notes` from `checkScript()` at `temperature: 0.6` and keeps the candidate only if its score strictly improves.

### 5. Length Fitting (`fitToLength`)
If the best draft still exceeds `range.max` words:
1. Splits lines into sentences without altering punctuation or quotes (`splitKeepingText`).
2. Locks critical sentences: indices `0`, `1`, `n-3`, `n-2`, `n-1`, plus any follow-ask sentence (with 2 preceding sentences) and any comment-ask sentence (with 1 preceding sentence).
3. Asks the LLM (`temperature: 0.3`) which unlocked sentence numbers to delete to reach `range.target`.
4. If still above `range.max`, greedily drops the longest unlocked sentences from the middle.
5. Leaves the original draft unchanged if dropping unlocked sentences still cannot bring total words under `range.max`.

---

## Automated Quality Checks (`checkScript`)

Every candidate is scored (`0` = no issues; higher = worse). Any remaining `notes` are saved on `script.warnings` and shown in Step 4 and the Agent Access UI (`needsReview`).

### All Languages
- **Word count below `range.min`:** `+1` per missing word.
- **Word count above `range.max`:** `+3` per extra word (weighted heavier so voice does not outlast footage).
- **Banned phrases (`BANNED_PHRASES`):** `+5` per match (`as you can see`, `basically`, `overall`, `delve`, `tapestry`, `testament`, `buckle up`, `in this video`, `let's dive in`, `stop scrolling`, `watch until the end`, `follow for more`, `part two`, `part 2`).
- **Unfilled `{slot}` placeholders:** `+10`.

### English-Specific Checks (`language === 'en'`)
- **Opening hook:** First sentence > 26 words or starts with `Stop`, `Watch`, or `Here` → `+6`. *(Note: the warning text mentions `"I"` and `"Today"` as well, though `FORBIDDEN_OPENER_RE` tests `stop|watch|here`.)*
- **Meta-video talk:** Matches `footage`, `timeline`, `this video/clip`, `the video/camera cuts/jumps/shows` → `+6`.
- **Single follow ask:** Must have **exactly 1** follow-ask sentence (`+12` otherwise), starting between **48% and 62%** of total words (`+12`), containing a goal (`10K`, `15K`, `20K`, `25K`, `30K`, or `thousand`, `+6`), preceded within 5 sentences by a doubter phrase (`+15`), with no follow/follower/`K`/bet echo afterward (`+12`), and not weak or over 20 words (`+10`).
- **Visual "look" lines:** At least 3 matches of `look at`, `look closely`, `look how`, `watch how`, `watch what`, `watch this`, `check out`, `see that`, `see how` → `+6`.
- **Payoff promise:** Matches `wait until/till you see`, `just wait`, `you won't believe`, `what we/i find`, `what's/what was hiding` → `+4`.
- **Ending reaction:** Rejects flat reactions (`smile`, `laugh`, `speechless`, `amazed`) in the final 35% of sentences → `+3`.
- **Single comment ask at the end:** Must appear in the last 2 sentences only (0, >2, or earlier occurrences → `+10`).
- **Turn phrases:** At least 2 distinct phrases from `TURN_PHRASES` (longer overlapping matches deduplicated) → `+5`.
- **Concrete numbers:** At least 2 numeric references → `+4`.
- **`I`-starter streak:** 3+ consecutive sentences starting with `I`/`I'm`/`I've`/`I'd`/`I'll` → `+5`.
- **Average sentence length:** > 15 words → `+4`.

---

## Enhance & Language Adaptation

- **`enhanceViralScript()`:** Rewrites the active script (including user edits in the textarea via `scriptForPrompt()`), optionally applying a custom instruction (max `400` chars). Preserves story metadata (`formulaId`, `nicheId`, `commentCtaId`, `followCtaId`, `customStyle`). Runs `runDraftWithRewrites` with `initialTemperature: 0.6` and `editorPass: false`.
- **`adaptScriptLanguage()`:** Adapts the active script into `en`, `de`, `es`, or `fr` using the target language's default `wordsPerSec`, keeping stages, timestamps, and visual cues.
