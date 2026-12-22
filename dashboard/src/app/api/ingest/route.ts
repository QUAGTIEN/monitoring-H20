/**
 * Nơi ESP32 gửi số đo lên. Mỗi lần gửi, trạm nhận về lệnh điều khiển và ngưỡng mới nhất,
 * nên không cần mở thêm kết nối nào khác để nhận lệnh.
 * Khi trạm gửi nhãn AI, website gửi cảnh báo Telegram nếu nước xấu đi (xem lib/telegram.ts).
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { after } from "next/server";
import { LABELS, classify, isAiClass } from "@/lib/config";
import { notifyIfNeeded } from "@/lib/telegram";
import type { Control, Sample, StationSettings, WaterLabel } from "@/lib/types";

/** Khoảng đo hợp lý. Ngoài khoảng này là cảm biến lỗi, ví dụ DS18B20 tuột dây trả về -127. */
const SENSORS = {
  ph: [0, 14],
  turbidity_ntu: [0, 4000],
  tds_ppm: [0, 10_000],
  temp_c: [-10, 100],
  flow_lpm: [0, 100],
  distance_cm: [0, 500],
} as const;
type SensorKey = keyof typeof SENSORS;

const fail = (status: number, error: string) => Response.json({ ok: false, error }, { status });
// Băm trước để hai chuỗi luôn cùng độ dài, timingSafeEqual mới so sánh được.
const digest = (s: string) => createHash("sha256").update(s).digest();
const inRange = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && v >= lo && v <= hi;

export async function POST(request: Request) {
  const token = process.env.DEVICE_TOKEN;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!token || !url || !secretKey) return fail(500, "Website chưa có DEVICE_TOKEN hoặc SUPABASE_SECRET_KEY");

  const sent = request.headers.get("authorization") ?? "";
  if (!timingSafeEqual(digest(sent), digest(`Bearer ${token}`))) return fail(401, "Sai mã bí mật");

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return fail(400, "Nội dung gửi lên không phải JSON");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return fail(400, "JSON phải là một đối tượng");

  const sensors = {} as Record<SensorKey, number | null>;
  for (const key of Object.keys(SENSORS) as SensorKey[]) {
    const v = body[key] ?? null;
    if (v !== null && typeof v !== "number") return fail(400, `${key} phải là số hoặc null`);
    const [lo, hi] = SENSORS[key];
    sensors[key] = inRange(v, lo, hi) ? v : null;
  }
  const { total_l, pump_state, relay2_state, ai_label = null, ai_confidence = null } = body;
  if (!inRange(total_l, 0, 1e9)) return fail(400, "total_l phải là số không âm");
  if (typeof pump_state !== "boolean") return fail(400, "pump_state phải là true hoặc false");
  if (typeof relay2_state !== "boolean") return fail(400, "relay2_state phải là true hoặc false");
  if (ai_label !== null && !(typeof ai_label === "string" && Object.hasOwn(LABELS, ai_label)))
    return fail(400, `ai_label phải là một trong: ${Object.keys(LABELS).join(", ")}`);
  if (ai_confidence !== null && !inRange(ai_confidence, 0, 100)) return fail(400, "ai_confidence phải từ 0 đến 100");

  const db = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const [control, settings] = await Promise.all([
    db.from("device_control").select("mode,relay1_target,relay2_target").single<Control>(),
    db
      .from("station_settings")
      .select("ph_min,ph_max,turbidity_max,tds_max,flow_min,level_min_pct,distance_empty_cm,distance_full_cm")
      .single<StationSettings>(),
  ]);
  if (control.error || settings.error) {
    console.error("ingest: không đọc được lệnh hoặc ngưỡng", control.error ?? settings.error);
    return fail(502, "Không đọc được dữ liệu từ Supabase");
  }

  // Trạm chưa tự kết luận thì website phân loại theo ngưỡng.
  const sample: Sample = { t: 0, ...sensors };
  const label = (ai_label as WaterLabel | null) ?? classify(sample, pump_state, settings.data);

  const { error } = await db
    .from("sensor_readings")
    .insert({ ...sensors, total_l, pump_state, relay2_state, ai_label: label, ai_confidence });
  if (error) {
    console.error("ingest: không lưu được", error);
    return fail(502, "Không lưu được vào Supabase");
  }
  // Chạy sau khi đã trả lời trạm, để Telegram chậm không làm trạm phải chờ.
  if (isAiClass(label)) after(() => notifyIfNeeded(db, label, sensors, ai_confidence as number | null));
  return Response.json({ ok: true, ai_label: label, control: control.data, settings: settings.data });
}
