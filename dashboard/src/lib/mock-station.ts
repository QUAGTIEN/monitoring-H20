/** Trạm giả lập chạy ngay trong trình duyệt, dùng cho các trang /demo. */
import {
  DEFAULT_SETTINGS,
  EMPTY_STATE,
  OFFLINE_AFTER_MS,
  RANGES,
  SEND_INTERVAL_MS,
  AI_CLASSES,
  ALERT_RANK,
  aiClassify,
  classify,
} from "./config";
import { decide } from "./alert-rule";
import type { AiClass, AlertEvent, Control, Reading, Sample, StationState, WaterLabel } from "./types";

export type Scenario = "normal" | "acid" | "alkaline" | "turbid" | "clog" | "low_water" | "offline";
type MockState = StationState & { scenario: Scenario };

const EMPTY: MockState = { ...EMPTY_STATE, scenario: "normal" };
const SAMPLE_KEYS = ["ph", "turbidity_ntu", "tds_ppm", "temp_c", "flow_lpm", "distance_cm"] as const;

let state = EMPTY;
let timer: ReturnType<typeof setInterval> | undefined;
/** Số mẫu liên tiếp bị tắc ống hoặc cạn nước. */
let faultTicks = 0;
/** Giống ESP32: nhãn AI chỉ đổi khi 3 lần đo liên tiếp cho cùng nhãn mới. */
const AI_STABLE_COUNT = 3;
let aiCandidate: AiClass | null = null;
let aiStreak = 0;
/** Số mẫu đã cộng vào ô cuối của chuỗi trung bình. */
const bucketCount = { "24h": 1, "7d": 1 };
const listeners = new Set<() => void>();

const HOUR = 3_600_000;
const noise = (a: number) => (Math.random() - 0.5) * 2 * a;
const round = (v: number, d: number) => Number(v.toFixed(d));

/** Giá trị nền theo thời gian, để 3 khung giờ khớp hình dạng với nhau. */
function baseline(t: number) {
  const h = t / HOUR;
  return {
    ph: 7.2 + 0.12 * Math.sin(h / 3.1) + 0.06 * Math.sin(h * 1.7),
    turbidity_ntu: 1.1 + 0.25 * Math.sin(h / 4.3) + 0.1 * Math.sin(h * 1.3),
    tds_ppm: 245 + 14 * Math.sin(h / 6.2) + 4 * Math.sin(h * 1.1),
    temp_c: 26.8 + 1.4 * Math.sin(((h + 7 - 9) / 24) * 2 * Math.PI),
    flow_lpm: 2.1 + 0.06 * Math.sin(h / 1.3),
    distance_cm: 11.4 + 0.8 * Math.sin(h / 9.5),
  };
}

function sampleAt(t: number): Sample {
  const b = baseline(t);
  return {
    t,
    ph: round(b.ph + noise(0.03), 2),
    turbidity_ntu: round(b.turbidity_ntu + noise(0.06), 2),
    tds_ppm: round(b.tds_ppm + noise(2), 0),
    temp_c: round(b.temp_c + noise(0.06), 1),
    flow_lpm: round(b.flow_lpm + noise(0.05), 2),
    distance_cm: round(b.distance_cm + noise(0.08), 1),
  };
}

function seedSeries(key: "24h" | "7d", now: number): Sample[] {
  const { span, bucket } = RANGES[key];
  const end = Math.floor(now / bucket) * bucket;
  bucketCount[key] = Math.max(1, Math.round((now - end) / SEND_INTERVAL_MS));
  const points: Sample[] = [];
  for (let t = end - span + bucket; t <= end; t += bucket) points.push(sampleAt(t));
  return points;
}

function stableAiLabel(sample: Sample, prev: WaterLabel | null): AiClass | null {
  const k = aiClassify(sample);
  if (!k) return null;
  aiStreak = k === aiCandidate ? aiStreak + 1 : 1;
  aiCandidate = k;
  const shown = prev && Object.hasOwn(AI_CLASSES, prev) ? (prev as AiClass) : null;
  return !shown || aiStreak >= AI_STABLE_COUNT ? k : shown;
}

/** Bắt chước website: ghi một tin cảnh báo khi nhãn xấu đi hoặc trở lại bình thường. */
function mockAlerts(r: Reading, alerts: AlertEvent[]): AlertEvent[] {
  if (!Object.hasOwn(AI_CLASSES, r.ai_label)) return alerts;
  const label = r.ai_label as AiClass;
  const last = alerts[0];
  const kind = decide(label, last ? { ...last, created_at: new Date(last.t).toISOString() } : null, r.t);
  if (!kind) return alerts;
  return [{ t: r.t, label, prev_label: last?.label ?? null, kind, sent: true }, ...alerts].slice(0, 20);
}

function seed() {
  const now = Date.now();
  const recent: Reading[] = [];
  let total = 1240;
  for (let t = now - RANGES["1h"].span; t <= now; t += SEND_INTERVAL_MS) {
    const s = sampleAt(t);
    total += ((s.flow_lpm ?? 0) * SEND_INTERVAL_MS) / 60_000;
    const label = stableAiLabel(s, recent[recent.length - 1]?.ai_label ?? null);
    recent.push({
      ...s,
      total_l: round(total, 1),
      ai_label: label ?? "safe",
      ai_confidence: label ? 100 : null,
      pump_state: true,
      relay2_state: false,
    });
  }
  state = {
    ...EMPTY,
    status: "ready",
    now,
    online: true,
    latest: recent[recent.length - 1],
    recent,
    series: { "1h": recent, "24h": seedSeries("24h", now), "7d": seedSeries("7d", now) },
  };
}

/** Gộp mẫu mới vào ô trung bình hiện tại, hoặc mở ô mới. */
function addToBucket(key: "24h" | "7d", r: Reading): Sample[] {
  const { span, bucket } = RANGES[key];
  const points = state.series[key];
  const start = Math.floor(r.t / bucket) * bucket;
  const last = points[points.length - 1];
  const next: Sample = { ...last, t: start };
  if (last.t !== start) {
    bucketCount[key] = 1;
    for (const k of SAMPLE_KEYS) next[k] = r[k];
    return [...points.filter((p) => p.t > r.t - span), next];
  }
  const n = ++bucketCount[key];
  for (const k of SAMPLE_KEYS) {
    const old = last[k];
    const v = r[k];
    next[k] = old === null || v === null ? (v ?? old) : old + (v - old) / n;
  }
  return [...points.slice(0, -1), next];
}

/** Một chu kỳ gửi của ESP32: nhận lệnh, đo, phân loại, báo trạng thái thật. */
function measure(now: number, prev: Reading): Reading {
  const { scenario, control } = state;
  const base = baseline(now);
  const normal = sampleAt(now);
  /** Tiến dần tới giá trị đích để số không nhảy đột ngột. */
  const toward = (key: (typeof SAMPLE_KEYS)[number], goal: number, d: number, n: number) => {
    const from = prev[key] ?? goal;
    return round(Math.max(0, from + (goal - from) * 0.45 + noise(n)), d);
  };

  const wantPump = control.mode === "auto" || control.relay1_target;
  const fault = scenario === "clog" || scenario === "low_water";
  if (!fault) faultTicks = 0;
  else if (faultTicks > 0 || wantPump) faultTicks++;
  // Trạm tự ngắt bơm sau 3 mẫu bị lỗi, bất kể lệnh từ web.
  const pump = wantPump && faultTicks <= 3;

  const sample: Sample = {
    ...normal,
    ph: toward("ph", scenario === "acid" ? 5.4 : scenario === "alkaline" ? 9.1 : base.ph, 2, 0.03),
    turbidity_ntu: toward("turbidity_ntu", scenario === "turbid" ? 38 : base.turbidity_ntu, 2, 0.06),
    tds_ppm: toward("tds_ppm", scenario === "turbid" ? 1180 : base.tds_ppm, 0, 2),
    distance_cm: toward("distance_cm", scenario === "low_water" ? 23 : base.distance_cm, 1, 0.08),
    flow_lpm: !pump ? 0 : scenario === "clog" ? round(Math.random() * 0.1, 2) : normal.flow_lpm,
  };
  // Giống trạm thật: có đủ pH, TDS, độ đục thì gửi nhãn AI, nếu không website tự phân loại theo ngưỡng.
  const ai = stableAiLabel(sample, prev.ai_label);
  const label: WaterLabel =
    ai ?? (scenario === "clog" && faultTicks > 0 ? "clog" : classify(sample, pump, DEFAULT_SETTINGS));
  const bad = ai ? AI_CLASSES[ai].rank >= ALERT_RANK : label !== "safe";

  return {
    ...sample,
    total_l: round(prev.total_l + ((sample.flow_lpm ?? 0) * SEND_INTERVAL_MS) / 60_000, 1),
    ai_label: label,
    ai_confidence: ai ? 100 : null,
    pump_state: pump,
    relay2_state: control.mode === "auto" ? bad : control.relay2_target,
  };
}

function set(next: MockState) {
  state = next;
  listeners.forEach((l) => l());
}

function tick() {
  const prev = state.latest;
  if (!prev) return;
  const now = Date.now();
  if (state.scenario === "offline" || now - prev.t < SEND_INTERVAL_MS - 100) {
    set({ ...state, now, online: now - prev.t < OFFLINE_AFTER_MS });
    return;
  }
  const r = measure(now, prev);
  const recent = [...state.recent.filter((p) => p.t > now - RANGES["1h"].span), r];
  set({
    ...state,
    now,
    online: true,
    latest: r,
    recent,
    series: { "1h": recent, "24h": addToBucket("24h", r), "7d": addToBucket("7d", r) },
    alerts: mockAlerts(r, state.alerts),
  });
}

export function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!timer) {
    if (!state.latest) seed();
    timer = setInterval(tick, 1000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

export const getSnapshot = () => state;
export const getServerSnapshot = () => EMPTY;

export function setControl(patch: Partial<Control>) {
  const control = { ...state.control, ...patch };
  // Chuyển sang thủ công thì giữ nguyên trạng thái relay đang chạy.
  if (patch.mode === "manual" && state.control.mode === "auto" && state.latest) {
    control.relay1_target = state.latest.pump_state;
    control.relay2_target = state.latest.relay2_state;
  }
  set({ ...state, control });
}

export function setScenario(scenario: Scenario) {
  set({ ...state, scenario });
}
