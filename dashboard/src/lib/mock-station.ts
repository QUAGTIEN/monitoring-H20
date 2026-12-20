/** Trạm giả lập chạy ngay trong trình duyệt, dùng cho trang /demo. */
import { FLOW_MIN, OFFLINE_AFTER_MS, RANGES, SEND_INTERVAL_MS, classify } from "./config";
import { EMPTY_STATE, type Control, type Reading, type SeriesPoint, type StationState } from "./types";

export type Scenario = "normal" | "acid" | "alkaline" | "clog" | "offline";

type MockState = StationState & { scenario: Scenario };

const EMPTY: MockState = { ...EMPTY_STATE, scenario: "normal" };

let state = EMPTY;
let timer: ReturnType<typeof setInterval> | undefined;
let clogTicks = 0;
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
    temp_c: 26.8 + 1.4 * Math.sin(((h + 7 - 9) / 24) * 2 * Math.PI),
    flow_lpm: 2.1 + 0.06 * Math.sin(h / 1.3),
  };
}

function seedSeries(key: "24h" | "7d", now: number): SeriesPoint[] {
  const { span, bucket } = RANGES[key];
  const end = Math.floor(now / bucket) * bucket;
  bucketCount[key] = Math.max(1, Math.round((now - end) / SEND_INTERVAL_MS));
  const points: SeriesPoint[] = [];
  for (let t = end - span + bucket; t <= end; t += bucket) {
    const b = baseline(t);
    points.push({
      t,
      ph: round(b.ph + noise(0.02), 2),
      temp_c: round(b.temp_c + noise(0.05), 1),
      flow_lpm: round(b.flow_lpm + noise(0.02), 2),
    });
  }
  return points;
}

function seed() {
  const now = Date.now();
  const recent: Reading[] = [];
  let total = 1240;
  for (let t = now - RANGES["1h"].span; t <= now; t += SEND_INTERVAL_MS) {
    const b = baseline(t);
    const flow = b.flow_lpm + noise(0.06);
    total += (flow * SEND_INTERVAL_MS) / 60_000;
    recent.push({
      t,
      ph: round(b.ph + noise(0.03), 2),
      temp_c: round(b.temp_c + noise(0.06), 1),
      flow_lpm: round(flow, 2),
      total_l: round(total, 1),
      ai_label: "safe",
      ai_confidence: null,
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
function addToBucket(key: "24h" | "7d", r: Reading): SeriesPoint[] {
  const { span, bucket } = RANGES[key];
  const points = state.series[key];
  const start = Math.floor(r.t / bucket) * bucket;
  const last = points[points.length - 1];
  if (last.t !== start) {
    bucketCount[key] = 1;
    const next = { t: start, ph: r.ph, temp_c: r.temp_c, flow_lpm: r.flow_lpm };
    return [...points.filter((p) => p.t > r.t - span), next];
  }
  const n = ++bucketCount[key];
  const mean = (old: number | null, v: number) => (old === null ? v : old + (v - old) / n);
  return [
    ...points.slice(0, -1),
    {
      t: start,
      ph: mean(last.ph, r.ph),
      temp_c: mean(last.temp_c, r.temp_c),
      flow_lpm: mean(last.flow_lpm, r.flow_lpm),
    },
  ];
}

/** Một chu kỳ gửi của ESP32: nhận lệnh, đo, phân loại, báo trạng thái thật. */
function measure(now: number, prev: Reading): Reading {
  const { scenario, control } = state;
  const b = baseline(now);

  const phGoal = scenario === "acid" ? 5.4 : scenario === "alkaline" ? 8.9 : b.ph;
  const ph = prev.ph + (phGoal - prev.ph) * 0.45 + noise(0.03);

  const wantPump = control.mode === "auto" || control.relay1_target;
  if (scenario !== "clog") clogTicks = 0;
  else if (clogTicks > 0 || wantPump) clogTicks++;
  // Firmware tự ngắt bơm sau 3 mẫu không có nước, bất kể lệnh từ web.
  const pump = wantPump && clogTicks <= 3;

  const flow = !pump
    ? 0
    : scenario === "clog"
      ? Math.random() * FLOW_MIN * 0.3
      : b.flow_lpm + noise(0.06);
  const label = clogTicks > 0 ? "clog" : classify(ph, flow, pump);

  return {
    t: now,
    ph: round(ph, 2),
    temp_c: round(b.temp_c + noise(0.06), 1),
    flow_lpm: round(flow, 2),
    total_l: round(prev.total_l + (flow * SEND_INTERVAL_MS) / 60_000, 1),
    ai_label: label,
    ai_confidence: null,
    pump_state: pump,
    relay2_state: control.mode === "auto" ? label !== "safe" : control.relay2_target,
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
