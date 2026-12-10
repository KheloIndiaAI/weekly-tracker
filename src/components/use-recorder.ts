import { useCallback, useEffect, useRef, useState } from "react";
import { discardRecording, saveChunk } from "@/lib/recording-store";

export const MAX_RECORDING_SECONDS = 30 * 60;
const CHUNK_MS = 5_000;
const BITS_PER_SECOND = 32_000; // Plenty for speech, and about 2.4MB for ten minutes.
const TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];

export interface Recording {
  audio: Blob;
  session: string;
}

type RecorderState = "idle" | "recording" | "paused";

export function useRecorder(onFinished: (recording: Recording) => void) {
  const [state, setState] = useState<RecorderState>("idle");
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [unsaved, setUnsaved] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const cleanup = useRef<() => void>(() => {});
  const finished = useRef(onFinished);
  const cancelled = useRef(false);

  useEffect(() => {
    finished.current = onFinished;
  }, [onFinished]);

  const start = useCallback(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mimeType = TYPES.find((type) => MediaRecorder.isTypeSupported(type));
    const media = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: BITS_PER_SECOND });
    const session = crypto.randomUUID();
    const startedAt = Date.now();
    const chunks: Blob[] = [];
    const type = media.mimeType || mimeType || "audio/webm";

    const audio = new AudioContext();
    const analyser = audio.createAnalyser();
    analyser.fftSize = 512;
    audio.createMediaStreamSource(stream).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);

    let elapsed = 0;
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      if (media.state === "recording") {
        elapsed += now - last;
        analyser.getByteTimeDomainData(samples);
        setLevel(Math.min(1, Math.max(...samples.map((value) => Math.abs(value - 128))) / 64));
        setSeconds(Math.floor(elapsed / 1000));
        if (elapsed >= MAX_RECORDING_SECONDS * 1000) media.stop();
      }
      last = now;
    }, 120);

    let wakeLock: WakeLockSentinel | null = null;
    navigator.wakeLock?.request("screen").then(
      (lock) => (wakeLock = lock),
      () => {}
    );
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);

    let cleaned = false;
    cleanup.current = () => {
      if (cleaned) return;
      cleaned = true;
      clearInterval(timer);
      stream.getTracks().forEach((track) => track.stop());
      void audio.close();
      void wakeLock?.release();
      window.removeEventListener("beforeunload", warn);
    };

    let saving: Promise<void> = Promise.resolve();
    media.ondataavailable = (event) => {
      if (event.data.size === 0) return;
      chunks.push(event.data);
      saving = saving
        .then(() => saveChunk({ session, startedAt, type, blob: event.data }))
        .catch(() => setUnsaved(true));
    };
    media.onstop = async () => {
      cleanup.current();
      setState("idle");
      setLevel(0);
      await saving;
      if (cancelled.current) await discardRecording(session).catch(() => {});
      else finished.current({ audio: new Blob(chunks, { type }), session });
    };

    cancelled.current = false;
    recorder.current = media;
    setSeconds(0);
    setUnsaved(false);
    media.start(CHUNK_MS);
    setState("recording");
  }, []);

  useEffect(
    () => () => {
      if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
      cleanup.current();
    },
    []
  );

  return {
    state,
    seconds,
    level,
    /** True when this device can't keep a safety copy, for example in private browsing. */
    unsaved,
    start,
    pause: () => {
      recorder.current?.pause();
      setLevel(0);
      setState("paused");
    },
    resume: () => {
      recorder.current?.resume();
      setState("recording");
    },
    stop: () => recorder.current?.stop(),
    cancel: () => {
      cancelled.current = true;
      recorder.current?.stop();
    },
  };
}
