"use client";

import { BellRing, Brain, History as HistoryIcon, ListChecks } from "lucide-react";
import { AI_CLASSES, AI_CLASS_LIST, LABELS, isAiClass, type AiClassInfo } from "@/lib/config";
import { ago, fmtTime, num } from "@/lib/format";
import type { AiClass, Reading } from "@/lib/types";
import { useStation } from "./Shell";
import { CARD, Section } from "./ui";

/** Màu theo mức: luôn đi kèm chữ, không chỉ dựa vào màu. */
const TONE: Record<AiClassInfo["tone"], { bar: string; soft: string; ink: string }> = {
  good: { bar: "bg-good", soft: "bg-good-soft", ink: "text-good-ink" },
  fair: { bar: "bg-accent", soft: "bg-accent-soft", ink: "text-accent" },
  warn: { bar: "bg-warn", soft: "bg-warn-soft", ink: "text-warn-ink" },
  critical: { bar: "bg-critical", soft: "bg-critical-soft", ink: "text-critical-ink" },
};

interface Segment {
  label: AiClass | null;
  from: number;
  to: number;
}

/** Gộp các lần đo liền nhau có cùng nhãn thành từng đoạn. */
function segments(recent: Reading[]): Segment[] {
  const out: Segment[] = [];
  for (const r of recent) {
    const label = isAiClass(r.ai_label) ? r.ai_label : null;
    const last = out[out.length - 1];
    if (last && last.label === label) last.to = r.t;
    else out.push({ label, from: r.t, to: r.t });
  }
  return out;
}

function CurrentStatus({ reading }: { reading: Reading | null }) {
  if (!reading) return <p className={`px-4 py-6 text-ink-2 ${CARD}`}>Trạm chưa gửi lần đo nào.</p>;
  if (!isAiClass(reading.ai_label)) {
    return (
      <div className={`px-4 py-4 ${CARD}`}>
        <p className="font-medium">Trạm chưa gửi nhãn AI</p>
        <p className="mt-1 text-sm text-ink-2">
          Thiếu số đo pH, TDS hoặc độ đục, hoặc firmware đang tắt SEND_AI_LABEL. Website đang tự phân loại theo
          ngưỡng: <strong className="font-medium text-ink">{LABELS[reading.ai_label]}</strong>.
        </p>
      </div>
    );
  }
  const info = AI_CLASSES[reading.ai_label];
  const tone = TONE[info.tone];
  return (
    <div role="status" className={`overflow-hidden ${CARD}`}>
      <div className={`flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-4 ${tone.soft}`}>
        <p className={`text-3xl font-semibold ${tone.ink}`}>{info.name}</p>
        {reading.ai_confidence !== null && (
          <p className="text-sm text-ink-2">Độ tin cậy {num(reading.ai_confidence, 0)}%</p>
        )}
      </div>
      <div className="space-y-2 px-4 py-3 text-sm">
        <p>{info.use}</p>
        <p className="text-ink-2">
          Đo lúc {fmtTime(reading.t)}: pH {reading.ph === null ? "–" : num(reading.ph, 2)} · TDS{" "}
          {reading.tds_ppm === null ? "–" : num(reading.tds_ppm, 0)} ppm · độ đục{" "}
          {reading.turbidity_ntu === null ? "–" : num(reading.turbidity_ntu, 1)} NTU
        </p>
      </div>
    </div>
  );
}

function Levels({ current }: { current: AiClass | null }) {
  return (
    <ol className={`divide-y divide-line ${CARD}`}>
      {AI_CLASS_LIST.map((c) => {
        const active = c.key === current;
        return (
          <li key={c.key} aria-current={active ? "true" : undefined} className="flex gap-3 px-4 py-3">
            <span aria-hidden className={`mt-1.5 size-3 shrink-0 rounded-full ${TONE[c.tone].bar}`} />
            <div className="min-w-0 text-sm">
              <p className={active ? "font-semibold" : "font-medium"}>
                {c.name}
                {active && <span className="ml-2 font-normal text-ink-2">(hiện tại)</span>}
              </p>
              <p className="text-ink-2">{c.rule}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Timeline({ recent }: { recent: Reading[] }) {
  const segs = segments(recent);
  if (segs.length === 0) return <p className={`px-4 py-6 text-sm text-ink-2 ${CARD}`}>Chưa có số đo trong 1 giờ qua.</p>;
  const start = segs[0].from;
  const span = Math.max(1, segs[segs.length - 1].to - start);
  return (
    <div className={`space-y-3 px-4 py-4 ${CARD}`}>
      <div className="flex h-6 overflow-hidden rounded-md bg-fill" role="img" aria-label="Diễn biến nhãn AI trong 1 giờ">
        {segs.map((s) => (
          <span
            key={s.from}
            title={`${fmtTime(s.from)}–${fmtTime(s.to)}: ${s.label ? AI_CLASSES[s.label].name : "Không có nhãn AI"}`}
            className={s.label ? TONE[AI_CLASSES[s.label].tone].bar : "bg-axis"}
            style={{ width: `${Math.max(0.5, ((s.to - s.from) / span) * 100)}%` }}
          />
        ))}
      </div>
      <div className="flex justify-between text-xs text-ink-2">
        <span>{fmtTime(start)}</span>
        <span>{fmtTime(segs[segs.length - 1].to)}</span>
      </div>
      <ul className="max-h-48 space-y-1 overflow-y-auto text-sm">
        {[...segs].reverse().map((s) => (
          <li key={s.from} className="flex justify-between gap-4">
            <span className="text-ink-2">
              {fmtTime(s.from)}–{fmtTime(s.to)}
            </span>
            <span className="font-medium">{s.label ? AI_CLASSES[s.label].name : "Không có nhãn AI"}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Alerts() {
  const { state } = useStation();
  if (state.alerts.length === 0) {
    return (
      <p className={`px-4 py-6 text-sm text-ink-2 ${CARD}`}>
        Chưa có cảnh báo nào. Website gửi tin Telegram khi nước xấu đi tới mức Tưới tiêu hoặc Ô nhiễm, và gửi thêm một
        tin khi nước trở lại bình thường.
      </p>
    );
  }
  return (
    <ul className={`divide-y divide-line ${CARD}`}>
      {state.alerts.map((a) => (
        <li key={a.t} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm">
          <span>
            <strong className={`font-medium ${TONE[AI_CLASSES[a.label].tone].ink}`}>
              {a.kind === "alert" ? "Cảnh báo" : "Đã bình thường"}: {AI_CLASSES[a.label].name}
            </strong>
            {a.prev_label && <span className="text-ink-2"> (trước đó {AI_CLASSES[a.prev_label].name})</span>}
          </span>
          <span className="text-ink-2">
            {ago(state.now - a.t)}
            {!a.sent && <span className="ml-2 text-critical-ink">· chưa gửi được Telegram</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function StatusView() {
  const { state, latest } = useStation();
  const current = latest && isAiClass(latest.ai_label) ? latest.ai_label : null;

  return (
    <div className={latest && !state.online ? "opacity-60" : ""}>
      <h1 className="sr-only">Tình trạng nước</h1>
      <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="space-y-6">
          <Section title="Kết luận của AI" icon={Brain}>
            <CurrentStatus reading={latest} />
          </Section>
          <Section title="Diễn biến 1 giờ" icon={HistoryIcon}>
            <Timeline recent={state.recent} />
          </Section>
        </div>
        <div className="space-y-6">
          <Section title="4 mức chất lượng" icon={ListChecks}>
            <Levels current={current} />
          </Section>
          <Section title="Cảnh báo Telegram" icon={BellRing}>
            <Alerts />
          </Section>
        </div>
      </div>
    </div>
  );
}
