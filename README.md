# esphome

ESPHome dashboard and compiler, running in Docker on the weewx VM
(192.168.100.174). It builds the firmware for an **M5Stack Tab5** weather
dashboard that shows live napervilleweather.com data from
[weewxrtlsdr](https://github.com/jkozik/weewxrtlsdr), with a looping NWS radar.

The Tab5 is meant for checking the weather at a glance. It does not replace a phone.

## Block diagram

```
 Naperville backyard                         weewx VM 192.168.100.174 (Docker)
 ───────────────────                         ──────────────────────────────────────────────────────
                                             ┌─ weewxrtlsdr project ───────────────────────────────┐
 ┌──────────────┐  915 MHz   ┌──────────┐    │ ┌────────────────┐  LOOP   ┌─────────────────────┐ │
 │ Davis ISS    │ ─────────► │ RTL-SDR  │ ──►│ │ weewx-rtldavis │ ──────► │ mosquitto-weewxrtlsdr│ │
 │ (temp, rain, │   radio    │ USB      │    │ │ (weewx 5.5)    │ weather/│ :1883 (LAN only)    │ │
 │  wind, ...)  │            │ dongle   │    │ │ + MQTT publish │  topics └──────────┬──────────┘ │
 └──────────────┘            └──────────┘    │ └───────▲────────┘                    │            │
                                             │         │ m5-env3/... topics         │            │
 ┌──────────────┐  WiFi / MQTT               │         └────────────────────────────┤            │
 │ M5StickC     │ ──────────────────────────►│──────────────────────────────────────┘            │
 │ ENV III      │  indoor T/H/P              └─────────────────────────────────────┬──────────────┘
 └──────────────┘                                                                   │ MQTT (retained)
                                             ┌─ esphome project (this repo) ───────┼──────────────┐
 ┌──────────────┐  https, every ~5 min       │ ┌───────────────┐   ┌──────────────┐ │              │
 │ NWS radar    │ ──────────────────────────►│ │ radar fetcher │──►│ radar web    │ │  (Phase 5)   │
 │ KLOT loop    │                            │ │ GIF → frames  │   │ server (LAN) │ │              │
 └──────────────┘                            │ └───────────────┘   └──────┬───────┘ │              │
                                             │ ┌───────────────────┐      │         │              │
                                             │ │ esphome container │      │         │              │
                                             │ │ dashboard :6052   │      │         │              │
                                             │ │ compiles firmware │      │         │              │
                                             │ └────┬─────────┬────┘      │         │              │
                                             └──────┼─────────┼───────────┼─────────┼──────────────┘
                     factory .bin download (once)   │         │ OTA       │ HTTP    │
                ┌───────────────────────────────────┘         │ (WiFi)    │ frames  │
                ▼                                             ▼           ▼         ▼
 ┌──────────────────────────┐   USB-C    ┌───────────────────────────────────────────────────────┐
 │ Windows 11 laptop        │ ─────────► │ M5Stack Tab5 (ESP32-P4 + C6 WiFi), landscape 1280x720  │
 │ Chrome → web.esphome.io  │ first flash│ ┌──────────────────────┬────────────────────────────┐  │
 └──────────────────────────┘    only    │ │                      │   72.4°F      0.38 in      │  │
                                         │ │   KLOT radar loop    │   TEMP        RAIN TODAY   │  │
                                         │ │   (8 frames)         │               0.12 in/hr   │  │
                                         │ │                      │ wind 8 mph  hum 64%        │  │
                                         │ │                      │ baro 30.02 ▲  in 70.1°F    │  │
                                         │ │                      │ ☀ 7:02a  ☾ 4:22p  ● 2:31p  │  │
                                         │ └──────────────────────┴────────────────────────────┘  │
                                         └───────────────────────────────────────────────────────┘
```

## Layout

```
esphome/
├── docker-compose.yml          esphome/esphome (pinned tag), host network, 1.5-CPU cap
├── config/
│   ├── tab5-weather.yaml       Tab5 firmware definition (the dashboard)
│   ├── tab5-diag.yaml          diagnostic build: no display, I2C scan + WiFi/OTA
│   ├── secrets.yaml            WiFi/OTA/API secrets  (gitignored, chmod 600)
│   └── secrets.yaml.example    template
├── radar/
│   ├── Dockerfile              python + pillow + paho-mqtt
│   ├── fetch_radar.py          NWS KLOT loop GIF -> frame0..9.jpg, MQTT radar/*
│   └── www/                    the frames (gitignored), served by radar-web :8097
└── README.md
```

## Running

```bash
cd ~/projects/esphome
docker compose up -d            # dashboard at http://192.168.100.174:6052
docker logs -f esphome
```

Command-line build, without the dashboard:

```bash
docker exec esphome esphome config  /config/tab5-weather.yaml    # validate
docker exec esphome esphome compile /config/tab5-weather.yaml    # build
```

## Flashing the Tab5

**First time (USB-C, from the Windows laptop).** The dashboard runs over plain
http, and browsers only allow USB (Web Serial) access from https pages. So:

1. In the dashboard (http://192.168.100.174:6052), open **tab5-weather → Install →
   Manual download → Factory format**. This saves a `.bin` to the laptop.
2. Plug the Tab5 into the laptop with USB-C.
3. In Chrome or Edge, open **https://web.esphome.io → Connect**, pick the Tab5's
   USB port, then **Install** and choose the `.bin`.
   - If it won't connect, put the Tab5 in download mode. Hold the **BOOT** button
     (on the side), tap **RESET**, then let go of BOOT.

**After that (over WiFi), from the VM:**
`docker exec esphome esphome run --no-logs --device 192.168.100.124 /project/config/tab5-weather.yaml`
(build + OTA). Logs: `docker exec esphome esphome logs /project/config/tab5-weather.yaml --device 192.168.100.124`.

**Tab5 buttons:** there is only a Power button. Download mode = hold Power ~2 s until the internal green LED blinks fast. Restart = double-click Power (off), wait 5 s, single-click (on). Flash with https://espressif.github.io/esptool-js/ at address `0x0` (web.esphome.io has no P4 support for "prepare").

**Safe mode:** after 3 boots that never finish starting (e.g. a display hang + power cycles) it boots WiFi + OTA only for 5 minutes.

## Tab5 hardware revision

**This unit (delivered 2026-11-18):** display chip **ST7121** (printed on the back label), ESP32-P4 chip revision **v1.3** (so `engineering_sample: true`), touch controller at I2C 0x55. IP 192.168.100.124.

Tab5 units made after 2025-10-14 use one **ST7123** (or ST7121) chip for both the
display and touch. Units made before then use ILI9881C + GT911. The chip name is
printed on the label on the back, above the Espressif logo.

| Symptom                        | Fix in `tab5-weather.yaml`                         |
|--------------------------------|----------------------------------------------------|
| Touch works, screen stays black | `model: M5STACK-TAB5-ST7121` (instead of ST7123)  |
| Touch driver logs an error      | Older unit: `model: M5STACK-TAB5` + `platform: gt911` touchscreen |

## Data sources

| Shown on Tab5              | Source                                                     |
|----------------------------|------------------------------------------------------------|
| Outside temp (big)         | weewxrtlsdr MQTT `weather/...` (Phase 1)                   |
| Rain today (big), rate     | weewxrtlsdr MQTT                                           |
| Wind, humidity, barometer + trend | weewxrtlsdr MQTT                                    |
| Indoor temp                | weewxrtlsdr MQTT (originally from m5-env3)                 |
| Sunrise / sunset           | computed on the Tab5 (ESPHome `sun` component), no network |
| Radar loop                 | NWS KLOT, frames served on the LAN (Phase 5, see below)    |

## Radar loop

```
 radar.weather.gov                radar-fetch (container)               radar-web :8097      Tab5
 KLOT_loop.gif  ── every 2 min ─► conditional GET (ETag): only     ──►  frame0..9.jpg  ──►  10 online_image
 600x550, 10 frames  (only if     new loops are downloaded;             (nginx, LAN)        slots, played at
 changed)                         split -> baseline JPEGs, written                          200 ms/frame,
                                  atomically                                                1.5 s on newest
                                        │ MQTT (retained)                                     ▲
                                        └── radar/updated (loop epoch), radar/frames ────────┘ triggers download
```

- The Tab5 downloads the frames one after another, only when `radar/updated`
  changes. While they download, the animation pauses on a frame that isn't
  being replaced, because re-downloading a frame can move its memory.
- The caption under the radar reads "NWS loop of h:mm". It turns orange if the
  loop on screen is more than 20 minutes old. Each frame also has the NWS
  timestamp (UTC and CST) printed in its bottom-right corner.
- Check it from the VM: `docker logs radar-fetch`, and
  `curl -I http://192.168.100.174:8097/frame9.jpg`.
- **Back out:** `docker compose stop radar-fetch radar-web`. The Tab5 keeps
  showing the last loop it downloaded. After a reboot it shows "loading
  radar..." instead.

## Phases

| # | What                                                            | Status |
|---|-----------------------------------------------------------------|--------|
| 0 | Confirm ESPHome supports the Tab5 (2026.11.x: ST7123/ST7121 models) | done |
| 1 | weewxrtlsdr publishes weather to MQTT (tab5mqtt service)         | live (branch feature/tab5-mqtt) |
| 2 | This project: ESPHome container                                   | done |
| 3 | Tab5 "hello world": display, touch, WiFi, outTemp + dayRain via MQTT | flashed; ST7121 panel, OTA working |
| 4 | Dashboard layout (LVGL): big temp (tinted) + rain, tiles, clock, freshness dot | first version installed 2026-12-06 |
| 5 | Radar loop (left half): radar-fetch + radar-web containers, 10 frames | built 2026-12-06 |
| 6 | Later: swipe to a forecast page                                   | |

## Rollback

This project is separate from everything else. Nothing in weewxrtlsdr, weewx51 or
weewxscwvue depends on it.

- **Remove entirely:** `docker compose down -v` (`-v` also deletes the toolchain
  cache volume), then delete the folder.
- **Bad ESPHome upgrade:** set the old image tag back in `docker-compose.yml`,
  then run `docker compose up -d`.
- **Bad firmware on the Tab5:** go back to the previous commit of
  `tab5-weather.yaml` and install wirelessly again. If the Tab5 won't boot or join
  WiFi, reflash it over USB-C (see above).
- **Fallback hotspot:** if the Tab5 can't reach your WiFi, it starts a hotspot
  called "Tab5-Weather Fallback". Its password is the OTA password in
  secrets.yaml.

## Links

- Tab5 device page: https://devices.esphome.io/devices/m5stack-tab5/
- mipi_dsi display: https://esphome.io/components/display/mipi_dsi/
- ST7123 touch: https://esphome.io/components/touchscreen/st7123/
- esp32_hosted (C6 WiFi): https://esphome.io/components/esp32_hosted/
- online_image: https://esphome.io/components/online_image/
- LVGL: https://esphome.io/components/lvgl/
