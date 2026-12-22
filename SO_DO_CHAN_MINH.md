# Sơ đồ chân bản test của Minh (ESP32-S3 DevKitC-1)

Đây là cách nối đang dùng để test phần cứng thật (code test nằm trên nhánh `minh-dev`).
Nó **khác** với sơ đồ chân của nhóm trong `README.md` (bản mà `tram_nuoc.ino` đang dùng),
xem bảng so sánh ở cuối. Cần thống nhất một bản trước khi gộp vào `main`.

## Nối trực tiếp vào ESP32-S3

| Thiết bị | Chân thiết bị | Chân ESP32-S3 | Nguồn | Mạch cần thêm |
|---|---|---|---|---|
| Nhiệt độ (DS18B20) | DATA (vàng) | **GPIO 16** | 3V3 | Điện trở 4,7k giữa DATA và 3V3 |
| Siêu âm (HC-SR04) | TRIG | **GPIO 14** | 5V | Không |
| Siêu âm (HC-SR04) | ECHO | **GPIO 5** | 5V | Cầu phân áp 10k + 20k (ECHO ra 5V) |
| Lưu lượng (YF-S401) | Dây vàng | **GPIO 17** | 5V | Cầu phân áp 10k + 20k (tín hiệu ra 5V) |
| GY-ADS1115 | SDA, SCL | **GPIO 8, GPIO 9** | 3V3 | ADDR nối GND (địa chỉ 0x48), ALRT để trống |
| LCD 2004 I2C | SDA, SCL | **GPIO 8, GPIO 9** | 5V | Chung dây I2C với ADS1115 (địa chỉ 0x27) |

## Cảm biến nối vào GY-ADS1115

| Chân ADS | Cảm biến | Chân cảm biến | Nguồn cảm biến | Ghi chú |
|---|---|---|---|---|
| **A0** | TDS (V1.0) | A | 3V3 | |
| **A1** | Độ đục (LGZD) | A | 3V3 khi nối thẳng | Cấp 5V thì **bắt buộc** cầu phân áp 10k + 20k (hệ số 1,5) |
| **A2** | pH (DFRobot SEN0161 V1.1) | A / Po | **5V** | Mạch pH phải sáng đèn; pH 0–9 ra dưới 2,6V nên nối thẳng được |
| **A3** | Để trống | | | |

Cầu phân áp: tín hiệu cảm biến → điện trở 10k → chân nhận, và từ chân nhận → điện trở 20k → GND.

**Tất cả GND nối chung** (ESP32, ADS1115, mọi cảm biến, nguồn 5V ngoài nếu có).
Thiếu GND chung, ADS1115 sẽ đọc ra số âm.

## So sánh với sơ đồ chân của nhóm (`README.md`)

| Thiết bị | Bản của Minh | Bản của nhóm |
|---|---|---|
| DS18B20 | GPIO 16 | GPIO 5 |
| Lưu lượng | GPIO 17 | GPIO 6 |
| HC-SR04 TRIG / ECHO | GPIO 14 / GPIO 5 | GPIO 12 / GPIO 13 |
| ADS A0 / A1 / A2 | TDS / Độ đục / pH | pH / TDS / Độ đục |
| I2C (ADS1115, LCD) | GPIO 8 / 9 | GPIO 8 / 9 (giống nhau) |
| Relay 1 (bơm) / Relay 2 (cảnh báo, van) | Chưa nối | GPIO 10 / GPIO 11 |

## Kiểm tra từng cảm biến

Dùng sketch test `tests/TEST_TUNG_CAM_BIEN` trên nhánh `minh-dev` (cùng sơ đồ chân này), Serial Monitor 115200, chọn "Newline":

| Gõ | Test |
|---|---|
| `0` | Tất cả |
| `1` | Dò I2C (ADS1115, LCD) |
| `2` / `3` / `4` | Độ đục / TDS / pH |
| `5` | Siêu âm |
| `6` | Điện áp thô 4 kênh ADS |
| `7` | Nhiệt độ |
| `8` | Lưu lượng |
| `duc0` | Lấy mốc nước trong cho độ đục |
| `ph686` / `ph401` | Hiệu chuẩn pH |
