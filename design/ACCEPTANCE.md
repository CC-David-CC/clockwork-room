> Original design reference from 2026-10-30. This describes intended behavior, not current implementation or qualification. The current app README is authoritative for status. Pseudocode and template JSON here are documentation, not build entries.

# Acceptance — Clockwork Room

**All runtime cases are NOT RUN.** This file is a plan; document checks are not gameplay evidence.

Apply all C01–C24 in [common acceptance](../../../../../docs/games/design-reference/ACCEPTANCE-COMMON.md). Also apply X01–X16 on the actual Galaxy XR.

## Game-specific cases

| ID | Experiment / invariant | Status |
|---|---|---|
| clockwork-room-G01 | Puzzle graph cannot deadlock after a valid action sequence. | not_run |
| clockwork-room-G02 | Inventory items cannot duplicate on double selection. | not_run |
| clockwork-room-G03 | Loading during animation reconstructs the committed state. | not_run |
| clockwork-room-G04 | Hints do not complete a puzzle silently. | not_run |
| clockwork-room-G05 | Phone navigation reaches every clue. | not_run |
| clockwork-room-G06 | Exit XR retains room/puzzle state and restores desktop camera. | not_run |

## Release evidence

Record rules/content and dependency versions, actual asset names/hashes, desktop browser, real phone and (where required) Galaxy XR build, commands/logs, complete-playthrough result, save restoration result, multiwindow/late-disposal behavior, frame timing and unresolved defects. Exercise actual Rive properties and texture input rather than substituting an HTML mock.

A pure rules unit test, a visual smoke test and a hardware XR test are different evidence. Preserve that distinction. All promised features must be demonstrated or explicitly left incomplete; do not relabel a generic engine scene as the finished game.
