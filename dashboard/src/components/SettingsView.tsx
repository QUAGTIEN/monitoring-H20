"use client";

import { num } from "@/lib/format";
import { useStation } from "./Shell";
import { CARD, Section } from "./ui";

function Rows({ rows }: { rows: [string, string][] }) {
  return (
    <dl className={`divide-y divide-line ${CARD}`}>
      {rows.map(([name, value]) => (
        <div key={name} className="flex items-baseline justify-between gap-4 px-4 py-3 text-sm">
          <dt>{name}</dt>
          <dd className="text-right font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function SettingsView() {
  const { settings: s } = useStation().state;
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Cài đặt</h1>
        <p className="text-sm text-ink-2">Đang ở chế độ chỉ xem. Phần đăng nhập để chỉnh sửa chưa được mở.</p>
      </div>
      <Section title="Ngưỡng cảnh báo">
        <Rows
          rows={[
            ["Độ pH", `${num(s.ph_min, 1)} đến ${num(s.ph_max, 1)}`],
            ["Độ đục tối đa", `${num(s.turbidity_max, 1)} NTU`],
            ["TDS tối đa", `${num(s.tds_max, 0)} ppm`],
            ["Lưu lượng tối thiểu khi bơm chạy", `${num(s.flow_min, 1)} L/phút`],
            ["Mực nước tối thiểu", `${num(s.level_min_pct, 0)}%`],
          ]}
        />
      </Section>
      <Section title="Kích thước bể">
        <Rows
          rows={[
            ["Từ cảm biến siêu âm tới đáy bể", `${num(s.distance_empty_cm, 1)} cm`],
            ["Từ cảm biến siêu âm tới mặt nước khi đầy", `${num(s.distance_full_cm, 1)} cm`],
          ]}
        />
        <p className="px-1 pt-2 text-sm text-ink-2">Mực nước (%) được tính từ hai khoảng cách này.</p>
      </Section>
    </div>
  );
}
