"use client";

import { useSyncExternalStore } from "react";
import { getServerSnapshot, getSnapshot, subscribe } from "@/lib/live-station";
import Dashboard from "./Dashboard";

export default function LiveDashboard() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return <Dashboard state={state} csvName="du-lieu-quan-trac.csv" />;
}
