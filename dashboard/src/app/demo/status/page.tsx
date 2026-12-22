import type { Metadata } from "next";
import StatusView from "@/components/StatusView";

export const metadata: Metadata = { title: "Tình trạng nước | Trạm quan trắc nước" };

// Trang không lấy dữ liệu ở server nên không cần kiểm tra điều hướng tức thời.
export const instant = false;

export default function Page() {
  return <StatusView />;
}
