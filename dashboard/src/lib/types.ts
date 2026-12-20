export type WaterLabel = "safe" | "acid" | "alkaline" | "clog";

/** Một bản ghi do trạm gửi lên. Tên trường khớp với bảng sensor_readings. */
export interface Reading {
  t: number; // epoch ms (created_at)
  ph: number;
  temp_c: number;
  flow_lpm: number;
  total_l: number;
  ai_label: WaterLabel;
  /** null khi kết luận đến từ luật ngưỡng, chưa phải mô hình AI. */
  ai_confidence: number | null;
  pump_state: boolean; // Relay 1 thực tế
  relay2_state: boolean; // Relay 2 thực tế
}

/** Điểm trên biểu đồ; null tạo khoảng trống khi trạm mất kết nối. */
export interface SeriesPoint {
  t: number;
  ph: number | null;
  temp_c: number | null;
  flow_lpm: number | null;
}

export type Mode = "auto" | "manual";

/** Lệnh từ web. Khớp với bảng device_control. */
export interface Control {
  mode: Mode;
  relay1_target: boolean;
  relay2_target: boolean;
}

export type RangeKey = "1h" | "24h" | "7d";

export interface StationState {
  status: "loading" | "ready" | "error";
  now: number;
  online: boolean;
  latest: Reading | null;
  /** Bản ghi gốc trong 1 giờ gần nhất, cũ trước mới sau. */
  recent: Reading[];
  series: Record<RangeKey, SeriesPoint[]>;
  control: Control;
}

export const EMPTY_STATE: StationState = {
  status: "loading",
  now: 0,
  online: false,
  latest: null,
  recent: [],
  series: { "1h": [], "24h": [], "7d": [] },
  control: { mode: "auto", relay1_target: true, relay2_target: false },
};
