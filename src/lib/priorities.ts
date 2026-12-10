// Today's priorities: tasks the super admin stars for a PMU. A task stops being a priority once it is done.
import type { PmuId } from "./users";

/** A star the admin has put on a task. */
export interface Priority {
  pmu: PmuId;
  rowId: string;
}
