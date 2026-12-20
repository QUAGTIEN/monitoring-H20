import { num } from "./format";
import type {
  AlertEvent,
  MetricKey,
  RangeKey,
  Reading,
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
  alerts: [],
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

export function limitsOf(key: MetricKey, s: StationSettings): { min?: number; max?: number } {
  switch (key) {
    case "ph":
      return { min: s.ph_min, max: s.ph_max };
    case "turbidity_ntu":
      return { max: s.turbidity_max };
    case "tds_ppm":
      return { max: s.tds_max };
    case "flow_lpm":
      return { min: s.flow_min };
    case "level_pct":
      return { min: s.level_min_pct };
    case "temp_c":
      return {};
  }
}

/** Ghép số với đơn vị: "13%", "2,15 L/phút", "7,20". */
export const withUnit = (text: string, unit: string) => (unit === "%" ? `${text}%` : `${text} ${unit}`.trim());

/** Số ngưỡng: giữ một chữ số thập phân khi cần, 1000 không thành 1.000,0. */
const limitNum = (v: number) => num(v, Number.isInteger(v) ? 0 : 1);

export function limitText(key: MetricKey, s: StationSettings): string {
  const { min, max } = limitsOf(key, s);
  const { unit } = METRICS[key];
  if (min !== undefined && max !== undefined) return `Ngưỡng ${num(min, 1)} – ${num(max, 1)}`;
  if (max !== undefined) return `Tối đa ${withUnit(limitNum(max), unit)}`;
  if (min !== undefined) return `Tối thiểu ${withUnit(limitNum(min), unit)}`;
  return "Chỉ theo dõi";
}

export type Tone = "good" | "warning" | "critical";

/** Thông số này có đang vượt ngưỡng không. */
export function isBad(r: Reading, key: MetricKey, s: StationSettings): boolean {
  if (key === "flow_lpm") {
    // Bơm tắt thì lưu lượng bằng 0 là bình thường.
    return r.ai_label === "clog" || (r.pump_state && r.flow_lpm !== null && r.flow_lpm < s.flow_min);
  }
  const v = metricValue(r, key, s);
  if (v === null) return false;
  const { min, max } = limitsOf(key, s);
  return (min !== undefined && v < min) || (max !== undefined && v > max);
}

export const badMetrics = (r: Reading, s: StationSettings) => METRIC_LIST.filter((m) => isBad(r, m.key, s));

/** Lỗi vận hành nặng hơn lỗi chất lượng nước vì có thể làm hỏng bơm. */
export const toneOf = (key: MetricKey): Tone =>
  key === "flow_lpm" || key === "level_pct" ? "critical" : "warning";

export const LABELS: Record<WaterLabel, { text: string; tone: Tone }> = {
  safe: { text: "An toàn", tone: "good" },
  acid: { text: "Hơi axit", tone: "warning" },
  alkaline: { text: "Hơi kiềm", tone: "warning" },
  turbid: { text: "Nước đục", tone: "warning" },
  high_tds: { text: "TDS cao", tone: "warning" },
  clog: { text: "Nghi tắc ống", tone: "critical" },
  low_water: { text: "Cạn nước", tone: "critical" },
};

/** Luật phân loại tạm thời, dùng cho trạm giả lập đến khi có mô hình AI. */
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

/** Gom các bản ghi vượt ngưỡng thành từng lần. Cùng cách tính với hàm SQL alert_events. */
export function findAlerts(readings: Reading[], s: StationSettings): AlertEvent[] {
  const lastT = readings[readings.length - 1]?.t;
  const events: AlertEvent[] = [];
  for (const m of METRIC_LIST) {
    let open: (AlertEvent & { last: number }) | undefined;
    const close = () => {
      if (!open) return;
      const { last, ...event } = open;
      events.push({ ...event, end: last === lastT ? null : last });
    };
    for (const r of readings) {
      const v = metricValue(r, m.key, s);
      if (v === null || !isBad(r, m.key, s)) continue;
      if (open && r.t - open.last <= MIN) {
        open.last = r.t;
        open.min = Math.min(open.min, v);
        open.max = Math.max(open.max, v);
      } else {
        close();
        open = { metric: m.key, start: r.t, end: null, min: v, max: v, last: r.t };
      }
    }
    close();
  }
  return events.sort((a, b) => b.start - a.start);
}
