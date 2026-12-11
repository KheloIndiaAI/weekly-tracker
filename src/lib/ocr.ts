// Reads pictures of a sheet (photos, screenshots and scanned pages) on this device: the table's borders come from
// the pixels and the words from Tesseract. Nothing is sent anywhere.
import type { Line as TextLine, Page } from "tesseract.js";
import { analysePicture, estimateSkew, grayscale, toPage, type Word } from "./image-table";
import type { PageContent } from "./pdf-table";

/** Pictures are brought to this width, where the table finder's measurements hold. */
export const PICTURE_WIDTH = 2200;
const MAX_HEIGHT = 6000;

export interface Picture {
  image: CanvasImageSource & { width: number; height: number };
  /** The page's width in the table reader's units, when it comes from a PDF. */
  pageWidth?: number;
}

export type Progress = (message: string) => void;

function canvasOf(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** The picture on white at the working size, turned by `degrees` anticlockwise. */
function draw({ image }: Picture, degrees: number) {
  const scale = Math.min(PICTURE_WIDTH / image.width, MAX_HEIGHT / image.height);
  const [width, height] = [Math.round(image.width * scale), Math.round(image.height * scale)];
  const canvas = canvasOf(width, height);
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = "high";
  context.translate(width / 2, height / 2);
  context.rotate((-degrees * Math.PI) / 180);
  context.drawImage(image, -width / 2, -height / 2, width, height);
  return context.getImageData(0, 0, width, height);
}

function wordsOf(page: Page): Word[] {
  const lines: TextLine[] = (page.blocks ?? []).flatMap((block) => block.paragraphs.flatMap((paragraph) => paragraph.lines));
  return lines.flatMap((line) => {
    const { baseline, rowAttributes, bbox } = line;
    const slope = baseline.x1 > baseline.x0 ? (baseline.y1 - baseline.y0) / (baseline.x1 - baseline.x0) : 0;
    const height = rowAttributes?.rowHeight || bbox.y1 - bbox.y0;
    return line.words
      .filter((word) => word.confidence > 20)
      .map((word) => ({
        text: word.text,
        ...word.bbox,
        baseline: baseline.y0 + slope * ((word.bbox.x0 + word.bbox.x1) / 2 - baseline.x0),
        height,
      }));
  });
}

/** The words, borders and cell colours of each picture, as the table reader expects them. */
export async function readPictures(pictures: (() => Promise<Picture>)[], onProgress: Progress = () => {}): Promise<PageContent[]> {
  const { createWorker, PSM } = await import("tesseract.js");
  let label = "Starting the text reader…";
  onProgress(label);
  const worker = await createWorker("eng", 1, {
    // All of it is served by this app: see vite-vendor-files.ts.
    workerPath: "/vendor/tesseract/worker.min.js",
    workerBlobURL: false,
    corePath: "/vendor/tesseract/tesseract-core-simd-lstm.wasm.js",
    langPath: "/vendor/tesseract",
    cacheMethod: "none",
    logger: (message) => {
      if (message.status === "recognizing text") onProgress(`${label} ${Math.round(message.progress * 100)}%`);
    },
    // Without this a failure is also thrown out of the worker's message handler.
    errorHandler: () => {},
  }).catch(() => {
    throw new Error("The text reader couldn't start. Check your connection and try again.");
  });

  try {
    // Text is looked for everywhere on the page, as each cell stands on its own.
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, preserve_interword_spaces: "1", user_defined_dpi: "220" });
    const pages: PageContent[] = [];
    for (const [index, load] of pictures.entries()) {
      label = pictures.length > 1 ? `Reading page ${index + 1} of ${pictures.length}…` : "Reading the picture…";
      onProgress(label);
      const picture = await load();
      let pixels = draw(picture, 0);
      const skew = estimateSkew(grayscale(pixels.data, pixels.width, pixels.height), pixels.width, pixels.height);
      if (Math.abs(skew) >= 0.1) pixels = draw(picture, skew);

      const analysis = analysePicture(pixels.data, pixels.width, pixels.height);
      const plain = canvasOf(pixels.width, pixels.height);
      const image = new ImageData(pixels.width, pixels.height);
      analysis.plain.forEach((value, i) => image.data.set([value, value, value, 255], i * 4));
      plain.getContext("2d")!.putImageData(image, 0, 0);

      const { data } = await worker.recognize(plain, {}, { blocks: true });
      pages.push({ ...toPage(analysis, wordsOf(data), pixels.width, picture.pageWidth), scanned: true });
    }
    return pages;
  } finally {
    await worker.terminate();
  }
}

/** Opens an uploaded picture, upright however the camera was held. */
export const pictureFrom = (file: Blob) => async (): Promise<Picture> => ({
  image: await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => {
    throw new Error("That picture can't be opened. Save it as JPG or PNG and try again.");
  }),
});
