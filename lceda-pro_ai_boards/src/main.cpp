// ⚡ 电小樱 · 固件示例：串口打印 + LED 闪烁
// 改完 Ctrl+Shift+B 编译；任务 PIO: Upload 烧录；PIO: Monitor 看串口
#include <Arduino.h>

#ifndef LED_BUILTIN
#define LED_BUILTIN 8
#endif

void setup() {
  Serial.begin(115200);
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.println("[BOOT] sakura board ready");
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  Serial.println("[LED] on");
  delay(500);
  digitalWrite(LED_BUILTIN, LOW);
  Serial.println("[LED] off");
  delay(500);
}
