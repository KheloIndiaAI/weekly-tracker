// A Word, Excel or CSV document attached to a cell, shown in its own tab. The file is read on this device.
import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { btn, card, Empty } from "@/components/ui";
import { extensionOf } from "@/lib/cells";
import type { ViewBlock, ViewRun } from "@/lib/document-view";
import { viewWorkbook } from "@/lib/excel";
import type { PmuId } from "@/lib/users";

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; name: string; blocks: ViewBlock[] };

function nameFrom(disposition: string | null): string {
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition ?? "")?.[1];
  return encoded ? decodeURIComponent(encoded) : "Document";
}

async function blocksOf(name: string, file: ArrayBuffer): Promise<ViewBlock[]> {
  switch (extensionOf(name)) {
    case "docx":
      return (await import("@/lib/document-view")).viewWord(file);
    case "csv":
      return (await import("@/lib/document-view")).viewCsv(file);
    case "xlsx":
      return viewWorkbook(file);
    default:
      throw new Error("This kind of file can't be shown here. Download it to open it.");
  }
}

function Runs({ runs }: { runs: ViewRun[] }) {
  return runs.map((run, i) => (
    <span key={i} className={`${run.bold ? "font-semibold" : ""} ${run.tone ? `tx-${run.tone}` : ""}`}>
      {run.text}
    </span>
  ));
}

function Picture({ bytes }: { bytes: Uint8Array }) {
  const url = useMemo(() => URL.createObjectURL(new Blob([new Uint8Array(bytes)])), [bytes]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return <img src={url} alt="A picture in the document" className="mx-auto max-w-full" />;
}

function Block({ block }: { block: ViewBlock }) {
  if (block.kind === "picture") return <Picture bytes={block.bytes} />;
  if (block.kind === "text") {
    return (
      <p className="min-h-4 whitespace-pre-wrap break-words">
        <Runs runs={block.runs} />
      </p>
    );
  }
  return (
    <div>
      {block.heading && <h2 className="mb-1 text-sm font-bold">{block.heading}</h2>}
      <div className="overflow-x-auto">
        <table className="min-w-full border-collapse text-sm">
          <tbody>
            {block.rows.map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) => (
                  <td
                    key={c}
                    colSpan={cell.colSpan}
                    rowSpan={cell.rowSpan}
                    className={`min-w-16 max-w-md whitespace-pre-wrap break-words border border-line-strong px-2 py-1.5 align-top ${cell.fill !== "none" ? `hl-${cell.fill}` : ""}`}
                  >
                    {cell.paragraphs.map((runs, p) => (
                      <div key={p} className="min-h-4">
                        <Runs runs={runs} />
                      </div>
                    ))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function DocumentViewPage({ pmu, documentId }: { pmu: PmuId; documentId: string }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const url = `/api/pmus/${pmu}/documents/${encodeURIComponent(documentId)}`;

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const res = await fetch(url, { credentials: "same-origin" });
        if (!res.ok) {
          if (res.status === 401) window.dispatchEvent(new Event("signed-out"));
          throw new Error(res.status === 404 ? "This document has been deleted." : "The document couldn't be opened.");
        }
        const name = nameFrom(res.headers.get("Content-Disposition"));
        document.title = name;
        const blocks = await blocksOf(name, await res.arrayBuffer());
        if (live) setState({ status: "ready", name, blocks });
      } catch (err) {
        if (live) setState({ status: "error", message: err instanceof Error ? err.message : "The document couldn't be opened." });
      }
    })();
    return () => {
      live = false;
    };
  }, [url]);

  return (
    <main className="mx-auto min-h-dvh max-w-6xl p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="min-w-0 flex-1 break-words text-lg font-bold">{state.status === "ready" ? state.name : "Document"}</h1>
        <a href={url} download className={btn.secondary}>
          <Download className="h-4 w-4" aria-hidden /> Download
        </a>
      </div>
      {state.status === "loading" && <p role="status" className="text-sm text-muted">Opening…</p>}
      {state.status === "error" && <Empty title="Can't show this document">{state.message}</Empty>}
      {state.status === "ready" && (
        <div className={`${card} space-y-3 p-4 text-sm leading-relaxed sm:p-6`}>
          {state.blocks.map((block, i) => (
            <Block key={i} block={block} />
          ))}
        </div>
      )}
    </main>
  );
}
