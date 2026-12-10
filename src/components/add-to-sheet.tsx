import { useEffect, useRef, useState, type DragEvent } from "react";
import { FileAudio, Loader2, Mic, Pause, Play, Sparkles, Square } from "lucide-react";
import { NOTE_MAX, type DraftRow, type RowUpdate } from "@/lib/ai-rows";
import { api, ApiError } from "@/lib/api";
import { audioExtension, prepareAudio } from "@/lib/audio";
import { formatSeconds } from "@/lib/dates";
import { discardRecording, loadSavedRecording, type SavedRecording } from "@/lib/recording-store";
import type { Layout, PmuId } from "@/lib/users";
import { btn, field, Sheet } from "./ui";
import { MAX_RECORDING_SECONDS, useRecorder } from "./use-recorder";

const EXAMPLES: Record<Layout, string> = {
  activity: `Type or paste a note, such as:
CEO TOPS meeting held on 9 Dec, minutes to be drafted
Site visit to Bhiwani planned for 18 Dec
Steering Committee meeting is now confirmed for 15 Dec (updates the existing row)`,
  tracker: `Type or paste a note, such as:
SAI Infra to submit the Gwalior velodrome DPR by 15 Dec, Sh Jeevan Babu, high priority
Army Rowing Node proposal received, DO letter sent (updates the existing row)`,
};

interface Pending {
  audio: Blob;
  name: string;
  /** Set when a safety copy of a live recording is held on this device. */
  session: string | null;
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong. Try again.");

async function transcribe(pmu: PmuId, file: File): Promise<string> {
  const form = new FormData();
  form.append("file", file);
  let res: Response;
  try {
    res = await fetch(`/api/pmus/${pmu}/transcribe`, { method: "POST", credentials: "same-origin", headers: { "X-WT": "1" }, body: form });
  } catch {
    throw new ApiError("You seem to be offline. Check your connection and try again.", 0);
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401) {
    window.dispatchEvent(new Event("signed-out"));
    throw new ApiError("You've been signed out. Sign in again to continue.", 401);
  }
  if (!res.ok) throw new ApiError(data?.error ?? "Transcription didn't work. Try again in a moment.", res.status);
  return data.transcript as string;
}

/**
 * Typed or spoken notes, read by the AI into new rows and updates to existing rows. `onApply` puts them on
 * the sheet and returns how many changes it made.
 */
export function AddToSheet({
  pmu,
  weekOf,
  layout,
  onApply,
  onClose,
}: {
  pmu: PmuId;
  weekOf: string;
  layout: Layout;
  onApply: (result: { rows: DraftRow[]; updates: RowUpdate[] }) => number;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [recovered, setRecovered] = useState<SavedRecording | null>(null);
  const [dragging, setDragging] = useState(false);
  const fromAudio = useRef(false);

  const recorder = useRecorder(({ audio, session }) => {
    void listen({ audio, name: `recording.${audioExtension(audio.type)}`, session });
  });
  const recording = recorder.state !== "idle";

  useEffect(() => {
    let current = true;
    loadSavedRecording().then(
      (saved) => current && setRecovered(saved),
      () => {}
    );
    return () => {
      current = false;
    };
  }, []);

  async function listen(item: Pending) {
    setPending(item);
    setRecovered(null);
    setError("");
    setNotice("");
    try {
      setBusy("Preparing the audio…");
      const files = await prepareAudio(item.audio, item.name);
      const parts: string[] = [];
      for (const [index, file] of files.entries()) {
        setBusy(files.length > 1 ? `Transcribing part ${index + 1} of ${files.length}…` : "Transcribing…");
        const heard = await transcribe(pmu, file);
        if (heard) parts.push(heard);
      }
      if (parts.length === 0) throw new Error("No speech was heard in that audio.");
      fromAudio.current = true;
      setText((before) => [before.trim(), parts.join("\n")].filter(Boolean).join("\n"));
      setNotice("Here is what was heard. Check it, fix anything that's wrong, then press Add to sheet.");
      if (item.session) await discardRecording(item.session).catch(() => {});
      setPending(null);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy("");
    }
  }

  async function add() {
    setError("");
    setNotice("");
    setBusy("Reading the note…");
    try {
      const { rows, updates } = await api<{ rows: DraftRow[]; updates: RowUpdate[] }>(`/api/pmus/${pmu}/weeks/${weekOf}/extract`, "POST", { text: text.trim() });
      if (rows.length === 0 && updates.length === 0) {
        setNotice("Nothing to add or update was found in that note. Try wording it as an activity or task, or naming the row it is about.");
        return;
      }
      if (onApply({ rows, updates }) === 0) {
        setNotice("The rows in that note already say the same thing, so nothing changed.");
        return;
      }
      onClose();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy("");
    }
  }

  async function begin() {
    setError("");
    setNotice("");
    try {
      await recorder.start();
    } catch {
      setError("The microphone isn't available. Allow it for this site in your browser, then try again.");
    }
  }

  function takeFile(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("audio/") && !file.type.startsWith("video/") && !/\.(mp3|m4a|wav|ogg|webm|mp4|aac|flac|opus)$/i.test(file.name)) {
      setError("That doesn't look like an audio file. Try an MP3, M4A or WAV file.");
      return;
    }
    void listen({ audio: file, name: file.name, session: null });
  }

  const drop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (!recording && !busy) takeFile(event.dataTransfer.files[0]);
  };

  const canClose = () => {
    if (recording) {
      setError("Finish or discard the recording before closing.");
      return false;
    }
    if (busy) return false;
    return !text.trim() || window.confirm("Close without adding this note?");
  };

  const idle = !recording && !busy;

  return (
    <Sheet title="Add or update from a note" onClose={onClose} canClose={canClose}>
      <div className="space-y-4">
        {recovered && idle && (
          <div className="rounded-xl bg-warn-soft p-3 text-sm">
            <p className="font-medium text-warn">A recording from {new Date(recovered.startedAt).toLocaleString()} wasn&apos;t finished.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                className={btn.secondary}
                onClick={() => void listen({ audio: recovered.audio, name: `recording.${audioExtension(recovered.audio.type)}`, session: recovered.session })}
              >
                Use it
              </button>
              <button
                type="button"
                className={btn.ghost}
                onClick={() => {
                  void discardRecording(recovered.session).catch(() => {});
                  setRecovered(null);
                }}
              >
                Discard
              </button>
            </div>
          </div>
        )}

        <div>
          <label htmlFor="note-text" className="sr-only">
            Your note
          </label>
          <textarea
            id="note-text"
            rows={fromAudio.current || text.length > 200 ? 9 : 5}
            maxLength={NOTE_MAX}
            value={text}
            disabled={!idle}
            placeholder={EXAMPLES[layout]}
            onChange={(event) => setText(event.target.value)}
            className={`${field} text-base leading-6`}
          />
        </div>

        {error && (
          <p role="alert" className="rounded-lg bg-danger-soft p-3 text-sm text-danger">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="rounded-lg bg-accent-soft p-3 text-sm text-accent-ink">
            {notice}
          </p>
        )}

        <button type="button" className={`${btn.primary} min-h-12 w-full`} disabled={!idle || !text.trim()} onClick={() => void add()}>
          {busy === "Reading the note…" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="h-4 w-4" aria-hidden />}
          {busy === "Reading the note…" ? busy : "Add to sheet"}
        </button>

        <div className="flex items-center gap-3 text-xs text-muted" aria-hidden>
          <span className="h-px flex-1 bg-line" />
          or from audio
          <span className="h-px flex-1 bg-line" />
        </div>

        {busy && busy !== "Reading the note…" && (
          <p role="status" className="flex items-center justify-center gap-2 py-6 text-muted">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> {busy}
          </p>
        )}

        {pending && idle && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btn.primary} onClick={() => void listen(pending)}>
              Try again
            </button>
            <button
              type="button"
              className={btn.danger}
              onClick={() => {
                if (pending.session) void discardRecording(pending.session).catch(() => {});
                setPending(null);
                setError("");
              }}
            >
              Discard audio
            </button>
          </div>
        )}

        {recording ? (
          <div className="flex flex-col items-center gap-4 rounded-xl border border-line py-6 text-center">
            <button
              type="button"
              aria-label="Finish recording"
              onClick={recorder.stop}
              className="flex h-20 w-20 items-center justify-center rounded-full bg-danger text-surface transition-[box-shadow] duration-100"
              style={{ boxShadow: `0 0 0 ${4 + recorder.level * 22}px var(--c-danger-soft)` }}
            >
              <Square className="h-7 w-7" fill="currentColor" aria-hidden />
            </button>
            <p className="text-3xl font-semibold tabular-nums">{formatSeconds(recorder.seconds)}</p>
            <p className="px-4 text-sm text-muted">
              {recorder.state === "paused" ? "Paused" : "Recording"}. Stops at {formatSeconds(MAX_RECORDING_SECONDS)}. Keep the screen on.
            </p>
            {recorder.unsaved && <p className="px-4 text-sm text-warn">This browser can&apos;t keep a safety copy, so don&apos;t close the tab.</p>}
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" className={`${btn.secondary} min-h-11`} onClick={recorder.state === "paused" ? recorder.resume : recorder.pause}>
                {recorder.state === "paused" ? <Play className="h-4 w-4" aria-hidden /> : <Pause className="h-4 w-4" aria-hidden />}
                {recorder.state === "paused" ? "Resume" : "Pause"}
              </button>
              <button type="button" className={`${btn.primary} min-h-11`} onClick={recorder.stop}>
                Finish
              </button>
              <button type="button" className={`${btn.danger} min-h-11`} onClick={() => window.confirm("Discard this recording?") && recorder.cancel()}>
                Discard
              </button>
            </div>
          </div>
        ) : (
          idle && (
            <>
              <button type="button" className={`${btn.secondary} min-h-12 w-full`} onClick={() => void begin()}>
                <Mic className="h-4 w-4" aria-hidden /> Record audio
              </button>
              <label
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={drop}
                className={`flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border-2 border-dashed px-4 py-7 text-center transition-colors focus-within:border-accent hover:bg-raised ${
                  dragging ? "border-accent bg-accent-soft" : "border-line-strong"
                }`}
              >
                <FileAudio className="h-8 w-8 text-accent-ink" aria-hidden />
                <span className="font-medium">
                  Drop an audio file here, or <span className="text-accent-ink underline underline-offset-2">choose one</span>
                </span>
                <span className="text-sm text-muted">Up to 90 minutes or 150MB</span>
                <input
                  type="file"
                  accept="audio/*,video/mp4,video/webm"
                  className="sr-only"
                  onChange={(event) => {
                    takeFile(event.target.files?.[0]);
                    event.target.value = "";
                  }}
                />
              </label>
            </>
          )
        )}

        <p className="text-xs leading-5 text-muted">Audio and text are sent to Groq to be read, and recordings aren&apos;t kept. Ask people before recording them.</p>
      </div>
    </Sheet>
  );
}
