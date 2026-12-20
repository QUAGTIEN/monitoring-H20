import type { Metadata } from "next";
import History from "@/components/History";

export const metadata: Metadata = { title: "Lịch sử | Trạm quan trắc nước" };

// Trang không lấy dữ liệu ở server nên không cần kiểm tra điều hướng tức thời.
export const instant = false;

export default function Page() {
  return <History />;
}
