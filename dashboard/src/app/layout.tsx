import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Trạm quan trắc nước AI",
  description: "Giám sát pH, nhiệt độ và lưu lượng nước theo thời gian thực",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" className="antialiased">
      <body className="font-sans">{children}</body>
    </html>
  );
}
