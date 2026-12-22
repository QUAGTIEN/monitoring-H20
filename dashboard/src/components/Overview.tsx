"use client";

import { useState } from "react";
import { METRIC_LIST } from "@/lib/config";
import type { MetricKey } from "@/lib/types";
import Controls from "./Controls";
import MetricChart from "./MetricChart";
import MetricTile from "./MetricTile";
import { useStation } from "./Shell";
import Tank from "./Tank";
import { CARD } from "./ui";

export default function Overview() {
  const { state, latest, base } = useStation();
  const [selected, setSelected] = useState<MetricKey>("ph");

  return (
    <div className={`space-y-4 ${latest && !state.online ? "opacity-60" : ""}`}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {METRIC_LIST.map((m) => (
          <MetricTile key={m.key} metric={m.key} selected={m.key === selected} onSelect={() => setSelected(m.key)} />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
        <MetricChart
          metric={selected}
          data={state.series["1h"]}
          range="1h"
          settings={state.settings}
          tall
          historyHref={`${base}/history#${selected}`}
        />
        <div className="flex flex-col gap-4">
          <Tank />
          <section className={`flex-1 p-5 ${CARD}`}>
            <h2 className="mb-3 text-lg font-semibold">Điều khiển</h2>
            <Controls />
          </section>
        </div>
      </div>
    </div>
  );
}
