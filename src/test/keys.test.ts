import { describe, it, expect } from "vitest";
import { isActivateKey, isBackKey, isTextField } from "../lib/keys";

function key(init: KeyboardEventInit & { keyCode?: number }): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: init.key, bubbles: true });
  if (init.keyCode != null) {
    Object.defineProperty(event, "keyCode", { get: () => init.keyCode });
  }
  return event;
}

describe("shared key helpers", () => {
  it("recognizes text fields including contentEditable", () => {
    const input = document.createElement("input");
    const textarea = document.createElement("textarea");
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    const button = document.createElement("button");
    expect(isTextField(input)).toBe(true);
    expect(isTextField(textarea)).toBe(true);
    expect(isTextField(editable)).toBe(true);
    expect(isTextField(button)).toBe(false);
    expect(isTextField(null)).toBe(false);
  });

  it("accepts native remote event targets without assuming an element", () => {
    expect(isTextField(window)).toBe(false);
    expect(isTextField(document)).toBe(false);
    expect(isTextField(document.createTextNode("text"))).toBe(false);
    const event = new KeyboardEvent("keydown", { key: "Backspace" });
    window.dispatchEvent(event);
    expect(isBackKey(event)).toBe(true);
  });

  it("treats Escape and hardware Back (keyCode 27) as Back", () => {
    expect(isBackKey(key({ key: "Escape" }))).toBe(true);
    expect(isBackKey(key({ key: "Unidentified", keyCode: 27 }))).toBe(true);
  });

  it("treats Backspace as Back only outside text fields", () => {
    const input = document.createElement("input");
    expect(isBackKey(key({ key: "Backspace" }), input)).toBe(false);
    expect(isBackKey(key({ key: "Backspace" }), document.createElement("div"))).toBe(true);
  });

  it("recognizes Enter and Space as activate", () => {
    expect(isActivateKey(key({ key: "Enter" }))).toBe(true);
    expect(isActivateKey(key({ key: " " }))).toBe(true);
    expect(isActivateKey(key({ key: "ArrowDown" }))).toBe(false);
  });
});
