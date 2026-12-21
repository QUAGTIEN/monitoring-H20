// Tu dong sinh boi software/ai/train_model.py - KHONG sua tay.
// Cay quyet dinh, do sau 4, 13 la. Du lieu: Kenya water quality (CC BY 4.0).
#pragma once

enum WaterClass { WATER_UONG_DUOC = 0, WATER_SINH_HOAT = 1, WATER_TUOI_TIEU = 2, WATER_O_NHIEM = 3 };

static const char* const WATER_CLASS_NAME[4] = {"UONG DUOC", "SINH HOAT", "TUOI TIEU", "O NHIEM"};

// Dau vao: pH, TDS (ppm), do duc (NTU), nhiet do (do C). Tra ve 0-3, confidence la % mau train cung la.
// Thieu so do nao (NAN) thi nen bo qua phan loai o phia goi ham.
static inline int water_classify(float ph, float tds, float ntu, float temp, float* confidence) {
  (void)temp;
  if (ntu <= 2.0050f) {
    if (ntu <= 1.0050f) {
      if (tds <= 303.4500f) {
        if (ph <= 6.6350f) {
          *confidence = 100.0f; return 0;  // UONG_DUOC
        } else {
          *confidence = 100.0f; return 0;  // UONG_DUOC
        }
      } else {
        if (tds <= 411.9500f) {
          *confidence = 100.0f; return 1;  // SINH_HOAT
        } else {
          *confidence = 100.0f; return 1;  // SINH_HOAT
        }
      }
    } else {
      *confidence = 100.0f; return 1;  // SINH_HOAT
    }
  } else {
    if (ph <= 8.2850f) {
      if (tds <= 1999.7000f) {
        if (ntu <= 49.9350f) {
          *confidence = 100.0f; return 2;  // TUOI_TIEU
        } else {
          *confidence = 100.0f; return 3;  // O_NHIEM
        }
      } else {
        if (tds <= 2015.7500f) {
          *confidence = 100.0f; return 3;  // O_NHIEM
        } else {
          *confidence = 100.0f; return 3;  // O_NHIEM
        }
      }
    } else {
      if (ph <= 9.0050f) {
        if (tds <= 1999.9000f) {
          *confidence = 100.0f; return 2;  // TUOI_TIEU
        } else {
          *confidence = 100.0f; return 3;  // O_NHIEM
        }
      } else {
        if (ntu <= 6.7750f) {
          *confidence = 100.0f; return 3;  // O_NHIEM
        } else {
          *confidence = 100.0f; return 3;  // O_NHIEM
        }
      }
    }
  }
}
