"use client";

import { memo } from "react";
import { LABELS } from "@/lib/config";
import { fmtTimeSec, num } from "@/lib/format";
import type { Reading } from "@/lib/types";
import { Card, StatusIcon } from "./ui";

const COLUMNS = [
  "temp_c",
  "ph",
  "flow_lpm",
  "total_l",
  "ai_label",
  "ai_confidence",
  "pump_state",
  "relay2_state",
] as const;

function downloadCsv(rows: Reading[], name: string) {
  const lines = rows.map((r) => [new Date(r.t).toISOString(), ...COLUMNS.map((c) => r[c] ?? "")].join(","));
  const csv = [["created_at", ...COLUMNS].join(","), ...lines].join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function HistoryTable({ rows, csvName }: { rows: Reading[]; csvName: string }) {
  const latest = rows.slice(-10).reverse();
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">10 lần đo gần nhất</h2>
        <button
          type="button"
          disabled={rows.length === 0}
          onClick={() => downloadCsv(rows, csvName)}
          className="min-h-9 rounded-lg border border-line px-3 text-sm font-medium text-brand enabled:hover:bg-brand-soft disabled:opacity-50"
        >
          Tải CSV 1 giờ qua
        </button>
      </div>
      {rows.length === 0 && <p className="mt-3 text-sm text-ink-2">Không có lần đo nào trong 1 giờ qua.</p>}
      <div className="mt-3 overflow-x-auto" hidden={rows.length === 0}>
        <table className="w-full text-sm tabular-nums">
          <thead>
            <tr className="border-b border-line text-ink-2">
              <th className="py-2 pr-2 text-left font-normal">Giờ</th>
              <th className="px-2 py-2 text-right font-normal">pH</th>
              <th className="px-2 py-2 text-right font-normal">°C</th>
              <th className="px-2 py-2 text-right font-normal">L/phút</th>
              <th className="py-2 pl-2 text-left font-normal">Kết luận</th>
            </tr>
          </thead>
          <tbody>
            {latest.map((r) => (
              <tr key={r.t} className="border-b border-line last:border-0">
                <td className="py-2 pr-2">{fmtTimeSec(r.t)}</td>
                <td className="px-2 py-2 text-right">{num(r.ph, 2)}</td>
                <td className="px-2 py-2 text-right">{num(r.temp_c, 1)}</td>
                <td className="px-2 py-2 text-right">{num(r.flow_lpm, 2)}</td>
                <td className="py-2 pl-2">
                  <span className="flex items-center gap-1.5 whitespace-nowrap">
                    <StatusIcon tone={LABELS[r.ai_label].tone} size={14} />
                    {LABELS[r.ai_label].text}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export default memo(HistoryTable);
