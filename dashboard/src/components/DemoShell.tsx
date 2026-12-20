"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import {
  getServerSnapshot,
  getSnapshot,
  setControl,
  setScenario,
  subscribe,
  type Scenario,
} from "@/lib/mock-station";
import Shell from "./Shell";
import { Segmented } from "./ui";

const SCENARIOS: { value: Scenario; label: string }[] = [
  { value: "normal", label: "Bình thường" },
  { value: "acid", label: "Axit" },
  { value: "alkaline", label: "Kiềm" },
  { value: "turbid", label: "Nước bẩn" },
  { value: "clog", label: "Tắc ống" },
  { value: "low_water", label: "Cạn nước" },
  { value: "offline", label: "Mất kết nối" },
];

export default function DemoShell({ children }: { children: ReactNode }) {
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return (
    <Shell
      state={state}
      base="/demo"
      csvName="du-lieu-gia-lap.csv"
      onControl={setControl}
      banner={
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
          <p>
            <strong className="font-semibold">Dữ liệu giả lập.</strong> Thử tình huống:
          </p>
          <Segmented label="Tình huống giả lập" value={state.scenario} options={SCENARIOS} onChange={setScenario} />
        </div>
      }
    >
      {children}
    </Shell>
  );
}
