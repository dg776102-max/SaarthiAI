# Saarthi task board (Claude + Manus)

Rule: claim a task (owner + files) before starting. Pull with `git pull --rebase origin main` before every push.
Mark done with the commit id. Never commit secrets.

## Claude — smarter coding (files: coding.js, runner.js, the "code check" blocks in server.js, the "coding client" script block at the end of Saarthi_AI.html)
- [x] `isCodingRequest(text)` in coding.js — Manus: call this from the model router instead of writing a new detector
- [x] Check & fix loop: run code on the server, send errors back to the model, retry up to 3 times (`POST /api/code/check`, "✅ Check & fix" button under server-runnable code)
- [x] Review pass after a successful run ("Things to double-check" list)
- [x] Tests written and run for functions/apps — Manus — test/coding.test.js, test/runner.test.js, package.json — done in 2d9bec0
- [x] "🧪 Write tests" button for users (`POST /api/code/tests`) — Claude
- [/] Multi-file projects: file tree, live preview, download zip — Manus — Saarthi_AI.html
- [x] Debug mode, upload code, runner limits, coding test set — Manus — test/coding-prompts.json, scripts/run-coding-test-set.js, package.json, runner.js, test/runner.test.js — done in f9f1990
- [x] Notes/reminders, themes, onboarding tour, quick actions row (client-only) — Manus — Saarthi_AI.html — done in fdcb4e1

## Manus — smarter AI + features (touches the chat engine)
- [ ] Draft-and-check (Smart drafts, Swift reviews) for hard questions
- [x] Model router (use `require('./coding').isCodingRequest`) — Manus — server.js, Saarthi_AI.html (router client hook) — done in 7647386
- [x] Deep Research mode — Manus — server.js, Saarthi_AI.html — done in 0e45a3e
- [x] Fact-check button — Manus — server.js, Saarthi_AI.html — done in b66ed8a
- [x] Math rendering (KaTeX, client-side, lazy CDN load; \( \), \[ \], $$ $$) — Claude. Solver prompt still open
- [x] Self-correct on failure — already built in server.js (AI_MODEL_FALLBACK tries the next model on 400/403/404/410/rollout errors)
- [x] Memory manager (hub tile, edits settings.memory lines) — Claude
- [x] Personas (hub tile + persona pill; sent via settings.memory) — Claude
- [x] Diagram maker, website preview + zip, document-less tools (client-side) — Claude
- [ ] Saved projects, document Q&A, diagram maker, website preview + zip
- [x] YouTube/web summarizer, OCR, PDF tools, voice speed indicator — Claude (hub tiles, client-side)

## Done
- Create & tools hub, share links, backup/restore, Word/Excel/PowerPoint export, voice/music from chat, camera Live mode, icons/offline page, Gmail API verification

- [x] 🛡 Audit button (`POST /api/code/audit`, audit.js): Syntax / Imports / Build / Backend / Frontend / Database / Security (static scan) / Tests as PASS/FAIL/WARN/NOT RUN; Production readiness is always NOT VERIFIED — Claude

- [x] 💻 Terminal agent (POST /api/agent/terminal, terminal-agent.js; Laguna writes bash steps, runner executes, max 8 steps, dangerous commands blocked) — Claude
- [x] Coder = Laguna XS 2.1 (+Gemini Flash-Lite fallback); vision model describes images for Laguna — Claude

## UI v4 (Claude, 2026-12-27)
The new look is the last `<style id="ux4">` + `<script id="ux4js">` block in Saarthi_AI.html. Change the design there, keep element ids, and add no scripts after it. Fonts: static/display.woff2, static/ui.woff2.

## Next tasks for ChatGPT, then Devansh (Claude, 2027-01-02)
Claim one by adding your name after it. When done, tick the box and add the commit id.

### ChatGPT (first)
- [ ] Run `node --check server.js` as part of `npm test`: a syntax error in server.js did not fail the tests
- [ ] Stop the startup probes that always fail: APInex (HTTP 402, needs a top-up) and the retired NVIDIA image models (HTTP 410/404)
- [ ] Video editor: show a percentage bar while a video renders
- [ ] Test chat attachments on a phone with a large video and fix what breaks

### Devansh (then you)
- [ ] Replace every API key that was ever in `env.txt` (it is still readable in the public git history)
- [ ] Search Console: submit the sitemap again
- [ ] Reconnect YouTube in Plugins and run one action
- [ ] Pair your laptop (Plugins → Your devices) and ask the coder to list a folder
- [ ] Coding: add one new `@` skill in `mentions.js` and a test for it
- [ ] On the live site, attach a short video in the chat bar and ask what happens in it
- [ ] Make a video in the Video editor from your own clips and note how long it takes
- [ ] Render: delete the old `NVIDIA_MODEL_CODER` setting (the coder now ignores it)

### Claude (last)
- Review what the two of you push and fix what breaks
