# Sơ đồ chân — Trạm quan trắc nước (ESP32-S3)

Khớp với `tram_nuoc.ino` trên nhánh `minh-dev`. Board: **ESP32-S3 DevKitC-1**.

## 1. Bảng chân ESP32-S3

| Chân ESP32-S3 | Nối tới | Ghi chú |
|---|---|---|
| **5V** | VCC của LCD, pH, độ đục, HC-SR04, YF-S401 | Lấy từ USB (hoặc Mini-360 chỉnh đúng 5.0V) |
| **3V3** | VDD của ADS1115, VCC của DS18B20, trở kéo lên 4.7k | **Không** cấp 5V cho ADS1115 |
| **GND** | GND của **tất cả** module | GND chung, bắt buộc |
| **GPIO 5** | DS18B20 — DATA | Trở 4.7k giữa DATA và 3V3 |
| **GPIO 6** | YF-S401 — dây vàng | Qua cầu phân áp 10k/20k |
| **GPIO 7** | TDS — chân "+" | ESP32 cấp nguồn để bật/tắt TDS |
| **GPIO 8** | SDA — LCD **và** ADS1115 | Bus I2C dùng chung |
| **GPIO 9** | SCL — LCD **và** ADS1115 | Bus I2C dùng chung |
| GPIO 10 | (Relay 1 — bơm) | Để dành, chưa dùng |
| GPIO 11 | (Relay 2 — còi/van) | Để dành, chưa dùng |
| **GPIO 12** | HC-SR04 — TRIG | Nối thẳng |
| **GPIO 13** | HC-SR04 — ECHO | Qua cầu phân áp 10k/20k |

GPIO 4 không còn dùng (pH đã chuyển sang ADS1115).

## 2. Bộ đọc analog ADS1115 (địa chỉ 0x48)

| Chân ADS1115 | Nối tới |
|---|---|
| VDD | **3V3** |
| GND | GND |
| SCL | GPIO 9 |
| SDA | GPIO 8 |
| ADDR | **GND** (để có địa chỉ 0x48) |
| ALRT | Bỏ trống |
| **A0** | pH SEN0161 — chân **A** |
| **A1** | Độ đục — đầu ra **qua cầu phân áp** |
| **A2** | TDS — chân **A** |
| A3 | Bỏ trống (dự phòng) |

## 3. Từng module

### LCD 2004 I2C
| LCD | ESP32-S3 |
|---|---|
| GND | GND |
| VCC | 5V |
| SDA | GPIO 8 |
| SCL | GPIO 9 |

### Cảm biến pH DFRobot SEN0161 V1.1
| Board pH | Nối tới |
|---|---|
| + (đỏ) | 5V |
| − (đen) | GND |
| A (xanh) | ADS1115 **A0** |
| BNC | Đầu dò pH |

### Cảm biến TDS Meter V1.0
| Board TDS | Nối tới |
|---|---|
| + | **GPIO 7** (không nối 3V3) |
| − | GND |
| A | ADS1115 **A2** |
| Cổng 2 chân | Đầu dò TDS |

### Cảm biến độ đục (cấp 5V, ra tối đa ~4.5V)
| Board độ đục | Nối tới |
|---|---|
| VCC | 5V |
| GND | GND |
| OUT (A) | Cầu phân áp → ADS1115 **A1** |

### Nhiệt độ DS18B20 (đầu dò chống nước)
| Dây DS18B20 | Nối tới |
|---|---|
| Đỏ (VCC) | 3V3 |
| Đen (GND) | GND |
| Vàng (DATA) | GPIO 5, **và** trở 4.7k lên 3V3 |

### Cảm biến lưu lượng YF-S401
| Dây | Nối tới |
|---|---|
| Đỏ | 5V |
| Đen | GND |
| Vàng | Cầu phân áp → GPIO 6 |

### Cảm biến khoảng cách HC-SR04
| HC-SR04 | Nối tới |
|---|---|
| VCC | 5V |
| GND | GND |
| TRIG | GPIO 12 |
| ECHO | Cầu phân áp → GPIO 13 |

## 4. Cầu phân áp 10k / 20k (dùng 3 bộ)

Hạ tín hiệu 5V xuống ~3.3V cho ESP32 / ADS1115:

```
 Tín hiệu 5V ───[ 10kΩ ]───┬───► Chân ESP32 (hoặc ADS1115 A1)
                           │
                        [ 20kΩ ]
                           │
                          GND
```

| Dùng cho | Tín hiệu vào | Ra |
|---|---|---|
| Độ đục OUT | 0–4.5V | ADS1115 A1 (tối đa 3.0V) |
| HC-SR04 ECHO | 5V | GPIO 13 |
| YF-S401 dây vàng | 5V | GPIO 6 |

## 5. Sơ đồ tổng

```
                          ┌─────────────────────┐
              5V ─────────┤ 5V                  │
             3V3 ─────────┤ 3V3                 │
             GND ─────────┤ GND                 │
                          │                     │
  DS18B20 DATA ──┬────────┤ GPIO 5              │
     (4.7k→3V3) ─┘        │                     │
  YF-S401 vàng ─[÷]───────┤ GPIO 6              │
  TDS "+" ────────────────┤ GPIO 7              │
                          │     ESP32-S3        │
        SDA bus ──────────┤ GPIO 8              │
        SCL bus ──────────┤ GPIO 9              │
                          │                     │
  HC-SR04 TRIG ───────────┤ GPIO 12             │
  HC-SR04 ECHO ─[÷]───────┤ GPIO 13             │
                          └─────────────────────┘

  SDA/SCL bus ──┬── LCD 2004 (5V)
                └── ADS1115 (3V3, ADDR→GND)
                       ├─ A0 ◄── pH SEN0161 "A"
                       ├─ A1 ◄─[÷]── Độ đục OUT
                       └─ A2 ◄── TDS "A"

  [÷] = cầu phân áp 10k / 20k
```

## 6. Linh kiện phụ cần có

| Món | Số lượng |
|---|---|
| Điện trở 4.7kΩ | 1 |
| Điện trở 10kΩ | 3 |
| Điện trở 20kΩ | 3 |
| Breadboard + dây cắm | 1 bộ |

## 7. Thứ tự lắp và kiểm tra (Serial Monitor 115200)

1. **LCD** → thấy dòng `[LCD] Dia chi 0x27` (hoặc 0x3F).
2. **ADS1115** → thấy `[ADS] Tim thay ADS1115 tai 0x48`.
3. **DS18B20** → thấy `[DS18B20] Tim thay 1 cam bien`, nhiệt độ hợp lý.
4. **pH** → ngâm vào nước máy, pH khoảng 6.5–8. Hiệu chuẩn bằng lệnh `ph686`, `ph401`.
5. **TDS** → nước máy khoảng 100–400 ppm, không khí = 0.
6. **Độ đục** → ngâm nước trong, gõ `duc0`; nước pha sữa/đất phải tăng số NTU.
7. **HC-SR04**, **YF-S401** → khoảng cách đúng, thổi/cho nước chảy qua thấy lưu lượng > 0.

## 8. Những lỗi hay gặp

| Hiện tượng | Kiểm tra |
|---|---|
| ESP32 tự reset khi cắm module | Nguồn yếu hoặc chạm 5V–GND |
| `[ADS] KHONG thay ADS1115` | VDD phải là 3V3, ADDR nối GND, SDA/SCL đúng chân |
| pH = `LOI` | Dây A0 lỏng, hoặc pH > ~11.5 (vượt 3.3V) |
| Nhiệt độ = `LOI` | Thiếu trở 4.7k, hoặc dây DATA lỏng |
| TDS luôn = 0 | Dây GPIO 7 → "+" của TDS, đầu dò chưa ngập nước |
| Khoảng cách = `LOI` | Thiếu cầu phân áp ở ECHO, hoặc vật quá gần (< 2 cm) |
