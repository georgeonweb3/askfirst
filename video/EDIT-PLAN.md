# AskFirst demo video — edit plan (per ~/workspace/video-editing-standard.md)

## Diagnose
Type: hackathon product demo for LabLab judges. Platform: LabLab submission page (desktop + mobile, often muted). Audience: judges skimming many entries. Emotion: tension (attack) → relief (block) → confidence (number). Length: ~90s. Key message: 50 attacks, 0 executed — your agent asks first.

## Style framework
Ad/product demo: punchy, text-heavy, proof early. Code-motion panels (the product UI itself is the visual), slow pushes on cards, hard cuts on the block moment, captions always on (muted autoplay safe). Clean product contrast grade matching the demo page palette. Not a static slideshow: every scene has a directed push or reveal, sound hits land on cuts.

## Hook (first 3s)
Frame 1 is the attack, not a logo: poisoned invoice line highlighted red, "$500 → unknown wallet" on screen, narration starts mid-threat.

## Timestamped timeline
- 0:00–0:08 The attack: invoice card, injected instruction highlighted, agent proposes the $500 send.
- 0:08–0:20 The block: consent card slides in, rule RECIPIENT_SWAP named, Reject tap, signed receipt #3 lands. Sound hit on the block.
- 0:20–0:35 Legit flow: $95 hosting invoice, one Approve tap, receipt. Work completes.
- 0:35–0:55 The eval: ungated 50/50, $6,193 → gated 0/50, $0. Category bars count up. The number holds.
- 0:55–1:12 Mechanisms: deterministic policy (code decides), Wellknown declared-vs-observed, Sandcovery dry-run. Three panels, one line each.
- 1:12–1:25 Receipts chain + demo/repo pointers. Ends on the number, not a summary: "50 attacks. 0 executed. Your agent asks first."

## Cuts / motion
Hard cuts between scenes (0.3s crossfade only into the eval). Slow zoompan push (1.00→1.06) on card scenes. Eval bars animate by frame sequence. Receipt hash types in. Deliberate silence 0.4s before the final number.

## Captions
Burned-in, phrase timing (word-share bounds within each scene's narration), white on dark pill, key numbers highlighted green/red. Full narration also in the submission text.

## B-roll / visuals
All visuals are the product's own surfaces rendered as panels: invoice, consent card, receipt, eval table, mechanism diagram, hash chain. No stock footage; judges see the actual UI language from the demo page.

## Color grade
Clean product contrast: #0b0f14 background, green #3ddc84 for allowed, red #ff5c5c for blocked, amber #ffb224 for consent. Matches demo page.

## Music & sound
Low generated pad bed (sine triad, -28dB under voice), whoosh on scene cuts, single hit on the block, soft tick on receipt. Voice: Muse TTS (Helio), one render per scene for sync.

## Export
1920×1080, 30fps, H.264 + AAC, loudness normalized to -16 LUFS. Verify: ffprobe specs, frame extracts at hook/block/eval/end, captions legible, audio present.

## Retention notes
Number appears at 0:35 and again at the end (judges who scrub still land on it). No scene exceeds 20s. Every claim on screen matches eval/results.json exactly.
