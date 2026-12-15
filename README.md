# Clockwork Room — desktop integration

Clockwork Room is a Babylon.js escape-room preview using the completed
deterministic four-puzzle model. One room exposes gear alignment, a chime
sequence, a pendulum brake and an exit lock. The dependency graph, inventory,
clue state, hint ladder and committed progress are authoritative model state;
the scene is a view of that state.

The desktop app supplies account-backed save/open through My files, desktop and
phone-sized controls, keyboard shortcuts, loading/error states, change
conflict notices, paused restore and idempotent disposal. Save/open targets are
captured explicitly and loaded state is validated before replacing the room.

## Remaining gates

- No authored `clockwork-guide.riv` is supplied. A procedural clock-face
  placeholder is shown and the Rive contract remains incomplete.
- The desktop preview does not yet implement the full entered-XR lifecycle,
  target-ray controls or in-world pause/save/Rive panels. Galaxy XR hardware
  evidence is therefore absent.
- Physical-phone testing, a complete device playthrough and performance/thermal
  measurements remain open.

Engine versions are pinned in `package-lock.json`: Babylon.js `9.33.1`.

The isolated `tests/clockwork-room-recovery-review.test.mjs` checks a complete
four-mechanism run, save/sync/reopen, malformed launch recovery, and keyboard
repeat behavior at desktop and emulated-phone sizes. Confirmed missing or invalid
saves clear the stale restore reference; temporary read failures, aborted reads
and conflicts retain it. Physical touch is untested.

## Design requirements

The original [design brief, controls, save rules, artwork and acceptance plans](design/README.md) are retained as reference. They describe targets; the implementation and qualification status above takes precedence.

## WebOS guest files and rendering

Guests can save Clockwork Room in the current tab. Use the game's Open control
to choose a save in Files. Download **Clockwork Room.game.json** from Files to
keep it after the tab closes. Guest saves do not sync to an account.
Signed-in sessions continue to use account files. Reopen the game after
changing accounts.

In the December 15, 2026 private Chromium preview at 1366 × 810, automated
guest checks saved the initial state, closed the window, reopened the file
through the game and saved it again. The downloads matched byte for byte
within each session. Reopening took 2.8 seconds on the NVIDIA RTX PRO 6000
and 2.9 seconds with SwiftShader. A separate WebGL probe confirmed
the browser renderer. This workflow ran with software rendering. Gameplay
performance, touch controls and signed-in recovery require separate checks.

Run the storage regression tests with Node 24 using
`node --test tests/game-workspace.test.mjs`.
