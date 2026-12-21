/*
 * TRAM QUAN TRAC NUOC
 * 4 cam bien: nhiet do (DS18B20), pH, khoang cach (HC-SR04), luu luong (YF-S401)
 * Man hinh LCD 2004 I2C, gui so do len website moi 5 giay.
 *
 * Thu vien (Arduino Library Manager): OneWire, DallasTemperature, LiquidCrystal I2C
 *
 * SO DO CHAN (ESP32-S3 DevKitC-1 v1.4, theo tai lieu du an)
 *
 *   pH, chan Po          GPIO 4
 *   DS18B20, DATA        GPIO 5
 *   Luu luong, day vang  GPIO 6
 *   LCD SDA              GPIO 8
 *   LCD SCL              GPIO 9
 *   HC-SR04 TRIG         GPIO 12
 *   HC-SR04 ECHO         GPIO 13
 *
 * HC-SR04 chua co trong tai lieu nen dung 12 va 13 (10 va 11 da danh cho relay).
 *
 * DIEN AP: chan ESP32 chi chiu 3.3V. Day ECHO va day vang cam bien luu luong co the ra 5V,
 * phai qua cau phan ap 10k (noi tiep) + 20k (xuong GND).
 * DS18B20 can dien tro 4.7k noi giua DATA va 3V3.
 */

#include <DallasTemperature.h>
#include <HTTPClient.h>
#include <LiquidCrystal_I2C.h>
#include <NetworkClientSecure.h>
#include <OneWire.h>
#include <WiFi.h>
#include <Wire.h>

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
constexpr uint8_t PIN_PH = 4;
constexpr uint8_t PIN_DS18B20 = 5;
constexpr uint8_t PIN_FLOW = 6;
constexpr uint8_t PIN_SDA = 8;
constexpr uint8_t PIN_SCL = 9;
constexpr uint8_t PIN_TRIG = 12;
constexpr uint8_t PIN_ECHO = 13;

// ===================== HIEU CHUAN =====================
// Noi thang Po vao ESP32: 1.0. Qua cau phan ap 10k + 20k: 1.5
constexpr float PH_DIVIDER = 1.0f;
// Dien ap doc duoc khi nhung vao tung goi chuan. Xem cot mV tren Serial Monitor roi sua lai.
constexpr float PH_NEUTRAL_VALUE = 6.86f;
constexpr float PH_NEUTRAL_MV = 2500.0f;
constexpr float PH_ACID_VALUE = 4.01f;
constexpr float PH_ACID_MV = 3015.0f;

// YF-S401: tan so (Hz) = 98 x luu luong (L/phut), tuc 5880 xung moi lit
constexpr float FLOW_HZ_PER_LPM = 98.0f;

// Nguong chi dung cho dong trang thai tren LCD. Website tu dung nguong cua no.
constexpr float PH_MIN = 6.5f;
constexpr float PH_MAX = 8.5f;

constexpr uint32_t MEASURE_MS = 1000;
constexpr uint32_t SEND_MS = 5000;

// ===================== SO DO =====================
// NAN nghia la cam bien khong doc duoc
struct Reading {
  float tempC = NAN;
  float ph = NAN;
  float distanceCm = NAN;
  float flowLpm = 0;
  float totalL = 0;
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

// Lay 21 mau, bo cac mau lech, trung binh 9 mau o giua. Mat khoang 0,2 giay.
float readPhMilliVolts() {
  uint32_t samples[21];
  for (uint32_t& s : samples) {
    s = analogReadMilliVolts(PIN_PH);
    delay(10);
  }
  sortArray(samples);
  uint32_t sum = 0;
  for (int i = 6; i < 15; i++) sum += samples[i];
  return sum / 9.0f * PH_DIVIDER;
}

float phFromMilliVolts(float mv) {
  if (mv < 100) return NAN;  // gan 0V: dut day hoac module mat nguon
  const float slope = (PH_ACID_VALUE - PH_NEUTRAL_VALUE) / (PH_ACID_MV - PH_NEUTRAL_MV);
  const float ph = PH_NEUTRAL_VALUE + slope * (mv - PH_NEUTRAL_MV);
  return ph >= 0 && ph <= 14 ? ph : NAN;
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
  if (isnan(r.tempC) || isnan(r.ph) || isnan(r.distanceCm)) return "LOI CAM BIEN";
  if (r.ph < PH_MIN) return "HOI AXIT";
  if (r.ph > PH_MAX) return "HOI KIEM";
  return "pH TOT";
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
  snprintf(line, sizeof(line), "Flow: %.2f L/min", r.flowLpm);
  printLine(1, line);
  snprintf(line, sizeof(line), "K.cach: %s cm", valueText(a, r.distanceCm, 1));
  printLine(2, line);
  snprintf(line, sizeof(line), "%-13s%7s", statusText(r), linkText());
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
  addNumber(json, "distance_cm", r.distanceCm, 1);
  addNumber(json, "flow_lpm", r.flowLpm, 2);
  addNumber(json, "total_l", r.totalL, 2);
  // Chua noi relay: co nuoc chay thi coi nhu bom dang chay.
  json += "\"pump_state\":";
  json += r.flowLpm > 0 ? "true" : "false";
  json += ",\"relay2_state\":false}";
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

  analogReadResolution(12);
  analogSetPinAttenuation(PIN_PH, ADC_11db);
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
  const float phMv = readPhMilliVolts();
  r.ph = phFromMilliVolts(phMv);

  xSemaphoreTake(latestMutex, portMAX_DELAY);
  latest = r;
  xSemaphoreGive(latestMutex);

  // Chi bat dau gui khi da co lan do dau tien
  if (!senderStarted && strlen(WIFI_SSID) > 0) {
    senderStarted = true;
    xTaskCreatePinnedToCore(sendTask, "send", 12288, nullptr, 1, nullptr, 0);
  }

  showOnLcd(r);
  Serial.printf("T:%.1f C | pH:%.2f (%.0f mV) | Cach:%.1f cm | Xung:%lu | Flow:%.2f L/min | Tong:%.2f L | %s\n",
                r.tempC, r.ph, phMv, r.distanceCm, (unsigned long)pulses, r.flowLpm, r.totalL, linkText());
}
