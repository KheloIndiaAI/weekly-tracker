// Groq reads files up to 25MB, so anything bigger is cut into short WAV slices and sent in parts.
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
export const MAX_FILE_BYTES = 150 * 1024 * 1024;
const SAMPLE_RATE = 16_000;
const SLICE_SECONDS = 115;
const MAX_MINUTES = 90;

export function audioExtension(mimeType: string): string {
  if (mimeType.includes("mp4")) return "m4a";
  if (mimeType.includes("ogg")) return "ogg";
  if (mimeType.includes("wav")) return "wav";
  return "webm";
}

export function encodeWav(samples: Float32Array, sampleRate: number = SAMPLE_RATE): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const write = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  write(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, sample * 0x7fff, true);
  }
  return new Blob([buffer], { type: "audio/wav" });
}

/** Returns pieces small enough to upload, in order. */
export async function prepareAudio(audio: Blob, name: string): Promise<File[]> {
  if (audio.size <= MAX_UPLOAD_BYTES) return [new File([audio], name, { type: audio.type })];
  if (audio.size > MAX_FILE_BYTES) throw new Error("That file is over 150MB. Split it and upload the parts.");

  let decoded: AudioBuffer;
  try {
    decoded = await new OfflineAudioContext(1, 1, SAMPLE_RATE).decodeAudioData(await audio.arrayBuffer());
  } catch {
    throw new Error("This browser can't read that audio file. Try an MP3, M4A or WAV file.");
  }
  if (decoded.duration > MAX_MINUTES * 60) {
    throw new Error(`That recording is over ${MAX_MINUTES} minutes. Split it and upload the parts.`);
  }

  const mono = new Float32Array(decoded.length);
  for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
    const data = decoded.getChannelData(channel);
    for (let i = 0; i < data.length; i++) mono[i] += data[i] / decoded.numberOfChannels;
  }

  const size = SLICE_SECONDS * SAMPLE_RATE;
  const files: File[] = [];
  for (let start = 0; start < mono.length; start += size) {
    files.push(new File([encodeWav(mono.subarray(start, start + size))], `part-${files.length + 1}.wav`));
  }
  return files;
}
