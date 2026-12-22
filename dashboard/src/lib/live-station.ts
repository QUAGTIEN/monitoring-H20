/** Nguồn dữ liệu thật: đọc từ Supabase và nhận cập nhật qua Realtime. */
import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";
import { EMPTY_STATE, OFFLINE_AFTER_MS, RANGES } from "./config";
import type { AlertEvent, Control, Reading, Sample, StationSettings, StationState } from "./types";

type Row<T> = Omit<T, "t"> & { created_at: string };
type SeriesRow = Omit<Sample, "t"> & { t: string };

const READING_COLUMNS =
  "created_at,ph,turbidity_ntu,tds_ppm,temp_c,flow_lpm,distance_cm,total_l,ai_label,ai_confidence,pump_state,relay2_state";
const SETTING_COLUMNS =
  "ph_min,ph_max,turbidity_max,tds_max,flow_min,level_min_pct,distance_empty_cm,distance_full_cm";
const ALERT_COLUMNS = "created_at,label,prev_label,kind,sent";
const MAX_ALERTS = 20;
const REFRESH_MS = 60_000;

let state: StationState = EMPTY_STATE;
let client: SupabaseClient | undefined;
let channel: RealtimeChannel | undefined;
let clock: ReturnType<typeof setInterval> | undefined;
let refresher: ReturnType<typeof setInterval> | undefined;
/** Chênh lệch giờ server so với giờ máy, để máy sai giờ không báo nhầm mất kết nối. */
let clockOffset = 0;
const listeners = new Set<() => void>();

function set(patch: Partial<StationState>) {
  const next = { ...state, ...patch, now: Date.now() + clockOffset };
  next.online = next.latest !== null && next.now - next.latest.t < OFFLINE_AFTER_MS;
  state = next;
  listeners.forEach((l) => l());
}

const toReading = (row: Row<Reading>): Reading => ({
  t: Date.parse(row.created_at),
  ph: row.ph,
  turbidity_ntu: row.turbidity_ntu,
  tds_ppm: row.tds_ppm,
  temp_c: row.temp_c,
  flow_lpm: row.flow_lpm,
  distance_cm: row.distance_cm,
  total_l: row.total_l,
  ai_label: row.ai_label,
  ai_confidence: row.ai_confidence,
  pump_state: row.pump_state,
  relay2_state: row.relay2_state,
});

const toSample = (row: SeriesRow): Sample => ({ ...row, t: Date.parse(row.t) });

const toAlert = ({ created_at, ...rest }: Row<AlertEvent>): AlertEvent => ({ ...rest, t: Date.parse(created_at) });

/** Gộp tin cảnh báo, bỏ trùng, mới trước cũ sau. */
function mergeAlerts(...lists: AlertEvent[][]): AlertEvent[] {
  const byTime = new Map(lists.flat().map((a) => [a.t, a]));
  return [...byTime.values()].sort((a, b) => b.t - a.t).slice(0, MAX_ALERTS);
}

/** Gộp các bản ghi, bỏ trùng và bỏ phần cũ hơn 1 giờ. */
function mergeRecent(...lists: Reading[][]): Reading[] {
  const byTime = new Map(lists.flat().map((r) => [r.t, r]));
  const from = Date.now() + clockOffset - RANGES["1h"].span;
  return [...byTime.values()].filter((r) => r.t > from).sort((a, b) => a.t - b.t);
}

function addReading(r: Reading) {
  clockOffset = r.t - Date.now();
  const recent = mergeRecent(state.recent, [r]);
  set({ status: "ready", latest: r, recent, series: { ...state.series, "1h": recent } });
}

async function load(db: SupabaseClient) {
  const from = new Date(Date.now() + clockOffset - RANGES["1h"].span).toISOString();
  const [recentRes, lastRes, dayRes, weekRes, controlRes, settingsRes, alertRes] = await Promise.all([
    db
      .from("sensor_readings")
      .select(READING_COLUMNS)
      .gt("created_at", from)
      .order("created_at", { ascending: false })
      .limit(1000),
    db.from("sensor_readings").select(READING_COLUMNS).order("created_at", { ascending: false }).limit(1),
    db.rpc("readings_series", { p_range: "24h" }),
    db.rpc("readings_series", { p_range: "7d" }),
    db.from("device_control").select("mode,relay1_target,relay2_target").single(),
    db.from("station_settings").select(SETTING_COLUMNS).single(),
    db.from("telegram_alerts").select(ALERT_COLUMNS).order("created_at", { ascending: false }).limit(MAX_ALERTS),
  ]);
  const error = [recentRes, lastRes, dayRes, weekRes, controlRes, settingsRes].find((r) => r.error)?.error;
  if (error) throw new Error(error.message);
  // Supabase chưa chạy migration cảnh báo thì vẫn hiện số đo bình thường.
  if (alertRes.error) console.warn("Chưa đọc được bảng telegram_alerts:", alertRes.error.message);
  const alerts = alertRes.error ? state.alerts : mergeAlerts((alertRes.data as Row<AlertEvent>[]).map(toAlert), state.alerts);

  const recent = mergeRecent((recentRes.data as unknown as Row<Reading>[]).map(toReading), state.recent);
  const last = (lastRes.data as unknown as Row<Reading>[]).map(toReading)[0] ?? null;
  // Trong lúc tải có thể đã có bản ghi mới hơn tới qua Realtime.
  const latest = state.latest && (!last || state.latest.t > last.t) ? state.latest : last;
  set({
    status: "ready",
    latest,
    recent,
    series: {
      "1h": recent,
      "24h": (dayRes.data as SeriesRow[]).map(toSample),
      "7d": (weekRes.data as SeriesRow[]).map(toSample),
    },
    control: controlRes.data as Control,
    settings: settingsRes.data as unknown as StationSettings,
    alerts,
  });
}

function start() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    console.error("Thiếu NEXT_PUBLIC_SUPABASE_URL hoặc NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY trong .env.local");
    set({ status: "error" });
    return;
  }
  const db = (client ??= createClient(url, key, { auth: { persistSession: false } }));
  const refresh = () => {
    load(db).catch((e) => {
      console.error("Không tải được dữ liệu trạm:", e);
      // Đang có số liệu thì giữ lại, lần làm mới sau sẽ thử tiếp.
      if (state.status !== "ready") set({ status: "error" });
    });
  };

  refresh();
  channel = db
    .channel("station")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "sensor_readings" }, (p) =>
      addReading(toReading(p.new as Row<Reading>)),
    )
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "device_control" }, (p) => {
      const { mode, relay1_target, relay2_target } = p.new as Control;
      set({ control: { mode, relay1_target, relay2_target } });
    })
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "telegram_alerts" }, (p) =>
      set({ alerts: mergeAlerts([toAlert(p.new as Row<AlertEvent>)], state.alerts) }),
    )
    // Tải lại mỗi khi nối lại được, để không sót bản ghi trong lúc rớt mạng.
    .subscribe((status) => {
      if (status === "SUBSCRIBED") refresh();
    });
  clock = setInterval(() => set({}), 1000);
  refresher = setInterval(refresh, REFRESH_MS);
}

function stop() {
  clearInterval(clock);
  clearInterval(refresher);
  if (client && channel) client.removeChannel(channel);
  channel = undefined;
}

export function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) start();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) stop();
  };
}

export const getSnapshot = () => state;
export const getServerSnapshot = () => EMPTY_STATE;
