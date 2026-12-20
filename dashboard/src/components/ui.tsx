import type { ReactNode } from "react";

export function Card({ className = "", children }: { className?: string; children: ReactNode }) {
  return <section className={`rounded-xl border border-line bg-surface ${className}`}>{children}</section>;
}

/** Nhóm nút chọn một (khung giờ, chế độ, kịch bản). */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-lg bg-[#e3eaf2] p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={`min-h-9 rounded-md px-3 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
            o.value === value ? "bg-surface font-semibold text-brand shadow-sm" : "text-ink-2 enabled:hover:text-ink"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const ICONS = {
  good: "M5 10.5l3.2 3.2L15 7",
  warning: "M10 5.5v5.5M10 14v.2",
  critical: "M6.5 6.5l7 7M13.5 6.5l-7 7",
};

export type Tone = keyof typeof ICONS;

/** Biểu tượng trạng thái: luôn đi kèm chữ, không chỉ dựa vào màu. */
export function StatusIcon({ tone, size = 20 }: { tone: Tone; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden className="shrink-0">
      <circle cx="10" cy="10" r="10" fill={`var(--${tone})`} />
      <path
        d={ICONS[tone]}
        fill="none"
        stroke={tone === "warning" ? "#0b0b0b" : "#fff"}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
