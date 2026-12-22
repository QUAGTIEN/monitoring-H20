"use client";

import { metricValue } from "@/lib/config";
import { num } from "@/lib/format";
import { useStation } from "./Shell";
import { CARD } from "./ui";

/** Hình bể nước kèm khoảng cách tới mặt nước và tổng lượng đã bơm. */
export default function Tank() {
  const { state, latest } = useStation();
  const level = latest && metricValue(latest, "level_pct", state.settings);

  return (
    <section className={`flex gap-5 p-5 ${CARD}`}>
      <div
        aria-hidden
        className="relative h-44 w-24 shrink-0 overflow-hidden rounded-b-xl border-[3px] border-t-0 border-nav bg-fill"
      >
        {level !== null && level > 0 && (
          <div
            className="absolute inset-x-0 bottom-0 border-t-[3px] border-accent bg-water transition-[height] duration-500 motion-reduce:transition-none"
            style={{ height: `${level}%` }}
          />
        )}
      </div>
      <div className="flex min-w-0 flex-col justify-between">
        <h2 className="text-lg font-semibold">Bể nước</h2>
        <dl className="space-y-3">
          <div>
            <dt className="text-sm text-ink-2">Tới mặt nước</dt>
            <dd className="text-lg font-semibold">
              {latest && latest.distance_cm !== null ? `${num(latest.distance_cm, 1)} cm` : "–"}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-ink-2">Tổng đã bơm</dt>
            <dd className="text-lg font-semibold">{latest ? `${num(latest.total_l, 0)} lít` : "–"}</dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
