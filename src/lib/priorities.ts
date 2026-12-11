// Today's priorities: tasks starred on a PMU's sheet, by its own login or the super admin. A task stops being a
// priority once it is done.
import type { PmuId } from "./users";

/** A star on a task. */
export interface Priority {
  pmu: PmuId;
  rowId: string;
  /** The super admin's stars can't be taken off by the PMU. */
  byAdmin: boolean;
}
