import { describe, expect, it } from "vitest";
import { mayOffer } from "./install";

describe("install prompt", () => {
  it("is offered to someone who hasn't seen it and hasn't installed", () => {
    expect(mayOffer({ standalone: false, installed: false, offered: false })).toBe(true);
  });

  it("is never offered a second time", () => {
    expect(mayOffer({ standalone: false, installed: false, offered: true })).toBe(false);
  });

  it("is never offered once installed, or when already running as the installed app", () => {
    expect(mayOffer({ standalone: false, installed: true, offered: false })).toBe(false);
    expect(mayOffer({ standalone: true, installed: false, offered: false })).toBe(false);
  });
});
