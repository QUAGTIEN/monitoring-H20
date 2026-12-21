/*
 * TRAM QUAN TRAC NUOC
 * Cam bien: nhiet do (DS18B20), pH (DFRobot SEN0161 V1.1), TDS (TDS Meter V1.0), do duc,
 *           khoang cach (HC-SR04), luu luong (YF-S401)
 * pH, do duc va TDS doc qua ADS1115 16 bit, chung bus I2C voi LCD.
 * Man hinh LCD 2004 I2C, gui so do len website moi 5 giay.
 *
 * Board: ESP32S3 Dev Module (core esp32 3.x)
 * Thu vien (Arduino Library Manager): OneWire, DallasTemperature, LiquidCrystal I2C
 * ADS1115 doc thang qua Wire, khong can cai thu vien.
 *
 * SO DO NOI DAY (ESP32-S3 DevKitC-1)
 *
 *   LCD 2004      VCC 5V | GND | SDA GPIO 8 | SCL GPIO 9
 *   ADS1115       VDD 3V3 (KHONG cap 5V: tro keo I2C tren module se dua 5V vao ESP32)
 *                 GND | SDA GPIO 8 | SCL GPIO 9 | ADDR noi GND (dia chi 0x48)
 *   pH SEN0161    "+" 5V | "-" GND | "A" -> ADS1115 A0
 *   Do duc        VCC 5V | GND | OUT -> tro 10k -> ADS1115 A1, va A1 -> tro 20k -> GND
 *                 (cau phan ap: 4.5V cua cam bien con 3.0V)
 *   TDS V1.0      "+" GPIO 7 (ESP32 cap nguon, tat di khi do pH de khong nhieu nhau)
 *                 "-" GND | "A" -> ADS1115 A2
 *   DS18B20       VCC 3V3 | GND | DATA GPIO 5, tro 4.7k giua DATA va 3V3
 *   YF-S401       Do 5V | Den GND | Vang -> tro 10k -> GPIO 6, va GPIO 6 -> tro 20k -> GND
 *   HC-SR04       VCC 5V | GND | TRIG GPIO 12 | ECHO -> tro 10k -> GPIO 13, va GPIO 13 -> tro 20k -> GND
 *   GPIO 10, 11   de danh cho 2 relay (chua dung)
 *
 * ADS1115 cap 3.3V nen moi kenh chi do toi ~3.3V:
 *   pH: 3.3V tuong ung pH ~11.5, du cho nuoc may, mua, gieng, ao.
 *   TDS: toi da 2.3V. Do duc: da qua cau phan ap.
 *
 * HIEU CHUAN: go lenh trong Serial Monitor (115200, chon "Newline"), luu vao flash, mat dien khong mat.
 *   ph686      dau do pH dang ngam dung dich chuan 6.86 (cho so mV on dinh ~1 phut roi moi go)
 *   ph401      dau do pH dang ngam dung dich chuan 4.01
 *   duc0       cam bien do duc dang ngam nuoc trong (nuoc cat / nuoc tinh khiet)
 *   tds 707    dau TDS dang ngam dung dich chuan 707 ppm (thay so cho dung chai cua ban)
 *   show       xem thong so hieu chuan
 *   reset      ve mac dinh
 */

#include <DallasTemperature.h>
#include <HTTPClient.h>
#include <LiquidCrystal_I2C.h>
#include <NetworkClientSecure.h>
#include <OneWire.h>
#include <Preferences.h>
#include <WiFi.h>
#include <Wire.h>

// ===================== DIEN THONG TIN O DAY =====================
// ESP32 chi dung duoc Wi-Fi 2.4 GHz. De trong ten Wi-Fi thi tram chi do va hien LCD.
#define WIFI_SSID ""
#define WIFI_PASSWORD ""
// Ma bi mat, giong het DEVICE_TOKEN tren Vercel. Khong gui file co ma nay cho nguoi khac.
#define DEVICE_TOKEN ""
#define INGEST_URL "https://smlabwatermonitoringsystem.vercel.app/api/ingest"

// ===================== BAT / TAT CAM BIEN =====================
// Chua lap cam bien nao thi doi thanh false, LCD se hien "--" thay vi bao loi.
constexpr bool USE_FLOW = true;
constexpr bool USE_HCSR04 = true;
// true: chan "+" cua TDS noi GPIO 7. false: noi thang 3V3 (pH se bi nhieu khi chung coc nuoc).
constexpr bool TDS_POWER_FROM_GPIO = true;

// ===================== CHAN =====================
#if !CONFIG_IDF_TARGET_ESP32S3
#error "Vao Tools > Board, chon ESP32S3 Dev Module"
#endif
constexpr uint8_t PIN_DS18B20 = 5;
constexpr uint8_t PIN_FLOW = 6;
constexpr uint8_t PIN_TDS_POWER = 7;
constexpr uint8_t PIN_SDA = 8;
constexpr uint8_t PIN_SCL = 9;
constexpr uint8_t PIN_TRIG = 12;
constexpr uint8_t PIN_ECHO = 13;

constexpr uint8_t ADS_ADDR = 0x48;
constexpr uint8_t ADS_CH_PH = 0;
constexpr uint8_t ADS_CH_TURB = 1;
constexpr uint8_t ADS_CH_TDS = 2;

// ===================== HIEU CHUAN MAC DINH =====================
// SEN0161: pH = 3.5 x V, axit thi dien ap THAP hon (nguoc voi PH-4502C).
// pH 6.86 ~ 1960 mV, pH 4.01 ~ 1146 mV. Go lenh ph686 / ph401 de thay bang so do that.
constexpr float PH_NEUTRAL_VALUE = 6.86f;
constexpr float PH_ACID_VALUE = 4.01f;
constexpr float DEFAULT_PH_NEUTRAL_MV = 1960.0f;
constexpr float DEFAULT_PH_ACID_MV = 1146.0f;

// Do duc: cam bien quang kieu may giat, dien ap giam khi nuoc duc hon.
// Uoc luong tuyen tinh: 0 NTU o nuoc trong, ~1765 NTU moi volt giam (theo duong cong DFRobot SEN0189).
// Day la chi so tuong doi, dung de so sanh cac mau voi nhau.
constexpr float TURB_DIVIDER = 1.5f;  // cau phan ap 10k + 20k
constexpr float DEFAULT_TURB_CLEAR_MV = 4200.0f;
constexpr float TURB_NTU_PER_V = 1765.0f;
constexpr float TURB_MAX_NTU = 3000.0f;

constexpr float DEFAULT_TDS_K = 1.0f;

// YF-S401: tan so (Hz) = 98 x luu luong (L/phut), tuc 5880 xung moi lit
constexpr float FLOW_HZ_PER_LPM = 98.0f;

// Nguong chi dung cho dong trang thai tren LCD, trung voi mac dinh cua website.
constexpr float PH_MIN = 6.5f;
constexpr float PH_MAX = 8.5f;
constexpr float TDS_MAX = 1000.0f;
constexpr float TURB_MAX = 2.0f;

constexpr uint32_t MEASURE_MS = 1000;
constexpr uint32_t SEND_MS = 5000;

// ===================== SO DO =====================
// NAN nghia la cam bien khong doc duoc (gui len web la null)
struct Reading {
  float tempC = NAN;
  float ph = NAN;
  float tdsPpm = NAN;
  float turbidityNtu = NAN;
  float distanceCm = NAN;
  float flowLpm = NAN;
  float totalL = 0;
};

struct Calibration {
  float phNeutralMv;
  float phAcidMv;
  float turbClearMv;
  float tdsK;
};

enum class Link : uint8_t { NO_WIFI, WAITING, OK, FAILED };

OneWire oneWire(PIN_DS18B20);
DallasTemperature ds18b20(&oneWire);
LiquidCrystal_I2C* lcd = nullptr;
Preferences prefs;
Calibration cal;
bool adsPresent = false;

// So mV moi nhat, de lenh hieu chuan dung
float lastPhMv = NAN;
float lastTurbSensorMv = NAN;  // da nhan lai cau phan ap, la dien ap that cua cam bien
float lastTdsRawPpm = NAN;     // TDS chua nhan he so tdsK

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

void sortFloats(float* a, int n) {
  for (int i = 1; i < n; i++) {
    float key = a[i];
    int j = i;
    for (; j > 0 && a[j - 1] > key; j--) a[j] = a[j - 1];
    a[j] = key;
  }
}

// ===================== HIEU CHUAN =====================
void loadCalibration() {
  prefs.begin("tramnuoc", true);
  cal.phNeutralMv = prefs.getFloat("phN", DEFAULT_PH_NEUTRAL_MV);
  cal.phAcidMv = prefs.getFloat("phA", DEFAULT_PH_ACID_MV);
  cal.turbClearMv = prefs.getFloat("turb", DEFAULT_TURB_CLEAR_MV);
  cal.tdsK = prefs.getFloat("tdsK", DEFAULT_TDS_K);
  prefs.end();
}

void saveCalibration() {
  prefs.begin("tramnuoc", false);
  prefs.putFloat("phN", cal.phNeutralMv);
  prefs.putFloat("phA", cal.phAcidMv);
  prefs.putFloat("turb", cal.turbClearMv);
  prefs.putFloat("tdsK", cal.tdsK);
  prefs.end();
}

void printCalibration() {
  Serial.printf("[CAL] pH 6.86 = %.0f mV | pH 4.01 = %.0f mV | do nhay %.1f mV/pH (ly tuong ~286)\n",
                cal.phNeutralMv, cal.phAcidMv, (cal.phNeutralMv - cal.phAcidMv) / (PH_NEUTRAL_VALUE - PH_ACID_VALUE));
  Serial.printf("[CAL] Do duc nuoc trong = %.0f mV | TDS he so K = %.3f\n", cal.turbClearMv, cal.tdsK);
}

void runCommand(const char* cmd) {
  if (strcmp(cmd, "ph686") == 0 || strcmp(cmd, "ph401") == 0) {
    if (isnan(lastPhMv)) {
      Serial.println("[CAL] Chua doc duoc pH, kiem tra ADS1115 va day A0");
      return;
    }
    const bool neutral = cmd[2] == '6';
    const float other = neutral ? cal.phAcidMv : cal.phNeutralMv;
    // 2.85 don vi pH phai cach nhau ~800 mV. Qua gan la nham dung dich hoac dau do hong.
    if (fabsf(lastPhMv - other) < 300) {
      Serial.printf("[CAL] LOI: %.0f mV qua gan diem con lai (%.0f mV). Kiem tra dung dich. Khong luu.\n", lastPhMv,
                    other);
      return;
    }
    (neutral ? cal.phNeutralMv : cal.phAcidMv) = lastPhMv;
    saveCalibration();
    Serial.printf("[CAL] Da luu pH %s = %.0f mV\n", neutral ? "6.86" : "4.01", lastPhMv);
    printCalibration();
  } else if (strcmp(cmd, "duc0") == 0) {
    if (isnan(lastTurbSensorMv) || lastTurbSensorMv < 2500) {
      Serial.println("[CAL] LOI: dien ap do duc qua thap cho nuoc trong. Kiem tra day va cau phan ap.");
      return;
    }
    cal.turbClearMv = lastTurbSensorMv;
    saveCalibration();
    Serial.printf("[CAL] Da luu nuoc trong = %.0f mV\n", cal.turbClearMv);
  } else if (strncmp(cmd, "tds ", 4) == 0) {
    const float standard = atof(cmd + 4);
    if (standard <= 0 || isnan(lastTdsRawPpm) || lastTdsRawPpm < 10) {
      Serial.println("[CAL] Cu phap: tds 707 (dau do dang ngam dung dich chuan)");
      return;
    }
    const float k = standard / lastTdsRawPpm;
    if (k < 0.5f || k > 2.0f) {
      Serial.printf("[CAL] LOI: he so %.3f bat thuong. Kiem tra dung dich / dau do. Khong luu.\n", k);
      return;
    }
    cal.tdsK = k;
    saveCalibration();
    Serial.printf("[CAL] Da luu TDS K = %.3f\n", k);
  } else if (strcmp(cmd, "show") == 0) {
    printCalibration();
  } else if (strcmp(cmd, "reset") == 0) {
    cal = {DEFAULT_PH_NEUTRAL_MV, DEFAULT_PH_ACID_MV, DEFAULT_TURB_CLEAR_MV, DEFAULT_TDS_K};
    saveCalibration();
    Serial.println("[CAL] Da ve mac dinh");
  } else {
    Serial.println("Lenh: ph686 | ph401 | duc0 | tds <ppm> | show | reset");
  }
}

// Doc lenh tung ky tu de khong chan loop()
void handleSerial() {
  static char buf[24];
  static uint8_t len = 0;
  while (Serial.available()) {
    const char c = Serial.read();
    if (c == '\r') continue;
    if (c != '\n') {
      if (len < sizeof(buf) - 1) buf[len++] = c;
      continue;
    }
    buf[len] = '\0';
    len = 0;
    if (buf[0]) runCommand(buf);
  }
}

// ===================== ADS1115 =====================
// Mot lan do kieu single-shot, PGA +-4.096 V (1 bit = 0.125 mV), 128 mau/giay. NAN neu loi I2C.
float adsReadOnce(uint8_t channel) {
  const uint16_t config = 0x8000                   // bat dau do
                          | ((0x4 + channel) << 12)  // AINx so voi GND
                          | 0x0200                   // +-4.096 V
                          | 0x0100                   // single-shot
                          | 0x0080                   // 128 SPS
                          | 0x0003;                  // tat bo so sanh
  Wire.beginTransmission(ADS_ADDR);
  Wire.write(0x01);
  Wire.write(config >> 8);
  Wire.write(config & 0xFF);
  if (Wire.endTransmission() != 0) return NAN;
  delay(9);  // 128 SPS mat ~7.8 ms
  Wire.beginTransmission(ADS_ADDR);
  Wire.write(0x00);
  if (Wire.endTransmission() != 0) return NAN;
  if (Wire.requestFrom(ADS_ADDR, (uint8_t)2) != 2) return NAN;
  const int16_t raw = (int16_t)((Wire.read() << 8) | Wire.read());
  return raw * 0.125f;
}

// 9 lan do, bo 2 so lon nhat va 2 so nho nhat, trung binh phan con lai. Mat ~0.1 giay.
float adsReadMilliVolts(uint8_t channel) {
  if (!adsPresent) return NAN;
  float s[9];
  int n = 0;
  for (int i = 0; i < 9; i++) {
    const float v = adsReadOnce(channel);
    if (!isnan(v)) s[n++] = v;
  }
  if (n < 5) return NAN;
  sortFloats(s, n);
  const int cut = n / 4;
  float sum = 0;
  for (int i = cut; i < n - cut; i++) sum += s[i];
  return sum / (n - 2 * cut);
}

// ===================== DOI RA DON VI =====================
float phFromMilliVolts(float mv) {
  if (isnan(mv) || mv < 100) return NAN;  // gan 0V: dut day hoac mat nguon
  if (mv > 3250) return NAN;              // cham tran 3.3V cua ADS1115, pH > ~11.5
  const float slope = (PH_NEUTRAL_VALUE - PH_ACID_VALUE) / (cal.phNeutralMv - cal.phAcidMv);
  const float ph = PH_NEUTRAL_VALUE + slope * (mv - cal.phNeutralMv);
  return ph >= 0 && ph <= 14 ? ph : NAN;
}

float turbidityFromSensorMv(float mv) {
  if (isnan(mv) || mv < 100) return NAN;
  const float ntu = (cal.turbClearMv - mv) / 1000.0f * TURB_NTU_PER_V;
  return constrain(ntu, 0.0f, TURB_MAX_NTU);
}

// Cong thuc DFRobot cho TDS Meter V1.0, co bu nhiet ve 25 do C. Chua nhan he so K.
float tdsRawFromMilliVolts(float mv, float tempC) {
  if (isnan(mv)) return NAN;
  const float t = isnan(tempC) ? 25.0f : tempC;
  const float v = mv / 1000.0f / (1.0f + 0.02f * (t - 25.0f));
  const float tds = (133.42f * v * v * v - 255.86f * v * v + 857.39f * v) * 0.5f;
  return tds > 0 ? tds : 0;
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
  sortFloats(d, 3);
  return valid >= 2 ? d[1] : NAN;
}

// ===================== LCD =====================
bool i2cPresent(uint8_t address) {
  Wire.beginTransmission(address);
  return Wire.endTransmission() == 0;
}

void setupLcd() {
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

// "26.5", "LOI" khi cam bien khong doc duoc, "--" khi da tat cam bien
const char* valueText(char (&buf)[12], float v, int digits, bool enabled = true) {
  if (!enabled) strcpy(buf, "--");
  else if (isnan(v)) strcpy(buf, "LOI");
  else snprintf(buf, sizeof(buf), "%.*f", digits, v);
  return buf;
}

const char* statusText(const Reading& r) {
  if (isnan(r.tempC) || isnan(r.ph)) return "LOI CAM BIEN";
  if (r.ph < PH_MIN) return "HOI AXIT";
  if (r.ph > PH_MAX) return "HOI KIEM";
  if (r.turbidityNtu > TURB_MAX) return "NUOC DUC";
  if (r.tdsPpm > TDS_MAX) return "TDS CAO";
  return "NUOC TOT";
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
  char line[40], a[12], b[12];
  snprintf(line, sizeof(line), "T:%sC pH:%s", valueText(a, r.tempC, 1), valueText(b, r.ph, 2));
  printLine(0, line);
  const int turbDigits = r.turbidityNtu >= 100 ? 0 : 1;
  snprintf(line, sizeof(line), "TDS:%sppm Duc:%s", valueText(a, r.tdsPpm, 0), valueText(b, r.turbidityNtu, turbDigits));
  printLine(1, line);
  snprintf(line, sizeof(line), "Q:%sL/m KC:%scm", valueText(a, r.flowLpm, 2, USE_FLOW),
           valueText(b, r.distanceCm, 1, USE_HCSR04));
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
  addNumber(json, "tds_ppm", r.tdsPpm, 0);
  addNumber(json, "turbidity_ntu", r.turbidityNtu, 1);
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
  // TDS tat nguon ngay tu dau, pH do truoc
  pinMode(PIN_TDS_POWER, OUTPUT);
  digitalWrite(PIN_TDS_POWER, TDS_POWER_FROM_GPIO ? LOW : HIGH);

  Serial.begin(115200);
  delay(500);
  Serial.println("\n=== TRAM QUAN TRAC NUOC ===");

  loadCalibration();
  printCalibration();

  Wire.begin(PIN_SDA, PIN_SCL);
  setupLcd();
  printLine(0, "TRAM QUAN TRAC NUOC");
  printLine(1, "Dang khoi dong...");

  adsPresent = i2cPresent(ADS_ADDR);
  Serial.println(adsPresent ? "[ADS] Tim thay ADS1115 tai 0x48"
                            : "[ADS] KHONG thay ADS1115: kiem tra VDD 3V3, GND, SDA, SCL, ADDR noi GND");

  if (USE_HCSR04) {
    pinMode(PIN_TRIG, OUTPUT);
    pinMode(PIN_ECHO, INPUT);
  }
  if (USE_FLOW) {
    pinMode(PIN_FLOW, INPUT_PULLUP);
    attachInterrupt(digitalPinToInterrupt(PIN_FLOW), onFlowPulse, FALLING);
  }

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
  Serial.println("Lenh hieu chuan: ph686 | ph401 | duc0 | tds <ppm> | show | reset");
}

void loop() {
  static uint32_t lastMs = millis();
  static double totalL = 0;
  static bool senderStarted = false;
  // pH va TDS do xen ke: giay chan TDS tat de do pH, giay le bat TDS de do TDS.
  static bool tdsOn = false;
  static float ph = NAN, tdsPpm = NAN;

  handleSerial();

  const uint32_t now = millis();
  if (now - lastMs < MEASURE_MS) {
    delay(5);
    return;
  }
  const float seconds = (now - lastMs) / 1000.0f;
  lastMs = now;

  Reading r;
  if (USE_FLOW) {
    portENTER_CRITICAL(&flowMux);
    const uint32_t pulses = flowPulses;
    flowPulses = 0;
    portEXIT_CRITICAL(&flowMux);
    r.flowLpm = pulses / seconds / FLOW_HZ_PER_LPM;
    totalL += pulses / (FLOW_HZ_PER_LPM * 60.0);
  }
  r.totalL = totalL;
  r.tempC = readTemperature();
  if (USE_HCSR04) r.distanceCm = readDistance();

  if (!TDS_POWER_FROM_GPIO || !tdsOn) {
    lastPhMv = adsReadMilliVolts(ADS_CH_PH);
    ph = phFromMilliVolts(lastPhMv);
  }
  if (!TDS_POWER_FROM_GPIO || tdsOn) {
    const float mv = adsReadMilliVolts(ADS_CH_TDS);
    lastTdsRawPpm = tdsRawFromMilliVolts(mv, r.tempC);
    tdsPpm = isnan(lastTdsRawPpm) ? NAN : lastTdsRawPpm * cal.tdsK;
  }
  if (TDS_POWER_FROM_GPIO) {
    tdsOn = !tdsOn;
    digitalWrite(PIN_TDS_POWER, tdsOn ? HIGH : LOW);
  }
  const float turbMv = adsReadMilliVolts(ADS_CH_TURB);
  lastTurbSensorMv = isnan(turbMv) ? NAN : turbMv * TURB_DIVIDER;

  r.ph = ph;
  r.tdsPpm = tdsPpm;
  r.turbidityNtu = turbidityFromSensorMv(lastTurbSensorMv);

  xSemaphoreTake(latestMutex, portMAX_DELAY);
  latest = r;
  xSemaphoreGive(latestMutex);

  // Chi bat dau gui khi da co lan do dau tien
  if (!senderStarted && strlen(WIFI_SSID) > 0) {
    senderStarted = true;
    xTaskCreatePinnedToCore(sendTask, "send", 12288, nullptr, 1, nullptr, 0);
  }

  showOnLcd(r);
  Serial.printf("T:%.1f C | pH:%.2f (%.0f mV) | TDS:%.0f ppm | Duc:%.1f NTU (%.0f mV) | Cach:%.1f cm | "
                "Flow:%.2f L/min | Tong:%.2f L | %s\n",
                r.tempC, r.ph, lastPhMv, r.tdsPpm, r.turbidityNtu, lastTurbSensorMv, r.distanceCm, r.flowLpm,
                r.totalL, linkText());
}
