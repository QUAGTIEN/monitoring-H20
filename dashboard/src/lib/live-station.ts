/** Nguồn dữ liệu thật: đọc từ Supabase và nhận cập nhật qua Realtime. */
import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";
import { OFFLINE_AFTER_MS, RANGES } from "./config";
import { EMPTY_STATE, type Control, type Reading, type SeriesPoint, type StationState } from "./types";

type ReadingRow = Omit<Reading, "t"> & { created_at: string };
type SeriesRow = Omit<SeriesPoint, "t"> & { t: string };

const READING_COLUMNS =
  "created_at,ph,temp_c,flow_lpm,total_l,ai_label,ai_confidence,pump_state,relay2_state";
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

const toReading = (row: ReadingRow): Reading => ({
  t: Date.parse(row.created_at),
  ph: row.ph,
  temp_c: row.temp_c,
  flow_lpm: row.flow_lpm,
  total_l: row.total_l,
  ai_label: row.ai_label,
  ai_confidence: row.ai_confidence,
  pump_state: row.pump_state,
  relay2_state: row.relay2_state,
});

const toPoint = (row: SeriesRow): SeriesPoint => ({ ...row, t: Date.parse(row.t) });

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
  const [recentRes, lastRes, dayRes, weekRes, controlRes] = await Promise.all([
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
  ]);
  const error = recentRes.error ?? lastRes.error ?? dayRes.error ?? weekRes.error ?? controlRes.error;
  if (error) {
    console.error("Không tải được dữ liệu trạm:", error.message);
    // Đang có số liệu thì giữ lại, lần làm mới sau sẽ thử tiếp.
    if (state.status !== "ready") set({ status: "error" });
    return;
  }

  const recent = mergeRecent((recentRes.data as ReadingRow[]).map(toReading), state.recent);
  const last = (lastRes.data as ReadingRow[]).map(toReading)[0] ?? null;
  // Trong lúc tải có thể đã có bản ghi mới hơn tới qua Realtime.
  const latest = state.latest && (!last || state.latest.t > last.t) ? state.latest : last;
  set({
    status: "ready",
    latest,
    recent,
    series: {
      "1h": recent,
      "24h": (dayRes.data as SeriesRow[]).map(toPoint),
      "7d": (weekRes.data as SeriesRow[]).map(toPoint),
    },
    control: controlRes.data as Control,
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
  const refresh = () =>
    load(db).catch((e) => {
      console.error("Không tải được dữ liệu trạm:", e);
      if (state.status !== "ready") set({ status: "error" });
    });

  refresh();
  channel = db
    .channel("station")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "sensor_readings" }, (p) =>
      addReading(toReading(p.new as ReadingRow)),
    )
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "device_control" }, (p) => {
      const { mode, relay1_target, relay2_target } = p.new as Control;
      set({ control: { mode, relay1_target, relay2_target } });
    })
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
