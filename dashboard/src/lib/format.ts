export const num = (v: number, digits: number) =>
  v.toLocaleString("vi-VN", { minimumFractionDigits: digits, maximumFractionDigits: digits });

const time = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false });
const timeSec = new Intl.DateTimeFormat("vi-VN", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});
const day = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit" });

export const fmtTime = (t: number) => time.format(t);
export const fmtTimeSec = (t: number) => timeSec.format(t);
export const fmtDay = (t: number) => day.format(t);

export function ago(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 2) return "vừa xong";
  if (s < 60) return `${s} giây trước`;
  if (s < 3600) return `${Math.floor(s / 60)} phút trước`;
  return `${Math.floor(s / 3600)} giờ trước`;
}
