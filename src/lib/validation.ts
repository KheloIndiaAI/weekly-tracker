import { z } from "zod";
import { NOTE_MAX } from "./ai-rows";
import { CELL_NOTE_MAX } from "./cells";
import { COMMENT_MAX } from "./comments";
import { isRealDate } from "./dates";
import { ALIGNMENTS, FILL_CELLS, HIGHLIGHTS, MAX_SIZE, MIN_SIZE, SHEET_FONTS, TEXT_STYLES } from "./sheet";

const id = z.string().min(1).max(64);
const text = (max: number) => z.string().max(max);
const isoDate = z.string().refine(isRealDate, "must be a date like 2026-11-20");
const index = z.number().int().min(0).max(10_000);

const cellFormat = z.object({
  font: z.enum(SHEET_FONTS).optional(),
  size: z.number().min(MIN_SIZE).max(MAX_SIZE).optional(),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  color: z.string().regex(/^#[0-9a-f]{6}$/, "must be a colour such as #c00000").optional(),
  align: z.enum(ALIGNMENTS).optional(),
});

const rowFields = {
  component: text(300),
  task: text(4000),
  responsibility: text(1000),
  status: text(8000),
  nextSteps: text(8000),
  highlight: z.enum(HIGHLIGHTS),
  fills: z.partialRecord(z.enum(FILL_CELLS), z.enum(HIGHLIGHTS)),
  text: z.enum(TEXT_STYLES),
  // Optional with no default: a default would wipe the formatting on every other edit.
  formats: z.partialRecord(z.enum(FILL_CELLS), cellFormat).optional(),
};

export const rowSchema = z.object({ id, ...rowFields });
const sectionSchema = z.object({ id, component: text(300), rows: z.array(rowSchema).max(1000) });
export const sectionsSchema = z.array(sectionSchema).max(200);

export const opSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("addRow"), sectionId: id, index, row: rowSchema }),
  z.object({ type: z.literal("updateRow"), rowId: id, patch: z.object(rowFields).partial() }),
  z.object({ type: z.literal("deleteRow"), rowId: id }),
  z.object({ type: z.literal("moveRow"), rowId: id, sectionId: id, index }),
  z.object({ type: z.literal("addSection"), index, section: sectionSchema }),
  z.object({ type: z.literal("updateSection"), sectionId: id, component: text(300) }),
  z.object({ type: z.literal("deleteSection"), sectionId: id }),
  z.object({ type: z.literal("moveSection"), sectionId: id, index }),
]);

export const patchWeekSchema = z.object({ ops: z.array(opSchema).min(1).max(200) });

export const createWeekSchema = z.object({
  weekOf: isoDate,
  /** Copy the tasks of this earlier week. */
  copyFrom: isoDate.nullable().optional(),
  dropDone: z.boolean().optional(),
  /** Tasks read from an Excel file. */
  sections: sectionsSchema.optional(),
  /** Overwrite the week if it already exists (used by import). */
  replace: z.boolean().optional(),
});

export const loginSchema = z.object({ user: z.string().max(100), password: z.string().max(200) });

export function formatZodError(error: z.ZodError): string {
  const issue = error.issues[0];
  return issue ? `${issue.path.join(".") || "request"}: ${issue.message}` : "Invalid request";
}

/** What the super admin's box on a row now says. Empty takes the comment away. */
export const rowCommentSchema = z.object({ body: z.string().trim().max(COMMENT_MAX, "That comment is too long.") });

/** A PMU's private comment on a cell. Empty takes it away. */
export const cellNoteSchema = z.object({ body: z.string().trim().max(CELL_NOTE_MAX, "Keep comments under 2,000 characters.") });

/** Resolving or reopening takes a row's conversation as a whole: the comments the person was looking at. */
export const resolveCommentsSchema = z.object({ ids: z.array(z.string().min(1).max(64)).min(1).max(500), resolved: z.boolean() });

/** A note to turn into rows. */
export const extractSchema = z.object({ text: z.string().trim().min(1, "Type or say something first.").max(NOTE_MAX, "That note is too long. Split it in two.") });

const cadence = z.enum(["daily", "weekly", "off"]);

/** The admin's follow-up settings for an item. A field left out is left as it was. */
export const followupSchema = z.object({
  cadence: cadence.nullable().optional(),
  nextOn: isoDate.nullable().optional(),
  note: z.string().trim().max(1000, "Keep the note under 1,000 characters.").optional(),
});

/** Logs that a follow-up was done, and says when the next one is. */
export const followupDoneSchema = z.object({
  note: z.string().trim().max(1000, "Keep the note under 1,000 characters.").default(""),
  nextOn: isoDate.nullable().optional(),
});

/** Notifications the PMU has now seen. */
export const seenNotificationsSchema = z.object({ ids: z.array(id).min(1).max(50) });

/** Some notifications, or everything up to the newest one on screen ("Clear all"). */
export const dismissNotificationsSchema = z.union([seenNotificationsSchema, z.object({ upTo: z.string().min(1).max(40) })]);
