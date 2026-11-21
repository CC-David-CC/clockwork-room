import { Rng } from "./rng.ts";

export interface Puzzle {
  id: number;
  name: string;
  requires: number[]; // puzzle ids that must be solved first
  requiresItem: string | null;
  grantsItem: string | null;
}

export const PUZZLES: readonly Puzzle[] = [
  { id: 0, name: "gear-alignment", requires: [], requiresItem: null, grantsItem: "brass-key" },
  { id: 1, name: "chime-sequence", requires: [], requiresItem: null, grantsItem: "mainspring" },
  { id: 2, name: "pendulum-brake", requires: [0, 1], requiresItem: "brass-key", grantsItem: "crystal-lens" },
  { id: 3, name: "exit-lock", requires: [2], requiresItem: "mainspring", grantsItem: null },
];

export interface RoomSnapshot {
  solved: boolean[];
  inventory: string[];
  opened: string[];
  clues: string[];
  hints: number[];
  playMs: number;
  exitOpen: boolean;
  rngState: number;
}

export class ClockworkRoomSession {
  readonly rng: Rng;
  solved = [false, false, false, false];
  inventory: string[] = [];
  opened: string[] = [];
  clues: string[] = [];
  hints = [0, 0, 0, 0];
  playMs = 0;
  exitOpen = false;
  paused = true;

  constructor(seed: string | number = "clockwork-room", snapshot?: RoomSnapshot) {
    this.rng = new Rng(seed);
    if (snapshot !== undefined) this.applySnapshot(snapshot);
  }

  interact(target: string): { ok: boolean; message: string } {
    if (this.paused) return { ok: false, message: "room is paused" };
    const puzzleId = PUZZLES.findIndex((puzzle) => puzzle.name === target);
    if (puzzleId === -1) return { ok: false, message: "not an interactable" };
    if (this.solved[puzzleId]) return { ok: false, message: "already solved" };
    const puzzle = PUZZLES[puzzleId];
    for (const required of puzzle.requires) {
      if (!this.solved[required]) return { ok: false, message: "mechanism is locked" };
    }
    if (puzzle.requiresItem !== null) {
      if (!this.inventory.includes(puzzle.requiresItem)) return { ok: false, message: "missing item" };
      this.inventory = this.inventory.filter((item) => item !== puzzle.requiresItem);
    }
    this.solved[puzzleId] = true;
    this.opened.push(target);
    this.clues.push(target);
    if (puzzle.grantsItem !== null && !this.inventory.includes(puzzle.grantsItem)) {
      this.inventory.push(puzzle.grantsItem);
    }
    if (puzzleId === 3) this.exitOpen = true;
    return { ok: true, message: `${target} solved` };
  }

  hint(puzzleId: number): string {
    if (puzzleId < 0 || puzzleId >= PUZZLES.length) return "unknown puzzle";
    if (this.hints[puzzleId] >= 3) return "no further hints";
    this.hints[puzzleId] += 1; // hints never complete a puzzle silently
    return `hint ${this.hints[puzzleId]} for ${PUZZLES[puzzleId].name}`;
  }

  advance(deltaMs: number): void {
    if (this.paused) return;
    this.playMs += Math.floor(Math.min(Math.max(0, deltaMs), 250));
  }

  validateGraph(): string[] {
    const problems: string[] = [];
    for (const puzzle of PUZZLES) {
      for (const required of puzzle.requires) {
        if (!PUZZLES.some((candidate) => candidate.id === required)) {
          problems.push(`${puzzle.id} requires unknown ${required}`);
        }
      }
    }
    // A valid action sequence can always reach the exit-lock without deadlock.
    const reachable = new Set<number>();
    let changed = true;
    while (changed) {
      changed = false;
      for (const puzzle of PUZZLES) {
        if (reachable.has(puzzle.id)) continue;
        if (puzzle.requires.every((required) => reachable.has(required))) {
          reachable.add(puzzle.id);
          changed = true;
        }
      }
    }
    if (!reachable.has(3)) problems.push("exit-lock is unreachable");
    return problems;
  }

  snapshot(): RoomSnapshot {
    return {
      solved: [...this.solved],
      inventory: [...this.inventory],
      opened: [...this.opened],
      clues: [...this.clues],
      hints: [...this.hints],
      playMs: this.playMs,
      exitOpen: this.exitOpen,
      rngState: this.rng.getState(),
    };
  }

  applySnapshot(snapshot: RoomSnapshot): void {
    validateSnapshot(snapshot);
    this.solved = [...snapshot.solved];
    this.inventory = [...snapshot.inventory];
    this.opened = [...snapshot.opened];
    this.clues = [...snapshot.clues];
    this.hints = [...snapshot.hints];
    this.playMs = snapshot.playMs;
    this.exitOpen = snapshot.exitOpen;
    this.rng.setState(snapshot.rngState);
  }
}

export const SAVE_FORMAT = "ksu.game.save";
export const SAVE_APP_ID = "clockwork-room";

export class SaveError extends Error {
  constructor(reason: string) {
    super(`clockwork-room save rejected: ${reason}`);
    this.name = "SaveError";
  }
}

const ITEMS = new Set(PUZZLES.flatMap(puzzle => puzzle.grantsItem === null ? [] : [puzzle.grantsItem]));
const TARGETS = new Set(PUZZLES.map(puzzle => puzzle.name));

export function validateSnapshot(snapshot: RoomSnapshot): void {
  const unique = (values: unknown, allowed?: Set<string>): values is string[] =>
    Array.isArray(values) && values.every(value => typeof value === "string" && (allowed === undefined || allowed.has(value))) &&
    new Set(values).size === values.length;
  if (!Array.isArray(snapshot.solved) || snapshot.solved.length !== PUZZLES.length || !snapshot.solved.every(value => typeof value === "boolean")) {
    throw new SaveError("invalid puzzle state");
  }
  if (!unique(snapshot.inventory, ITEMS) || !unique(snapshot.opened, TARGETS) || !unique(snapshot.clues, TARGETS)) {
    throw new SaveError("invalid inventory, opened-object or clue state");
  }
  if (!Array.isArray(snapshot.hints) || snapshot.hints.length !== PUZZLES.length ||
      !snapshot.hints.every(value => Number.isInteger(value) && value >= 0 && value <= 3)) {
    throw new SaveError("invalid hint state");
  }
  if (!Number.isSafeInteger(snapshot.playMs) || snapshot.playMs < 0 ||
      typeof snapshot.exitOpen !== "boolean" ||
      !Number.isInteger(snapshot.rngState) || snapshot.rngState < 0 || snapshot.rngState > 0xffffffff) {
    throw new SaveError("invalid room counters");
  }
  if (snapshot.exitOpen !== snapshot.solved[3]) throw new SaveError("exit state does not match the lock");
}

export function encodeSave(session: ClockworkRoomSession): string {
  return JSON.stringify({
    format: SAVE_FORMAT, schemaVersion: 1, appId: SAVE_APP_ID, kind: "logical-snapshot",
    gameBuild: "unbound", contentVersion: "1", payload: session.snapshot(),
  });
}

export function decodeSave(text: string, maxBytes = 8 * 1024 * 1024): { payload: RoomSnapshot } {
  if (text.length > maxBytes) throw new SaveError("document exceeds the size limit");
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { throw new SaveError("document is not valid JSON"); }
  const envelope = parsed as Record<string, unknown>;
  if (envelope.format !== SAVE_FORMAT || envelope.schemaVersion !== 1 || envelope.appId !== SAVE_APP_ID ||
      envelope.kind !== "logical-snapshot" || envelope.contentVersion !== "1" || typeof envelope.payload !== "object" ||
      envelope.payload === null || Array.isArray(envelope.payload)) {
    throw new SaveError("wrong envelope");
  }
  const payload = envelope.payload as RoomSnapshot;
  validateSnapshot(payload);
  return { payload };
}

export function sessionFromSave(envelope: { payload: RoomSnapshot }): ClockworkRoomSession {
  return new ClockworkRoomSession("restore", envelope.payload);
}
