import { useEffect, useState } from "react";
import { ClipboardList, Eye, MoreHorizontal, Presentation, Printer, Rows3 } from "lucide-react";
import { CellPopup } from "@/components/cell-extras";
import { SlideDeck } from "@/components/slide-deck";
import { useToast } from "@/components/toast";
import { btn, Menu, MenuItem, Segmented } from "@/components/ui";
import { useCellExtras } from "@/components/use-cell-extras";
import { usePmuTracking } from "@/lib/admin-data";
import { api } from "@/lib/api";
import type { Comment } from "@/lib/comments";
import { weekRange } from "@/lib/dates";
import { downloadDeck } from "@/lib/deck-file";
import { navigate } from "@/lib/router";
import { groupTones, serials, type FillCell, type Week } from "@/lib/sheet";
import { slidesOf } from "@/lib/slides";
import { usePrinting } from "@/lib/use-printing";
import { PMUS, type PmuId } from "@/lib/users";
import { SectionsPage } from "./admin-sections";

/** The two pages a PMU has: its sheet, and how that sheet looks on the admin's dashboard. */
export function PmuTabs({ pmu, view }: { pmu: PmuId; view: "sheet" | "admin" }) {
  const tabs = [
    { id: "sheet", href: `/${pmu}`, label: "My sheet", icon: ClipboardList },
    { id: "admin", href: `/${pmu}/admin-view`, label: "How admin sees it", icon: Eye },
  ] as const;
  return (
    <nav aria-label="Pages" className="no-print">
      <div className="inline-flex gap-1 rounded-xl border border-line bg-raised p-1">
        {tabs.map((tab) => (
          <a
            key={tab.id}
            href={tab.href}
            aria-current={view === tab.id ? "page" : undefined}
            onClick={(event) => {
              event.preventDefault();
              navigate(tab.href);
            }}
            className="flex min-h-10 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3.5 text-sm font-medium text-muted transition-colors hover:text-ink aria-[current=page]:bg-surface aria-[current=page]:text-ink aria-[current=page]:shadow-sm"
          >
            <tab.icon className="h-4 w-4" aria-hidden />
            {tab.label}
          </a>
        ))}
      </div>
    </nav>
  );
}

/** A PMU's own sheet as the admin sees it: its sections, or the slides. Worked out from the PMU's own sheet. */
export function PmuAdminView({ pmu }: { pmu: PmuId }) {
  const { fail } = useToast();
  const data = usePmuTracking(pmu, true);
  const [reported, setReported] = useState(false);
  const [view, setView] = useState<"sections" | "slides">("slides");
  useEffect(() => {
    if (data.failed && !data.loaded && !reported) {
      setReported(true);
      fail(data.failed);
    }
  }, [data.failed, data.loaded, reported, fail]);

  if (!data.loaded) return <div className="h-64 animate-pulse rounded-2xl bg-raised" aria-busy="true" />;
  return (
    <div className="space-y-4" data-print={view === "slides" ? "slides" : undefined}>
      <div className="no-print">
        <Segmented
          label="Layout"
          value={view}
          onChange={setView}
          options={[
            { value: "slides", label: <><Presentation className="h-4 w-4" aria-hidden /> Slides</> },
            { value: "sections", label: <><Rows3 className="h-4 w-4" aria-hidden /> Sections</> },
          ]}
        />
      </div>
      {view === "slides" ? <PmuSlides pmu={pmu} week={data.week} priorities={data.priorities} /> : <SectionsPage data={data} mode="pmu" />}
    </div>
  );
}

/** The team's latest week as slides, to present, download or print. Nothing is changed from here. */
function PmuSlides({ pmu, week, priorities }: { pmu: PmuId; week: Week | null; priorities: ReadonlySet<string> }) {
  const [comments, setComments] = useState<Comment[]>([]);
  const printing = usePrinting();
  const { fail } = useToast();
  const weekOf = week?.weekOf;
  const extras = useCellExtras(pmu, weekOf ?? null, { canNote: false, canUpload: false });
  useEffect(() => {
    if (!weekOf) return;
    api<{ comments: Comment[] }>(`/api/pmus/${pmu}/weeks/${weekOf}/comments`)
      .then(({ comments: notes }) => setComments(notes))
      // The slides still show; their comment bars stay empty.
      .catch(() => {});
    // Asked again whenever the sheet is, so a new comment appears.
  }, [pmu, weekOf, week]);

  const { name, layout } = PMUS[pmu];
  const range = week ? weekRange(week.weekOf) : "";
  const footer = week ? `${name} · ${range}` : name;
  const slides = slidesOf(week?.sections ?? [], groupTones(week?.sections ?? []));
  const exportSlides = () =>
    downloadDeck(slides, { priorities, comments, documents: (rowId: string, cell: FillCell) => extras.documentsAt(rowId, cell).map((d) => d.name), footer, layout, fileName: `Priority Activity List - ${name} - ${range}` }).catch(fail);

  return (
    <div className="screen-slides">
      <SlideDeck
        slides={slides}
        layout={layout}
        footer={footer}
        placeKey={`slide:${pmu}:${weekOf}`}
        priorities={priorities}
        comments={comments}
        docs={extras}
        printing={printing}
        actions={
          <Menu label="More" className={`${btn.secondary} !min-h-9 text-sm`} icon={<MoreHorizontal className="h-4 w-4" aria-hidden />}>
            {(close) => (
              <>
                <MenuItem icon={<Presentation />} onClick={() => (close(), void exportSlides())}>
                  Download as PowerPoint
                </MenuItem>
                <MenuItem icon={<Printer />} onClick={() => (close(), setTimeout(() => window.print(), 50))}>
                  Print / save as PDF
                </MenuItem>
              </>
            )}
          </Menu>
        }
      />
      {week && <CellPopup extras={extras} layout={layout} serial={serials(week.sections)} />}
    </div>
  );
}
