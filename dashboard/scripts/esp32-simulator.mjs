/**
 * Đóng vai ESP32: cứ 5 giây gửi một gói số đo tới /api/ingest và làm theo lệnh nhận về.
 *
 *   npm run esp32                  gửi tới website online
 *   npm run esp32 -- --local       gửi tới http://localhost:3000
 *   npm run esp32 -- --count 5     gửi 5 gói rồi dừng
 *   npm run esp32 -- --scenario 2  bắt đầu bằng tình huống số 2
 *
 * Đang chạy thì bấm phím 1 đến 8 để đổi tình huống, Ctrl+C để dừng.
 */
import { existsSync } from "node:fs";
import { emitKeypressEvents } from "node:readline";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ONLINE = "https://smlabwatermonitoringsystem.vercel.app";
const INTERVAL_MS = 5_000;
const SCENARIOS = [
  { id: "normal", name: "Bình thường" },
  { id: "acid", name: "Nước axit" },
  { id: "alkaline", name: "Nước kiềm" },
  { id: "turbid", name: "Nước bẩn" },
  { id: "clog", name: "Tắc ống" },
  { id: "low_water", name: "Cạn nước" },
  { id: "broken_temp", name: "Hỏng cảm biến nhiệt độ" },
  { id: "offline", name: "Mất kết nối" },
];

const envFile = fileURLToPath(new URL("../.env.local", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);
const token = process.env.DEVICE_TOKEN;
if (!token) {
  console.error("Chưa có DEVICE_TOKEN trong file dashboard/.env.local");
  process.exit(1);
}

const { values: args } = parseArgs({
  options: {
    local: { type: "boolean", default: false },
    url: { type: "string" },
    count: { type: "string" },
    scenario: { type: "string", default: "1" },
  },
});
const endpoint = `${args.url ?? (args.local ? "http://localhost:3000" : ONLINE)}/api/ingest`;
const limit = args.count ? Number(args.count) : Infinity;
let scenario = SCENARIOS[Number(args.scenario) - 1] ?? SCENARIOS[0];

const round = (v, d) => Number(Math.max(0, v).toFixed(d));
const noise = (a) => (Math.random() - 0.5) * 2 * a;

// Trạng thái bên trong "con chip"
const water = { ph: 7.2, turbidity_ntu: 1.1, tds_ppm: 250, temp_c: 26.5, distance_cm: 11.5 };
let totalL = 0;
let pump = true;
let relay2 = false;
let faultCount = 0;
/** Lệnh và ngưỡng nhận về từ website sau mỗi lần gửi. */
let control = { mode: "auto", relay1_target: true, relay2_target: false };
let settings = { flow_min: 0.3, level_min_pct: 20, distance_empty_cm: 25, distance_full_cm: 5 };

function measure() {
  const s = scenario.id;
  const goal = {
    ph: s === "acid" ? 5.4 : s === "alkaline" ? 9.1 : 7.2,
    turbidity_ntu: s === "turbid" ? 38 : 1.1,
    tds_ppm: s === "turbid" ? 1180 : 250,
    temp_c: 26.5,
    distance_cm: s === "low_water" ? 23 : 11.5,
  };
  const jitter = { ph: 0.03, turbidity_ntu: 0.06, tds_ppm: 2, temp_c: 0.05, distance_cm: 0.08 };
  for (const k of Object.keys(water)) water[k] += (goal[k] - water[k]) * 0.45 + noise(jitter[k]);
  const flow = !pump ? 0 : s === "clog" ? Math.random() * 0.1 : 2.1 + noise(0.05);
  totalL += (flow * INTERVAL_MS) / 60_000;
  return {
    ph: round(water.ph, 2),
    turbidity_ntu: round(water.turbidity_ntu, 2),
    tds_ppm: round(water.tds_ppm, 0),
    temp_c: s === "broken_temp" ? -127 : round(water.temp_c, 1), // DS18B20 tuột dây trả về -127
    flow_lpm: round(flow, 2),
    distance_cm: round(water.distance_cm, 1),
  };
}

/** Bảo vệ bơm: lỗi 3 lần đo liên tiếp thì ngắt và giữ ngắt, bất kể lệnh từ web. Trả về tên lỗi nếu có. */
function protectPump(m) {
  const { distance_empty_cm: empty, distance_full_cm: full } = settings;
  const level = ((empty - m.distance_cm) / (empty - full)) * 100;
  let fault = null;
  if (level < settings.level_min_pct) fault = "low_water";
  else if (pump && m.flow_lpm < settings.flow_min) fault = "clog";
  else if (faultCount >= 3 && scenario.id === "clog") fault = "clog";
  faultCount = fault ? faultCount + 1 : 0;
  return fault;
}

function applyRelays(label) {
  const manual = control.mode === "manual";
  pump = faultCount < 3 && (manual ? control.relay1_target : true);
  relay2 = manual ? control.relay2_target : label !== "safe";
}

const clock = () => new Date().toLocaleTimeString("vi-VN");

async function cycle() {
  if (scenario.id === "offline") {
    console.log(`${clock()}  (mất kết nối, không gửi gì)`);
    return true;
  }
  const m = measure();
  const fault = protectPump(m);
  if (faultCount >= 3) pump = false;
  const packet = { ...m, total_l: round(totalL, 1), pump_state: pump, relay2_state: relay2 };
  if (fault) packet.ai_label = fault;

  const started = Date.now();
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(packet),
      signal: AbortSignal.timeout(10_000),
    });
    const reply = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.log(`${clock()}  LỖI ${res.status}: ${reply.error ?? "không tìm thấy địa chỉ nhận dữ liệu"}`);
      return false;
    }
    control = reply.control;
    settings = reply.settings;
    applyRelays(reply.ai_label);
    console.log(
      `${clock()}  pH ${m.ph}  đục ${m.turbidity_ntu}  TDS ${m.tds_ppm}  ${m.temp_c}°C  ${m.flow_lpm} L/phút  ` +
        `cách ${m.distance_cm} cm  =>  ${reply.ai_label}, bơm ${packet.pump_state ? "bật" : "tắt"}, ` +
        `lệnh ${control.mode}  (${Date.now() - started} ms)`,
    );
    return true;
  } catch (e) {
    console.log(`${clock()}  KHÔNG GỬI ĐƯỢC: ${e.cause?.code ?? e.message}`);
    return false;
  }
}

console.log(`Đang đóng vai ESP32, gửi tới ${endpoint}`);
if (process.stdin.isTTY) {
  console.log(SCENARIOS.map((s, i) => `${i + 1} ${s.name}`).join("  |  "));
  console.log("Bấm số để đổi tình huống, Ctrl+C để dừng.\n");
  emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  process.stdin.on("keypress", (ch, key) => {
    if (key?.ctrl && key.name === "c") process.exit(0);
    const next = SCENARIOS[Number(ch) - 1];
    if (next) {
      scenario = next;
      console.log(`--- ${next.name} ---`);
    }
  });
}

let allOk = true;
for (let i = 0; i < limit; i++) {
  const next = Date.now() + INTERVAL_MS;
  allOk = (await cycle()) && allOk;
  if (i + 1 < limit) await new Promise((r) => setTimeout(r, Math.max(0, next - Date.now())));
}
process.exit(allOk ? 0 : 1);
