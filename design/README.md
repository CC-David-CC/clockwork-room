> Original design reference from 2026-10-30. This describes intended behavior, not current implementation or qualification. The current app README is authoritative for status. Pseudocode and template JSON here are documentation, not build entries.

# Clockwork Room

**Small escape-room puzzle · Babylon.js · single-player · phone required · immersive XR required**

> Planned design, not implemented or browser-tested. `index.pseudo.mjs` is an explanatory entry point, not a playable game.

## Experience

Explore one beautiful clockmaker room, solve four linked mechanisms and open the exit.

## What this demonstrates

- Scene picking and authored interaction graph
- Lighting, animation groups and spatial audio
- Comfortable room-scale VR with desktop navigation

## Rules and complete loop

- Four deterministic puzzles unlock in a small dependency graph. Inventory contains named logical items, not arbitrary scene objects.
- Doors and drawers animate after puzzle state commits; interrupted animations reconstruct from state.
- A hint ladder offers progressively clearer help. No timed failure or precision locomotion requirement.

## Bounded polished release

One room, four puzzles, three-step hints for each and a five-minute tutorial interaction.

- Every interactable has clear affordance
- Caption spatial audio clues; no audio-only puzzle
- No forced camera motion during door animations

No multiplayer, accounts, server simulation or generic editor is required. Start, rules/help, play/activity, pause, outcome/goal feedback and retry must all be complete. Settings include volume/mute, reduced motion, contrast and game-specific options where meaningful. State changes occur in the game model; animations illustrate them.

## Rive inside this app

Animated clock-face guide and a diegetic hint plaque; no floating HTML dependency in XR. The requested asset is `clockwork-guide.riv`; it is **not included**. See [RIVE.md](RIVE.md) for the authoring/integration contract. A placeholder or unrelated animated logo does not satisfy this requirement.

## Save behavior

Exact logical puzzle/inventory state; scene transforms reconstructed from discrete state, not arbitrary engine JSON. See [SAVE.md](SAVE.md). Loading starts paused; resume is explicit. Entering/exiting XR preserves the live current state even when exported saves are checkpoints.

## Build sequence

Implement the rule loop in [gameplay.pseudo.txt](gameplay.pseudo.txt); bind the exact app lifecycle from [index.pseudo.mjs](index.pseudo.mjs); complete [CONTROLS.md](CONTROLS.md); author/integrate [RIVE.md](RIVE.md); then satisfy [ACCEPTANCE.md](ACCEPTANCE.md). The full XR flow and game-specific presentation are in [XR.md](XR.md).

Target wave: **1**. Integrator first reads [AGENTS.md](../../../../../docs/games/design-reference/ORIGINAL-INSTRUCTIONS.md); do not guess host APIs from symbolic helper names.

Use original/licensed artwork and audio. Keep the scope small enough to polish; expand content only after the release gates pass.
