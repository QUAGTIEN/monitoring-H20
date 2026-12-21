"use client";

import { CircleDashed, Droplets, Gauge, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { LABELS, badMetrics } from "@/lib/config";
import { num } from "@/lib/format";
import Controls from "./Controls";
import MetricTile from "./MetricTile";
import { useStation } from "./Shell";
import { CARD, Section, StatusIcon } from "./ui";

const VERDICT = {
  good: "border-line bg-surface",
  warning: "border-warning bg-warning-soft",
  critical: "border-critical bg-critical-soft",
};

export default function Overview() {
  const { state, base, latest } = useStation();
  const { settings, online } = state;
  const verdict = latest && LABELS[latest.ai_label];
  const bad = latest ? badMetrics(latest, settings) : [];

  return (
    <div className={latest && !online ? "opacity-60" : ""}>
      <div
        className={`mb-6 flex flex-wrap items-center justify-between gap-x-8 gap-y-2 rounded-xl border px-4 py-3 ${VERDICT[verdict?.tone ?? "good"]}`}
      >
        <div className="flex items-center gap-3" aria-live="polite">
          {verdict ? (
            <StatusIcon tone={verdict.tone} size={28} />
          ) : (
            <CircleDashed size={28} aria-hidden className="shrink-0 text-ink-2" />
          )}
          <div>
            <h1 className="text-xl font-semibold leading-7">{verdict?.text ?? "Chưa có dữ liệu"}</h1>
            <p className="text-sm text-ink-2">
              {!latest
                ? "Số liệu sẽ tự hiện ra khi trạm gửi lần đo đầu tiên"
                : latest.ai_confidence === null
                  ? "Phân loại theo ngưỡng, chưa dùng AI"
                  : `AI phân loại, độ tin cậy ${num(latest.ai_confidence, 0)}%`}
            </p>
          </div>
        </div>
        {bad.length > 0 ? (
          <Link href={`${base}/alerts`} className="text-sm underline underline-offset-4">
            Vượt ngưỡng: {bad.map((m) => m.name).join(", ")}
          </Link>
        ) : (
          latest && <p className="text-sm text-ink-2">Không có thông số nào vượt ngưỡng</p>
        )}
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[5fr_3fr_3fr]">
        <Section title="Chất lượng nước" icon={Droplets}>
          <div className="grid grid-cols-2 gap-2">
            <MetricTile metric="ph" wide trend />
            <MetricTile metric="turbidity_ntu" />
            <MetricTile metric="tds_ppm" />
            <MetricTile metric="temp_c" wide trend />
          </div>
        </Section>
        <Section title="Vận hành" icon={Gauge}>
          <div className="grid grid-cols-2 gap-2">
            <MetricTile metric="level_pct" wide />
            <MetricTile metric="flow_lpm" wide trend />
            <p className={`col-span-2 flex justify-between gap-4 px-4 py-3 text-sm ${CARD}`}>
              Tổng đã bơm
              <span className="font-medium">{latest ? `${num(latest.total_l, 0)} lít` : "–"}</span>
            </p>
          </div>
        </Section>
        <Section title="Điều khiển" icon={SlidersHorizontal}>
          <Controls />
        </Section>
      </div>
    </div>
  );
}
