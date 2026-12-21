"use client";

import Link from "next/link";
import { METRICS, isBad, limitText, limitsOf, metricValue, toneOf } from "@/lib/config";
import { num } from "@/lib/format";
import type { MetricKey, Reading, StationSettings } from "@/lib/types";
import { useStation } from "./Shell";
import { METRIC_ICONS } from "./metric-icons";
import { CARD, StatusIcon } from "./ui";

const W = 300;
const H = 40;

/** Đường xu hướng 1 giờ. Độ cao tối thiểu bằng 1/8 trục biểu đồ để nhiễu nhỏ không bị phóng to. */
function Sparkline({ rows, metric, settings }: { rows: Reading[]; metric: MetricKey; settings: StationSettings }) {
  const step = Math.max(1, Math.floor(rows.length / 90));
  const points = rows
    .filter((_, i) => (rows.length - 1 - i) % step === 0)
    .map((r) => ({ t: r.t, v: metricValue(r, metric, settings) }))
    .filter((p): p is { t: number; v: number } => p.v !== null);
  if (points.length < 2) return <div className="h-10" />;

  const { domain } = METRICS[metric];
  const values = points.map((p) => p.v);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = Math.max(hi - lo, (domain[1] - domain[0]) / 8);
  const mid = (lo + hi) / 2;
  const t0 = points[0].t;
  const dt = points[points.length - 1].t - t0 || 1;
  const line = points
    .map((p) => `${(((p.t - t0) / dt) * W).toFixed(1)},${(H / 2 - ((p.v - mid) / span) * (H - 6)).toFixed(1)}`)
    .join(" L");

  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden className="block h-10 w-full">
      <path d={`M${line} L${W},${H} L0,${H} Z`} fill="var(--accent)" opacity={0.08} />
      <path d={`M${line}`} fill="none" stroke="var(--accent)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function LevelBar({ value, min, bad }: { value: number; min: number; bad: boolean }) {
  return (
    <div className="relative mx-4 mb-4 h-3 rounded-full bg-accent-soft">
      <div
        className={`h-full rounded-full ${bad ? "bg-critical" : "bg-accent"}`}
        style={{ width: `${Math.max(value, 2)}%` }}
      />
      <span aria-hidden className="absolute -inset-y-1 w-0.5 bg-ink" style={{ left: `${min}%` }} />
    </div>
  );
}

const STYLE = {
  good: { card: "", icon: "bg-fill text-ink-2" },
  warning: { card: "border-warning! bg-warning-soft!", icon: "bg-warning text-[#0b0b0b]" },
  critical: { card: "border-critical! bg-critical-soft!", icon: "bg-critical text-white" },
};

/** Ô thông số. Giữ màu trung tính, chỉ đổi màu khi vượt ngưỡng. Bấm vào để mở biểu đồ. */
export default function MetricTile({ metric, trend, wide }: { metric: MetricKey; trend?: boolean; wide?: boolean }) {
  const { state, base, latest } = useStation();
  const { settings, recent } = state;
  const m = METRICS[metric];
  const Icon = METRIC_ICONS[metric];
  const value = latest && metricValue(latest, metric, settings);
  const bad = latest !== null && isBad(latest, metric, settings);
  const tone = bad ? toneOf(metric) : "good";

  let note = limitText(metric, settings);
  if (!latest) note = "Chưa có dữ liệu";
  else if (value === null) note = "Cảm biến không trả về số đo";
  else if (metric === "flow_lpm" && !latest.pump_state) note = bad ? "Trạm đã ngắt bơm" : "Bơm đang tắt";

  return (
    <Link
      href={`${base}/history#${metric}`}
      className={`flex flex-col justify-between overflow-hidden hover:border-axis ${CARD} ${STYLE[tone].card} ${
        wide ? "col-span-2" : ""
      }`}
    >
      <div className="flex items-start gap-3 p-4">
        <span className={`grid size-9 shrink-0 place-items-center rounded-full ${STYLE[tone].icon}`}>
          <Icon size={20} aria-hidden />
        </span>
        <div className="min-w-0">
          <h3 className="text-sm">{m.name}</h3>
          <p className="text-2xl font-semibold leading-8">
            {value === null ? "–" : num(value, m.digits)}
            {value !== null && m.unit && <span className="ml-1 text-sm font-normal text-ink-2">{m.unit}</span>}
          </p>
          <p className={`mt-0.5 flex items-center gap-1 text-sm ${bad ? "text-ink" : "text-ink-2"}`}>
            {bad && <StatusIcon tone={tone} size={14} />}
            {note}
          </p>
        </div>
      </div>
      {metric === "level_pct" && value !== null && (
        <LevelBar value={value} min={limitsOf(metric, settings).min ?? 0} bad={bad} />
      )}
      {trend && <Sparkline rows={recent} metric={metric} settings={settings} />}
    </Link>
  );
}
