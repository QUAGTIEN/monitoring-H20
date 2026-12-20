"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { getServerSnapshot, getSnapshot, subscribe } from "@/lib/live-station";
import Shell from "./Shell";

export default function LiveShell({ children }: { children: ReactNode }) {
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return (
    <Shell state={state} base="" csvName="du-lieu-quan-trac.csv">
      {children}
    </Shell>
  );
}
