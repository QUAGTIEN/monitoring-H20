"use client";

import { Droplets, Gauge, SlidersHorizontal } from "lucide-react";
import { num } from "@/lib/format";
import Controls from "./Controls";
import MetricTile from "./MetricTile";
import { useStation } from "./Shell";
import { CARD, Section } from "./ui";

export default function Overview() {
  const { state, latest } = useStation();

  return (
    <div className={latest && !state.online ? "opacity-60" : ""}>
      <h1 className="sr-only">Tổng quan</h1>
      <div className="grid items-start gap-6 lg:grid-cols-[5fr_3fr_3fr]">
        <Section title="Chất lượng nước" icon={Droplets}>
          <div className="grid grid-cols-2 gap-2">
            <MetricTile metric="ph" wide trend />
            <MetricTile metric="turbidity_ntu" />
            <MetricTile metric="tds_ppm" />
            <MetricTile metric="temp_c" wide trend />
          </div>
        </Section>
        <Section title="Vận hành" icon={Gauge}>
          <div className="grid grid-cols-2 gap-2">
            <MetricTile metric="level_pct" wide />
            <MetricTile metric="flow_lpm" wide trend />
            <p className={`col-span-2 flex justify-between gap-4 px-4 py-3 text-sm ${CARD}`}>
              Tổng đã bơm
              <span className="font-medium">{latest ? `${num(latest.total_l, 0)} lít` : "–"}</span>
            </p>
          </div>
        </Section>
        <Section title="Điều khiển" icon={SlidersHorizontal}>
          <Controls />
        </Section>
      </div>
    </div>
  );
}
