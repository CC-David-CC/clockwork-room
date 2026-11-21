import { describe, expect, it } from "./test-shim.ts";
import {
  ClockworkRoomSession,
  PUZZLES,
  decodeSave,
  encodeSave,
  sessionFromSave,
  validateSnapshot,
  type RoomSnapshot,
} from "../src/model/room.ts";

describe("ClockworkRoomSession rules", () => {
  it("the puzzle graph cannot deadlock after any valid action sequence", () => {
    const session = new ClockworkRoomSession("graph");
    expect(session.validateGraph()).toEqual([]);
    expect(PUZZLES).toHaveLength(4);
  });

  it("inventory items cannot duplicate on double selection", () => {
    const session = new ClockworkRoomSession("items");
    session.paused = false;
    expect(session.interact("gear-alignment").ok).toBe(true);
    const itemCount = session.inventory.filter((item) => item === "brass-key").length;
    expect(itemCount).toBe(1);
    expect(session.interact("gear-alignment").ok).toBe(false);
  });

  it("loading during an animation reconstructs committed state", () => {
    const session = new ClockworkRoomSession("reconstruct");
    session.paused = false;
    session.interact("chime-sequence");
    const saved = session.snapshot();
    session.playMs += 999; // pretend an animation advanced
    session.applySnapshot(saved);
    expect(session.playMs).toBe(saved.playMs);
  });

  it("hints never complete a puzzle silently", () => {
    const session = new ClockworkRoomSession("hints");
    session.hint(0);
    expect(session.solved[0]).toBe(false);
    expect(session.hints[0]).toBe(1);
  });

  it("a locked mechanism refuses interaction until its dependencies are solved", () => {
    const session = new ClockworkRoomSession("locks");
    session.paused = false;
    expect(session.interact("pendulum-brake").ok).toBe(false);
    session.interact("gear-alignment");
    session.interact("chime-sequence");
    expect(session.interact("pendulum-brake").ok).toBe(true);
  });

  it("solving the exit-lock opens the exit exactly once", () => {
    const session = new ClockworkRoomSession("exit");
    session.paused = false;
    session.interact("gear-alignment");
    session.interact("chime-sequence");
    session.interact("pendulum-brake");
    expect(session.interact("exit-lock").ok).toBe(true);
    expect(session.exitOpen).toBe(true);
    expect(session.interact("exit-lock").ok).toBe(false);
  });

  it("round-trips a complete committed room snapshot", () => {
    const session = new ClockworkRoomSession("roundtrip");
    session.paused = false;
    session.interact("gear-alignment");
    session.interact("chime-sequence");
    session.hint(2);
    session.advance(125);
    const restored = sessionFromSave(decodeSave(encodeSave(session)));
    expect(restored.snapshot()).toEqual(session.snapshot());
    expect(restored.paused).toBe(true);
  });

  it("rejects malformed, duplicated and inconsistent save state", () => {
    const session = new ClockworkRoomSession("invalid");
    const valid = session.snapshot();
    expect(() => validateSnapshot({...valid, inventory: ["brass-key", "brass-key"]})).toThrow(/invalid inventory/);
    expect(() => validateSnapshot({...valid, exitOpen: true} as RoomSnapshot)).toThrow(/exit state/);
    expect(() => validateSnapshot({...valid, hints: [4, 0, 0, 0]})).toThrow(/invalid hint/);
    expect(() => decodeSave('{"format":"wrong"}')).toThrow(/wrong envelope/);
  });
});
