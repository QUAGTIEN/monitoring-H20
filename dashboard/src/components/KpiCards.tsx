import { FLOW_MIN, LABELS, PH_MAX, PH_MIN } from "@/lib/config";
import { num } from "@/lib/format";
import type { Reading } from "@/lib/types";
import { Card, StatusIcon, type Tone } from "./ui";

function Kpi({
  className = "",
  label,
  value,
  unit,
  tone,
  note,
}: {
  className?: string;
  label: string;
  value: string;
  unit?: string;
  tone?: Tone;
  note: string;
}) {
  return (
    <Card className={`p-4 sm:p-5 ${className}`}>
      <h2 className="text-sm text-ink-2">{label}</h2>
      <p className="mt-1 text-3xl font-semibold sm:text-4xl">
        {value}
        {unit && <span className="ml-1 text-base font-normal text-ink-2">{unit}</span>}
      </p>
      <p className="mt-2 flex items-center gap-1.5 text-sm text-ink-2">
        {tone && <StatusIcon tone={tone} size={16} />}
        {note}
      </p>
    </Card>
  );
}

const SOFT: Record<Tone, string> = {
  good: "border-good bg-good-soft",
  warning: "border-warning bg-warning-soft",
  critical: "border-critical bg-critical-soft",
};

export default function KpiCards({ r, online }: { r: Reading; online: boolean }) {
  const verdict = LABELS[r.ai_label];
  const phOk = r.ph >= PH_MIN && r.ph <= PH_MAX;
  const clog = r.ai_label === "clog";

  let flowNote = "Bơm đang tắt";
  if (clog) flowNote = r.pump_state ? `Dưới ${num(FLOW_MIN, 1)} L/phút khi bơm chạy` : "Trạm đã ngắt bơm";
  else if (r.pump_state) flowNote = `Tổng đã bơm ${num(r.total_l, 0)} lít`;

  return (
    <div className={`grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4 ${online ? "" : "opacity-55"}`}>
      <section
        aria-live="polite"
        className={`col-span-2 rounded-xl border p-4 sm:p-5 lg:col-span-1 ${SOFT[verdict.tone]}`}
      >
        <h2 className="text-sm text-ink-2">Chất lượng nước</h2>
        <p className="mt-1 flex items-center gap-2 text-2xl font-semibold sm:text-3xl">
          <StatusIcon tone={verdict.tone} size={26} />
          {verdict.text}
        </p>
        <p className="mt-2 text-sm">{verdict.detail}</p>
        <p className="mt-1 text-xs text-ink-2">
          {r.ai_confidence === null
            ? "Phân loại theo ngưỡng, chưa dùng AI"
            : `AI, độ tin cậy ${num(r.ai_confidence, 0)}%`}
        </p>
      </section>
      <Kpi
        label="Độ pH"
        value={num(r.ph, 2)}
        tone={phOk ? "good" : "warning"}
        note={`${phOk ? "Trong" : "Ngoài"} ngưỡng ${num(PH_MIN, 1)} – ${num(PH_MAX, 1)}`}
      />
      <Kpi label="Nhiệt độ nước" value={num(r.temp_c, 1)} unit="°C" note="Cảm biến DS18B20" />
      <Kpi
        className="col-span-2 lg:col-span-1"
        label="Lưu lượng"
        value={num(r.flow_lpm, 2)}
        unit="L/phút"
        tone={clog ? "critical" : undefined}
        note={flowNote}
      />
    </div>
  );
}
