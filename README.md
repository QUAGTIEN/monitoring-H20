# Trạm quan trắc nước ESP32-S3

Dashboard: https://smlabwatermonitoringsystem.vercel.app/

## Sơ đồ chân (ESP32-S3 DevKitC-1 v1.4)

| Linh kiện | Chân linh kiện | Chân ESP32-S3 | Nguồn | Mạch cần thêm |
|---|---|---|---|---|
| Nhiệt độ (DS18B20) | DATA | **GPIO 5** | 3V3 | Điện trở 4,7k giữa DATA và 3V3 |
| Lưu lượng (YF-S401) | Dây vàng | **GPIO 6** | 5V | Cầu phân áp 10k + 20k |
| LCD 2004 I2C | SDA, SCL | **GPIO 8, GPIO 9** | 5V | Nên có mạch chuyển mức 3,3V - 5V |
| GY-ADS1115 / ADS1015 | SDA, SCL | **GPIO 8, GPIO 9** | 3V3 | Chung dây với LCD. ADDR nối GND, ALRT để trống |
| Relay 1 (bơm) | IN | **GPIO 10** | 5V ngoài | Firmware chưa điều khiển |
| Relay 2 (cảnh báo, van) | IN | **GPIO 11** | 5V ngoài | Firmware chưa điều khiển |
| Siêu âm (HC-SR04) | TRIG | **GPIO 12** | 5V | Không |
| Siêu âm (HC-SR04) | ECHO | **GPIO 13** | 5V | Cầu phân áp 10k + 20k |

### Cảm biến nối vào GY-ADS1115 / ADS1015

| Chân ADS | Cảm biến | Chân cảm biến | Nguồn cảm biến | Mạch cần thêm |
|---|---|---|---|---|
| **A0** | pH (PH-4502C) | Po | 5V | Cầu phân áp 10k + 20k |
| **A1** | TDS | A | 3V3 | Không |
| **A2** | Độ đục | OUT | 5V | Cầu phân áp 10k + 20k |
| **A3** | Để trống | | | |

Tất cả dây GND nối chung với GND của ESP32-S3.

Cầu phân áp: tín hiệu cảm biến → điện trở 10k → chân nhận (GPIO hoặc A0, A2), và từ chân nhận → điện trở 20k → GND.

## Schematic

![Schematic trạm quan trắc nước](schematic.png)

Hai nhãn vàng cùng tên là cùng một dây, mọi ký hiệu GND nối chung.

## Các phần của dự án

- `tram_nuoc.ino`: firmware. Điền Wi-Fi và `DEVICE_TOKEN` ở đầu file trước khi nạp, trên GitHub các giá trị này để trống.
- `dashboard`: website.
- `supabase`: cấu trúc cơ sở dữ liệu.
- `Tram_Quan_Trac_Nuoc_AI_ESP32S3.pdf`: tài liệu dự án: linh kiện, sơ đồ chân, schematic, nguyên lý cảm biến và số liệu tham chiếu.
- `schematic.png`: schematic độ phân giải cao.
