import Overview from "@/components/Overview";

// Trang không lấy dữ liệu ở server nên không cần kiểm tra điều hướng tức thời.
export const instant = false;

export default function Page() {
  return <Overview />;
}
