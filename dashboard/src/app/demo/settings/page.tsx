import type { Metadata } from "next";
import SettingsView from "@/components/SettingsView";

export const metadata: Metadata = { title: "Cài đặt | Trạm quan trắc nước" };

// Trang không lấy dữ liệu ở server nên không cần kiểm tra điều hướng tức thời.
export const instant = false;

export default function Page() {
  return <SettingsView />;
}
