"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown } from "lucide-react";
import { formatPct } from "@/components/AtRiskBadge";
import { Dialog } from "@/components/ui/dialog";
import { cn } from "@/components/ui";
import { isAtRisk } from "@/lib/obe/engine";
import { explainPlo, neededScore, outlookAt, type CoursePart, type EvidenceCourse, type PloOutlook } from "@/lib/obe/evidence";
import type { PloInfo } from "@/lib/obe/types";

/** "+3.2" or "−3.2" (a real minus sign, so columns line up). */
function signed(v: number): string {
  const text = Math.abs(v).toFixed(1);
  return text === "0.0" ? text : `${v < 0 ? "−" : "+"}${text}`;
}

/**
 * Where one PLO value comes from, course by course and assessment by assessment, and what the
 * remaining work can still do to it. The points in the list add up to the gap to the target.
 */
export function PloEvidenceDialog({
  plo,
  onClose,
  courses,
  outlook,
  target,
  studentName,
}: {
  /** The PLO to explain; null keeps the dialog closed. */
  plo: PloInfo | null;
  onClose: () => void;
  courses: EvidenceCourse[];
  /** null: nothing left to assess. undefined: a past period is shown, so the question doesn't apply. */
  outlook: PloOutlook | null | undefined;
  target: number;
  studentName: string;
}) {
  const t = useTranslations("evidence");
  // Keep the last PLO while the closing animation runs, so the content doesn't vanish first.
  const [last, setLast] = useState(plo);
  if (plo && plo !== last) setLast(plo);
  const shown = plo ?? last;
  const explanation = shown && explainPlo(courses, shown.number, target);
  if (!shown) return null;

  const gap = explanation ? explanation.value - target : 0;
  const scale = explanation ? Math.max(...explanation.courses.map((c) => Math.abs(c.pull)), 0.1) : 1;
  return (
    <Dialog open={plo !== null} onClose={onClose} size="lg" closedby="any" variant="sheet" title={`${shown.code} · ${shown.shortLabel}`} description={studentName}>
      {explanation && (
        <div className="space-y-6 pb-2">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <span className={cn("text-3xl font-semibold tabular", isAtRisk(explanation.value, target) && "text-risk")}>{formatPct(explanation.value, target)}</span>
            <span className="text-sm text-muted">
              {isAtRisk(explanation.value, target) ? t("below", { points: Math.max(0.1, -gap).toFixed(1), target }) : t("above", { points: gap.toFixed(1), target })}
            </span>
          </div>

          {/* Remounted per PLO, so the slider starts at that PLO's own answer. */}
          {outlook && <Planner key={shown.number} outlook={outlook} target={target} />}
          {outlook === null && <p className="rounded-lg bg-surface-2 px-4 py-3 text-sm">{t("nothingLeft")}</p>}

          <section aria-labelledby="evidence-parts">
            <h3 id="evidence-parts" className="text-sm font-semibold">
              {t("partsTitle")}
            </h3>
            <p className="mb-2 text-xs text-muted">{t("partsDescription", { target })}</p>
            <ul className="divide-y divide-border border-y border-border">
              {explanation.courses.map((c) => (
                <CourseRow key={c.offeringId} course={c} scale={scale} />
              ))}
            </ul>
            <div className="flex items-baseline justify-between gap-4 pt-2 text-sm">
              <span>{t("total", { sks: explanation.totalSks, target })}</span>
              <span className={cn("font-semibold tabular", gap < 0 ? "text-risk" : "text-ok")}>{signed(gap)}</span>
            </div>
          </section>
        </div>
      )}
    </Dialog>
  );
}

function CourseRow({ course: c, scale }: { course: CoursePart; scale: number }) {
  const t = useTranslations("evidence");
  const half = Math.min(50, (Math.abs(c.pull) / scale) * 50);
  return (
    <li>
      <details className="ui-collapse group/e">
        <summary className="grid cursor-pointer list-none grid-cols-[1rem_minmax(0,1fr)_3rem] items-center gap-x-3 gap-y-1.5 py-2.5 text-sm hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand sm:grid-cols-[1rem_minmax(0,1fr)_12rem_3rem] [&::-webkit-details-marker]:hidden">
          <ChevronDown className="size-4 text-muted transition-transform duration-(--dur-2) group-open/e:rotate-180 motion-reduce:transition-none" aria-hidden />
          <span className="min-w-0">
            <span className="block truncate font-medium">
              {c.code} · {c.title}
            </span>
            <span className="block text-xs text-muted tabular">{t("courseMeta", { value: formatPct(c.value), sks: c.sks, semester: c.semester })}</span>
          </span>
          {/* Centre line = the target. Left pulls the value down, right lifts it. */}
          <span aria-hidden className="relative order-last col-span-2 col-start-2 h-3 sm:order-none sm:col-span-1 sm:col-start-auto">
            <span className="absolute inset-y-0 left-1/2 border-l border-(--chart-target)" />
            <span className={cn("absolute inset-y-0.5", c.pull < 0 ? "right-1/2 bg-risk" : "left-1/2 bg-ok")} style={{ width: `${half}%` }} />
          </span>
          <span className={cn("text-right font-medium tabular", c.pull < 0 ? "text-risk" : "text-ok")}>{signed(c.pull)}</span>
        </summary>
        <div className="pb-3 pl-7">
          <table className="w-full text-xs">
            <thead className="text-left text-muted">
              <tr>
                <th className="py-1 font-medium">{t("assessment")}</th>
                <th className="py-1 pl-3 text-right font-medium">{t("score")}</th>
                <th className="py-1 pl-3 text-right font-medium" title={t("weightHint")}>
                  {t("weight")}
                </th>
                <th className="w-14 py-1 text-right font-medium">{t("points")}</th>
              </tr>
            </thead>
            <tbody className="tabular">
              {c.assessments.map((a) => (
                <tr key={a.id} className="border-t border-border">
                  <td className="py-1.5">{a.title}</td>
                  <td className="py-1.5 pl-3 text-right">
                    {a.score} / {a.maxPoints} <span className="text-muted">({formatPct(a.pct)})</span>
                  </td>
                  <td className="py-1.5 pl-3 text-right">{formatPct(a.weight * 100)}</td>
                  <td className="py-1.5 pl-3 text-right">{signed(a.pull)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {c.missing.length > 0 && <p className="mt-1.5 text-xs text-warn">{t("missing", { list: c.missing.join(", ") })}</p>}
        </div>
      </details>
    </li>
  );
}

/** "What if": the average on the remaining work, and the PLO value it would lead to. */
function Planner({ outlook, target }: { outlook: PloOutlook; target: number }) {
  const t = useTranslations("evidence");
  const need = neededScore(outlook, target);
  const [score, setScore] = useState(need === null ? 100 : Math.ceil(need || target));
  const result = outlookAt(outlook, score);
  const risk = isAtRisk(result, target);
  return (
    <section aria-labelledby="evidence-plan" className="rounded-lg border border-border bg-surface-2 px-4 py-3.5">
      <h3 id="evidence-plan" className="text-sm font-semibold">
        {need === null
          ? t("outOfReach", { max: formatPct(outlookAt(outlook, 100), target) })
          : need === 0
            ? t("safe", { min: formatPct(outlookAt(outlook, 0)) })
            : t("needs", { score: need, target })}
      </h3>
      <p className="mt-0.5 text-xs text-muted">{t("remaining", { list: outlook.upcoming.map((u) => `${u.code} (${u.titles.join(", ")})`).join("; ") })}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <label htmlFor="evidence-score">{t("ifAverage")}</label>
        <input
          id="evidence-score"
          type="range"
          min={0}
          max={100}
          step={1}
          value={score}
          onChange={(e) => setScore(Number(e.target.value))}
          aria-valuetext={t("sliderText", { score, result: formatPct(result, target) })}
          className="h-6 min-w-40 flex-1 cursor-pointer accent-(--brand) focus-visible:outline-2 focus-visible:outline-brand"
        />
        <output htmlFor="evidence-score" className="tabular">
          <span className="inline-block w-11 text-right">{score}%</span>
          <span aria-hidden className="mx-2 text-muted">
            →
          </span>
          <span className={cn("inline-block w-14 font-semibold", risk ? "text-risk" : "text-ok")}>{formatPct(result, target)}</span>
        </output>
      </div>
    </section>
  );
}
