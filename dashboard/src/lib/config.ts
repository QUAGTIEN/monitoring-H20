import type { RangeKey, WaterLabel } from "./types";

// Ngưỡng dùng chung cho thẻ KPI, biểu đồ và luật phân loại tạm thời.
export const PH_MIN = 6.5;
export const PH_MAX = 8.0;
/** Bơm đang bật mà lưu lượng dưới mức này thì coi là tắc ống / cạn nước. */
export const FLOW_MIN = 0.3;

export const SEND_INTERVAL_MS = 5_000;
export const OFFLINE_AFTER_MS = 15_000;

const MIN = 60_000;
export const RANGES: Record<
  RangeKey,
  { label: string; span: number; bucket: number; note: string }
> = {
  "1h": { label: "1 giờ", span: 60 * MIN, bucket: SEND_INTERVAL_MS, note: "Từng lần đo, mỗi 5 giây" },
  "24h": { label: "24 giờ", span: 24 * 60 * MIN, bucket: 5 * MIN, note: "Trung bình mỗi 5 phút" },
  "7d": { label: "7 ngày", span: 7 * 24 * 60 * MIN, bucket: 30 * MIN, note: "Trung bình mỗi 30 phút" },
};

export const LABELS: Record<
  WaterLabel,
  { text: string; detail: string; tone: "good" | "warning" | "critical" }
> = {
  safe: { text: "An toàn", detail: "pH và lưu lượng trong ngưỡng", tone: "good" },
  acid: { text: "Hơi axit", detail: "pH thấp hơn ngưỡng an toàn", tone: "warning" },
  alkaline: { text: "Hơi kiềm", detail: "pH cao hơn ngưỡng an toàn", tone: "warning" },
  clog: { text: "Lỗi lưu lượng", detail: "Nghi tắc ống hoặc cạn nước", tone: "critical" },
};

export function classify(ph: number, flow: number, pumpOn: boolean): WaterLabel {
  if (pumpOn && flow < FLOW_MIN) return "clog";
  if (ph < PH_MIN) return "acid";
  if (ph > PH_MAX) return "alkaline";
  return "safe";
}
