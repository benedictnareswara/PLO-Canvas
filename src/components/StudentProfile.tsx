"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowRight, ChevronDown, Lightbulb } from "lucide-react";
import { PloRadar } from "@/components/charts/PloRadar";
import { PloEvidenceDialog } from "@/components/PloEvidenceDialog";
import { PloCell, formatPct } from "@/components/AtRiskBadge";
import { PeriodPicker, useAnalyticsFilters } from "@/components/analytics/filters";
import { Badge, Card, CardBody, CardHeader, Meter, SummaryStrip, cn } from "@/components/ui";
import { atRiskPlos, cumulativeForStudent, rowsToSums, toPloValues } from "@/lib/obe/aggregate";
import { isAtRisk, isFullyAssessed } from "@/lib/obe/engine";
import { neededScore, outlookAt, ploOutlook } from "@/lib/obe/evidence";
import { inPeriod } from "@/lib/obe/semesters";
import type { StudentCourseView, StudentProfileData } from "@/lib/obe/queries";

/**
 * One student's outcomes. Laid out for phones first: summary, period, radar, the outcome list
 * (each PLO against the target, with guidance on where at-risk PLOs are assessed), then courses
 * that expand to their assessments.
 */
export function StudentProfile({ data, audience }: { data: StudentProfileData; audience: "self" | "staff" }) {
  const t = useTranslations("profile");
  const { student, plos, threshold, rows, courses } = data;
  const { period, setPeriod } = useAnalyticsFilters(threshold);

  const sums = useMemo(() => rowsToSums(rows), [rows]);
  const values = useMemo(() => toPloValues(cumulativeForStudent(sums, student.id, period), plos), [sums, student.id, period, plos]);
  const risky = atRiskPlos(values, threshold);
  const visibleCourses = courses.filter((c) => inPeriod(c.semester, period));
  const graded = courses.filter((c) => c.grade !== null);
  const completedSks = graded.reduce((s, c) => s + c.sks, 0);
  const evidenced = Object.values(values).filter((v) => v !== null).length;
  const ploCode = (n: number) => plos.find((p) => p.number === n)?.code ?? `PLO ${n}`;

  const [explained, setExplained] = useState<number | null>(null);
  // What to do about each at-risk PLO. Remaining work changes the cumulative value, so this
  // always speaks about the cumulative view, whatever period is on screen.
  const cumulative = useMemo(() => toPloValues(cumulativeForStudent(sums, student.id), plos), [sums, student.id, plos]);
  const advice = atRiskPlos(cumulative, threshold).map((n) => {
    const outlook = ploOutlook(courses, n);
    const next = data.notTaken.filter((c) => c.plos.includes(n)).slice(0, 3).map((c) => c.code);
    return { plo: n, outlook, need: outlook && neededScore(outlook, threshold), next };
  });

  return (
    <div className="space-y-6">
      <SummaryStrip
        items={[
          { label: t("cohort"), value: student.cohortYear ? t("classOf", { year: student.cohortYear }) : "—", hint: `NIM ${student.studentId ?? "—"}` },
          { label: t("courses"), value: graded.length, hint: t("sksAssessed", { sks: completedSks }) },
          { label: t("plosEvidenced"), value: `${evidenced}/${plos.length}` },
          {
            label: t("plosAtRisk"),
            value: risky.length,
            tone: risky.length ? "risk" : "ok",
            hint: risky.length ? risky.map(ploCode).join(", ") : t("allMet", { target: threshold }),
          },
        ]}
      />

      <PeriodPicker value={period} onChange={setPeriod} />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {/* The outcome list is long: on wide screens the chart stays in view beside it. */}
        <Card className="self-start xl:sticky xl:top-6">
          <CardHeader title={t("chartTitle")} description={t("chartDescription", { target: threshold })} />
          <CardBody>
            <PloRadar plos={plos} threshold={threshold} series={[{ key: "student", label: student.name, values }]} onSelect={setExplained} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t("outcomesTitle")} description={t("outcomesDescription", { target: threshold })} />
          {advice.length > 0 && (
            <div className="border-b border-border bg-warn-soft/60 px-5 py-3">
              <p className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-warn">
                <Lightbulb className="size-4" aria-hidden /> {audience === "self" ? t("guidanceTitleSelf") : t("guidanceTitleStaff")}
              </p>
              <ul className="space-y-1.5 text-sm">
                {advice.map((a) => (
                  <li key={a.plo}>
                    <span className="font-medium">{ploCode(a.plo)}</span>{" "}
                    {!a.outlook
                      ? t("advice.nothingLeft")
                      : a.need === null
                        ? t("advice.outOfReach", { max: formatPct(outlookAt(a.outlook, 100), threshold) })
                        : t("advice.needs", { score: a.need!, target: threshold, courses: a.outlook.upcoming.map((u) => u.code).join(", ") })}
                    {(!a.outlook || a.need === null) && a.next.length > 0 && ` ${t("advice.next", { courses: a.next.join(", ") })}`}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <ul className="divide-y divide-border">
            {plos.map((p) => {
              const v = values[p.number];
              const risk = isAtRisk(v, threshold);
              return (
                <li key={p.id} className="px-5 py-3">
                  <div className="mb-1.5 flex items-baseline justify-between gap-3">
                    <div className="min-w-0 text-sm">
                      <span className="font-medium">{p.code}</span> <span className="text-muted">· {p.shortLabel}</span>
                    </div>
                    <span className={cn("text-sm tabular", risk ? "font-semibold text-risk" : v === null ? "text-muted" : "font-medium")}>
                      {v === null ? t("noEvidence") : formatPct(v, threshold)}
                      {risk && <span className="sr-only"> {t("atRisk")}</span>}
                    </span>
                  </div>
                  <Meter value={v} target={threshold} tone={v === null ? "brand" : risk ? "risk" : "ok"} label={`${p.code}: ${v === null ? t("noEvidence") : formatPct(v, threshold)}`} />
                  <p className="mt-1 line-clamp-2 text-xs text-muted" title={p.description}>
                    {p.description}
                  </p>
                  {v !== null && (
                    <button
                      type="button"
                      onClick={() => setExplained(p.number)}
                      aria-label={t("whyLabel", { plo: p.code })}
                      className="mt-1 inline-flex items-center gap-1 rounded text-xs font-medium text-brand underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-brand"
                    >
                      {t("why")} <ArrowRight className="size-3" aria-hidden />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      </div>

      <Card>
        <CardHeader title={t("coursesTitle")} description={student.advisorName ? t("advisor", { name: student.advisorName }) : undefined} />
        {visibleCourses.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted">{t("noCourses")}</p>
        ) : (
          <ul className="divide-y divide-border">
            {visibleCourses.map((c) => (
              <li key={c.offeringId} className="[contain-intrinsic-size:auto_4.5rem] [content-visibility:auto]">
                <CourseCard course={c} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      <PloEvidenceDialog
        plo={plos.find((p) => p.number === explained) ?? null}
        onClose={() => setExplained(null)}
        courses={visibleCourses}
        outlook={period === "all" && explained !== null ? ploOutlook(courses, explained) : undefined}
        target={threshold}
        studentName={student.name}
      />
    </div>
  );
}

function CourseCard({ course }: { course: StudentCourseView }) {
  const t = useTranslations("profile");
  const mapped = Object.entries(course.plo)
    .filter(([, v]) => v !== null)
    .map(([n, v]) => ({ number: Number(n), value: v as number }));
  return (
    <details className="ui-collapse group/c">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand [&::-webkit-details-marker]:hidden">
        <ChevronDown className="size-4 shrink-0 text-muted transition-transform duration-(--dur-2) group-open/c:rotate-180 motion-reduce:transition-none" aria-hidden />
        <div className="min-w-44 flex-1">
          <div className="text-sm font-medium">
            {course.code} · {course.title}
          </div>
          <div className="text-xs text-muted">{t("courseMeta", { semester: course.semester, period: course.period, sks: course.sks })}</div>
        </div>
        <div className="flex flex-wrap gap-1">
          {mapped.map((p) => (
            <span key={p.number} className="flex items-center gap-1 text-xs">
              <span className="text-muted">PLO {p.number}</span>
              <PloCell value={p.value} threshold={course.threshold} />
            </span>
          ))}
        </div>
        <div className="ml-auto text-right">
          {course.grade === null ? (
            <Badge>{t("inProgress")}</Badge>
          ) : (
            <span className="text-sm font-semibold tabular">
              {formatPct(course.grade)}{" "}
              {isFullyAssessed(course.assessed) ? (
                <span className="ml-1 rounded bg-brand-soft px-1.5 py-0.5 text-xs text-brand">{course.letter}</span>
              ) : (
                <span className="block text-xs font-normal text-muted">{t("soFar", { assessed: Math.round(course.assessed) })}</span>
              )}
            </span>
          )}
        </div>
      </summary>
      <div className="px-5 pb-4 sm:pl-13">
        {course.assessments.length === 0 ? (
          <p className="text-sm text-muted">{t("noAssessments")}</p>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
            {course.assessments.map((a) => (
              <li key={a.id} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-3 py-2 text-sm sm:grid-cols-[1fr_7rem_4rem_auto]">
                <span className="font-medium">{a.title}</span>
                <span className="text-right tabular">{a.score === null ? <span className="text-muted">{a.upcoming ? t("upcoming") : t("notGraded")}</span> : `${a.score} / ${a.maxPoints}`}</span>
                <span className="text-xs text-muted tabular sm:text-right sm:text-sm sm:text-foreground">
                  {formatPct(a.pct)}
                  {a.gradeWeight ? <span className="sm:hidden"> · {t("weight", { value: a.gradeWeight })}</span> : null}
                </span>
                <span className="flex flex-wrap justify-end gap-1">
                  {a.plos.map((p) => (
                    <Badge key={p.number} tone="info">
                      PLO {p.number} · {p.weight}%
                    </Badge>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
