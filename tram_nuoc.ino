/*
 * TRAM QUAN TRAC NUOC
 * 6 cam bien: nhiet do (DS18B20), pH, TDS, do duc, khoang cach (HC-SR04), luu luong (YF-S401)
 * Man hinh LCD 2004 I2C, gui so do len website moi 5 giay.
 *
 * Thu vien (Arduino Library Manager): OneWire, DallasTemperature, LiquidCrystal I2C
 *
 * SO DO CHAN (ESP32-S3 DevKitC-1 v1.4, theo tai lieu du an)
 *
 *   DS18B20, DATA        GPIO 5
 *   Luu luong, day vang  GPIO 6
 *   SDA (LCD + ADS1115)  GPIO 8
 *   SCL (LCD + ADS1115)  GPIO 9
 *   HC-SR04 TRIG         GPIO 12
 *   HC-SR04 ECHO         GPIO 13
 *
 * Mach GY-ADS1115 / ADS1015: VDD noi 3V3, ADDR noi GND (dia chi 0x48), ALRT de trong
 *   A0  pH, chan Po (PH-4502C) hoac chan A (DFRobot SEN0161, xem PH_SENSOR_SEN0161)
 *   A1  TDS, chan A
 *   A2  Do duc, chan OUT
 *
 * HC-SR04 chua co trong tai lieu nen dung 12 va 13 (10 va 11 da danh cho relay).
 *
 * DIEN AP: chan ESP32 va chan A0-A3 cua ADS chi chiu 3.3V. ECHO, day vang cam bien luu luong,
 * chan Po cua pH va chan OUT cua cam bien do duc co the ra toi 5V, phai qua cau phan ap
 * 10k (noi tiep) + 20k (xuong GND). TDS cap nguon 3V3, noi thang tin hieu.
 * DS18B20 can dien tro 4.7k noi giua DATA va 3V3.
 *
 * AI: water_model.h (cay quyet dinh, sinh tu software/ai/train_model.py) phan loai nuoc thanh
 * UONG DUOC / SINH HOAT / TUOI TIEU / O NHIEM tu pH, TDS, do duc. Ket qua hien o dong 4 LCD.
 */

#include <DallasTemperature.h>
#include <HTTPClient.h>
#include <LiquidCrystal_I2C.h>
#include <NetworkClientSecure.h>
#include <OneWire.h>
#include <WiFi.h>
#include <Wire.h>

#include "water_model.h"

// ===================== DIEN THONG TIN O DAY =====================
// ESP32 chi dung duoc Wi-Fi 2.4 GHz. De trong ten Wi-Fi thi tram chi do va hien LCD.
#define WIFI_SSID ""
#define WIFI_PASSWORD ""
// Ma bi mat, giong het DEVICE_TOKEN tren Vercel. Khong gui file co ma nay cho nguoi khac.
#define DEVICE_TOKEN ""
#define INGEST_URL "https://smlabwatermonitoringsystem.vercel.app/api/ingest"

// ===================== CHAN =====================
#if !CONFIG_IDF_TARGET_ESP32S3
#error "Vao Tools > Board, chon ESP32S3 Dev Module"
#endif
constexpr uint8_t PIN_DS18B20 = 5;
constexpr uint8_t PIN_FLOW = 6;
constexpr uint8_t PIN_SDA = 8;
constexpr uint8_t PIN_SCL = 9;
constexpr uint8_t PIN_TRIG = 12;
constexpr uint8_t PIN_ECHO = 13;

constexpr uint8_t ADS_ADDRESS = 0x48;
constexpr uint8_t ADS_PH = 0;
constexpr uint8_t ADS_TDS = 1;
constexpr uint8_t ADS_TURBIDITY = 2;

// ===================== HIEU CHUAN =====================
// Po qua cau phan ap 10k + 20k: 1.5. Noi thang: 1.0 (chi khi chac chan Po khong qua 3.3V)
constexpr float PH_DIVIDER = 1.5f;
// Loai cam bien pH. Mac dinh PH-4502C (axit thi dien ap CAO hon).
// Dung DFRobot SEN0161 thi bo dau // o dong duoi: SEN0161 nguoc chieu (axit thi dien ap THAP hon,
// pH = 3.5 x V). De sai loai thi pH se ra gan 14 hoac gan 0.
// #define PH_SENSOR_SEN0161

// Dien ap doc duoc khi nhung vao tung goi chuan. Xem cot mV tren Serial Monitor roi sua lai.
constexpr float PH_NEUTRAL_VALUE = 6.86f;
constexpr float PH_ACID_VALUE = 4.01f;
#ifdef PH_SENSOR_SEN0161
constexpr float PH_NEUTRAL_MV = 1960.0f;  // 6.86 / 3.5 V
constexpr float PH_ACID_MV = 1146.0f;     // 4.01 / 3.5 V
#else
constexpr float PH_NEUTRAL_MV = 2500.0f;
constexpr float PH_ACID_MV = 3015.0f;
#endif

// Cam bien do duc (kieu SEN0189) luon noi qua cau phan ap 10k + 20k
constexpr float TURBIDITY_DIVIDER = 1.5f;
// So mV khi nhung vao nuoc trong. Xem cot "Duc" tren Serial Monitor roi sua lai.
constexpr float TURBIDITY_CLEAR_MV = 4200.0f;

// Chinh de TDS khop voi but do hoac dung dich chuan: so dung / so dang hien
constexpr float TDS_FACTOR = 1.0f;

// YF-S401: tan so (Hz) = 98 x luu luong (L/phut), tuc 5880 xung moi lit
constexpr float FLOW_HZ_PER_LPM = 98.0f;

// Nguong chi dung cho dong trang thai tren LCD. Website tu dung nguong cua no.
// ===================== AI =====================
// Nhan AI phai giong nhau AI_STABLE_COUNT lan do lien tiep moi doi, de LCD khong nhay nhan.
constexpr uint8_t AI_STABLE_COUNT = 3;
// Website hien chi nhan 7 nhan cu (safe, acid, ...). Gui 4 nhan moi khi website chua ho tro
// se bi tu choi TOAN BO so do. Chi doi thanh true sau khi da cap nhat dashboard va Supabase.
constexpr bool SEND_AI_LABEL = false;
// Ten nhan gui len web, theo thu tu WaterClass trong water_model.h
const char* const AI_LABEL_KEY[4] = {"drinkable", "domestic", "irrigation", "polluted"};

constexpr float PH_MIN = 6.5f;
constexpr float PH_MAX = 8.5f;
constexpr float TURBIDITY_MAX = 2.0f;
constexpr float TDS_MAX = 1000.0f;

constexpr uint32_t MEASURE_MS = 1000;
constexpr uint32_t SEND_MS = 5000;

// ===================== SO DO =====================
// NAN nghia la cam bien khong doc duoc
struct Reading {
  float tempC = NAN;
  float ph = NAN;
  float tdsPpm = NAN;
  float turbidityNtu = NAN;
  float distanceCm = NAN;
  float flowLpm = 0;
  float totalL = 0;
  int8_t aiClass = -1;  // -1: chua du so do de phan loai
  float aiConfidence = NAN;
};

// mV cua 3 cam bien analog, da tinh nguoc qua cau phan ap. NAN khi khong doc duoc ADS.
struct Analog {
  float phMv;
  float tdsMv;
  float turbidityMv;
};

enum class Link : uint8_t { NO_WIFI, WAITING, OK, FAILED };

OneWire oneWire(PIN_DS18B20);
DallasTemperature ds18b20(&oneWire);
LiquidCrystal_I2C* lcd = nullptr;

portMUX_TYPE flowMux = portMUX_INITIALIZER_UNLOCKED;
volatile uint32_t flowPulses = 0;

SemaphoreHandle_t latestMutex;
Reading latest;  // loop() ghi, sendTask() doc
volatile Link webLink = Link::NO_WIFI;

void IRAM_ATTR onFlowPulse() {
  portENTER_CRITICAL_ISR(&flowMux);
  flowPulses = flowPulses + 1;
  portEXIT_CRITICAL_ISR(&flowMux);
}

// ===================== DOC CAM BIEN =====================
template <typename T, size_t N>
void sortArray(T (&a)[N]) {
  for (size_t i = 1; i < N; i++) {
    T key = a[i];
    size_t j = i;
    for (; j > 0 && a[j - 1] > key; j--) a[j] = a[j - 1];
    a[j] = key;
  }
}

bool adsWrite(uint8_t reg, uint16_t value) {
  Wire.beginTransmission(ADS_ADDRESS);
  Wire.write(reg);
  Wire.write(value >> 8);
  Wire.write(value & 0xFF);
  return Wire.endTransmission() == 0;
}

bool adsRead(uint8_t reg, uint16_t& value) {
  Wire.beginTransmission(ADS_ADDRESS);
  Wire.write(reg);
  if (Wire.endTransmission() != 0 || Wire.requestFrom(ADS_ADDRESS, (uint8_t)2) != 2) return false;
  value = Wire.read() << 8;
  value |= Wire.read();
  return true;
}

// Do mot lan o thang +-4,096V. ADS1015 can ket qua ve ben trai nen dung chung cong thuc voi ADS1115.
float adsMilliVolts(uint8_t channel) {
  // Bat dau do | chan so voi GND | +-4,096V | do mot lan | toc do cao nhat | tat bo so sanh
  const uint16_t config = 0x8000 | (0x4 + channel) << 12 | 0x0200 | 0x0100 | 0x00E0 | 0x0003;
  if (!adsWrite(1, config)) return NAN;
  uint16_t value = 0;
  for (int tries = 0; tries < 10; tries++) {
    delay(1);
    if (!adsRead(1, value)) return NAN;
    if (value & 0x8000) return adsRead(0, value) ? (int16_t)value * 0.125f : NAN;
  }
  return NAN;
}

// Bo cac mau lech, trung binh 9 mau o giua
float middleAverage(float (&samples)[21]) {
  sortArray(samples);
  float sum = 0;
  for (int i = 6; i < 15; i++) sum += samples[i];
  return sum / 9;
}

// Lay 21 mau xen ke cho ca 3 cam bien analog. Mat khoang 0,2 giay.
Analog readAnalog() {
  float ph[21], tds[21], turbidity[21];
  for (int i = 0; i < 21; i++) {
    ph[i] = adsMilliVolts(ADS_PH);
    tds[i] = adsMilliVolts(ADS_TDS);
    turbidity[i] = adsMilliVolts(ADS_TURBIDITY);
    if (isnan(ph[i]) || isnan(tds[i]) || isnan(turbidity[i])) return {NAN, NAN, NAN};
  }
  return {middleAverage(ph) * PH_DIVIDER, middleAverage(tds), middleAverage(turbidity) * TURBIDITY_DIVIDER};
}

float phFromMilliVolts(float mv) {
  if (isnan(mv) || mv < 100) return NAN;  // gan 0V: dut day hoac module mat nguon
  const float slope = (PH_ACID_VALUE - PH_NEUTRAL_VALUE) / (PH_ACID_MV - PH_NEUTRAL_MV);
  const float ph = PH_NEUTRAL_VALUE + slope * (mv - PH_NEUTRAL_MV);
  return ph >= 0 && ph <= 14 ? ph : NAN;
}

// Cong thuc cua TDS Meter V1.0, bu nhiet do ve 25 do C
float tdsFromMilliVolts(float mv, float tempC) {
  const float t = isnan(tempC) ? 25.0f : tempC;
  const float v = mv / 1000 / (1 + 0.02f * (t - 25));
  return (133.42f * v * v * v - 255.86f * v * v + 857.39f * v) * 0.5f * TDS_FACTOR;
}

// Duong cong cua SEN0189: nuoc trong khoang 4,2V, cang duc dien ap cang thap.
// Do phan giai thap: lech 10 mV da la vai chuc NTU, chi nen xem la uoc luong.
float turbidityFromMilliVolts(float mv) {
  if (isnan(mv) || mv < 100) return NAN;  // gan 0V: dut day hoac mat nguon
  const float v = mv / TURBIDITY_CLEAR_MV * 4.2f;
  if (v >= 4.2f) return 0;
  if (v <= 2.5f) return 3000;
  return constrain(-1120.4f * v * v + 5742.3f * v - 4352.9f, 0.0f, 3000.0f);
}

// Doc ket qua da yeu cau o lan do truoc, roi yeu cau lan moi. DS18B20 can 0,75 giay de do.
float readTemperature() {
  const float t = ds18b20.getTempCByIndex(0);
  ds18b20.requestTemperatures();
  // -127 la mat ket noi, dung 85 la gia tri mac dinh khi cam bien vua co dien
  return t > -55 && t < 125 && t != 85.0f ? t : NAN;
}

// Trung vi cua 3 lan do, can it nhat 2 lan co tieng vong.
float readDistance() {
  float d[3];
  int valid = 0;
  for (int i = 0; i < 3; i++) {
    digitalWrite(PIN_TRIG, LOW);
    delayMicroseconds(3);
    digitalWrite(PIN_TRIG, HIGH);
    delayMicroseconds(10);
    digitalWrite(PIN_TRIG, LOW);
    const float cm = pulseIn(PIN_ECHO, HIGH, 25000) * 0.0343f / 2;
    d[i] = cm >= 2 && cm <= 400 ? cm : 1000;
    if (d[i] < 1000) valid++;
    delay(40);  // cho tieng vong cu tat han
  }
  sortArray(d);
  return valid >= 2 ? d[1] : NAN;
}

// ===================== LCD =====================
bool i2cPresent(uint8_t address) {
  Wire.beginTransmission(address);
  return Wire.endTransmission() == 0;
}

void setupLcd() {
  Wire.begin(PIN_SDA, PIN_SCL);
  uint8_t address = 0;
  // PCF8574 o 0x20-0x27, PCF8574A o 0x38-0x3F. Thu hai dia chi hay gap truoc.
  if (i2cPresent(0x27)) address = 0x27;
  else if (i2cPresent(0x3F)) address = 0x3F;
  for (uint8_t a = 0x20; !address && a <= 0x3F; a++) {
    if ((a <= 0x27 || a >= 0x38) && i2cPresent(a)) address = a;
  }
  if (!address) {
    Serial.println("[LCD] Khong tim thay man hinh, kiem tra day SDA, SCL, nguon");
    return;
  }
  Serial.printf("[LCD] Dia chi 0x%02X\n", address);
  lcd = new LiquidCrystal_I2C(address, 20, 4);
  lcd->init();
  lcd->backlight();
}

// Luon in du 20 ky tu de xoa chu cu ma khong nhap nhay
void printLine(uint8_t row, const char* text) {
  if (!lcd) return;
  char line[21];
  snprintf(line, sizeof(line), "%-20.20s", text);
  lcd->setCursor(0, row);
  lcd->print(line);
}

// "26.5", hoac "LOI" khi cam bien khong doc duoc
const char* valueText(char (&buf)[12], float v, int digits) {
  if (isnan(v)) strcpy(buf, "LOI");
  else snprintf(buf, sizeof(buf), "%.*f", digits, v);
  return buf;
}

const char* statusText(const Reading& r) {
  if (isnan(r.tempC) || isnan(r.ph) || isnan(r.tdsPpm) || isnan(r.turbidityNtu) || isnan(r.distanceCm)) {
    return "LOI CAM BIEN";
  }
  if (r.ph < PH_MIN) return "HOI AXIT";
  if (r.ph > PH_MAX) return "HOI KIEM";
  if (r.turbidityNtu > TURBIDITY_MAX) return "NUOC DUC";
  if (r.tdsPpm > TDS_MAX) return "TDS CAO";
  return "AN TOAN";
}

// Phan loai bang AI, chi doi nhan khi nhan moi on dinh AI_STABLE_COUNT lan lien tiep
void classifyWater(Reading& r) {
  static int8_t shown = -1, candidate = -1;
  static uint8_t streak = 0;
  static float shownConfidence = NAN;
  if (isnan(r.ph) || isnan(r.tdsPpm) || isnan(r.turbidityNtu)) {
    shown = candidate = -1;
    streak = 0;
    return;
  }
  float confidence = 0;
  const int8_t k = water_classify(r.ph, r.tdsPpm, r.turbidityNtu, r.tempC, &confidence);
  streak = (k == candidate) ? streak + 1 : 1;
  candidate = k;
  if (shown < 0 || (k != shown && streak >= AI_STABLE_COUNT)) {
    if (shown >= 0) Serial.printf("[AI] Doi nhan: %s -> %s\n", WATER_CLASS_NAME[shown], WATER_CLASS_NAME[k]);
    shown = k;
  }
  if (k == shown) shownConfidence = confidence;
  r.aiClass = shown;
  r.aiConfidence = shownConfidence;
}

const char* linkText() {
  switch (webLink) {
    case Link::OK: return "WEB:OK";
    case Link::FAILED: return "WEB:LOI";
    case Link::WAITING: return "WEB:...";
    default: return "WIFI:--";
  }
}

void showOnLcd(const Reading& r) {
  char line[32], a[12], b[12];
  snprintf(line, sizeof(line), "T:%sC pH:%s", valueText(a, r.tempC, 1), valueText(b, r.ph, 2));
  printLine(0, line);
  snprintf(line, sizeof(line), "TDS:%s Duc:%s", valueText(a, r.tdsPpm, 0), valueText(b, r.turbidityNtu, 0));
  printLine(1, line);
  snprintf(line, sizeof(line), "F:%.2f Cach:%scm", r.flowLpm, valueText(a, r.distanceCm, 1));
  printLine(2, line);
  // Dong 4: nhan AI khi du pH, TDS, do duc; neu khong thi bao trang thai cu (vd LOI CAM BIEN)
  snprintf(line, sizeof(line), "%-13s%7s", r.aiClass >= 0 ? WATER_CLASS_NAME[r.aiClass] : statusText(r), linkText());
  printLine(3, line);
}

// ===================== GUI LEN WEBSITE =====================
extern const uint8_t caBundleStart[] asm("_binary_x509_crt_bundle_start");
extern const uint8_t caBundleEnd[] asm("_binary_x509_crt_bundle_end");

void addNumber(String& json, const char* key, float v, int digits) {
  json += '"';
  json += key;
  json += "\":";
  json += isnan(v) ? String("null") : String(v, digits);
  json += ',';
}

String toJson(const Reading& r) {
  String json = "{";
  addNumber(json, "temp_c", r.tempC, 1);
  addNumber(json, "ph", r.ph, 2);
  addNumber(json, "tds_ppm", r.tdsPpm, 0);
  addNumber(json, "turbidity_ntu", r.turbidityNtu, 1);
  addNumber(json, "distance_cm", r.distanceCm, 1);
  addNumber(json, "flow_lpm", r.flowLpm, 2);
  addNumber(json, "total_l", r.totalL, 2);
  // Chua noi relay: co nuoc chay thi coi nhu bom dang chay.
  json += "\"pump_state\":";
  json += r.flowLpm > 0 ? "true" : "false";
  json += ",\"relay2_state\":false";
  if (SEND_AI_LABEL && r.aiClass >= 0) {
    json += ",\"ai_label\":\"";
    json += AI_LABEL_KEY[r.aiClass];
    json += "\",\"ai_confidence\":";
    json += String(r.aiConfidence, 1);
  }
  json += '}';
  return json;
}

// Chay rieng tren nhan 0 de mang cham khong lam dung viec do va LCD
void sendTask(void*) {
  NetworkClientSecure client;
  client.setCACertBundle(caBundleStart, caBundleEnd - caBundleStart);
  HTTPClient http;
  http.setReuse(true);
  http.setConnectTimeout(8000);
  http.setTimeout(8000);

  for (;;) {
    const uint32_t started = millis();
    if (WiFi.status() != WL_CONNECTED) {
      webLink = Link::NO_WIFI;
    } else {
      if (webLink == Link::NO_WIFI) {
        webLink = Link::WAITING;
        Serial.printf("[WiFi] Da ket noi, IP %s\n", WiFi.localIP().toString().c_str());
      }
      xSemaphoreTake(latestMutex, portMAX_DELAY);
      const Reading r = latest;
      xSemaphoreGive(latestMutex);

      http.begin(client, INGEST_URL);
      http.addHeader("Content-Type", "application/json");
      http.addHeader("Authorization", "Bearer " DEVICE_TOKEN);
      const int code = http.POST(toJson(r));
      webLink = code == 200 ? Link::OK : Link::FAILED;
      if (code == 200) http.getString();  // doc het de dung lai ket noi
      else if (code > 0) Serial.printf("[Web] Loi %d: %s\n", code, http.getString().c_str());
      else Serial.printf("[Web] Khong gui duoc: %s\n", HTTPClient::errorToString(code).c_str());
      http.end();
    }
    const uint32_t used = millis() - started;
    vTaskDelay(pdMS_TO_TICKS(used < SEND_MS ? SEND_MS - used : 100));
  }
}

// ===================== CHUONG TRINH CHINH =====================
void setup() {
  Serial.begin(115200);
  delay(500);
  Serial.println("\n=== TRAM QUAN TRAC NUOC ===");

  setupLcd();
  printLine(0, "TRAM QUAN TRAC NUOC");
  printLine(1, "Dang khoi dong...");

  Serial.println(i2cPresent(ADS_ADDRESS) ? "[ADS] Tim thay o dia chi 0x48"
                                         : "[ADS] Khong tim thay, kiem tra VDD, SDA, SCL va ADDR noi GND");
  pinMode(PIN_TRIG, OUTPUT);
  pinMode(PIN_ECHO, INPUT);
  pinMode(PIN_FLOW, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(PIN_FLOW), onFlowPulse, FALLING);

  ds18b20.begin();
  ds18b20.setWaitForConversion(false);
  Serial.printf("[DS18B20] Tim thay %d cam bien\n", ds18b20.getDeviceCount());
  ds18b20.requestTemperatures();
  delay(800);

  latestMutex = xSemaphoreCreateMutex();
  if (strlen(WIFI_SSID) > 0) {
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);  // tu ket noi lai khi mat song
  } else {
    Serial.println("[WiFi] Chua dien WIFI_SSID o dau file, chi do va hien LCD");
  }
}

void loop() {
  static uint32_t lastMs = millis();
  static double totalL = 0;
  static bool senderStarted = false;

  const uint32_t now = millis();
  if (now - lastMs < MEASURE_MS) {
    delay(5);
    return;
  }
  const float seconds = (now - lastMs) / 1000.0f;
  lastMs = now;

  portENTER_CRITICAL(&flowMux);
  const uint32_t pulses = flowPulses;
  flowPulses = 0;
  portEXIT_CRITICAL(&flowMux);

  Reading r;
  r.flowLpm = pulses / seconds / FLOW_HZ_PER_LPM;
  totalL += pulses / (FLOW_HZ_PER_LPM * 60.0);
  r.totalL = totalL;
  r.tempC = readTemperature();
  r.distanceCm = readDistance();
  const Analog mv = readAnalog();
  r.ph = phFromMilliVolts(mv.phMv);
  r.tdsPpm = tdsFromMilliVolts(mv.tdsMv, r.tempC);
  r.turbidityNtu = turbidityFromMilliVolts(mv.turbidityMv);
  classifyWater(r);

  xSemaphoreTake(latestMutex, portMAX_DELAY);
  latest = r;
  xSemaphoreGive(latestMutex);

  // Chi bat dau gui khi da co lan do dau tien
  if (!senderStarted && strlen(WIFI_SSID) > 0) {
    senderStarted = true;
    xTaskCreatePinnedToCore(sendTask, "send", 12288, nullptr, 1, nullptr, 0);
  }

  showOnLcd(r);
  Serial.printf("T:%.1f C | pH:%.2f (%.0f mV) | TDS:%.0f ppm (%.0f mV) | Duc:%.0f NTU (%.0f mV)", r.tempC, r.ph,
                mv.phMv, r.tdsPpm, mv.tdsMv, r.turbidityNtu, mv.turbidityMv);
  Serial.printf(" | Cach:%.1f cm | Xung:%lu | Flow:%.2f L/min | Tong:%.2f L | AI:%s | %s\n", r.distanceCm,
                (unsigned long)pulses, r.flowLpm, r.totalL, r.aiClass >= 0 ? WATER_CLASS_NAME[r.aiClass] : "--",
                linkText());
}
