// Groq calls for "Add to the sheet": speech to text, and reading a note into rows. The key is the GROQ_API_KEY secret.
import { CHUNK_CHARS, CHUNK_CHARS_WITH_ROWS, instructions, parseExtraction, replySchema, splitNote, type DraftRow, type ExistingRow, type RowUpdate, type Extraction } from "../src/lib/ai-rows";
import type { Layout } from "../src/lib/users";

const GROQ_BASE = "https://api.groq.com/openai/v1";

/** The key, and (only for local testing against a stand-in) a different address. */
export interface GroqConfig {
  key?: string;
  base?: string;
}
const TRANSCRIBE_MODEL = "whisper-large-v3-turbo";
const CHAT_MODEL = "openai/gpt-oss-120b";
const MAX_RATE_LIMIT_WAIT_SECONDS = 20;

/** Carries a message that is safe and useful to show to the person using the app. */
export class GroqError extends Error {}

function keyOf(key: string | undefined): string {
  if (!key) throw new GroqError("The AI helper isn't set up yet (the GROQ_API_KEY secret is missing).");
  return key;
}

async function toError(res: Response, what: string): Promise<GroqError> {
  console.error(`[groq] ${what} failed (${res.status}):`, await res.text());
  if (res.status === 401) return new GroqError("Groq rejected the AI key. Replace the GROQ_API_KEY secret and try again.");
  if (res.status === 429) return new GroqError("Groq's free limit has been reached. Wait a minute, then try again.");
  if (res.status === 413) return new GroqError("That audio is too large to send. Try a shorter recording.");
  return new GroqError(`${what} didn't work. Try again in a moment.`);
}

export async function transcribeAudio(config: GroqConfig, file: Blob, filename: string): Promise<string> {
  const form = new FormData();
  form.append("file", file, filename);
  form.append("model", TRANSCRIBE_MODEL);
  const res = await fetch(`${config.base || GROQ_BASE}/audio/transcriptions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${keyOf(config.key)}` },
    body: form,
  });
  if (!res.ok) throw await toError(res, "Transcription");
  return ((await res.json()) as { text: string }).text.trim();
}

async function requestRows(config: GroqConfig, key: string, layout: Layout, note: string, today: string, groups: string[], existing: ExistingRow[], retried = false): Promise<Extraction> {
  const res = await fetch(`${config.base || GROQ_BASE}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: CHAT_MODEL,
      temperature: 0.2,
      reasoning_effort: "low",
      max_completion_tokens: 4000,
      response_format: { type: "json_schema", json_schema: { name: "sheet_rows", strict: true, schema: replySchema } },
      messages: [
        { role: "system", content: instructions(layout, today, groups, existing) },
        { role: "user", content: `<note>\n${note}\n</note>` },
      ],
    }),
  });

  if (res.status === 429 && !retried) {
    const wait = Number(res.headers.get("retry-after"));
    if (wait > 0 && wait <= MAX_RATE_LIMIT_WAIT_SECONDS) {
      await new Promise((resolve) => setTimeout(resolve, wait * 1000));
      return requestRows(config, key, layout, note, today, groups, existing, true);
    }
  }
  // Groq answers 400 when the model's reply broke the schema, which a second try often fixes.
  if (res.status === 400 && !retried) return requestRows(config, key, layout, note, today, groups, existing, true);
  if (!res.ok) throw await toError(res, "Reading the note");

  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const parsed = parseExtraction(data.choices?.[0]?.message?.content ?? "", note, existing.map((r) => r.ref));
  if (parsed) return parsed;
  if (!retried) return requestRows(config, key, layout, note, today, groups, existing, true);
  throw new GroqError("The AI's reply couldn't be read. Your note is still here, so you can try again.");
}

export interface NoteResult {
  summary: string;
  rows: DraftRow[];
  updates: RowUpdate[];
}

/** Reads a note into new rows and into changes to the `existing` rows. Each existing row's `ref` maps to `ids[ref]`. */
export async function extractRows(
  config: GroqConfig,
  layout: Layout,
  note: string,
  today: string,
  groups: string[],
  existing: (ExistingRow & { id: string })[] = []
): Promise<NoteResult> {
  const apiKey = keyOf(config.key);
  const results: Extraction[] = [];
  const size = existing.length > 0 ? CHUNK_CHARS_WITH_ROWS : CHUNK_CHARS;
  for (const part of splitNote(note, size)) results.push(await requestRows(config, apiKey, layout, part, today, groups, existing));
  const byRef = new Map(existing.map((r) => [r.ref, r]));
  const updates = results.flatMap((r) => r.updates).flatMap(({ ref, ...change }): RowUpdate[] => {
    const row = byRef.get(ref);
    return row ? [{ ...change, rowId: row.id, label: row.task || row.component }] : [];
  });
  return { summary: results.map((r) => r.summary).filter(Boolean).join(" "), rows: results.flatMap((r) => r.rows), updates };
}
