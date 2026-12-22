import type { Metadata } from "next";
import { IBM_Plex_Sans } from "next/font/google";
import "./globals.css";

const plex = IBM_Plex_Sans({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600"],
  variable: "--font-plex",
});

export const metadata: Metadata = {
  title: "Trạm quan trắc nước",
  description: "Giám sát chất lượng nước theo thời gian thực",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" className={`antialiased ${plex.variable}`}>
      <body className="font-sans">{children}</body>
    </html>
  );
}
