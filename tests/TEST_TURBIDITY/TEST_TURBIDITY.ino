/*
 * Smart Water Station - TEST RIENG CAM BIEN DO DUC (noi thang ESP32-S3, khong qua ADS1115)
 * Board: ESP32S3 Dev Module (core esp32 3.x), Tools > USB CDC On Boot: Enabled
 * Khong can thu vien.
 *
 * SO DO NOI DAY (module LGZD, 4 chan G-A-D-V)
 *   V  -> 3V3 cua ESP32   (CAP 3V3 de chan A khong vuot 3.3V. KHONG cap 5V khi noi thang!)
 *   G  -> GND
 *   A  -> GPIO 2          (ADC1, dung duoc khi bat WiFi)
 *   D  -> de trong
 *   Dau do 3 day (do, xanh, vang) cam vao cong 1-2-3 tren module.
 *
 * Serial Monitor 115200, chon "Newline". Moi giay in 1 dong.
 * Lenh:
 *   duc0         dau do dang ngam nuoc trong -> lay lam moc 0 NTU
 *   mau <ten>    bat dau ghi mau (vd: mau sua_3giot), in them dong CSV de chep vao Excel
 */

#if !CONFIG_IDF_TARGET_ESP32S3
#error "Vao Tools > Board, chon ESP32S3 Dev Module"
#endif

constexpr uint8_t PIN_TURBIDITY = 2;

float clearMv = 2500.0f;                   // mV khi ngam nuoc trong, go "duc0" de lay so that
constexpr float NTU_PER_V = 1765.0f;       // uoc luong, chi de so sanh cac mau voi nhau
constexpr float FLOATING_SPREAD_MV = 150;  // dao dong lon hon muc nay giua cac mau: nghi chan A chua noi

char sampleName[24] = "";
uint32_t sampleStartMs = 0;
float lastMv = NAN;

// Doc 21 mau, bo 5 lon nhat + 5 nho nhat, trung binh phan giua. Tra ve ca do dao dong.
float readMv(float* spread) {
  int s[21];
  for (int i = 0; i < 21; i++) {
    s[i] = analogReadMilliVolts(PIN_TURBIDITY);
    delay(2);
  }
  for (int i = 1; i < 21; i++) {
    const int k = s[i];
    int j = i;
    for (; j > 0 && s[j - 1] > k; j--) s[j] = s[j - 1];
    s[j] = k;
  }
  *spread = s[20] - s[0];
  long sum = 0;
  for (int i = 5; i < 16; i++) sum += s[i];
  return sum / 11.0f;
}

float ntuFromMv(float mv) {
  return constrain((clearMv - mv) / 1000.0f * NTU_PER_V, 0.0f, 3000.0f);
}

void runCommand(const char* c) {
  if (!strcmp(c, "duc0")) {
    clearMv = lastMv;
    Serial.printf("[CAL] Nuoc trong = %.0f mV (moc 0 NTU)\n", clearMv);
  } else if (!strncmp(c, "mau ", 4) && c[4]) {
    strncpy(sampleName, c + 4, sizeof(sampleName) - 1);
    sampleStartMs = millis();
    Serial.printf("[MAU] Bat dau mau '%s'. Dong CSV: CSV,mau,giay,mV,NTU\n", sampleName);
  } else {
    Serial.println("Lenh: duc0 | mau <ten>");
  }
}

void handleSerial() {
  static char buf[32];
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

void setup() {
  Serial.begin(115200);
  delay(1500);
  analogReadResolution(12);
  analogSetPinAttenuation(PIN_TURBIDITY, ADC_11db);  // do duoc toi ~3.1 V
  Serial.println("\n=== TEST DO DUC (GPIO 2, khong qua ADS1115) ===");
  Serial.println("Ngoai khong khi / nuoc trong: dien ap CAO. Nuoc cang duc: dien ap cang THAP.");
  Serial.println("Lenh: duc0 | mau <ten>");
}

void loop() {
  handleSerial();
  static uint32_t last = 0;
  if (millis() - last < 1000) return;
  last = millis();

  float spread;
  lastMv = readMv(&spread);
  const float ntu = ntuFromMv(lastMv);
  Serial.printf("Duc: %4.0f mV | %5.1f%% so voi nuoc trong (%.0f mV) | ~%6.1f NTU | dao dong %3.0f mV%s\n", lastMv,
                100.0f * lastMv / clearMv, clearMv, ntu, spread,
                spread > FLOATING_SPREAD_MV ? "  <- nhay nhieu: kiem tra day A va GND" : "");
  if (sampleName[0]) {
    Serial.printf("CSV,%s,%lu,%.0f,%.1f\n", sampleName, (unsigned long)((millis() - sampleStartMs) / 1000), lastMv, ntu);
  }
}
