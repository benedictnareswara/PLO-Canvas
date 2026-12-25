"use client";

import Link from "next/link";
import { useCallback, useMemo } from "react";
import { useTranslations } from "next-intl";
import { createColumnHelper } from "@tanstack/react-table";
import { PloCell } from "@/components/AtRiskBadge";
import { ExportMenu } from "@/components/ExportMenu";
import { Badge, ToggleChip } from "@/components/ui";
import { DataTable } from "@/components/ui/data-table";
import { downloadCsv, safeFilename, type ExportColumn } from "@/lib/export/csv";
import { useCurrentHref } from "@/lib/hooks/useCurrentHref";
import { useUrlState } from "@/lib/hooks/useUrlState";
import { atRiskPlos, cumulativeForStudent, toPloValues } from "@/lib/obe/aggregate";
import { neededScore } from "@/lib/obe/evidence";
import type { PeriodFilter } from "@/lib/obe/semesters";
import type { AttainmentSum, OutlookEntry, PloInfo, PloValues, StudentSummary } from "@/lib/obe/types";

/** For each at-risk PLO: the average needed on the remaining work, null when out of reach, undefined when nothing is left to assess. */
type Recovery = { plo: number; need: number | null | undefined }[];
type Row = StudentSummary & { values: PloValues; risky: number[]; recovery: Recovery };
const col = createColumnHelper<Row>();

/**
 * Students × PLO cumulative attainment. The period and threshold come from the page's filter bar
 * (one filter bar per page); sortable by how many PLOs are at risk; exports what is shown.
 */
export function StudentAttainmentTable({
  students,
  sums,
  plos,
  threshold,
  period,
  initialAtRiskOnly = false,
  outlooks,
  exportName,
  urlKey = "",
}: {
  students: StudentSummary[];
  sums: AttainmentSum[];
  plos: PloInfo[];
  threshold: number;
  period: PeriodFilter;
  initialAtRiskOnly?: boolean;
  /** What the remaining work can still change (cumulative view only). Adds the "This term" column. */
  outlooks?: Record<string, OutlookEntry[]>;
  exportName: string;
  urlKey?: string;
}) {
  const t = useTranslations("studentsTable");
  // Profile links carry this view (filters included) so the breadcrumb returns to it.
  const from = useCurrentHref();
  const [atRiskOnly, setAtRiskOnly] = useUrlState(`${urlKey}risk`, initialAtRiskOnly, {
    parse: (r) => r === "1",
    serialize: (v) => (v ? "1" : "0"),
  });
  const rows = useMemo<Row[]>(
    () =>
      students.map((s) => {
        const values = toPloValues(cumulativeForStudent(sums, s.id, period), plos);
        const risky = atRiskPlos(values, threshold);
        const lines = new Map((outlooks?.[s.id] ?? []).map(([plo, base, slope]) => [plo, { base, slope }]));
        const recovery = risky.map((plo) => ({ plo, need: lines.has(plo) ? neededScore(lines.get(plo)!, threshold) : undefined }));
        return { ...s, values, risky, recovery };
      }),
    [students, sums, plos, period, threshold, outlooks],
  );
  // The remaining work changes the cumulative value, so it says nothing about a single past period.
  const showRecovery = !!outlooks && period === "all";
  const recoveryDetail = useCallback(
    (r: Row) =>
      r.recovery
        .map(({ plo, need }) => `PLO ${plo}: ${need === undefined ? t("recovery.nothingLeft") : need === null ? t("recovery.outOfReach") : t("recovery.needs", { score: need })}`)
        .join("; "),
    [t],
  );
  const shown = atRiskOnly ? rows.filter((r) => r.risky.length) : rows;

  const columns = useMemo(
    () => [
      col.accessor((r) => `${r.name} ${r.studentId ?? ""}`, {
        id: "student",
        header: t("student"),
        meta: { primary: true },
        cell: ({ row: { original: r } }) => (
          <div>
            <Link href={`/students/${r.id}?from=${encodeURIComponent(from)}`} className="font-medium text-brand underline-offset-2 hover:underline">
              {r.name}
            </Link>
            <div className="text-xs text-muted tabular">NIM {r.studentId ?? "—"}</div>
          </div>
        ),
      }),
      col.accessor((r) => r.cohortYear ?? 0, { id: "cohort", header: t("cohort"), meta: { numeric: true }, cell: ({ row: { original: r } }) => r.cohortYear ?? "—" }),
      ...plos.map((p) =>
        col.accessor((r) => r.values[p.number] ?? -1, {
          id: `plo${p.number}`,
          header: () => <span title={p.description}>{p.number}</span>,
          meta: { label: p.code, className: "text-center" },
          cell: ({ row: { original: r } }) => <PloCell value={r.values[p.number]} threshold={threshold} />,
        }),
      ),
      col.accessor((r) => r.risky.length, {
        id: "status",
        header: t("status"),
        sortDescFirst: true,
        cell: ({ getValue }) => (getValue() ? <Badge tone="risk">{t("atRisk", { count: getValue() })}</Badge> : <Badge tone="ok">{t("onTrack")}</Badge>),
      }),
      ...(showRecovery
        ? [
            // Sorts by how much can still be done: reachable PLOs with the lowest score needed first.
            col.accessor((r) => recoveryRank(r.recovery), {
              id: "recovery",
              header: () => <span title={t("recovery.hint", { target: threshold })}>{t("recovery.title")}</span>,
              meta: { label: t("recovery.title") },
              cell: ({ row: { original: r } }) => <RecoveryCell recovery={r.recovery} detail={recoveryDetail(r)} />,
            }),
          ]
        : []),
    ],
    [plos, threshold, from, t, showRecovery, recoveryDetail],
  );

  const exportColumns: ExportColumn<Row>[] = [
    { header: "NIM", value: (r) => r.studentId },
    { header: t("student"), value: (r) => r.name },
    { header: t("email"), value: (r) => r.email },
    { header: t("cohort"), value: (r) => r.cohortYear },
    ...plos.map((p): ExportColumn<Row> => ({ header: `${p.code} (%)`, value: (r) => (r.values[p.number] === null ? null : Math.round(r.values[p.number]! * 10) / 10), numFmt: "0.0" })),
    { header: t("atRiskPlos"), value: (r) => r.risky.map((n) => `PLO ${n}`).join(", ") },
    ...(showRecovery ? [{ header: t("recovery.title"), value: recoveryDetail }] : []),
  ];
  const file = safeFilename(exportName, period, `${threshold}pct`);

  return (
    <DataTable
      data={shown}
      columns={columns}
      label={t("label")}
      searchable
      searchPlaceholder={t("search")}
      urlKey={urlKey}
      initialSort={[{ id: "status", desc: true }]}
      getRowId={(r) => r.id}
      pageSize={50}
      stickyFirstColumn
      empty={<p className="py-6 text-center text-sm text-muted">{atRiskOnly ? t("noneAtRisk") : t("none")}</p>}
      toolbar={
        <ToggleChip checked={atRiskOnly} onChange={setAtRiskOnly}>
          {t("atRiskOnly", { count: rows.filter((r) => r.risky.length).length })}
        </ToggleChip>
      }
      exportSlot={
        <ExportMenu
          size="sm"
          items={[
            { key: "csv", label: t("exportCsv"), format: "csv", run: () => downloadCsv(`${file}.csv`, shown, exportColumns) },
            {
              key: "xlsx",
              label: t("exportXlsx"),
              format: "xlsx",
              run: async () => (await import("@/lib/export/xlsx")).downloadXlsx(`${file}.xlsx`, [{ name: t("label"), rows: shown, columns: exportColumns }]),
            },
          ]}
        />
      }
    />
  );
}

function recoveryRank(recovery: Recovery): number {
  if (!recovery.length) return -1;
  const needs = recovery.map((r) => r.need).filter((n) => typeof n === "number");
  return needs.length === recovery.length ? Math.max(...needs) : 1000 - needs.length;
}

/** What it takes to clear a student's at-risk PLOs with the work left this term. */
function RecoveryCell({ recovery, detail }: { recovery: Recovery; detail: string }) {
  const t = useTranslations("studentsTable.recovery");
  if (!recovery.length) return <span className="text-muted">—</span>;
  const needs = recovery.map((r) => r.need).filter((n) => typeof n === "number");
  const text =
    needs.length === recovery.length
      ? t("needs", { score: Math.max(...needs) })
      : needs.length
        ? t("some", { count: needs.length, total: recovery.length })
        : recovery.some((r) => r.need === null)
          ? t("outOfReach")
          : t("nothingLeft");
  return (
    <span title={detail} className={needs.length ? "text-xs font-medium" : "text-xs text-muted"}>
      {text}
      <span className="sr-only"> ({detail})</span>
    </span>
  );
}
