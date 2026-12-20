import { Droplet, Eye, Gauge, Sparkles, Thermometer, Waves, type LucideIcon } from "lucide-react";
import type { MetricKey } from "@/lib/types";

export const METRIC_ICONS: Record<MetricKey, LucideIcon> = {
  ph: Droplet,
  turbidity_ntu: Eye,
  tds_ppm: Sparkles,
  temp_c: Thermometer,
  flow_lpm: Gauge,
  level_pct: Waves,
};
