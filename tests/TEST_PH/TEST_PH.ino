/*
 * Smart Water Station - Test rieng cam bien pH (DFRobot SEN0161 V1.1)
 * Board: ESP32S3 Dev Module (core esp32 3.3.x), USB CDC On Boot: Enabled
 * Thu vien (Library Manager): LiquidCrystal I2C (Frank de Brabander). ADS1115 doc thang qua Wire.
 *
 * So do noi day:
 *   ADS1115   VDD 3V3 | GND | SDA GPIO 8 | SCL GPIO 9 | ADDR -> GND (0x48)
 *   Mach pH   "+" -> 5V | "-" -> GND chung | "A" -> ADS A2
 *             Den LED tren mach pH phai SANG. Khong sang = mach chua co dien.
 *   LCD 2004  (khong bat buoc) chung SDA 8 / SCL 9
 *
 * SEN0161 V1.1: pH = 3.5 x V. pH 7 ~ 2000 mV, pH 4 ~ 1140 mV, pH 9 ~ 2570 mV.
 * Mach luon ra 1500-2500 mV ke ca khi dau do de kho (so nhay lung tung la binh thuong).
 *
 * Lenh Serial Monitor (115200, chon "Newline"):
 *   ph686   dau do dang ngam dung dich chuan 6.86, so da on dinh
 *   ph401   dau do dang ngam dung dich chuan 4.01
 *   ph918   dau do dang ngam dung dich chuan 9.18 (neu co)
 *   reset   ve he so mac dinh
 */
#include <LiquidCrystal_I2C.h>
#include <Wire.h>

constexpr uint8_t PIN_SDA = 8;
constexpr uint8_t PIN_SCL = 9;
constexpr uint8_t ADS_ADDR = 0x48;
constexpr uint8_t CH_PH = 2;

constexpr float DEFAULT_NEUTRAL_MV = 1960;  // pH 6.86
constexpr float DEFAULT_ACID_MV = 1146;     // pH 4.01
float neutralMv = DEFAULT_NEUTRAL_MV;
float acidMv = DEFAULT_ACID_MV;

bool adsOk = false;
LiquidCrystal_I2C* lcd = nullptr;
float history[10];
uint8_t histCount = 0, histPos = 0;
uint32_t lastPrint = 0;

bool i2cPresent(uint8_t addr) {
  Wire.beginTransmission(addr);
  return Wire.endTransmission() == 0;
}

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

// 15 lan do, bo 1/4 lon nhat va nho nhat, trung binh phan giua
float readMv(uint8_t ch) {
  if (!adsOk) return NAN;
  float s[15];
  int n = 0;
  for (int i = 0; i < 15; i++) {
    const float v = adsReadOnce(ch);
    if (!isnan(v)) s[n++] = v;
  }
  if (n < 8) return NAN;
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

float phFromMv(float mv) {
  if (isnan(mv)) return NAN;
  return 6.86f + (6.86f - 4.01f) / (neutralMv - acidMv) * (mv - neutralMv);
}

// Chan doan theo dien ap
const char* diagnose(float mv) {
  if (isnan(mv)) return "LOI DOC ADS1115";
  if (mv < 100) return "MACH pH CHUA CO DIEN hoac day A chua vao A2";
  if (mv < 500) return "dien ap qua thap: nguon yeu (3V3?) hoac day long";
  if (mv > 3200) return "!! >3.2V sap qua ap ADS1115, rut day A ra";
  return "OK";
}

// Do dao dong 10 giay gan nhat de biet so da on dinh chua
float spread() {
  if (histCount < 2) return NAN;
  float lo = 1e9, hi = -1e9;
  for (uint8_t i = 0; i < histCount; i++) {
    lo = min(lo, history[i]);
    hi = max(hi, history[i]);
  }
  return hi - lo;
}

void calibrate(float phRef) {
  const float mv = readMv(CH_PH);
  if (isnan(mv) || mv < 500) {
    Serial.println("[CAL] Khong hieu chuan duoc: dien ap qua thap, kiem tra nguon mach pH");
    return;
  }
  if (phRef == 6.86f) neutralMv = mv;
  else if (phRef == 4.01f) acidMv = mv;
  else {
    // pH 9.18: giu diem 6.86, tinh lai diem 4.01 de duong thang di qua ca hai
    const float slope = (mv - neutralMv) / (9.18f - 6.86f);
    acidMv = neutralMv - slope * (6.86f - 4.01f);
  }
  Serial.printf("[CAL] pH %.2f = %.0f mV. He so: PH_NEUTRAL_MV = %.0f, PH_ACID_MV = %.0f\n", phRef, mv, neutralMv, acidMv);
  // Do doc ly tuong ~ 59 mV/pH tai dau do, mach khuech dai len ~ 286 mV/pH
  Serial.printf("[CAL] Do doc: %.0f mV/pH (mach moi ~ 280-290)\n", (neutralMv - acidMv) / (6.86f - 4.01f));
}

void lcdShow(float mv, float ph) {
  if (!lcd) return;
  char l[4][21];
  snprintf(l[0], 21, "%-20s", "TEST pH (ADS A2)");
  snprintf(l[1], 21, "Dien ap: %-11s", isnan(mv) ? "LOI" : (String(mv, 0) + " mV").c_str());
  snprintf(l[2], 21, "pH: %-16s", isnan(ph) || mv < 500 ? "--" : String(ph, 2).c_str());
  snprintf(l[3], 21, "%-20s", mv < 100 ? "CHUA CO DIEN 5V" : mv < 500 ? "NGUON YEU" : "OK");
  for (uint8_t i = 0; i < 4; i++) {
    lcd->setCursor(0, i);
    lcd->print(l[i]);
  }
}

void setup() {
  Serial.begin(115200);
  const uint32_t start = millis();
  while (!Serial && millis() - start < 3000) delay(10);
  Wire.begin(PIN_SDA, PIN_SCL);
  Wire.setClock(100000);

  Serial.println();
  Serial.println("=== TEST RIENG pH (SEN0161 V1.1, ADS A2) ===");
  adsOk = i2cPresent(ADS_ADDR);
  Serial.println(adsOk ? "[ADS] OK tai 0x48" : "[ADS] KHONG thay: VDD 3V3, GND, ADDR -> GND, SDA 8, SCL 9");
  const uint8_t lcdAddr = i2cPresent(0x27) ? 0x27 : i2cPresent(0x3F) ? 0x3F : 0;
  if (lcdAddr) {
    lcd = new LiquidCrystal_I2C(lcdAddr, 20, 4);
    lcd->init();
    lcd->backlight();
  }
  Serial.println("Lenh: ph686 | ph401 | ph918 | reset");
  Serial.println("Cot: dien ap A2 | pH | dao dong 10 giay | chan doan | (A0, A1, A3 de doi chieu)");
}

void loop() {
  if (Serial.available()) {
    String cmd = Serial.readStringUntil('\n');
    cmd.trim();
    cmd.toLowerCase();
    if (cmd == "ph686") calibrate(6.86f);
    else if (cmd == "ph401") calibrate(4.01f);
    else if (cmd == "ph918") calibrate(9.18f);
    else if (cmd == "reset") {
      neutralMv = DEFAULT_NEUTRAL_MV;
      acidMv = DEFAULT_ACID_MV;
      Serial.println("[CAL] Ve he so mac dinh");
    } else if (cmd.length()) Serial.println("Lenh: ph686 | ph401 | ph918 | reset");
  }

  if (millis() - lastPrint < 1000) return;
  lastPrint = millis();

  const float mv = readMv(CH_PH);
  const float ph = phFromMv(mv);
  if (!isnan(mv)) {
    history[histPos] = mv;
    histPos = (histPos + 1) % 10;
    if (histCount < 10) histCount++;
  }
  const float sp = spread();
  Serial.printf("pH A2: %5.0f mV | pH %5s | dao dong %4.0f mV%s | %s   [A0 %4.0f | A1 %4.0f | A3 %4.0f]\n", mv,
                (isnan(ph) || mv < 500) ? "--" : String(ph, 2).c_str(), sp,
                (!isnan(sp) && sp < 15) ? " (on dinh)" : "", diagnose(mv), readMv(0), readMv(1), readMv(3));
  lcdShow(mv, ph);
}
