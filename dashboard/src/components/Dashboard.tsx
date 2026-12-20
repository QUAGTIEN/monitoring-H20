"use client";

import { useState, type ReactNode } from "react";
import { FLOW_MIN, PH_MAX, PH_MIN, RANGES } from "@/lib/config";
import { ago } from "@/lib/format";
import type { Control, RangeKey, StationState } from "@/lib/types";
import ControlPanel from "./ControlPanel";
import HistoryTable from "./HistoryTable";
import KpiCards from "./KpiCards";
import MetricChart from "./MetricChart";
import { Segmented, StatusIcon } from "./ui";

const RANGE_OPTIONS = (Object.keys(RANGES) as RangeKey[]).map((value) => ({
  value,
  label: RANGES[value].label,
}));

// Hằng số ngoài component để memo của biểu đồ có tác dụng.
const PH_DOMAIN: [number, number] = [5, 9];
const PH_BAND: [number, number] = [PH_MIN, PH_MAX];
const TEMP_DOMAIN: [number, number] = [24, 30];
const FLOW_DOMAIN: [number, number] = [0, 3];
const FLOW_LIMIT = { value: FLOW_MIN, label: "Ngưỡng tắc ống" };

const NO_DATA: Record<StationState["status"], string> = {
  loading: "Đang tải dữ liệu…",
  ready: "Chưa có lần đo nào. Số liệu sẽ tự hiện ra khi trạm gửi bản ghi đầu tiên.",
  error: "Không tải được dữ liệu. Kiểm tra kết nối mạng, trang sẽ tự thử lại sau mỗi phút.",
};

export default function Dashboard({
  state: s,
  csvName,
  onControl,
  children,
}: {
  state: StationState;
  csvName: string;
  /** Bỏ trống thì công tắc bị khóa, chỉ xem. */
  onControl?: (patch: Partial<Control>) => void;
  children?: ReactNode;
}) {
  const [range, setRange] = useState<RangeKey>("1h");
  const data = s.series[range];

  return (
    <>
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-4 sm:px-6">
          <h1 className="text-xl font-semibold text-brand sm:text-2xl">Trạm quan trắc nước AI</h1>
          {s.latest && (
            <p className="flex items-center gap-2 text-sm">
              <StatusIcon tone={s.online ? "good" : "critical"} size={16} />
              <strong>{s.online ? "Trực tuyến" : "Mất kết nối"}</strong>
              <span className="text-ink-2">Cập nhật {ago(s.now - s.latest.t)}</span>
            </p>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-4 px-4 py-4 sm:space-y-6 sm:px-6 sm:py-6">
        {children}

        {!s.latest ? (
          <p className="py-24 text-center text-ink-2">{NO_DATA[s.status]}</p>
        ) : (
          <>
            {!s.online && (
              <p role="alert" className="rounded-xl border border-critical bg-critical-soft px-4 py-3 text-sm">
                <strong>Trạm không gửi dữ liệu.</strong> Các số bên dưới là lần đo cuối cùng. Kiểm tra nguồn điện và
                Wi-Fi của trạm.
              </p>
            )}
            <KpiCards r={s.latest} online={s.online} />
            <div className="grid items-start gap-4 sm:gap-6 lg:grid-cols-3">
              <div className="min-w-0 space-y-4 lg:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold">Diễn biến</h2>
                    <p className="text-sm text-ink-2">{RANGES[range].note}</p>
                  </div>
                  <Segmented label="Khung thời gian" value={range} options={RANGE_OPTIONS} onChange={setRange} />
                </div>
                <MetricChart
                  title="Độ pH"
                  unit=""
                  metric="ph"
                  color="var(--ph)"
                  digits={2}
                  data={data}
                  range={range}
                  domain={PH_DOMAIN}
                  band={PH_BAND}
                />
                <MetricChart
                  title="Nhiệt độ nước"
                  unit="°C"
                  metric="temp_c"
                  color="var(--temp)"
                  digits={1}
                  data={data}
                  range={range}
                  domain={TEMP_DOMAIN}
                />
                <MetricChart
                  title="Lưu lượng"
                  unit="L/phút"
                  metric="flow_lpm"
                  color="var(--flow)"
                  digits={2}
                  data={data}
                  range={range}
                  domain={FLOW_DOMAIN}
                  limit={FLOW_LIMIT}
                />
              </div>
              <div className="min-w-0 space-y-4 sm:space-y-6">
                <ControlPanel control={s.control} latest={s.latest} online={s.online} onChange={onControl} />
                <HistoryTable rows={s.recent} csvName={csvName} />
              </div>
            </div>
          </>
        )}
      </main>
    </>
  );
}
