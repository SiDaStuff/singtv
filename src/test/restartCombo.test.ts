import { describe, it, expect } from "vitest";
import { comboTransition } from "../hooks/restartCombo";

type ComboState = Parameters<typeof comboTransition>[0];

function fresh(): ComboState {
  return { enterCount: 0, enterWindowStart: 0, backCount: 0, backWindowStart: 0 };
}

describe("restart combo (Enter×3 then Back×3)", () => {
  it("does not fire before 3 enters and 3 backs", () => {
    const s = fresh();
    const t = 0;
    expect(comboTransition(s, "enter", t)).toBe(false);
    expect(comboTransition(s, "enter", t)).toBe(false);
    expect(comboTransition(s, "enter", t)).toBe(false);
    expect(comboTransition(s, "back", t)).toBe(false);
    expect(comboTransition(s, "back", t)).toBe(false);
    expect(comboTransition(s, "back", t)).toBe(true); // fires on the 3rd back
  });

  it("voids progress when the enter window expires", () => {
    const s = fresh();
    const t0 = 1000;
    comboTransition(s, "enter", t0);
    comboTransition(s, "enter", t0 + 1000);
    comboTransition(s, "enter", t0 + 2000);
    expect(s.enterCount).toBe(3);
    // 5s later (> 4s window): enter progress resets
    comboTransition(s, "enter", t0 + 7000);
    expect(s.enterCount).toBe(1);
  });

  it("voids progress when the back window expires", () => {
    const s = fresh();
    const t = 0;
    for (let i = 0; i < 3; i++) comboTransition(s, "enter", t);
    comboTransition(s, "back", t);
    comboTransition(s, "back", t + 100);
    comboTransition(s, "back", t + 5000); // stale window: resets to 1
    expect(s.backCount).toBe(1);
    expect(comboTransition(s, "back", t + 5100)).toBe(false);
    expect(comboTransition(s, "back", t + 5200)).toBe(true);
  });

  it("ignores back presses during the enter phase", () => {
    const s = fresh();
    const t = 0;
    comboTransition(s, "enter", t);
    comboTransition(s, "enter", t);
    comboTransition(s, "back", t); // only 2 enters so far
    expect(s.backCount).toBe(0);
    comboTransition(s, "enter", t); // completes enter phase
    expect(comboTransition(s, "back", t)).toBe(false);
    expect(comboTransition(s, "back", t)).toBe(false);
    expect(comboTransition(s, "back", t)).toBe(true);
  });

  it("enter progress after complete back phase starts a new cycle cleanly", () => {
    const s = fresh();
    const t = 0;
    for (let i = 0; i < 3; i++) comboTransition(s, "enter", t);
    for (let i = 0; i < 2; i++) comboTransition(s, "back", t);
    // user gives up and starts pressing enter again: back progress voids
    comboTransition(s, "enter", t + 5000);
    expect(s.backCount).toBe(0);
    expect(s.enterCount).toBe(1);
  });

  it("extra presses past the required count keep the phase full", () => {
    const s = fresh();
    const t = 0;
    for (let i = 0; i < 5; i++) comboTransition(s, "enter", t);
    expect(s.enterCount).toBe(3);
    for (let i = 0; i < 3; i++) comboTransition(s, "back", t);
    expect(comboTransition(s, "back", t)).toBe(true);
  });
});
