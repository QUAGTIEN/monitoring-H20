/** Quy tắc khi nào gửi cảnh báo Telegram. Dùng chung cho server và trang giả lập. */
import { AI_CLASSES, ALERT_RANK } from "./config";
import type { AiClass, AlertEvent } from "./types";

/** Hai tin cách nhau ít nhất chừng này, trừ khi nước xấu thêm. */
export const COOLDOWN_MS = 10 * 60_000;

export type LastAlert = Pick<AlertEvent, "label" | "kind"> & { created_at: string };

/** Quyết định có gửi tin không. Tách riêng để dễ đọc và dễ thử. */
export function decide(label: AiClass, last: LastAlert | null, now: number): AlertEvent["kind"] | null {
  const rank = AI_CLASSES[label].rank;
  const alerting = last?.kind === "alert";
  const cooling = last !== null && now - Date.parse(last.created_at) < COOLDOWN_MS;
  if (rank >= ALERT_RANK) {
    // Đang cảnh báo Tưới tiêu mà chuyển sang Ô nhiễm thì báo ngay, không chờ hết thời gian nghỉ.
    if (alerting) return rank > AI_CLASSES[last.label].rank ? "alert" : null;
    return cooling ? null : "alert";
  }
  return alerting && !cooling ? "recovery" : null;
}

