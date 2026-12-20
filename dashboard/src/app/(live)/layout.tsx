import LiveShell from "@/components/LiveShell";

export default function LiveLayout({ children }: { children: React.ReactNode }) {
  return <LiveShell>{children}</LiveShell>;
}
