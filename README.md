# Trạm quan trắc nước ESP32-S3

Dashboard: https://smlabwatermonitoringsystem.vercel.app/

## Sơ đồ chân (ESP32-S3 DevKitC-1 v1.4)

Chi tiết và cách test từng cảm biến: [SO_DO_CHAN_MINH.md](SO_DO_CHAN_MINH.md).

| Linh kiện | Chân linh kiện | Chân ESP32-S3 | Nguồn | Mạch cần thêm |
|---|---|---|---|---|
| Nhiệt độ (DS18B20) | DATA | **GPIO 16** | 3V3 | Điện trở 4,7k giữa DATA và 3V3 |
| Lưu lượng (YF-S401) | Dây vàng | **GPIO 17** | 5V | Cầu phân áp 10k + 20k |
| LCD 2004 I2C | SDA, SCL | **GPIO 8, GPIO 9** | 5V | Nên có mạch chuyển mức 3,3V - 5V |
| GY-ADS1115 / ADS1015 | SDA, SCL | **GPIO 8, GPIO 9** | 3V3 | Chung dây với LCD. ADDR nối GND, ALRT để trống |
| Relay 1 (bơm) | IN | **GPIO 10** | 5V ngoài | Firmware chưa điều khiển |
| Relay 2 (cảnh báo, van) | IN | **GPIO 11** | 5V ngoài | Firmware chưa điều khiển |
| Siêu âm (HC-SR04) | TRIG | **GPIO 14** | 5V | Không |
| Siêu âm (HC-SR04) | ECHO | **GPIO 5** | 5V | Cầu phân áp 10k + 20k |

### Cảm biến nối vào GY-ADS1115 / ADS1015

| Chân ADS | Cảm biến | Chân cảm biến | Nguồn cảm biến | Mạch cần thêm |
|---|---|---|---|---|
| **A0** | TDS (V1.0) | A | 3V3 | Không |
| **A1** | Độ đục (LGZD) | A | 3V3 | Không. Nếu cấp 5V thì bắt buộc cầu phân áp 10k + 20k |
| **A2** | pH (DFRobot SEN0161) | A / Po | 5V | Không, chỉ đo nước pH dưới 9 |
| **A3** | Để trống | | | |

Tất cả dây GND nối chung với GND của ESP32-S3.

Cầu phân áp: tín hiệu cảm biến → điện trở 10k → chân nhận, và từ chân nhận → điện trở 20k → GND.

## Schematic

![Schematic trạm quan trắc nước](schematic.png)

Hai nhãn vàng cùng tên là cùng một dây, mọi ký hiệu GND nối chung.

## Các phần của dự án

- `tram_nuoc.ino`: firmware chính, chỉ cần một file này. Điền Wi-Fi và `DEVICE_TOKEN` ở đầu file trước khi nạp, trên GitHub các giá trị này để trống.
- `tests`: code test từng cảm biến.
  - `TEST_TUNG_CAM_BIEN`: test từng cảm biến hoặc tất cả, đúng sơ đồ chân ở trên. Đổi tên `secrets.example.h` thành `secrets.h` trước khi biên dịch.
  - `TEST_PH`: chỉ pH, đúng sơ đồ chân ở trên.
  - `TEST_TURBIDITY`: chỉ độ đục, nối thẳng vào **GPIO 2**, không qua ADS1115.
  - `TEST_SENSORS`: dùng **sơ đồ chân cũ** (pH A0, TDS A1, độ đục A2, DS18B20 GPIO 5), phải nối lại dây theo đầu file khi chạy.
- `dashboard`: website.
- `supabase`: cấu trúc cơ sở dữ liệu.
- `Tram_Quan_Trac_Nuoc_AI_ESP32S3.pdf`: tài liệu dự án: linh kiện, sơ đồ chân, schematic, nguyên lý cảm biến và số liệu tham chiếu. **Phần sơ đồ chân và schematic trong PDF là bản cũ**, khi nối dây hãy theo README này.
- `schematic.png`: schematic độ phân giải cao.
