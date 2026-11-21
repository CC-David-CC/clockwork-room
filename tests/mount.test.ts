import {describe, expect, it} from "./test-shim.ts";
import {mount} from "../src/mount.ts";
import type {Host} from "../src/view/run.ts";

interface FakeElement {
  className: string;
  textContent: string;
  children: FakeElement[];
  append(...children: FakeElement[]): void;
  replaceChildren(): void;
  isConnected: boolean;
}

function fakeElement(tag = "div", className = "", text = ""): FakeElement {
  return {
    className,
    textContent: text,
    children: [],
    isConnected: true,
    append(...children: FakeElement[]) { this.children.push(...children); },
    replaceChildren() { this.children = []; },
  };
}

describe("Clockwork Room mount contract", () => {
  it("returns synchronously and disposes idempotently", () => {
    const result = mount({
      ui: {
        make: (tag: string, className?: string, text?: string) =>
          fakeElement(tag, className, text) as unknown as HTMLElement,
      },
    } as unknown as Host, {autostart: false});
    expect(result.element).toBeDefined();
    result.dispose();
    result.dispose();
  });
});
