"use client";

import Link from "next/link";
import { memo, useMemo } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { METRICS, RANGES, metricValue } from "@/lib/config";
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
  tall,
  historyHref,
}: {
  metric: MetricKey;
  data: Sample[];
  range: RangeKey;
  settings: StationSettings;
  /** Biểu đồ chính của trang Tổng quan: cao bằng cột bên cạnh. */
  tall?: boolean;
  historyHref?: string;
}) {
  const { name, unit, digits, domain } = METRICS[metric];
  const Icon = METRIC_ICONS[metric];
  const { bucket } = RANGES[range];
  const points = useMemo(() => toPoints(data, metric, settings, bucket), [data, metric, settings, bucket]);
  const values = points.map((p) => p.v).filter((v): v is number => v !== null);
  const min = Math.min(...values);
  const max = Math.max(...values);

  // Biểu đồ chính bám sát số đo, nhưng không hẹp hơn 1/4 miền chuẩn để nhiễu nhỏ không bị phóng to.
  const pad = tall ? Math.max(0, (domain[1] - domain[0]) / 4 - (max - min)) / 2 : 0;
  const ticks = tall
    ? niceTicks(Math.max(0, min - pad), max + pad)
    : niceTicks(Math.min(domain[0], min), Math.max(domain[1], max));
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];

  return (
    <section id={tall ? undefined : metric} className={`flex scroll-mt-4 flex-col p-5 target:border-accent ${CARD}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Icon size={20} aria-hidden className="text-accent" />
          {name}
          {unit && <span className="text-sm font-normal text-ink-2">{unit}</span>}
        </h2>
        {historyHref && (
          <Link href={historyHref} className="-my-2 flex min-h-11 items-center text-sm font-medium text-accent hover:underline">
            Xem lịch sử
          </Link>
        )}
      </div>
      {values.length === 0 ? (
        <div
          className={`mt-2 grid flex-1 place-content-center justify-items-center gap-1 rounded-lg bg-fill p-5 text-center ${tall ? "min-h-80" : "min-h-44"}`}
        >
          <p className="font-semibold">{tall ? "Chưa có dữ liệu trong 1 giờ qua" : "Chưa có dữ liệu"}</p>
          <p className="text-[15px] text-ink-2">
            {tall ? "Cấp điện cho trạm và kiểm tra Wi-Fi. Biểu đồ hiện khi có số đo mới." : "Không có số đo trong khung giờ này."}
          </p>
        </div>
      ) : (
        <>
          <p className="text-sm text-ink-2">
            {tall && "1 giờ gần nhất. "}Thấp nhất {num(min, digits)}, cao nhất {num(max, digits)}
          </p>
          <div className={`relative mt-3 flex-1 ${tall ? "min-h-80" : "min-h-44"}`}>
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={points} syncId="history" syncMethod="value" margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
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
                  <Area
                    dataKey="v"
                    type="linear"
                    stroke="var(--accent)"
                    strokeWidth={2}
                    fill="var(--accent-soft)"
                    fillOpacity={1}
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
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

export default memo(MetricChart);
