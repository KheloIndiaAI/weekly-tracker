// Saves a deck of slides as a PowerPoint file.

import { contentCells } from "./cells";
import type { Comment } from "./comments";
import { download } from "./download";
import type { FillCell } from "./sheet";
import type { Layout } from "./users";
import { commentLine, type Slide } from "./slides";

export async function downloadDeck(
  slides: Slide[],
  {
    priorities,
    comments,
    documents,
    footer,
    layout,
    fileName,
  }: {
    priorities: ReadonlySet<string>;
    comments: Comment[];
    /** The names of the files attached to a cell. */
    documents: (rowId: string, cell: FillCell) => string[];
    footer: string;
    layout: Layout;
    fileName: string;
  }
): Promise<void> {
  // Loaded only when asked for, as few visits need it.
  const { buildPptx } = await import("./pptx");
  const deck = slides.map((s) => ({
    ...s,
    priority: priorities.has(s.row.id),
    comment: commentLine(comments, s.row.id),
    files: Object.fromEntries(contentCells(layout).map((cell) => [cell, documents(s.row.id, cell)])),
  }));
  download(await buildPptx(deck, footer, layout), `${fileName}.pptx`);
}
