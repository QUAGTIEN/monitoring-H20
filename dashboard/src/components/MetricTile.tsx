"use client";

import { METRICS, metricValue } from "@/lib/config";
import { num } from "@/lib/format";
import type { MetricKey, Reading, StationSettings } from "@/lib/types";
import { useStation } from "./Shell";

const W = 300;
const H = 34;

/** Đường xu hướng 1 giờ. Độ cao tối thiểu bằng 1/8 trục biểu đồ để nhiễu nhỏ không bị phóng to. */
function Sparkline({ rows, metric, settings }: { rows: Reading[]; metric: MetricKey; settings: StationSettings }) {
  const step = Math.max(1, Math.floor(rows.length / 90));
  const points = rows
    .filter((_, i) => (rows.length - 1 - i) % step === 0)
    .map((r) => ({ t: r.t, v: metricValue(r, metric, settings) }))
    .filter((p): p is { t: number; v: number } => p.v !== null);
  if (points.length < 2) return <span className="block h-[34px] border-b-2 border-current opacity-30" />;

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
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden className="block h-[34px] w-full">
      <path d={`M${line}`} fill="none" stroke="currentColor" strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Ô thông số. Bấm vào để xem biểu đồ của thông số đó. */
export default function MetricTile({
  metric,
  selected,
  onSelect,
}: {
  metric: MetricKey;
  selected: boolean;
  onSelect: () => void;
}) {
  const { state, latest } = useStation();
  const { settings, recent } = state;
  const m = METRICS[metric];
  const value = latest && metricValue(latest, metric, settings);

  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={`flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-xl border p-3.5 text-left ${
        selected ? "border-accent bg-accent text-white" : "border-line bg-surface hover:border-accent"
      }`}
    >
      <span className={`text-[15px] font-medium ${selected ? "" : "text-ink-2"}`}>{m.name}</span>
      <span className="flex min-h-10 items-baseline gap-1 whitespace-nowrap">
        <span className="text-[2rem] font-semibold leading-10">{value === null ? "–" : num(value, m.digits)}</span>
        {value !== null && m.unit && <span className={`text-sm ${selected ? "" : "text-ink-2"}`}>{m.unit}</span>}
        {latest && value === null && <span className="text-sm">Lỗi cảm biến</span>}
      </span>
      <span className={`block ${selected ? "" : "text-accent"}`}>
        <Sparkline rows={recent} metric={metric} settings={settings} />
      </span>
    </button>
  );
}
