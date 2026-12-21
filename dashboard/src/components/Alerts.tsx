"use client";

import { METRICS, limitText, limitsOf, toneOf, withUnit } from "@/lib/config";
import { duration, fmtDay, fmtTime, num } from "@/lib/format";
import type { AlertEvent, StationSettings } from "@/lib/types";
import { METRIC_ICONS } from "./metric-icons";
import { useStation } from "./Shell";
import { CARD, Section } from "./ui";

/** Giá trị lệch xa ngưỡng nhất trong lần vượt ngưỡng đó. */
function worst(e: AlertEvent, s: StationSettings): number {
  const { min, max } = limitsOf(e.metric, s);
  const below = min === undefined ? -Infinity : min - e.min;
  const above = max === undefined ? -Infinity : e.max - max;
  return above > below ? e.max : e.min;
}

function AlertRow({ e, settings, now }: { e: AlertEvent; settings: StationSettings; now: number }) {
  const m = METRICS[e.metric];
  const Icon = METRIC_ICONS[e.metric];
  const ongoing = e.end === null;
  const color = toneOf(e.metric) === "critical" ? "bg-critical text-white" : "bg-warning text-[#0b0b0b]";
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <span
        className={`grid size-9 shrink-0 place-items-center rounded-full ${ongoing ? color : "bg-fill text-ink-2"}`}
      >
        <Icon size={20} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          {m.name} {withUnit(num(worst(e, settings), m.digits), m.unit)}
        </p>
        <p className="text-sm text-ink-2">{limitText(e.metric, settings)}</p>
      </div>
      <div className="text-right text-sm">
        <p>{ongoing ? `Đã ${duration(now - e.start)}` : `Kéo dài ${duration(e.end! - e.start)}`}</p>
        <p className="text-ink-2">
          Từ {fmtTime(e.start)} ngày {fmtDay(e.start)}
        </p>
      </div>
    </li>
  );
}

export default function Alerts() {
  const { state, latest } = useStation();
  const { alerts, settings, now } = state;
  const ongoing = alerts.filter((e) => e.end === null);
  const past = alerts.filter((e) => e.end !== null);
  const list = (items: AlertEvent[], empty: string) =>
    items.length === 0 ? (
      <p className={`p-4 text-sm text-ink-2 ${CARD}`}>{empty}</p>
    ) : (
      <ul className={`divide-y divide-line ${CARD}`}>
        {items.map((e) => (
          <AlertRow key={`${e.metric}-${e.start}`} e={e} settings={settings} now={now} />
        ))}
      </ul>
    );

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Cảnh báo</h1>
        <p className="text-sm text-ink-2">Các lần vượt ngưỡng trong 7 ngày qua, kèm giá trị lệch xa nhất</p>
      </div>
      <Section title="Đang vượt ngưỡng">{list(ongoing, latest ? "Mọi thông số đang trong ngưỡng." : "Chưa có dữ liệu.")}</Section>
      <Section title="Đã kết thúc">{list(past, "Chưa có lần vượt ngưỡng nào trong 7 ngày qua.")}</Section>
    </div>
  );
}
