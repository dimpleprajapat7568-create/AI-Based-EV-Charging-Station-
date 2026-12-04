#include <SPI.h>
#include <MFRC522.h>
#include <Adafruit_GFX.h>
#include <Adafruit_ST7789.h>

// RFID
#define SS_PIN 4
#define RST_PIN 3
MFRC522 mfrc522(SS_PIN, RST_PIN);

// TFT
#define TFT_CS   10
#define TFT_RST  8
#define TFT_DC   9
Adafruit_ST7789 tft = Adafruit_ST7789(TFT_CS, TFT_DC, TFT_RST);

// Other pins
#define RELAY     5
#define IR_SENSOR 7

bool charging = false;
bool vehiclePresent = false;
float energy = 0.00;
String storedUID = "";

void setup() {
  Serial.begin(9600);
  SPI.begin();
  mfrc522.PCD_Init();
  pinMode(RELAY, OUTPUT);
  digitalWrite(RELAY, HIGH);
  pinMode(IR_SENSOR, INPUT_PULLUP);
  tft.init(240, 320);
  tft.setRotation(1);
  Serial.println("SYSTEM_READY");
  showWaiting();
}0

void loop() {

  // ---- Listen for remote commands from website ----
  if (Serial.available()) {
    String cmd = Serial.readStringUntil('\n');
    cmd.trim();
    if (cmd == "CMD_START") {
      if (!charging) {
        startCharging();
      }
    } else if (cmd == "CMD_STOP") {
      if (charging) {
        stopCharging();
        showStopped();
      }
    }
  }

  // ---- IR Sensor ----
  int ir = digitalRead(IR_SENSOR);

  if (ir == HIGH) {
    if (vehiclePresent) {
      vehiclePresent = false;
      Serial.println("VEHICLE_REMOVED");
    }
    stopCharging();
    showWaiting();
    return;
  }

  if (!vehiclePresent) {
    vehiclePresent = true;
    Serial.println("VEHICLE_DETECTED");
  }

  if (!charging) {
    showScan();
  }

  // ---- RFID Scan ----
  if (!mfrc522.PICC_IsNewCardPresent()) return;
  if (!mfrc522.PICC_ReadCardSerial()) return;

  String uid = "";
  for (byte i = 0; i < mfrc522.uid.size; i++) {
    uid += String(mfrc522.uid.uidByte[i], HEX);
  }

  Serial.print("CARD_SCANNED:");
  Serial.println(uid);

  if (storedUID == "") {
    storedUID = uid;
    Serial.println("CARD_REGISTERED");
  }

  if (uid == storedUID) {
    if (!charging) {
      Serial.println("ACCESS_GRANTED");
      startCharging();
    } else {
      Serial.println("ACCESS_GRANTED");
      stopCharging();
      showStopped();
    }
    delay(1000);
  } else {
    Serial.println("ACCESS_DENIED");
    showDenied();
    delay(2000);
  }

  // ---- While charging: update display and send data ----
  if (charging) {
    energy += 0.001;

    Serial.print("DATA:230,2.0,0.46,");
    Serial.println(energy, 3);

    tft.fillScreen(ST77XX_GREEN);
    tft.setTextColor(ST77XX_BLACK);
    tft.setTextSize(2);
    tft.setCursor(20, 20);
    tft.print("EV CHARGING");
    tft.setCursor(20, 70);
    tft.print("Voltage: 230V");
    tft.setCursor(20, 100);
    tft.print("Current: 2.0A");
    tft.setCursor(20, 130);
    tft.print("Power: 460W");
    tft.setCursor(20, 160);
    tft.print("Energy: ");
    tft.print(energy, 3);
    tft.print(" kWh");
    delay(1000);
  }
}

void startCharging() {
  charging = true;
  digitalWrite(RELAY, LOW);
  Serial.println("CHARGING_STARTED");
}

void stopCharging() {
  if (charging) {
    Serial.println("CHARGING_STOPPED");
  }
  charging = false;
  digitalWrite(RELAY, HIGH);
}

void showWaiting() {
  tft.fillScreen(ST77XX_BLACK);
  tft.setTextColor(ST77XX_WHITE);
  tft.setTextSize(2);
  tft.setCursor(20, 120);
  tft.print("Waiting Vehicle");
}

void showScan() {
  tft.fillScreen(ST77XX_BLUE);
  tft.setTextColor(ST77XX_WHITE);
  tft.setTextSize(2);
  tft.setCursor(40, 120);
  tft.print("Scan to Start");
}

void showStopped() {
  tft.fillScreen(ST77XX_RED);
  tft.setTextColor(ST77XX_WHITE);
  tft.setTextSize(2);
  tft.setCursor(40, 120);
  tft.print("Charging Stopped");
}

void showDenied() {
  tft.fillScreen(ST77XX_RED);
  tft.setTextColor(ST77XX_WHITE);
  tft.setTextSize(2);
  tft.setCursor(40, 120);
  tft.print("Access Denied");
}
