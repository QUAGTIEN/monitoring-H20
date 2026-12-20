import { CircleCheck, CircleX, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { Tone } from "@/lib/config";

/** Nhóm nội dung có tiêu đề, là đơn vị bố cục chính của mọi trang. */
export function Section({
  title,
  icon: Icon,
  aside,
  children,
}: {
  title: string;
  icon?: LucideIcon;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="mb-2 flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1">
        <h2 className="flex items-center gap-2 font-medium">
          {Icon && <Icon size={18} aria-hidden />}
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

export const CARD = "rounded-xl border border-line bg-surface";

/** Nhóm nút chọn một (khung giờ, chế độ, kịch bản). */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  wide,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  disabled?: boolean;
  wide?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`flex-wrap gap-0.5 rounded-lg bg-fill p-0.5 ${wide ? "flex" : "inline-flex"}`}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={`min-h-9 rounded-md px-3 text-sm disabled:cursor-not-allowed ${wide ? "flex-1" : ""} ${
            o.value === value
              ? "bg-surface font-medium text-ink shadow-sm"
              : "text-ink-2 enabled:hover:text-ink disabled:opacity-60"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const TONE = {
  good: { Icon: CircleCheck, color: "text-good-ink" },
  warning: { Icon: TriangleAlert, color: "text-warning-ink" },
  critical: { Icon: CircleX, color: "text-critical-ink" },
};

/** Biểu tượng trạng thái: luôn đi kèm chữ, không chỉ dựa vào màu. */
export function StatusIcon({ tone, size = 16 }: { tone: Tone; size?: number }) {
  const { Icon, color } = TONE[tone];
  return <Icon size={size} aria-hidden className={`shrink-0 ${color}`} />;
}
