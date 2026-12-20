"use client";

import { memo, useMemo } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { RANGES } from "@/lib/config";
import { fmtDay, fmtTime, fmtTimeSec, num } from "@/lib/format";
import type { RangeKey, SeriesPoint } from "@/lib/types";
import { Card } from "./ui";

interface Props {
  title: string;
  unit: string;
  metric: "ph" | "temp_c" | "flow_lpm";
  color: string;
  digits: number;
  data: SeriesPoint[];
  range: RangeKey;
  /** Miền trục Y tối thiểu; tự nới nếu dữ liệu vượt ra ngoài. */
  domain: [number, number];
  band?: [number, number];
  limit?: { value: number; label: string };
}

/** Chèn điểm rỗng vào chỗ mất kết nối để đường không nối liền giả tạo. */
function withGaps(data: SeriesPoint[], bucket: number): SeriesPoint[] {
  return data.flatMap((p, i) =>
    i > 0 && p.t - data[i - 1].t > bucket * 3
      ? [{ t: data[i - 1].t + 1, ph: null, temp_c: null, flow_lpm: null }, p]
      : [p],
  );
}

function MetricChart({ title, unit, metric, color, digits, data, range, domain, band, limit }: Props) {
  const { bucket } = RANGES[range];
  const points = useMemo(() => withGaps(data, bucket), [data, bucket]);
  const stats = useMemo(() => {
    const v = data.map((p) => p[metric]).filter((x): x is number => x !== null);
    return v.length ? { min: Math.min(...v), max: Math.max(...v) } : null;
  }, [data, metric]);

  const lo = Math.min(domain[0], Math.floor(stats?.min ?? domain[0]));
  const hi = Math.max(domain[1], Math.ceil(stats?.max ?? domain[1]));
  const step = hi - lo > 6 ? 2 : 1;
  const ticks = Array.from({ length: Math.floor((hi - lo) / step) + 1 }, (_, i) => lo + i * step);

  const lines: { y: number; text: string; position: "insideBottomLeft" | "insideTopLeft" }[] = [];
  if (band) {
    lines.push({ y: band[1], text: "Ngưỡng trên", position: "insideBottomLeft" });
    lines.push({ y: band[0], text: "Ngưỡng dưới", position: "insideTopLeft" });
  }
  if (limit) lines.push({ y: limit.value, text: limit.label, position: "insideBottomLeft" });

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 className="flex items-center gap-2 font-semibold">
          <span aria-hidden className="h-0.5 w-4 rounded" style={{ background: color }} />
          {title}
          {unit && <span className="text-sm font-normal text-ink-2">({unit})</span>}
        </h3>
        {stats && (
          <p className="text-sm text-ink-2">
            Thấp nhất {num(stats.min, digits)} · Cao nhất {num(stats.max, digits)}
          </p>
        )}
      </div>
      <div className="mt-3 h-48">
        {!stats && <p className="pt-16 text-center text-sm text-ink-2">Không có dữ liệu trong khung giờ này.</p>}
        {stats && <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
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
              width={32}
              tick={{ fill: "var(--ink-2)", fontSize: 12 }}
              axisLine={false}
              tickLine={false}
            />
            {band && <ReferenceArea y1={band[0]} y2={band[1]} fill="var(--good)" fillOpacity={0.07} />}
            {lines.map((l) => (
              <ReferenceLine
                key={l.y}
                y={l.y}
                stroke="var(--ink-2)"
                strokeWidth={1.5}
                strokeDasharray="6 4"
                label={{
                  value: `${l.text} ${num(l.y, 1)}`,
                  position: l.position,
                  fill: "var(--ink-2)",
                  fontSize: 12,
                }}
              />
            ))}
            <Tooltip
              cursor={{ stroke: "var(--axis)" }}
              isAnimationActive={false}
              content={({ active, payload, label }) => {
                const v = payload?.[0]?.value;
                if (!active || typeof v !== "number") return null;
                const t = Number(label);
                return (
                  <div className="rounded-lg border border-line bg-surface px-3 py-2 text-sm shadow-md">
                    <p className="font-semibold">
                      {num(v, digits)} {unit}
                    </p>
                    <p className="text-ink-2">
                      {range === "1h" ? fmtTimeSec(t) : `${fmtTime(t)} ngày ${fmtDay(t)}`}
                    </p>
                  </div>
                );
              }}
            />
            <Area
              dataKey={metric}
              type="linear"
              baseValue={lo}
              stroke={color}
              strokeWidth={2}
              strokeLinejoin="round"
              fill={color}
              fillOpacity={lo === 0 ? 0.1 : 0}
              isAnimationActive={false}
              // Điểm đứng lẻ không tạo thành đường, nên vẽ chấm để vẫn nhìn thấy.
              dot={({ key, index, cx, cy }) => {
                const alone = points[index - 1]?.[metric] == null && points[index + 1]?.[metric] == null;
                return alone && cx != null && cy != null && points[index]?.[metric] != null ? (
                  <circle key={key} cx={cx} cy={cy} r={4} fill={color} stroke="var(--surface)" strokeWidth={2} />
                ) : (
                  <g key={key} />
                );
              }}
              activeDot={{ r: 4, stroke: "var(--surface)", strokeWidth: 2 }}
            />
          </AreaChart>
        </ResponsiveContainer>}
      </div>
    </Card>
  );
}

export default memo(MetricChart);
