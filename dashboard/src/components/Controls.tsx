"use client";

import { Fan, Siren, type LucideIcon } from "lucide-react";
import { useStation } from "./Shell";
import { CARD, Segmented } from "./ui";

function RelayTile({
  name,
  icon: Icon,
  actual,
  target,
  manual,
  enabled,
  blocked = false,
  onToggle,
}: {
  name: string;
  icon: LucideIcon;
  /** null khi trạm chưa gửi lần đo nào. */
  actual: boolean | null;
  target: boolean;
  manual: boolean;
  enabled: boolean;
  blocked?: boolean;
  onToggle: (v: boolean) => void;
}) {
  const on = actual !== null && (manual ? target : actual);
  let status = actual ? "Đang bật" : "Đang tắt";
  if (actual === null) status = "Chưa có dữ liệu";
  else if (blocked) status = "Trạm đã tự ngắt để bảo vệ bơm";
  else if (manual && enabled && target !== actual) status += ", chờ trạm nhận lệnh";

  return (
    <div className={`flex items-center gap-3 p-4 ${CARD}`}>
      <span
        className={`grid size-9 shrink-0 place-items-center rounded-full ${
          actual ? "bg-accent text-white" : "bg-fill text-ink-2"
        }`}
      >
        <Icon size={20} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-medium">{name}</h3>
        <p className="text-sm text-ink-2" aria-live="polite">
          {status}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={name}
        disabled={!manual || !enabled}
        onClick={() => onToggle(!target)}
        className={`relative h-7 w-12 shrink-0 rounded-full transition-colors before:absolute before:-inset-2 disabled:cursor-not-allowed disabled:opacity-40 ${
          on ? "bg-accent" : "bg-[#8b959a]"
        }`}
      >
        <span
          className={`absolute left-1 top-1 size-5 rounded-full bg-white transition-transform motion-reduce:transition-none ${
            on ? "translate-x-5" : ""
          }`}
        />
      </button>
    </div>
  );
}

export default function Controls() {
  const { state, latest, onControl } = useStation();
  const { control, online } = state;
  const manual = control.mode === "manual";
  const enabled = online && onControl !== undefined;

  let hint = "Trạm tự bật tắt theo số đo. Chọn Thủ công để dùng công tắc.";
  if (!onControl) hint = "Cần đăng nhập để điều khiển. Phần đăng nhập chưa được mở.";
  else if (!online) hint = "Trạm mất kết nối nên chưa gửi lệnh được.";
  else if (manual) hint = "Trạm nhận lệnh trong khoảng 5 giây.";

  return (
    <div className="space-y-2">
      <Segmented
        wide
        label="Chế độ điều khiển"
        value={control.mode}
        disabled={!enabled}
        onChange={(mode) => onControl?.({ mode })}
        options={[
          { value: "auto", label: "Tự động" },
          { value: "manual", label: "Thủ công" },
        ]}
      />
      <RelayTile
        name="Bơm tuần hoàn"
        icon={Fan}
        actual={latest && latest.pump_state}
        target={control.relay1_target}
        manual={manual}
        enabled={enabled}
        blocked={latest !== null && !latest.pump_state && (latest.ai_label === "clog" || latest.ai_label === "low_water")}
        onToggle={(relay1_target) => onControl?.({ relay1_target })}
      />
      <RelayTile
        name="Cảnh báo / Van"
        icon={Siren}
        actual={latest && latest.relay2_state}
        target={control.relay2_target}
        manual={manual}
        enabled={enabled}
        onToggle={(relay2_target) => onControl?.({ relay2_target })}
      />
      <p className="px-1 pt-1 text-sm text-ink-2">{hint}</p>
    </div>
  );
}
