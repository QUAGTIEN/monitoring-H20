import type {
  AiClass,
  MetricKey,
  RangeKey,
  Sample,
  StationSettings,
  StationState,
  RuleLabel,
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
  alerts: [],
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
  drinkable: "Uống được",
  domestic: "Sinh hoạt",
  irrigation: "Tưới tiêu",
  polluted: "Ô nhiễm",
};

export interface AiClassInfo {
  key: AiClass;
  name: string;
  /** 0 là tốt nhất. Dùng để biết nước đang tốt lên hay xấu đi. */
  rank: number;
  use: string;
  rule: string;
  tone: "good" | "fair" | "warn" | "critical";
}

/**
 * Bốn nhãn của mô hình AI, theo đúng thứ tự WaterClass trong water_model.h.
 * Ngưỡng lấy theo QCVN 01-1:2024/BYT (nước sinh hoạt) và QCVN 39:2011/BTNMT (tưới tiêu).
 */
export const AI_CLASSES: Record<AiClass, AiClassInfo> = {
  drinkable: {
    key: "drinkable", name: "Uống được", rank: 0, tone: "good",
    use: "Đạt mức tốt nhất. Vẫn nên đun sôi trước khi uống vì trạm không đo được vi sinh.",
    rule: "pH 6,5–8,5 · TDS ≤ 500 ppm · độ đục ≤ 1 NTU",
  },
  domestic: {
    key: "domestic", name: "Sinh hoạt", rank: 1, tone: "fair",
    use: "Dùng tắm giặt, rửa, nấu ăn sau khi đun sôi.",
    rule: "pH 6,0–8,5 · TDS ≤ 1000 ppm · độ đục ≤ 2 NTU",
  },
  irrigation: {
    key: "irrigation", name: "Tưới tiêu", rank: 2, tone: "warn",
    use: "Chỉ nên dùng tưới cây. Không dùng cho sinh hoạt.",
    rule: "pH 5,5–9 · TDS ≤ 2000 ppm · độ đục ≤ 50 NTU",
  },
  polluted: {
    key: "polluted", name: "Ô nhiễm", rank: 3, tone: "critical",
    use: "Không dùng. Kiểm tra nguồn nước và bộ lọc.",
    rule: "Vượt ngưỡng tưới tiêu",
  },
};
export const AI_CLASS_LIST = Object.values(AI_CLASSES);

export const isAiClass = (v: unknown): v is AiClass => typeof v === "string" && Object.hasOwn(AI_CLASSES, v);

/** Từ hạng này trở đi, nước không còn dùng cho sinh hoạt được và website gửi cảnh báo. */
export const ALERT_RANK = 2;

/**
 * Phân loại bằng ngưỡng, giống cách gán nhãn khi train mô hình. Chỉ dùng cho trang giả lập;
 * trạm thật tự chạy mô hình trên ESP32 rồi gửi nhãn lên.
 */
export function aiClassify(p: Sample): AiClass | null {
  if (p.ph === null || p.tds_ppm === null || p.turbidity_ntu === null) return null;
  const ok = (ph: [number, number], tds: number, ntu: number) =>
    p.ph! >= ph[0] && p.ph! <= ph[1] && p.tds_ppm! <= tds && p.turbidity_ntu! <= ntu;
  if (ok([6.5, 8.5], 500, 1)) return "drinkable";
  if (ok([6.0, 8.5], 1000, 2)) return "domestic";
  if (ok([5.5, 9.0], 2000, 50)) return "irrigation";
  return "polluted";
}

/** Luật phân loại tạm thời, chỉ để điền cột ai_label khi lưu. Dashboard không hiển thị kết luận này. */
export function classify(p: Sample, pumpOn: boolean, s: StationSettings): RuleLabel {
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
