/*
 * Smart Water Station - TEST CAM BIEN (ban test, KHONG dung dien tro)
 * Board: ESP32S3 Dev Module (core esp32 3.x), Tools > USB CDC On Boot: Enabled
 * Thu vien (Library Manager): OneWire, DallasTemperature, LiquidCrystal I2C (Frank de Brabander)
 * ADS1115 doc thang qua Wire, khong can thu vien.
 *
 * SO DO NOI DAY (theo quy uoc chan cua nhanh main, ban test noi thang)
 *   LCD 2004 I2C    VCC 5V | GND | SDA GPIO 8 | SCL GPIO 9
 *   ADS1115         VDD 3V3 | GND | SDA GPIO 8 | SCL GPIO 9 | ADDR -> GND (0x48) | ALRT de trong
 *   pH SEN0161 V1.1 "+" 5V | "-" GND | "A" -> ADS A0  (noi thang, chi do nuoc pH < 9)
 *   TDS V1.0        "+" 3V3 | "-" GND | "A" -> ADS A1
 *   Do duc LGZD     V 3V3 | G GND | A -> ADS A2 | D de trong   (cap 3V3 de khong qua ap)
 *   DS18B20         VCC 3V3 | GND | DATA GPIO 5 (nen co tro 4.7k giua DATA va 3V3)
 *
 * Serial Monitor 115200, chon "Newline". Moi giay in 1 dong so do.
 * Lenh (chi luu tam trong RAM, de lay so dien vao tram_nuoc.ino):
 *   ph686   dau do pH dang ngam dung dich 6.86
 *   ph401   dau do pH dang ngam dung dich 4.01
 *   duc0    cam bien do duc dang ngam nuoc trong
 *   i2c     quet lai bus I2C
 *   mau <ten>   bat dau ghi mau nuoc moi (vd: mau nuoc_may), in them dong CSV de chep vao Excel
 */

#include <DallasTemperature.h>
#include <LiquidCrystal_I2C.h>
#include <OneWire.h>
#include <Wire.h>

#include "water_model.h"  // mo hinh AI 4 nhan, chep tu software/ai/outputs

#if !CONFIG_IDF_TARGET_ESP32S3
#error "Vao Tools > Board, chon ESP32S3 Dev Module"
#endif

// ===================== CHAN =====================
constexpr uint8_t PIN_SDA = 8;
constexpr uint8_t PIN_SCL = 9;
constexpr uint8_t PIN_DS18B20 = 5;

constexpr uint8_t ADS_ADDR = 0x48;
constexpr uint8_t ADS_PH = 0;
constexpr uint8_t ADS_TDS = 1;
constexpr uint8_t ADS_TURB = 2;

// ===================== CHE DO TEST =====================
// true: chi do do duc (A2), tat pH, TDS, nhiet do va AI. false: do tat ca.
constexpr bool ONLY_TURBIDITY = true;

// ===================== HIEU CHUAN BAN DAU =====================
// SEN0161: pH = 3.5 x V  ->  pH 6.86 ~ 1960 mV, pH 4.01 ~ 1146 mV (axit dien ap THAP hon)
float phNeutralMv = 1960.0f;  // pH 6.86
float phAcidMv = 1146.0f;     // pH 4.01
// Do duc cap 3V3: so mV khi ngam nuoc trong. Go "duc0" de lay so that.
float turbClearMv = 3000.0f;
constexpr float TURB_NTU_PER_V = 1765.0f;  // uoc luong, chi de so sanh cac mau

// ADS1115 cap 3V3: tren ~3200 mV la sap cham tran, co nguy co qua ap
constexpr float ADS_SAFE_MV = 3200.0f;

OneWire oneWire(PIN_DS18B20);
DallasTemperature ds18b20(&oneWire);
LiquidCrystal_I2C* lcd = nullptr;
bool adsOk = false;

float lastPhMv = NAN, lastTurbMv = NAN;
char sampleName[24] = "";  // ten mau dang do, rong = khong in CSV
uint32_t sampleStartMs = 0;

// ===================== I2C =====================
bool i2cPresent(uint8_t addr) {
  Wire.beginTransmission(addr);
  return Wire.endTransmission() == 0;
}

void scanI2c() {
  Serial.println("[I2C] Quet bus...");
  int n = 0;
  for (uint8_t a = 1; a < 127; a++) {
    if (!i2cPresent(a)) continue;
    n++;
    const char* name = (a == ADS_ADDR)                              ? "ADS1115"
                       : (a >= 0x20 && a <= 0x27) || (a >= 0x38 && a <= 0x3F) ? "LCD (PCF8574)"
                                                                     : "?";
    Serial.printf("[I2C]   0x%02X  %s\n", a, name);
  }
  if (!n) Serial.println("[I2C]   Khong thay thiet bi nao: kiem tra SDA=8, SCL=9, nguon, GND");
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

// 9 lan do, bo 2 lon nhat + 2 nho nhat, trung binh phan giua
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

float tdsFromMv(float mv, float tempC) {
  if (isnan(mv)) return NAN;
  const float t = isnan(tempC) ? 25.0f : tempC;
  const float v = mv / 1000.0f / (1.0f + 0.02f * (t - 25.0f));
  const float tds = (133.42f * v * v * v - 255.86f * v * v + 857.39f * v) * 0.5f;
  return tds > 0 ? tds : 0;
}

float turbFromMv(float mv) {
  if (isnan(mv) || mv < 50) return NAN;
  return constrain((turbClearMv - mv) / 1000.0f * TURB_NTU_PER_V, 0.0f, 3000.0f);
}

float readTemp() {
  const float t = ds18b20.getTempCByIndex(0);
  ds18b20.requestTemperatures();
  return t > -55 && t < 125 && t != 85.0f ? t : NAN;
}

// ===================== LCD =====================
void setupLcd() {
  uint8_t addr = 0;
  for (uint8_t a = 0x20; a <= 0x3F && !addr; a++)
    if ((a <= 0x27 || a >= 0x38) && i2cPresent(a)) addr = a;
  if (!addr) {
    Serial.println("[LCD] Khong thay LCD");
    return;
  }
  Serial.printf("[LCD] Dia chi 0x%02X\n", addr);
  lcd = new LiquidCrystal_I2C(addr, 20, 4);
  lcd->init();
  lcd->backlight();
}

void lcdLine(uint8_t row, const char* text) {
  if (!lcd) return;
  char buf[21];
  snprintf(buf, sizeof(buf), "%-20.20s", text);
  lcd->setCursor(0, row);
  lcd->print(buf);
}

const char* fmt(char (&b)[12], float v, int digits) {
  if (isnan(v)) strcpy(b, "LOI");
  else snprintf(b, sizeof(b), "%.*f", digits, v);
  return b;
}

// ===================== LENH SERIAL =====================
void runCommand(const char* c) {
  if (!strcmp(c, "ph686") || !strcmp(c, "ph401")) {
    if (isnan(lastPhMv)) {
      Serial.println("[CAL] Chua doc duoc pH");
      return;
    }
    if (c[2] == '6') phNeutralMv = lastPhMv;
    else phAcidMv = lastPhMv;
    Serial.printf("[CAL] pH 6.86 = %.0f mV, pH 4.01 = %.0f mV, do nhay %.0f mV/pH (ly tuong ~286)\n", phNeutralMv,
                  phAcidMv, (phNeutralMv - phAcidMv) / 2.85f);
    Serial.printf("[CAL] Dien vao tram_nuoc.ino: PH_NEUTRAL_MV = %.0f, PH_ACID_MV = %.0f\n", phNeutralMv, phAcidMv);
  } else if (!strcmp(c, "duc0")) {
    if (isnan(lastTurbMv)) {
      Serial.println("[CAL] Chua doc duoc do duc");
      return;
    }
    turbClearMv = lastTurbMv;
    Serial.printf("[CAL] Nuoc trong = %.0f mV. Dien vao tram_nuoc.ino: TURBIDITY_CLEAR_MV = %.0f\n", turbClearMv,
                  turbClearMv);
  } else if (!strncmp(c, "mau ", 4) && c[4]) {
    strncpy(sampleName, c + 4, sizeof(sampleName) - 1);
    sampleStartMs = millis();
    Serial.printf("[MAU] Bat dau do mau '%s'. Dong CSV: CSV,mau,giay,nhiet,ph,tds,ntu,ai\n", sampleName);
  } else if (!strcmp(c, "i2c")) {
    scanI2c();
  } else {
    Serial.println("Lenh: ph686 | ph401 | duc0 | i2c | mau <ten>");
  }
}

void handleSerial() {
  static char buf[16];
  static uint8_t len = 0;
  while (Serial.available()) {
    const char ch = Serial.read();
    if (ch == '\r') continue;
    if (ch != '\n') {
      if (len < sizeof(buf) - 1) buf[len++] = ch;
      continue;
    }
    buf[len] = 0;
    len = 0;
    if (buf[0]) runCommand(buf);
  }
}

// ===================== CHUONG TRINH CHINH =====================
void setup() {
  Serial.begin(115200);
  delay(1500);  // cho Serial Monitor ket noi
  Serial.println("\n=== TEST CAM BIEN - SMART WATER STATION ===");

  Wire.begin(PIN_SDA, PIN_SCL);
  Wire.setClock(100000);
  scanI2c();
  setupLcd();
  lcdLine(0, "TEST CAM BIEN");
  lcdLine(1, "SMLAB");

  adsOk = i2cPresent(ADS_ADDR);
  Serial.println(adsOk ? "[ADS] OK tai 0x48" : "[ADS] KHONG thay: VDD 3V3, ADDR->GND, SDA/SCL");

  ds18b20.begin();
  ds18b20.setWaitForConversion(false);
  const int n = ds18b20.getDeviceCount();
  Serial.printf("[DS18B20] Tim thay %d cam bien%s\n", n, n ? "" : " (thieu tro 4.7k? day DATA?)");
  ds18b20.requestTemperatures();
  delay(800);

  Serial.println("Lenh: ph686 | ph401 | duc0 | i2c | mau <ten>");
  if (ONLY_TURBIDITY) Serial.println("[MODE] CHI DO DO DUC (ADS A2). Lenh huu ich: duc0, mau <ten>");
  else Serial.println("Nhiet(C) | pH (mV) | TDS ppm (mV) | Duc NTU (mV)");
}

// Che do chi do do duc: bo qua pH, TDS, nhiet do va AI (AI can du 3 so do)
void loopTurbidityOnly() {
  lastTurbMv = adsReadMv(ADS_TURB);
  const float ntu = turbFromMv(lastTurbMv);
  const float pct = isnan(lastTurbMv) ? NAN : 100.0f * lastTurbMv / turbClearMv;  // so voi nuoc trong

  Serial.printf("Duc: %4.0f mV | %5.1f%% so voi nuoc trong (%.0f mV) | ~%6.1f NTU%s", lastTurbMv, pct, turbClearMv,
                ntu, lastTurbMv > ADS_SAFE_MV ? "  !! >3.2V: sap qua ap ADS" : "");
  // Chan doan: in ca 4 kenh de biet day tin hieu dang cam vao kenh nao
  Serial.printf("   [A0 %4.0f | A1 %4.0f | A2 %4.0f | A3 %4.0f mV]\n", adsReadMv(0), adsReadMv(1), lastTurbMv, adsReadMv(3));
  if (sampleName[0]) {
    Serial.printf("CSV,%s,%lu,%.0f,%.1f\n", sampleName, (unsigned long)((millis() - sampleStartMs) / 1000),
                  lastTurbMv, ntu);
  }

  char line[32], a[12];
  lcdLine(0, "TEST DO DUC");
  snprintf(line, sizeof(line), "Dien ap: %s mV", fmt(a, lastTurbMv, 0));
  lcdLine(1, line);
  snprintf(line, sizeof(line), "Do duc: %s NTU", fmt(a, ntu, 1));
  lcdLine(2, line);
  snprintf(line, sizeof(line), "Nuoc trong: %.0f", turbClearMv);
  lcdLine(3, adsOk ? line : "LOI ADS1115");
}

void loop() {
  handleSerial();

  static uint32_t last = 0;
  if (millis() - last < 1000) return;
  last = millis();

  if (ONLY_TURBIDITY) {
    loopTurbidityOnly();
    return;
  }

  const float t = readTemp();
  lastPhMv = adsReadMv(ADS_PH);
  const float tdsMv = adsReadMv(ADS_TDS);
  lastTurbMv = adsReadMv(ADS_TURB);

  const float ph = phFromMv(lastPhMv);
  const float tds = tdsFromMv(tdsMv, t);
  const float ntu = turbFromMv(lastTurbMv);

  // AI: can du pH, TDS, do duc
  int ai = -1;
  float conf = 0;
  if (!isnan(ph) && !isnan(tds) && !isnan(ntu)) ai = water_classify(ph, tds, ntu, t, &conf);
  const char* aiName = ai >= 0 ? WATER_CLASS_NAME[ai] : "THIEU SO DO";

  Serial.printf("T:%5.1f | pH:%5.2f (%4.0f mV) | TDS:%5.0f (%4.0f mV) | Duc:%6.1f (%4.0f mV)", t, ph, lastPhMv, tds,
                tdsMv, ntu, lastTurbMv);
  for (float mv : {lastPhMv, tdsMv, lastTurbMv}) {
    if (mv > ADS_SAFE_MV) {
      Serial.print("  !! >3.2V: sap qua ap ADS");
      break;
    }
  }
  Serial.printf(" | AI: %s\n", aiName);
  if (sampleName[0]) {
    Serial.printf("CSV,%s,%lu,%.1f,%.2f,%.0f,%.1f,%s\n", sampleName, (unsigned long)((millis() - sampleStartMs) / 1000),
                  t, ph, tds, ntu, aiName);
  }

  char line[32], a[12], b[12];  // b dung cho dong 1
  snprintf(line, sizeof(line), "T:%sC pH:%s", fmt(a, t, 1), fmt(b, ph, 2));
  lcdLine(0, line);
  snprintf(line, sizeof(line), "TDS:%sppm", fmt(a, tds, 0));
  lcdLine(1, line);
  snprintf(line, sizeof(line), "Duc:%sNTU", fmt(a, ntu, 1));
  lcdLine(2, line);
  // Dong 4: ket qua AI. So mV de hieu chuan xem tren Serial Monitor.
  snprintf(line, sizeof(line), "AI:%s", adsOk ? aiName : "LOI ADS1115");
  lcdLine(3, line);
}
