import type { Control, Reading } from "@/lib/types";
import { Card, Segmented } from "./ui";

function RelayRow({
  name,
  detail,
  actual,
  target,
  manual,
  enabled,
  blocked = false,
  onToggle,
}: {
  name: string;
  detail: string;
  actual: boolean;
  target: boolean;
  manual: boolean;
  enabled: boolean;
  blocked?: boolean;
  onToggle: (v: boolean) => void;
}) {
  const on = manual ? target : actual;
  const waiting = manual && enabled && !blocked && target !== actual;
  return (
    <div className="flex items-center justify-between gap-4 py-4">
      <div>
        <p className="font-medium">
          {name} <span className="text-sm font-normal text-ink-2">({detail})</span>
        </p>
        <p className="mt-1 text-sm">
          Thực tế: <strong>{actual ? "Đang bật" : "Đang tắt"}</strong>
          {waiting && <span className="text-ink-2">, đang chờ trạm nhận lệnh</span>}
        </p>
        {blocked && <p className="mt-1 text-sm">Trạm đã tự ngắt bơm vì không có nước chảy qua.</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={name}
        disabled={!manual || !enabled}
        onClick={() => onToggle(!target)}
        className={`relative h-8 w-14 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
          on ? "bg-brand" : "bg-[#8a94a0]"
        }`}
      >
        <span
          className={`absolute left-1 top-1 size-6 rounded-full bg-white shadow transition-transform motion-reduce:transition-none ${
            on ? "translate-x-6" : ""
          }`}
        />
      </button>
    </div>
  );
}

export default function ControlPanel({
  control,
  latest,
  online,
  onChange,
}: {
  control: Control;
  latest: Reading;
  online: boolean;
  /** Bỏ trống khi người xem chưa có quyền điều khiển. */
  onChange?: (patch: Partial<Control>) => void;
}) {
  const manual = control.mode === "manual";
  const enabled = online && onChange !== undefined;
  let hint = "Trạm tự bật tắt theo chất lượng nước. Chọn Thủ công để bấm công tắc.";
  if (!onChange) hint = "Cần đăng nhập để điều khiển. Phần đăng nhập chưa được mở.";
  else if (!online) hint = "Trạm đang mất kết nối nên chưa thể gửi lệnh.";
  else if (manual) hint = "Bạn đang điều khiển trực tiếp. Trạm nhận lệnh trong khoảng 5 giây.";

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Điều khiển</h2>
        <Segmented
          label="Chế độ điều khiển"
          value={control.mode}
          disabled={!enabled}
          onChange={(mode) => onChange?.({ mode })}
          options={[
            { value: "auto", label: "Tự động" },
            { value: "manual", label: "Thủ công" },
          ]}
        />
      </div>
      <p className="mt-3 text-sm text-ink-2">{hint}</p>
      <div className="mt-1 divide-y divide-line">
        <RelayRow
          name="Bơm tuần hoàn"
          detail="Relay 1"
          actual={latest.pump_state}
          target={control.relay1_target}
          manual={manual}
          enabled={enabled}
          blocked={latest.ai_label === "clog" && !latest.pump_state}
          onToggle={(relay1_target) => onChange?.({ relay1_target })}
        />
        <RelayRow
          name="Cảnh báo / Van"
          detail="Relay 2"
          actual={latest.relay2_state}
          target={control.relay2_target}
          manual={manual}
          enabled={enabled}
          onToggle={(relay2_target) => onChange?.({ relay2_target })}
        />
      </div>
    </Card>
  );
}
