/**
 * Cảnh báo Telegram theo nhãn AI. Chỉ chạy ở server (route /api/ingest).
 *
 * Chống gửi lặp: dòng mới nhất của bảng telegram_alerts là trạng thái cảnh báo hiện tại.
 * - Nhãn xấu đi tới Tưới tiêu hoặc Ô nhiễm, mà lần báo trước chưa xấu bằng: gửi cảnh báo.
 * - Đang cảnh báo mà nhãn trở lại Uống được hoặc Sinh hoạt: gửi tin "đã bình thường".
 * - Hai tin cách nhau ít nhất COOLDOWN_MS, để nhãn nhảy qua lại ở ranh giới không gửi dồn dập.
 * ESP32 đã chỉ đổi nhãn khi 3 lần đo liên tiếp giống nhau, nên đây là lớp chống nhiễu thứ hai.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { decide, type LastAlert } from "./alert-rule";
import { AI_CLASSES } from "./config";
import type { AiClass, AlertEvent } from "./types";

const SITE_URL = "https://smlabwatermonitoringsystem.vercel.app/status";

interface Values {
  ph: number | null;
  tds_ppm: number | null;
  turbidity_ntu: number | null;
  temp_c: number | null;
}

const fmt = (v: number | null, digits: number, unit = "") => (v === null ? "–" : `${v.toFixed(digits)}${unit}`);

function message(kind: AlertEvent["kind"], label: AiClass, prev: AiClass | null, v: Values, confidence: number | null) {
  const info = AI_CLASSES[label];
  const head =
    kind === "alert"
      ? `⚠️ CẢNH BÁO NƯỚC: ${info.name.toUpperCase()}`
      : `✅ Nước đã trở lại bình thường: ${info.name}`;
  const lines = [
    head,
    prev ? `Trước đó: ${AI_CLASSES[prev].name}` : null,
    "",
    `pH: ${fmt(v.ph, 2)}`,
    `TDS: ${fmt(v.tds_ppm, 0, " ppm")}`,
    `Độ đục: ${fmt(v.turbidity_ntu, 1, " NTU")}`,
    `Nhiệt độ: ${fmt(v.temp_c, 1, " °C")}`,
    confidence !== null ? `Độ tin cậy AI: ${confidence.toFixed(0)}%` : null,
    "",
    info.use,
    `Xem chi tiết: ${SITE_URL}`,
  ];
  return lines.filter((l) => l !== null).join("\n");
}

/** Gửi tới mọi chat trong TELEGRAM_CHAT_ID (cách nhau bằng dấu phẩy). Trả về lỗi, hoặc null nếu gửi được. */
async function send(text: string): Promise<string | null> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chats = (process.env.TELEGRAM_CHAT_ID ?? "").split(",").map((c) => c.trim()).filter(Boolean);
  if (!token || chats.length === 0) return "Website chưa có TELEGRAM_BOT_TOKEN hoặc TELEGRAM_CHAT_ID";

  const errors: string[] = [];
  for (const chat_id of chats) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id, text, disable_web_page_preview: true }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) {
        // Chỉ ghi mô tả lỗi của Telegram, không bao giờ ghi URL vì URL chứa mã bot.
        const body = (await res.json().catch(() => null)) as { description?: string } | null;
        errors.push(`chat ${chat_id}: ${body?.description ?? `HTTP ${res.status}`}`);
      }
    } catch (e) {
      errors.push(`chat ${chat_id}: ${e instanceof Error ? e.name : "lỗi mạng"}`);
    }
  }
  return errors.length ? errors.join("; ") : null;
}

/** Gọi sau khi đã lưu số đo. Không ném lỗi: cảnh báo hỏng không được làm hỏng việc lưu số đo. */
export async function notifyIfNeeded(db: SupabaseClient, label: AiClass, v: Values, confidence: number | null) {
  try {
    const { data: last, error } = await db
      .from("telegram_alerts")
      .select("label,kind,created_at")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle<LastAlert>();
    if (error) throw error;

    const kind = decide(label, last, Date.now());
    if (!kind) return;

    const prev = last?.label ?? null;
    const sendError = await send(message(kind, label, prev, v, confidence));
    if (sendError) console.error("telegram:", sendError);
    const { error: logError } = await db
      .from("telegram_alerts")
      .insert({ label, prev_label: prev, kind, sent: sendError === null, error: sendError });
    if (logError) throw logError;
  } catch (e) {
    console.error("telegram: không xử lý được cảnh báo", e);
  }
}
