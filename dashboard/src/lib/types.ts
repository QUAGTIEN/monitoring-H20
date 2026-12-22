/** Nhãn do mô hình AI trên ESP32 gửi lên, từ tốt nhất tới xấu nhất. */
export type AiClass = "drinkable" | "domestic" | "irrigation" | "polluted";

/** Nhãn theo luật ngưỡng cũ (website tự phân loại khi trạm chưa gửi nhãn AI). */
export type RuleLabel = "safe" | "acid" | "alkaline" | "turbid" | "high_tds" | "clog" | "low_water";

export type WaterLabel = RuleLabel | AiClass;

/** Số đo tại một thời điểm; null khi cảm biến không đọc được. */
export interface Sample {
  t: number; // epoch ms
  ph: number | null;
  turbidity_ntu: number | null;
  tds_ppm: number | null;
  temp_c: number | null;
  flow_lpm: number | null;
  distance_cm: number | null;
}

/** Một bản ghi do trạm gửi lên. Tên trường khớp với bảng sensor_readings. */
export interface Reading extends Sample {
  total_l: number;
  ai_label: WaterLabel;
  /** null khi kết luận đến từ luật ngưỡng, chưa phải mô hình AI. */
  ai_confidence: number | null;
  pump_state: boolean; // Relay 1 thực tế
  relay2_state: boolean; // Relay 2 thực tế
}

/** Thông số hiển thị. Mực nước được tính từ khoảng cách và kích thước bể. */
export type MetricKey = "ph" | "turbidity_ntu" | "tds_ppm" | "temp_c" | "flow_lpm" | "level_pct";

/** Khớp với bảng station_settings. */
export interface StationSettings {
  ph_min: number;
  ph_max: number;
  turbidity_max: number;
  tds_max: number;
  flow_min: number;
  level_min_pct: number;
  distance_empty_cm: number;
  distance_full_cm: number;
}

/** Lệnh từ web. Khớp với bảng device_control. */
export interface Control {
  mode: "auto" | "manual";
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
  series: Record<RangeKey, Sample[]>;
  control: Control;
  settings: StationSettings;
  /** Các tin cảnh báo Telegram gần nhất, mới trước cũ sau. */
  alerts: AlertEvent[];
}

/** Một lần website gửi (hoặc thử gửi) cảnh báo Telegram. Khớp với bảng telegram_alerts. */
export interface AlertEvent {
  t: number; // epoch ms
  label: AiClass;
  prev_label: AiClass | null;
  kind: "alert" | "recovery";
  /** false khi Telegram báo lỗi hoặc website chưa có mã bot. */
  sent: boolean;
}
