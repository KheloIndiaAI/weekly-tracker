export const PMU_IDS = ["sgm", "nsdf", "khelo-india"] as const;
export type PmuId = (typeof PMU_IDS)[number];

/**
 * How a PMU's sheet is laid out, following each team's own file.
 * - "tracker" (Khelo India): groups are full-width bands; each row names its component, task, responsibility, status and next steps.
 * - "activity" (SGM, NSDF): groups are full-width bands; each row names its own component.
 */
export type Layout = "tracker" | "activity";

export interface Pmu {
  id: PmuId;
  name: string;
  /** Short badge text. */
  short: string;
  /** Hue for the PMU's badge. */
  hue: number;
  layout: Layout;
}

export const PMUS: Record<PmuId, Pmu> = {
  sgm: { id: "sgm", name: "SGM", short: "SG", hue: 168, layout: "activity" },
  nsdf: { id: "nsdf", name: "NSDF", short: "NS", hue: 24, layout: "activity" },
  "khelo-india": { id: "khelo-india", name: "Khelo India", short: "KI", hue: 248, layout: "tracker" },
};

export const USER_IDS = ["admin", "sgm_26", "nsdf_26", "Khelo_india"] as const;
export type UserId = (typeof USER_IDS)[number];

export interface User {
  id: UserId;
  name: string;
  /** null for the super admin, who sees every PMU. */
  pmu: PmuId | null;
}

export const USERS: Record<UserId, User> = {
  admin: { id: "admin", name: "Super Admin", pmu: null },
  sgm_26: { id: "sgm_26", name: "SGM", pmu: "sgm" },
  nsdf_26: { id: "nsdf_26", name: "NSDF", pmu: "nsdf" },
  Khelo_india: { id: "Khelo_india", name: "Khelo India", pmu: "khelo-india" },
};

/** The name the super admin's comments are signed with. */
export const ADMIN_COMMENT_NAME = "JS";

export function isPmuId(value: string): value is PmuId {
  return (PMU_IDS as readonly string[]).includes(value);
}

export function isUserId(value: string): value is UserId {
  return (USER_IDS as readonly string[]).includes(value);
}

/** Login IDs are matched without regard to case, so "khelo_india" works too. */
export function findUserId(typed: string): UserId | null {
  const wanted = typed.trim().toLowerCase();
  return USER_IDS.find((id) => id.toLowerCase() === wanted) ?? null;
}

export function pmusFor(user: User): PmuId[] {
  return user.pmu ? [user.pmu] : [...PMU_IDS];
}

export function canAccess(user: User, pmu: PmuId): boolean {
  return user.pmu === null || user.pmu === pmu;
}

/** Edits a PMU's sheets: its own login, and the super admin for every PMU. */
export function canEdit(user: User, pmu: PmuId): boolean {
  return user.pmu === null || user.pmu === pmu;
}

/** The PMU's own login only, for what is the team's alone: its private cell comments and its notifications. */
export function isOwnLogin(user: User, pmu: PmuId): boolean {
  return user.pmu === pmu;
}

export function homePath(user: User): string {
  return user.pmu ? `/${user.pmu}` : "/overview";
}
