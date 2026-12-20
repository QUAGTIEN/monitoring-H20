"use client";

import { Download } from "lucide-react";
import { useEffect, useState } from "react";
import { LABELS, METRIC_LIST, RANGES, metricValue } from "@/lib/config";
import { fmtTimeSec, num } from "@/lib/format";
import type { RangeKey, Reading } from "@/lib/types";
import MetricChart from "./MetricChart";
import { useStation } from "./Shell";
import { CARD, Section, Segmented, StatusIcon } from "./ui";

const RANGE_OPTIONS = (Object.keys(RANGES) as RangeKey[]).map((value) => ({ value, label: RANGES[value].label }));

const CSV_COLUMNS = [
  "ph",
  "turbidity_ntu",
  "tds_ppm",
  "temp_c",
  "flow_lpm",
  "distance_cm",
  "total_l",
  "ai_label",
  "ai_confidence",
  "pump_state",
  "relay2_state",
] as const;

function downloadCsv(rows: Reading[], name: string) {
  const lines = rows.map((r) => [new Date(r.t).toISOString(), ...CSV_COLUMNS.map((c) => r[c] ?? "")].join(","));
  const csv = [["created_at", ...CSV_COLUMNS].join(","), ...lines].join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export default function History() {
  const { state, csvName } = useStation();
  const { recent, series, settings } = state;
  const [range, setRange] = useState<RangeKey>("1h");
  const rows = recent.slice(-15).reverse();

  // Mở thẳng link có #ph thì biểu đồ chỉ xuất hiện sau khi tải xong dữ liệu, nên phải tự cuộn tới.
  useEffect(() => {
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, []);

  return (
    <div className="space-y-8">
      <div>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">Lịch sử</h1>
            <p className="text-sm text-ink-2">{RANGES[range].note}</p>
          </div>
          <Segmented label="Khung thời gian" value={range} options={RANGE_OPTIONS} onChange={setRange} />
        </div>
        <div className="grid gap-2 xl:grid-cols-2">
          {METRIC_LIST.map((m) => (
            <MetricChart key={m.key} metric={m.key} data={series[range]} range={range} settings={settings} />
          ))}
        </div>
      </div>

      <Section
        title="15 lần đo gần nhất"
        aside={
          <button
            type="button"
            disabled={recent.length === 0}
            onClick={() => downloadCsv(recent, csvName)}
            className="flex min-h-9 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-sm enabled:hover:border-axis disabled:opacity-50"
          >
            <Download size={16} aria-hidden />
            Tải CSV 1 giờ qua
          </button>
        }
      >
        {rows.length === 0 ? (
          <p className={`p-4 text-sm text-ink-2 ${CARD}`}>Không có lần đo nào trong 1 giờ qua.</p>
        ) : (
          <div className={`overflow-x-auto ${CARD}`}>
            <table className="w-full whitespace-nowrap text-sm tabular-nums">
              <thead>
                <tr className="border-b border-line text-ink-2">
                  <th className="px-4 py-2.5 text-left font-normal">Giờ</th>
                  {METRIC_LIST.map((m) => (
                    <th key={m.key} className="px-3 py-2.5 text-right font-normal">
                      {m.name}
                      {m.unit && `, ${m.unit}`}
                    </th>
                  ))}
                  <th className="px-4 py-2.5 text-left font-normal">Kết luận</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.t} className="border-b border-line last:border-0">
                    <td className="px-4 py-2">{fmtTimeSec(r.t)}</td>
                    {METRIC_LIST.map((m) => {
                      const v = metricValue(r, m.key, settings);
                      return (
                        <td key={m.key} className="px-3 py-2 text-right">
                          {v === null ? "–" : num(v, m.digits)}
                        </td>
                      );
                    })}
                    <td className="px-4 py-2">
                      <span className="flex items-center gap-1.5">
                        <StatusIcon tone={LABELS[r.ai_label].tone} size={14} />
                        {LABELS[r.ai_label].text}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  );
}
