/*
 * Smart Water Station - Test tung cam bien (theo ghi chu chan cua Minh)
 * Board: ESP32S3 Dev Module (core esp32 3.3.x), USB CDC On Boot: Enabled
 * Thu vien (Library Manager): LiquidCrystal I2C (Frank de Brabander), OneWire, DallasTemperature.
 * ADS1115 doc thang qua Wire.
 *
 * Gui len web: dien Wi-Fi (2.4 GHz) va DEVICE_TOKEN trong file secrets.h (cung thu muc).
 * De trong WIFI_SSID thi chi in Serial va LCD. Moi 5 giay gui so do moi nhat len
 * https://smlabwatermonitoringsystem.vercel.app (gui tren nhan 0, khong lam cham viec do).
 * Che do chi 1 cam bien: cac cam bien khac gui len la null, web hien dau "-".
 *
 * So do noi day:
 *   ADS1115       VDD 3V3 | GND | SDA GPIO 8 | SCL GPIO 9 | ADDR -> GND (0x48) | ALRT de trong
 *     A0  <- TDS "A"          (TDS cap 3V3)
 *     A1  <- Do duc "A"       (do duc cap 3V3 khi noi thang; cap 5V thi BAT BUOC cau phan ap 10k + 20k)
 *     A2  <- pH "A"/Po        (pH cap 5V; nuoc pH > 9 co the vuot 3,3V)
 *   HC-SR04       VCC 5V | GND | TRIG GPIO 14 | ECHO GPIO 5 qua cau phan ap 10k + 20k (ECHO ra 5V)
 *   DS18B20       VCC 3V3 | GND | DATA GPIO 16, dien tro 4,7k giua DATA va 3V3
 *   Luu luong YF-S401  do 5V | den GND | vang GPIO 17 qua cau phan ap 10k + 20k (tin hieu ra 5V)
 *   LCD 2004 I2C  (khong bat buoc) chung SDA 8 / SCL 9, cap 5V
 *   Tat ca GND noi chung.
 *
 * Lenh Serial Monitor (115200, chon "Newline"):
 *   0  test tat ca         1  do I2C (tim ADS1115, LCD)
 *   2  chi do duc (A1)     3  chi TDS (A0)        4  chi pH (A2)
 *   5  chi sieu am         6  dien ap tho 4 kenh ADS (tim day cam nham kenh)
 *   7  chi nhiet do        8  chi luu luong (thoi vao ong hoac cho nuoc chay qua)
 *   duc0   lay muc nuoc trong cho do duc (ngam nuoc loc truoc khi go)
 *   ph686  / ph401   hieu chuan pH bang dung dich chuan 6.86 / 4.01
 */
#include <DallasTemperature.h>
#include <HTTPClient.h>
#include <OneWire.h>
#include <LiquidCrystal_I2C.h>
#include <NetworkClientSecure.h>
#include <WiFi.h>
#include <Wire.h>

#include "secrets.h"

#define INGEST_URL "https://smlabwatermonitoringsystem.vercel.app/api/ingest"
constexpr uint32_t SEND_MS = 5000;

constexpr uint8_t PIN_SDA = 8;
constexpr uint8_t PIN_SCL = 9;
constexpr uint8_t PIN_TRIG = 14;
constexpr uint8_t PIN_ECHO = 5;
constexpr uint8_t PIN_DS18B20 = 16;
constexpr uint8_t PIN_FLOW = 17;
// YF-S401: tan so (Hz) = 98 x luu luong (L/phut), tuc 5880 xung moi lit
constexpr float FLOW_HZ_PER_LPM = 98.0f;

constexpr uint8_t ADS_ADDR = 0x48;
constexpr uint8_t CH_TDS = 0;
constexpr uint8_t CH_TURB = 1;
constexpr uint8_t CH_PH = 2;
// ADS1115 cap 3V3: tren ~3200 mV la sap qua ap
constexpr float ADS_SAFE_MV = 3200.0f;

// Gia tri mac dinh, sua bang lenh hieu chuan
float phNeutralMv = 1960;  // mV tai pH 6.86 (SEN0161: pH = 3.5 x V)
float phAcidMv = 1146;     // mV tai pH 4.01
float turbClearMv = 2500;  // mV khi nuoc trong (cap 3V3)
constexpr float TURB_NTU_PER_V = 1765.0f;  // uoc luong, chi de so sanh cac mau

// So do moi nhat de gui len web. loop() ghi, sendTask() doc.
struct Latest {
  float tdsPpm = NAN, turbNtu = NAN, ph = NAN, distanceCm = NAN, tempC = NAN, flowLpm = NAN;
};

enum Mode : uint8_t { ALL = 0, TURB = 2, TDS = 3, PH = 4, SONAR = 5, RAW = 6, TEMP = 7, FLOW = 8 };

OneWire oneWire(PIN_DS18B20);
DallasTemperature ds18b20(&oneWire);
portMUX_TYPE flowMux = portMUX_INITIALIZER_UNLOCKED;
volatile uint32_t flowPulses = 0;
uint32_t flowTotalPulses = 0;
uint32_t flowLastMs = 0;

void IRAM_ATTR onFlowPulse() {
  portENTER_CRITICAL_ISR(&flowMux);
  flowPulses = flowPulses + 1;
  portEXIT_CRITICAL_ISR(&flowMux);
}

// Lay so xung tu lan goi truoc, doi ra L/phut
float readFlowLpm(uint32_t* pulsesOut) {
  portENTER_CRITICAL(&flowMux);
  const uint32_t n = flowPulses;
  flowPulses = 0;
  portEXIT_CRITICAL(&flowMux);
  const uint32_t now = millis();
  const float sec = (now - flowLastMs) / 1000.0f;
  flowLastMs = now;
  flowTotalPulses += n;
  if (pulsesOut) *pulsesOut = n;
  return sec > 0 ? n / sec / FLOW_HZ_PER_LPM : 0;
}

// Doc nhiet do, NAN khi khong co cam bien hoac loi (-127 / 85 luc moi cap dien)
float readTempC() {
  ds18b20.requestTemperatures();
  const float t = ds18b20.getTempCByIndex(0);
  return (t == DEVICE_DISCONNECTED_C || t < -55 || t > 125) ? NAN : t;
}
Mode mode = ALL;
bool adsOk = false;
bool lcdOk = false;
uint8_t lcdAddr = 0x27;
LiquidCrystal_I2C* lcd = nullptr;
uint32_t lastPrint = 0;

Latest latest;
SemaphoreHandle_t latestMutex;
volatile int lastHttpCode = 0;  // 0: chua gui, 200: OK, <0: loi mang

void saveLatest(float tds, float ntu, float ph, float cm, float t, float flow) {
  xSemaphoreTake(latestMutex, portMAX_DELAY);
  latest = {tds, ntu, ph, cm, t, flow};
  xSemaphoreGive(latestMutex);
}

// ===================== GUI LEN WEB =====================
extern const uint8_t caBundleStart[] asm("_binary_x509_crt_bundle_start");
extern const uint8_t caBundleEnd[] asm("_binary_x509_crt_bundle_end");

void addNumber(String& json, const char* key, float v, int digits) {
  json += '"';
  json += key;
  json += "\":";
  json += isnan(v) ? String("null") : String(v, digits);
  json += ',';
}

String toJson(const Latest& r) {
  String json = "{";
  addNumber(json, "temp_c", r.tempC, 1);
  addNumber(json, "ph", r.ph, 2);
  addNumber(json, "tds_ppm", r.tdsPpm, 0);
  addNumber(json, "turbidity_ntu", r.turbNtu, 1);
  addNumber(json, "distance_cm", r.distanceCm, 1);
  addNumber(json, "flow_lpm", r.flowLpm, 2);
  json += "\"total_l\":";
  json += String(flowTotalPulses / (FLOW_HZ_PER_LPM * 60.0f), 2);
  json += ",\"pump_state\":false,\"relay2_state\":false}";
  return json;
}

void sendTask(void*) {
  NetworkClientSecure client;
  client.setCACertBundle(caBundleStart, caBundleEnd - caBundleStart);
  HTTPClient http;
  http.setReuse(true);
  http.setConnectTimeout(8000);
  http.setTimeout(8000);
  bool wasConnected = false;
  for (;;) {
    const uint32_t started = millis();
    if (WiFi.status() != WL_CONNECTED) {
      if (wasConnected) Serial.println("[WiFi] Mat ket noi, dang thu lai...");
      wasConnected = false;
      lastHttpCode = 0;
    } else {
      if (!wasConnected) Serial.printf("[WiFi] Da ket noi, IP %s\n", WiFi.localIP().toString().c_str());
      wasConnected = true;
      if (strlen(DEVICE_TOKEN) == 0) {
        vTaskDelay(pdMS_TO_TICKS(SEND_MS));
        continue;
      }
      xSemaphoreTake(latestMutex, portMAX_DELAY);
      const Latest r = latest;
      xSemaphoreGive(latestMutex);
      http.begin(client, INGEST_URL);
      http.addHeader("Content-Type", "application/json");
      http.addHeader("Authorization", "Bearer " DEVICE_TOKEN);
      const int code = http.POST(toJson(r));
      if (code == 200) {
        http.getString();
        if (lastHttpCode != 200) Serial.println("[Web] Gui OK, mo web de xem so do");
      } else if (code > 0) {
        Serial.printf("[Web] Loi %d: %s\n", code, http.getString().c_str());
      } else {
        Serial.printf("[Web] Khong gui duoc: %s\n", HTTPClient::errorToString(code).c_str());
      }
      lastHttpCode = code;
      http.end();
    }
    const uint32_t used = millis() - started;
    vTaskDelay(pdMS_TO_TICKS(used < SEND_MS ? SEND_MS - used : 100));
  }
}

const char* webText() {
  if (strlen(WIFI_SSID) == 0) return "WEB:TAT";
  if (strlen(DEVICE_TOKEN) == 0) return WiFi.status() == WL_CONNECTED ? "WIFI:OK" : "WIFI:--";
  if (WiFi.status() != WL_CONNECTED) return "WIFI:--";
  return lastHttpCode == 200 ? "WEB:OK" : lastHttpCode == 0 ? "WEB:.." : "WEB:LOI";
}

// ===================== I2C =====================
bool i2cPresent(uint8_t addr) {
  Wire.beginTransmission(addr);
  return Wire.endTransmission() == 0;
}

void scanI2C() {
  Serial.println("[I2C] Dang do (SDA 8, SCL 9)...");
  int n = 0;
  for (uint8_t a = 1; a < 127; a++) {
    if (!i2cPresent(a)) continue;
    n++;
    const char* name = a == ADS_ADDR ? "ADS1115" : (a == 0x27 || a == 0x3F) ? "LCD (PCF8574)" : "?";
    Serial.printf("[I2C]   0x%02X  %s\n", a, name);
  }
  if (n == 0) Serial.println("[I2C]   Khong thay thiet bi nao: kiem tra SDA/SCL, nguon 3V3/5V va GND chung");
  adsOk = i2cPresent(ADS_ADDR);
  Serial.println(adsOk ? "[ADS] OK tai 0x48" : "[ADS] KHONG thay: VDD 3V3, ADDR -> GND, SDA 8, SCL 9");
}

// ===================== ADS1115 =====================
// Single-shot, PGA +-4.096 V (0.125 mV/bit), 128 SPS
float adsReadOnce(uint8_t ch) {
  const uint16_t cfg = 0x8000 | ((0x4 + ch) << 12) | 0x0200 | 0x0100 | 0x0080 | 0x0003;
  Wire.beginTransmission(ADS_ADDR);
  Wire.write(0x01);
  Wire.write(cfg >> 8);
  Wire.write(cfg & 0xFF);
  if (Wire.endTransmission() != 0) return NAN;
  delay(9);
  Wire.beginTransmission(ADS_ADDR);
  Wire.write(0x00);
  if (Wire.endTransmission() != 0) return NAN;
  if (Wire.requestFrom(ADS_ADDR, (uint8_t)2) != 2) return NAN;
  const int16_t raw = (int16_t)((Wire.read() << 8) | Wire.read());
  return raw * 0.125f;
}

// 9 lan do, bo phan lon nhat va nho nhat, trung binh phan giua
float adsReadMv(uint8_t ch) {
  if (!adsOk) return NAN;
  float s[9];
  int n = 0;
  for (int i = 0; i < 9; i++) {
    const float v = adsReadOnce(ch);
    if (!isnan(v)) s[n++] = v;
  }
  if (n < 5) return NAN;
  for (int i = 1; i < n; i++) {
    const float k = s[i];
    int j = i;
    for (; j > 0 && s[j - 1] > k; j--) s[j] = s[j - 1];
    s[j] = k;
  }
  const int cut = n / 4;
  float sum = 0;
  for (int i = cut; i < n - cut; i++) sum += s[i];
  return sum / (n - 2 * cut);
}

// ===================== DOI DON VI =====================
float phFromMv(float mv) {
  if (isnan(mv) || mv < 100) return NAN;
  const float ph = 6.86f + (6.86f - 4.01f) / (phNeutralMv - phAcidMv) * (mv - phNeutralMv);
  return ph >= 0 && ph <= 14 ? ph : NAN;
}

// Cong thuc DFRobot, chua co nhiet do nen lay 25 do C
float tdsFromMv(float mv) {
  if (isnan(mv)) return NAN;
  const float v = mv / 1000.0f;
  const float tds = (133.42f * v * v * v - 255.86f * v * v + 857.39f * v) * 0.5f;
  return tds > 0 ? tds : 0;
}

float turbFromMv(float mv) {
  if (isnan(mv) || mv < 50) return NAN;
  return constrain((turbClearMv - mv) / 1000.0f * TURB_NTU_PER_V, 0.0f, 3000.0f);
}

// ===================== HC-SR04 =====================
// Tra ve cm, NAN neu khong co tieng vong (qua xa, day sai, chua cap 5V)
float readDistanceCm() {
  digitalWrite(PIN_TRIG, LOW);
  delayMicroseconds(3);
  digitalWrite(PIN_TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(PIN_TRIG, LOW);
  const unsigned long us = pulseIn(PIN_ECHO, HIGH, 30000);  // toi da ~5 m
  if (us == 0) return NAN;
  return us * 0.0343f / 2.0f;
}

// ===================== HIEN THI =====================
const char* warn(float mv) { return !isnan(mv) && mv > ADS_SAFE_MV ? "  !! >3.2V sap qua ap ADS" : ""; }

String fmt(float v, int digits) { return isnan(v) ? String("LOI") : String(v, digits); }

void lcdShow(const String& l0, const String& l1, const String& l2, const String& l3) {
  if (!lcdOk) return;
  const String lines[4] = {l0, l1, l2, l3};
  for (uint8_t i = 0; i < 4; i++) {
    char buf[21];
    snprintf(buf, sizeof(buf), "%-20s", lines[i].c_str());
    lcd->setCursor(0, i);
    lcd->print(buf);
  }
}

void printHelp() {
  Serial.println("Lenh: 0 tat ca | 1 I2C | 2 do duc | 3 TDS | 4 pH | 5 sieu am | 6 tho 4 kenh | 7 nhiet | 8 luu luong");
  Serial.println("      duc0 | ph686 | ph401");
}

void testOnce() {
  const float tdsMv = (mode == ALL || mode == TDS) ? adsReadMv(CH_TDS) : NAN;
  const float turbMv = (mode == ALL || mode == TURB) ? adsReadMv(CH_TURB) : NAN;
  const float phMv = (mode == ALL || mode == PH) ? adsReadMv(CH_PH) : NAN;
  const float cm = (mode == ALL || mode == SONAR) ? readDistanceCm() : NAN;
  const float tempC = (mode == ALL || mode == TEMP) ? readTempC() : NAN;
  uint32_t pulses = 0;
  const float flow = readFlowLpm(&pulses);  // luon dem xung, chi hien khi can
  const float flowShown = (mode == ALL || mode == FLOW) ? flow : NAN;

  saveLatest(tdsFromMv(tdsMv), turbFromMv(turbMv), phFromMv(phMv), cm, tempC, flowShown);

  switch (mode) {
    case TURB:
      Serial.printf("[DO DUC A1] %4.0f mV | %5.1f%% so voi nuoc trong (%.0f mV) | ~%6.1f NTU%s\n", turbMv,
                    turbMv / turbClearMv * 100, turbClearMv, turbFromMv(turbMv), warn(turbMv));
      lcdShow("TEST DO DUC (A1)", "Dien ap: " + fmt(turbMv, 0) + "mV", "Do duc: " + fmt(turbFromMv(turbMv), 1) + "NTU", webText());
      break;
    case TDS:
      Serial.printf("[TDS A0] %4.0f mV | %5.0f ppm%s\n", tdsMv, tdsFromMv(tdsMv), warn(tdsMv));
      lcdShow("TEST TDS (A0)", "Dien ap: " + fmt(tdsMv, 0) + "mV", "TDS: " + fmt(tdsFromMv(tdsMv), 0) + "ppm", webText());
      break;
    case PH:
      Serial.printf("[pH A2] %4.0f mV | pH %5.2f%s\n", phMv, phFromMv(phMv), warn(phMv));
      lcdShow("TEST pH (A2)", "Dien ap: " + fmt(phMv, 0) + "mV", "pH: " + fmt(phFromMv(phMv), 2), webText());
      break;
    case SONAR:
      Serial.printf("[SIEU AM] %s cm%s\n", fmt(cm, 1).c_str(),
                    isnan(cm) ? "  <- khong co tieng vong: kiem tra 5V, TRIG 14, ECHO 5" : "");
      lcdShow("TEST SIEU AM", "Khoang cach:", fmt(cm, 1) + " cm", webText());
      break;
    case TEMP:
      Serial.printf("[NHIET DO GPIO16] %s C%s\n", fmt(tempC, 2).c_str(),
                    isnan(tempC) ? "  <- khong doc duoc: kiem tra tro 4,7k, DATA 16, 3V3, GND" : "");
      lcdShow("TEST NHIET DO", "DS18B20 GPIO 16", fmt(tempC, 2) + " C", webText());
      break;
    case FLOW:
      Serial.printf("[LUU LUONG GPIO17] %2lu xung/giay | %5.2f L/phut | tong %.3f L\n", (unsigned long)pulses, flow,
                    flowTotalPulses / (FLOW_HZ_PER_LPM * 60.0f));
      lcdShow("TEST LUU LUONG", String(pulses) + " xung/giay", String(flow, 2) + " L/phut", webText());
      break;
    case RAW: {
      const float a[4] = {adsReadMv(0), adsReadMv(1), adsReadMv(2), adsReadMv(3)};
      Serial.printf("[ADS THO] A0 %4.0f | A1 %4.0f | A2 %4.0f | A3 %4.0f mV\n", a[0], a[1], a[2], a[3]);
      lcdShow("ADS 4 KENH (mV)", "A0 " + fmt(a[0], 0) + " A1 " + fmt(a[1], 0), "A2 " + fmt(a[2], 0) + " A3 " + fmt(a[3], 0), webText());
      break;
    }
    default:
      Serial.printf("Nhiet %s C | TDS %5.0f ppm (%4.0f mV) | Duc %6.1f NTU (%4.0f mV) | pH %5.2f (%4.0f mV) | Cach %s cm | Luu luong %.2f L/ph\n",
                    fmt(tempC, 1).c_str(), tdsFromMv(tdsMv), tdsMv, turbFromMv(turbMv), turbMv, phFromMv(phMv), phMv,
                    fmt(cm, 1).c_str(), flow);
      for (float mv : {tdsMv, turbMv, phMv})
        if (!isnan(mv) && mv > ADS_SAFE_MV) Serial.println("  !! Co kenh >3.2V: sap qua ap ADS, rut day kenh do ra");
      lcdShow("TDS: " + fmt(tdsFromMv(tdsMv), 0) + "ppm", "Duc: " + fmt(turbFromMv(turbMv), 1) + "NTU",
              "pH:" + fmt(phFromMv(phMv), 2) + " " + webText(), "Cach: " + fmt(cm, 1) + "cm");
  }
  if (!adsOk && mode != SONAR) Serial.println("  (ADS1115 chua thay, go 1 de do lai I2C)");
}

void handleCommand(String cmd) {
  cmd.trim();
  cmd.toLowerCase();
  if (cmd == "1") {
    scanI2C();
  } else if (cmd == "0" || cmd == "2" || cmd == "3" || cmd == "4" || cmd == "5" || cmd == "6" || cmd == "7" ||
             cmd == "8") {
    mode = (Mode)cmd.toInt();
    Serial.printf("[MODE] Chuyen sang che do %d\n", mode);
  } else if (cmd == "duc0") {
    turbClearMv = adsReadMv(CH_TURB);
    Serial.printf("[CAL] Nuoc trong = %.0f mV\n", turbClearMv);
  } else if (cmd == "ph686") {
    phNeutralMv = adsReadMv(CH_PH);
    Serial.printf("[CAL] pH 6.86 = %.0f mV\n", phNeutralMv);
  } else if (cmd == "ph401") {
    phAcidMv = adsReadMv(CH_PH);
    Serial.printf("[CAL] pH 4.01 = %.0f mV\n", phAcidMv);
  } else if (cmd.length()) {
    Serial.printf("[?] Khong hieu lenh '%s'\n", cmd.c_str());
    printHelp();
  }
}

void setup() {
  Serial.begin(115200);
  const uint32_t start = millis();
  while (!Serial && millis() - start < 3000) delay(10);

  pinMode(PIN_TRIG, OUTPUT);
  digitalWrite(PIN_TRIG, LOW);
  pinMode(PIN_ECHO, INPUT);
  pinMode(PIN_FLOW, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(PIN_FLOW), onFlowPulse, FALLING);
  flowLastMs = millis();
  ds18b20.begin();
  ds18b20.setResolution(10);
  Serial.printf("[DS18B20] Tim thay %d cam bien tren GPIO 16\n", ds18b20.getDeviceCount());

  Wire.begin(PIN_SDA, PIN_SCL);
  Wire.setClock(100000);

  Serial.println();
  Serial.println("=== TEST TUNG CAM BIEN ===");
  scanI2C();
  if (i2cPresent(0x27) || i2cPresent(0x3F)) {
    lcdAddr = i2cPresent(0x27) ? 0x27 : 0x3F;
    lcd = new LiquidCrystal_I2C(lcdAddr, 20, 4);
    lcd->init();
    lcd->backlight();
    lcdOk = true;
    Serial.printf("[LCD] OK tai 0x%02X\n", lcdAddr);
  } else {
    Serial.println("[LCD] Khong co LCD, chi in ra Serial");
  }
  latestMutex = xSemaphoreCreateMutex();
  if (strlen(WIFI_SSID) == 0) {
    Serial.println("[WiFi] Chua dien WIFI_SSID trong secrets.h, chi in Serial va LCD");
  } else {
    if (strlen(DEVICE_TOKEN) == 0) Serial.println("[WiFi] Chua co DEVICE_TOKEN: chi thu ket noi Wi-Fi, chua gui len web");
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);  // tu ket noi lai khi mat song
    Serial.printf("[WiFi] Dang ket noi '%s'...\n", WIFI_SSID);
    xTaskCreatePinnedToCore(sendTask, "send", 12288, nullptr, 1, nullptr, 0);
  }
  printHelp();
}

void loop() {
  if (Serial.available()) handleCommand(Serial.readStringUntil('\n'));
  if (millis() - lastPrint >= 1000) {
    lastPrint = millis();
    testOnce();
  }
}
