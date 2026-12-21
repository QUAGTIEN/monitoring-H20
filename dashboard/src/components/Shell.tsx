"use client";

import { Bell, ChartLine, CircleDashed, LayoutDashboard, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, type ReactNode } from "react";
import { badMetrics } from "@/lib/config";
import { ago } from "@/lib/format";
import type { Control, StationState } from "@/lib/types";
import { StatusIcon } from "./ui";

interface Station {
  state: StationState;
  /** Tiền tố đường dẫn: "" cho trạm thật, "/demo" cho trạm giả lập. */
  base: string;
  csvName: string;
  /** Bỏ trống khi người xem chưa có quyền điều khiển. */
  onControl?: (patch: Partial<Control>) => void;
}

const StationContext = createContext<Station | null>(null);

/** Dùng trong các trang. latest là null khi trạm chưa gửi lần đo nào. */
export function useStation() {
  const station = useContext(StationContext);
  if (!station) throw new Error("useStation phải nằm trong Shell");
  return { ...station, latest: station.state.latest };
}

const NAV = [
  { path: "", label: "Tổng quan", Icon: LayoutDashboard },
  { path: "/history", label: "Lịch sử", Icon: ChartLine },
  { path: "/alerts", label: "Cảnh báo", Icon: Bell },
  { path: "/settings", label: "Cài đặt", Icon: Settings },
];

const NOT_READY = {
  loading: "Đang tải dữ liệu…",
  error: "Không tải được dữ liệu. Kiểm tra kết nối mạng, trang sẽ tự thử lại sau mỗi phút.",
};

export default function Shell({ banner, children, ...station }: Station & { banner?: ReactNode; children: ReactNode }) {
  const { state: s, base } = station;
  const pathname = usePathname();
  const alertCount = s.latest ? badMetrics(s.latest, s.settings).length : 0;

  return (
    <StationContext.Provider value={station}>
      <div className="min-h-dvh pb-16 md:pb-0 md:pl-20">
        <nav
          aria-label="Các trang"
          className="fixed inset-x-0 bottom-0 z-10 flex border-t border-line bg-surface md:inset-y-0 md:right-auto md:w-20 md:flex-col md:gap-1 md:border-r md:border-t-0 md:px-2 md:pt-3"
        >
          {NAV.map(({ path, label, Icon }) => {
            const href = base + path || "/";
            const active = pathname === href;
            const badge = path === "/alerts" && alertCount > 0;
            return (
              <Link
                key={path}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`relative flex min-h-14 flex-1 flex-col items-center justify-center gap-1 text-xs md:flex-none md:rounded-lg md:py-2 ${
                  active ? "font-medium text-accent md:bg-accent-soft" : "text-ink-2 hover:text-ink"
                }`}
              >
                <span className="relative">
                  <Icon size={22} aria-hidden />
                  {badge && (
                    <span className="absolute -right-2.5 -top-1.5 grid size-4 place-items-center rounded-full bg-critical text-[11px] font-semibold text-white">
                      {alertCount}
                    </span>
                  )}
                </span>
                {label}
                {badge && <span className="sr-only">, {alertCount} thông số đang vượt ngưỡng</span>}
              </Link>
            );
          })}
        </nav>

        <header className="border-b border-line bg-surface">
          <div className="mx-auto flex min-h-14 max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2 md:px-6">
            <p className="text-lg font-medium">Trạm quan trắc nước</p>
            {s.status === "ready" && !s.latest && (
              <p className="flex items-center gap-2 text-sm text-ink-2">
                <CircleDashed size={16} aria-hidden />
                Chưa có dữ liệu
              </p>
            )}
            {s.latest && (
              <p className="flex items-center gap-2 text-sm">
                <StatusIcon tone={s.online ? "good" : "critical"} />
                {s.online ? "Trực tuyến" : "Mất kết nối"}
                <span className="text-ink-2">{ago(s.now - s.latest.t)}</span>
              </p>
            )}
          </div>
        </header>

        <main className="mx-auto max-w-7xl px-4 py-4 md:px-6 md:py-6">
          {banner}
          {!s.latest && s.status !== "ready" ? (
            <p className="py-24 text-center text-ink-2">{NOT_READY[s.status]}</p>
          ) : (
            <>
              {s.latest && !s.online && (
                <p role="alert" className="mb-4 rounded-xl bg-critical-soft px-4 py-3 text-sm">
                  <strong className="font-semibold">Trạm không gửi dữ liệu.</strong> Các số bên dưới là lần đo cuối
                  cùng. Kiểm tra nguồn điện và Wi-Fi của trạm.
                </p>
              )}
              {children}
            </>
          )}
        </main>
      </div>
    </StationContext.Provider>
  );
}
