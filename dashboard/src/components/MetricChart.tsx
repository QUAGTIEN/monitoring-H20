"use client";

import { memo, useMemo } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { METRICS, RANGES, limitText, limitsOf, metricValue } from "@/lib/config";
import { fmtDay, fmtTime, fmtTimeSec, num } from "@/lib/format";
import type { MetricKey, RangeKey, Sample, StationSettings } from "@/lib/types";
import { METRIC_ICONS } from "./metric-icons";
import { CARD } from "./ui";

interface Point {
  t: number;
  v: number | null;
}

/** Lấy giá trị cần vẽ và chèn điểm rỗng vào chỗ mất kết nối để đường không nối liền giả tạo. */
function toPoints(data: Sample[], metric: MetricKey, settings: StationSettings, bucket: number): Point[] {
  return data.flatMap((p, i) => {
    const point = { t: p.t, v: metricValue(p, metric, settings) };
    const gap = i > 0 && p.t - data[i - 1].t > bucket * 3;
    return gap ? [{ t: data[i - 1].t + 1, v: null }, point] : [point];
  });
}

/** Các vạch chia tròn số (1, 2, 5 × 10ⁿ) phủ hết khoảng dữ liệu. */
function niceTicks(lo: number, hi: number): number[] {
  const raw = (hi - lo) / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5].find((m) => m * pow >= raw) ?? 10) * pow;
  const first = Math.floor(lo / step);
  const last = Math.ceil(hi / step);
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toFixed(4)));
}

function MetricChart({
  metric,
  data,
  range,
  settings,
}: {
  metric: MetricKey;
  data: Sample[];
  range: RangeKey;
  settings: StationSettings;
}) {
  const { name, unit, digits, domain } = METRICS[metric];
  const Icon = METRIC_ICONS[metric];
  const { bucket } = RANGES[range];
  const points = useMemo(() => toPoints(data, metric, settings, bucket), [data, metric, settings, bucket]);
  const values = points.map((p) => p.v).filter((v): v is number => v !== null);
  const min = Math.min(...values);
  const max = Math.max(...values);

  const ticks = niceTicks(Math.min(domain[0], min), Math.max(domain[1], max));
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const limits = limitsOf(metric, settings);
  const lines = [
    { y: limits.max, text: "Tối đa", position: "insideBottomLeft" as const },
    {
      y: limits.min,
      text: "Tối thiểu",
      // Sát đáy thì đặt nhãn lên trên vạch để không đè trục thời gian.
      position: (limits.min ?? 0) - lo < (hi - lo) * 0.15 ? ("insideBottomLeft" as const) : ("insideTopLeft" as const),
    },
  ].filter((l): l is typeof l & { y: number } => l.y !== undefined && l.y > lo && l.y < hi);

  return (
    <section id={metric} className={`scroll-mt-4 p-4 target:border-accent ${CARD}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 className="flex items-center gap-2 font-medium">
          <Icon size={18} aria-hidden className="self-center text-ink-2" />
          {name}
          {unit && <span className="text-sm font-normal text-ink-2">{unit}</span>}
        </h3>
        <p className="text-sm text-ink-2">{limitText(metric, settings)}</p>
      </div>
      {values.length === 0 ? (
        <p className="grid h-44 place-items-center text-sm text-ink-2">Không có số đo trong khung giờ này.</p>
      ) : (
        <>
          <p className="text-sm text-ink-2">
            Thấp nhất {num(min, digits)}, cao nhất {num(max, digits)}
          </p>
          <div className="mt-2 h-40">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={points} syncId="history" syncMethod="value" margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--line)" />
                <XAxis
                  dataKey="t"
                  type="number"
                  scale="time"
                  domain={["dataMin", "dataMax"]}
                  tickFormatter={range === "7d" ? fmtDay : fmtTime}
                  tick={{ fill: "var(--ink-2)", fontSize: 12 }}
                  stroke="var(--axis)"
                  tickLine={false}
                  minTickGap={48}
                />
                <YAxis
                  domain={[lo, hi]}
                  ticks={ticks}
                  tickFormatter={(v: number) => v.toLocaleString("vi-VN")}
                  width={40}
                  tick={{ fill: "var(--ink-2)", fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                {lines.map((l) => (
                  <ReferenceLine
                    key={l.text}
                    y={l.y}
                    stroke="var(--ink-2)"
                    strokeWidth={1.5}
                    strokeDasharray="6 4"
                    label={{
                      value: `${l.text} ${l.y.toLocaleString("vi-VN")}`,
                      position: l.position,
                      fill: "var(--ink-2)",
                      fontSize: 12,
                    }}
                  />
                ))}
                <Tooltip
                  cursor={{ stroke: "var(--ink-2)" }}
                  isAnimationActive={false}
                  content={({ active, payload, label }) => {
                    const v = payload?.[0]?.value;
                    if (!active || typeof v !== "number") return null;
                    const t = Number(label);
                    return (
                      <div className="rounded-lg border border-line bg-surface px-3 py-1.5 text-sm shadow-md">
                        <span className="font-semibold">
                          {num(v, digits)} {unit}
                        </span>
                        <br />
                        <span className="text-ink-2">
                          {range === "1h" ? fmtTimeSec(t) : `${fmtTime(t)} ngày ${fmtDay(t)}`}
                        </span>
                      </div>
                    );
                  }}
                />
                <Line
                  dataKey="v"
                  type="linear"
                  stroke="var(--accent)"
                  strokeWidth={2}
                  strokeLinejoin="round"
                  isAnimationActive={false}
                  // Điểm đứng lẻ không tạo thành đường, nên vẽ chấm để vẫn nhìn thấy.
                  dot={({ key, index, cx, cy }) => {
                    const alone = points[index - 1]?.v == null && points[index + 1]?.v == null;
                    return alone && cx != null && cy != null && points[index]?.v != null ? (
                      <circle key={key} cx={cx} cy={cy} r={4} fill="var(--accent)" />
                    ) : (
                      <g key={key} />
                    );
                  }}
                  activeDot={{ r: 4, stroke: "var(--surface)", strokeWidth: 2 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </section>
  );
}

export default memo(MetricChart);
