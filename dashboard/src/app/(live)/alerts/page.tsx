import type { Metadata } from "next";
import Alerts from "@/components/Alerts";

export const metadata: Metadata = { title: "Cảnh báo | Trạm quan trắc nước" };

// Trang không lấy dữ liệu ở server nên không cần kiểm tra điều hướng tức thời.
export const instant = false;

export default function Page() {
  return <Alerts />;
}
