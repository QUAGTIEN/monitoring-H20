import type {
  MetricKey,
  RangeKey,
  Sample,
  StationSettings,
  StationState,
  WaterLabel,
} from "./types";

export const SEND_INTERVAL_MS = 5_000;
export const OFFLINE_AFTER_MS = 15_000;

/** Giá trị mặc định, trùng với bảng station_settings. Bản chạy thật đọc từ Supabase. */
export const DEFAULT_SETTINGS: StationSettings = {
  ph_min: 6.5,
  ph_max: 8.5,
  turbidity_max: 2,
  tds_max: 1000,
  flow_min: 0.3,
  level_min_pct: 20,
  distance_empty_cm: 25,
  distance_full_cm: 5,
};

export const EMPTY_STATE: StationState = {
  status: "loading",
  now: 0,
  online: false,
  latest: null,
  recent: [],
  series: { "1h": [], "24h": [], "7d": [] },
  control: { mode: "auto", relay1_target: true, relay2_target: false },
  settings: DEFAULT_SETTINGS,
};

const MIN = 60_000;
export const RANGES: Record<RangeKey, { label: string; span: number; bucket: number; note: string }> = {
  "1h": { label: "1 giờ", span: 60 * MIN, bucket: SEND_INTERVAL_MS, note: "Từng lần đo, mỗi 5 giây" },
  "24h": { label: "24 giờ", span: 24 * 60 * MIN, bucket: 5 * MIN, note: "Trung bình mỗi 5 phút" },
  "7d": { label: "7 ngày", span: 7 * 24 * 60 * MIN, bucket: 30 * MIN, note: "Trung bình mỗi 30 phút" },
};

export interface Metric {
  key: MetricKey;
  name: string;
  unit: string;
  digits: number;
  /** Miền trục Y tối thiểu của biểu đồ, tự nới khi dữ liệu vượt ra ngoài. */
  domain: [number, number];
}

export const METRICS: Record<MetricKey, Metric> = {
  ph: { key: "ph", name: "Độ pH", unit: "", digits: 2, domain: [5, 9] },
  turbidity_ntu: { key: "turbidity_ntu", name: "Độ đục", unit: "NTU", digits: 1, domain: [0, 4] },
  tds_ppm: { key: "tds_ppm", name: "TDS", unit: "ppm", digits: 0, domain: [0, 500] },
  temp_c: { key: "temp_c", name: "Nhiệt độ", unit: "°C", digits: 1, domain: [20, 35] },
  flow_lpm: { key: "flow_lpm", name: "Lưu lượng", unit: "L/phút", digits: 2, domain: [0, 3] },
  level_pct: { key: "level_pct", name: "Mực nước", unit: "%", digits: 0, domain: [0, 100] },
};
export const METRIC_LIST = Object.values(METRICS);

export function metricValue(p: Sample, key: MetricKey, s: StationSettings): number | null {
  if (key !== "level_pct") return p[key];
  if (p.distance_cm === null) return null;
  const pct = ((s.distance_empty_cm - p.distance_cm) / (s.distance_empty_cm - s.distance_full_cm)) * 100;
  return Math.min(100, Math.max(0, pct));
}

export const LABELS: Record<WaterLabel, string> = {
  safe: "An toàn",
  acid: "Hơi axit",
  alkaline: "Hơi kiềm",
  turbid: "Nước đục",
  high_tds: "TDS cao",
  clog: "Nghi tắc ống",
  low_water: "Cạn nước",
};

/** Luật phân loại tạm thời, chỉ để điền cột ai_label khi lưu. Dashboard không hiển thị kết luận này. */
export function classify(p: Sample, pumpOn: boolean, s: StationSettings): WaterLabel {
  const over = (v: number | null, max: number) => v !== null && v > max;
  const under = (v: number | null, min: number) => v !== null && v < min;
  if (under(metricValue(p, "level_pct", s), s.level_min_pct)) return "low_water";
  if (pumpOn && under(p.flow_lpm, s.flow_min)) return "clog";
  if (under(p.ph, s.ph_min)) return "acid";
  if (over(p.ph, s.ph_max)) return "alkaline";
  if (over(p.turbidity_ntu, s.turbidity_max)) return "turbid";
  if (over(p.tds_ppm, s.tds_max)) return "high_tds";
  return "safe";
}
