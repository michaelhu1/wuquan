# Plan

Goal: as many people playing as possible. That means a link that plays in seconds on any phone, with no install and no sign-up, and a result people paste into group chats.

## Principles

- **Static and self-contained.** No backend, no build step, no third-party requests. The hand-tracking library and model are vendored, which also helps players in mainland China where Google-hosted files are blocked.
- **Tap first, camera optional.** The first round is playable within seconds. The camera is asked for only after a tap.
- **One clock.** The Web Audio clock drives music, cues and judging, so the rhythm cannot drift.
- **Rules are pure code.** `rules.js` and `judge.js` have no DOM or timers, are unit tested, and can be reused unchanged for online play.

## Done in the MVP

- Solo play against a CPU with the researched ruleset (see RULES.md)
- Tap, keyboard and webcam input, with on-beat judging and fouls
- Original synthesised club track at three tempos
- English and Chinese, phone and desktop layouts
- Share button with a result line and link

## Next

1. **Test the camera on real devices.** Tune the finger thresholds, the camera delay (default 80 ms when the browser does not report capture time) and add a short tap-along calibration.
2. **Result card.** Canvas image plus emoji line, the main way a game like this spreads.
3. **Online 1v1 by room link.** Peer-to-peer with Trystero (no server). Sync clocks with ping/pong, host sends a start time, each side judges locally against its own beat, and moves use commit-reveal so nobody can peek. Fall back to a small WebSocket relay if peer-to-peer proves flaky.
4. **Two players, one camera.** `numHands: 2`, split the frame down the middle.
5. **Real music.** Let players pick tracks with a known BPM. Only CC0 or properly licensed tracks; verify each one.
6. **Distribution.** GitHub Pages now; Cloudflare Pages with a custom domain for reach in China; itch.io and CrazyGames; short clips for Douyin, Bilibili and TikTok.
7. **Variants.** Left/right only, single-beat fast mode, 黑白猜 with head turns, daily challenge with a friends leaderboard.

## Research notes

- Nobody appears to have built an online, webcam or rhythm version of 舞拳 yet. Webcam rock paper scissors demos exist, but none add the direction phase or the beat.
- MediaPipe Tasks Vision 1.4.0 HandLandmarker is the current best in-browser hand tracker. Its built-in gesture classes only include pointing up, so shape and direction use our own landmark maths.
- GitHub Pages is unreliable from mainland China. A custom domain on Cloudflare Pages is the likely fix; a true mainland host needs an ICP licence.
- On game portals, keep alcohol out of the UI. The game says "cup".
