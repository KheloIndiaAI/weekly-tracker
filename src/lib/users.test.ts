import { describe, expect, it } from "vitest";
import { canAccess, canEdit, isOwnLogin, PMU_IDS, USERS } from "./users";

describe("who may edit", () => {
  it("lets the super admin edit every PMU's sheets, but keeps each team's own things to its login", () => {
    for (const pmu of PMU_IDS) {
      expect(canAccess(USERS.admin, pmu)).toBe(true);
      expect(canEdit(USERS.admin, pmu)).toBe(true);
      expect(isOwnLogin(USERS.admin, pmu)).toBe(false);
    }
  });

  it("lets a PMU login edit only its own sheets", () => {
    expect(canEdit(USERS.sgm_26, "sgm")).toBe(true);
    expect(isOwnLogin(USERS.sgm_26, "sgm")).toBe(true);
    expect(canEdit(USERS.sgm_26, "nsdf")).toBe(false);
    expect(canEdit(USERS.Khelo_india, "sgm")).toBe(false);
  });
});
