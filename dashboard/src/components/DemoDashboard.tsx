"use client";

import { useSyncExternalStore } from "react";
import {
  getServerSnapshot,
  getSnapshot,
  setControl,
  setScenario,
  subscribe,
  type Scenario,
} from "@/lib/mock-station";
import Dashboard from "./Dashboard";
import { Segmented } from "./ui";

const SCENARIOS: { value: Scenario; label: string }[] = [
  { value: "normal", label: "Bình thường" },
  { value: "acid", label: "Nước axit" },
  { value: "alkaline", label: "Nước kiềm" },
  { value: "clog", label: "Tắc ống" },
  { value: "offline", label: "Mất kết nối" },
];

export default function DemoDashboard() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return (
    <Dashboard state={state} csvName="du-lieu-gia-lap.csv" onControl={setControl}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-dashed border-[#9dc8f7] bg-brand-soft px-4 py-3">
        <p className="text-sm">
          <strong>Dữ liệu giả lập.</strong> Chọn tình huống để xem thử:
        </p>
        <Segmented label="Tình huống giả lập" value={state.scenario} options={SCENARIOS} onChange={setScenario} />
      </div>
    </Dashboard>
  );
}
