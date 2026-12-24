# esphome

ESPHome dashboard and compiler, running in Docker on the weewx VM
(192.168.100.174). It builds the firmware for an **M5Stack Tab5** weather
dashboard that shows live napervilleweather.com data from
[weewxrtlsdr](https://github.com/jkozik/weewxrtlsdr), with a looping NWS radar.

The Tab5 is meant for checking the weather at a glance. It does not replace the official webpage, [napervilleweather.com](https://napervilleweather.com).

<img width="640" alt="tab5-screen" src="https://github.com/user-attachments/assets/d400455b-4358-4923-8dcd-b7dead4dc511" />

## TAB5 Product picture running factory firmware
<img width="1200" height="1200" alt="image" src="https://github.com/user-attachments/assets/eb5080d8-89d9-4b63-b88c-b11dfe045752" />


## Data Flow from Weather Station to TAB5

<img width="1679" height="913" alt="image" src="https://github.com/user-attachments/assets/8df189db-788c-4fff-ad02-6c20a1ee7882" />
The TAB5 gets its weather telemetry from the MQTT Broker connected to the Weewx server that collects data from the Davis Vantage Pro2.  The container weewxrtlsdr-weewx publishes the data under the topic weather.  The TAB5 gets alerted that there's a new NWS radar image from the MQTT radar topic.  It pulls 10 images from the radar-web nginx container running on the .174.  The 10 images were created by converting the NWS's radar .gif into 10 separate .jpgs.  THe TAB5 doesnt do .gif files easily.  The radar-fetch container polls the NWS API portal.  

## Development environment
From a vscode terminal, ssh into the VM running the ESPHome container.  Edit the config files.  They key one is tab5-weather.yaml.  The run the key docker exec commands to compile and upload the firmware to the Tab5 device.  Here's a high level diagram of the development environment:

<img width="1673" height="937" alt="image" src="https://github.com/user-attachments/assets/a12b6bd7-a8b7-438e-b34b-8962bf6595be" /> 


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
 │ Chrome → esptool-js      │ first flash│ ┌──────────────────────┬────────────────────────────┐  │
 └──────────────────────────┘    only    │ │                      │   72.4°F      0.38 in      │  │
                                         │ │   KLOT radar loop    │   TEMP        RAIN TODAY   │  │
                                         │ │   (10 frames)        │               0.12 in/hr   │  │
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
│   └── www/                    the frames + loop.jpg (gitignored), served by radar-web :8097
├── homeassistant/              the same screen as a Home Assistant page (see its README)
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
docker exec esphome esphome config  /project/config/tab5-weather.yaml    # validate
docker exec esphome esphome compile /project/config/tab5-weather.yaml    # build
```

## Flashing the Tab5

**First time (USB-C, from the Windows laptop).** web.esphome.io can't set up
an ESP32-P4, so use Espressif's web flasher instead:

1. In the dashboard (http://192.168.100.174:6052), open **tab5-weather → ⋮ →
   Install → Manual download → Factory format**. This saves a `.bin` to the laptop.
2. Plug the Tab5 into the laptop with USB-C, and put it in download mode: hold
   **Power** about 2 s, until the internal green LED blinks fast.
3. In Chrome or Edge, open **https://espressif.github.io/esptool-js/**, set the
   baud rate to 115200, **Connect**, then add the `.bin` at address **0x0** and
   **Program**.
4. Restart the Tab5: double-click Power (off), wait 5 s, single-click (on).

**After that (over WiFi), from the VM:**
`docker exec esphome esphome run --no-logs --device 192.168.100.124 /project/config/tab5-weather.yaml`
(build + OTA). Logs: `docker exec esphome esphome logs /project/config/tab5-weather.yaml --device 192.168.100.124`.

**Tab5 buttons:** there is only a Power button. Download mode = hold Power ~2 s until the internal green LED blinks fast. Restart = double-click Power (off), wait 5 s, single-click (on).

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

## How the Tab5 is programmed (theory of operation)

This section is a refresher for whoever opens this repo next, probably me.

### 1. YAML in, firmware out

You never write a C++ program for the Tab5. You *describe* the device in
`config/tab5-weather.yaml`, and ESPHome turns that description into a C++
program, compiles it, and sends it to the Tab5.

```
 tab5-weather.yaml        esphome (Python, in the       generated C++ project           firmware
 ─────────────────        docker container)             (config/.esphome/build/, ~870 MB) ──────────
 "there is a display,  ─► reads + validates the YAML ─► src/main.cpp  (~3,600 lines:   ─► gcc for   ─► firmware.bin
  an MQTT sensor on       picks the C++ components       one object per YAML block,      RISC-V       │ OTA over WiFi
  weather/outTemp,        it needs, writes main.cpp      settings, and your lambdas)     (the P4 is   ▼ (or USB once)
  a label on screen..."                                + ~55 ESPHome components (C++)    RISC-V)     Tab5 flash
                                                       + LVGL graphics library
                                                       + ESP-IDF (Espressif's SDK:
                                                         FreeRTOS, WiFi, drivers)
```

- **First build ~25 min, later builds 1–3 min.** The first build compiles
  ESP-IDF and LVGL from scratch. After that, only what changed is recompiled.
  Adding a new kind of component (for example `http_request` for the radar)
  or changing the ESPHome version means a long build again.
- If you want to see what a YAML block turned into, look in
  `config/.esphome/build/tab5-weather/src/main.cpp`. It's generated and
  gitignored, so never edit it.

### 2. Is there any C/C++ in here?

Yes, but only in small pieces. There are no `.cpp` or `.h` files of our own.
The YAML has about 23 **lambdas**: blocks marked `lambda: |-` whose body is
C++. ESPHome copies each body into `main.cpp` as a function. Some examples:

```yaml
  - platform: mqtt_subscribe          # declaration: ESPHome writes all the MQTT code
    id: out_temp
    topic: weather/outTemp
    on_value:                         # event: runs each time a message arrives
      - lambda: |-                    # C++ from here down
          char buf[12]; snprintf(buf, sizeof(buf), "%.1f", x);   // x = the new value
          lv_label_set_text(id(lbl_temp), buf);                    // LVGL C call
```

- `x` is the value the trigger received. Here it's a float parsed from the MQTT text.
- `id(name)` reaches any object declared in the YAML: a sensor, a global, an
  LVGL widget, an image.
- The `lv_...` functions are LVGL's ordinary C API.
- The rule of thumb: let the YAML *declare* things (hardware, network, sensors,
  widgets), and use lambdas only for the glue that the YAML can't express
  (formatting a number, choosing a color, the radar frame logic).

### 3. How it runs: one loop, driven by events

An ESPHome device is a cooperative, event-driven program. It is not a
script that runs from top to bottom.

```
 power on ─► setup(): every component starts, in a fixed order
             (I/O expanders → power to WiFi chip → display → WiFi → MQTT ...)
         ─► loop() forever, every few ms:
               for each component: component.loop()   ← WiFi, MQTT, LVGL redraw, OTA, ...
               fire any triggers that are due:
                  on_value   - an MQTT message arrived      (weather numbers, radar/updated)
                  interval   - a timer went off             (200 ms radar frame, 5 s freshness)
                  on_time    - a clock time arrived         (top of each minute: the clock)
                  on_download_finished - an image finished  (radar frame chain)
```

- Our lambdas run *inside* that loop, so they must be quick. That means no
  `delay()` and no waiting loops: a blocked loop freezes the screen and WiFi.
  Work that takes a long time, like downloading a radar frame, is started and
  then reports back through a trigger.
- **`globals:`** are variables that keep their values between events. For
  example `radar_frame`, or `last_rx_ms` (when the last reading arrived).
- **`script:`** gives a sequence of actions a name, so several triggers can
  run the same steps (for example `update_clock` and `radar_refresh`).

### 4. Tour of `tab5-weather.yaml`, top to bottom

| Group | Blocks | What they do |
|---|---|---|
| Chip and board | `esp32`, `psram`, `esp32_hosted`, `i2c`, `esp_ldo`, `pi4ioe5v6408`, `switch` | The P4 (rev v1.3, so `engineering_sample`), 32 MB PSRAM. The P4 has no radio of its own: WiFi lives on an ESP32-C6 next to it, connected over SDIO (`esp32_hosted`). The C6 gets power from an I2C I/O expander (`wifi_power`), which is why the expanders come first. |
| Network and care | `wifi`, `captive_portal`, `api`, `ota`, `safe_mode`, `logger` | Join WiFi (or start the fallback hotspot), encrypted API for logs, password-protected OTA. `safe_mode` gives a WiFi+OTA-only boot after 3 failed starts. |
| Screen hardware | `display: mipi_dsi`, `touchscreen: st7123`, `output`/`light` | The ST7121 panel on the MIPI-DSI bus (portrait 720x1280 natively), touch at I2C 0x55, backlight brightness via PWM on GPIO22. |
| Data in | `mqtt`, `sensor`/`text_sensor: mqtt_subscribe`, `time: sntp`, `sun`, `http_request`, `image: online_image` | Weather numbers from MQTT, time from the internet, sunrise/sunset computed on the device, radar frames over HTTP. |
| Logic | `globals`, `script`, `interval` | State and timers (radar animation, freshness dot, clock). |
| Screen layout | `font`, `lvgl` | Fonts, and the widget tree: every label, box and the radar image. |

### 5. One reading, end to end

```
weewx (tab5mqtt.py) ── publishes "44.4", retained ──► mosquitto ──► Tab5 MQTT client
                                                                     (subscribed at connect;
                                                                      "retained" means the
                                                                      broker re-sends the last
                                                                      value right after a reboot)
   ──► mqtt_subscribe sensor: text "44.4" → float x = 44.4
   ──► on_value lambda: format "44.4", lv_label_set_text, pick the tint color
   ──► LVGL marks just that label "dirty"; on its next pass it redraws only that rectangle
   ──► mipi_dsi driver sends those pixels to the panel
```

The other numbers work the same way. `weather/dateTime` is the heartbeat: it
stamps `last_rx_ms`. The 5-second interval turns the dot red if no heartbeat
has arrived for 60 s, or if `weather/status` says weewx is offline.

### 6. LVGL, the screen library

- **Widget tree.** The `lvgl:` block is a tree of objects (labels, `obj`
  boxes, an `image`) with x/y positions. `rotation: 90` turns the portrait
  panel sideways, so all positions are in **landscape 1280x720** coordinates.
- **Fonts are rendered at build time.** Each `font:` becomes a bitmap at one
  size, and contains only the characters listed in `glyphs`. That keeps the
  170 px temperature font small. A missing character simply doesn't draw, so
  if you add one to a big-font label, add it to `glyphs` too.
- **Two ways to change the screen at run time:** ESPHome actions
  (`lvgl.label.update`), or LVGL C calls in a lambda (`lv_label_set_text`,
  `lv_obj_set_style_text_color`, ...). This project uses the C calls.
- **Gotcha:** `align_to` (for example "°F to the right of the temperature") is
  applied **once**, when the screen is built. When a number's width changes,
  the lambda has to place it again (`lv_obj_update_layout` then
  `lv_obj_align_to`).

### 7. The radar loop on the Tab5

- The VM does the heavy lifting (see [Radar loop](#radar-loop)). It turns
  NWS's animated GIF into 10 JPEGs (with the red home dot drawn in), because
  ESPHome can't play an animated GIF from the web.
- On the Tab5, each `online_image` (`radar_f0`..`radar_f9`) is one frame
  slot. It downloads its JPEG and decodes it into a 600x550 RGB565 bitmap in
  PSRAM: about 660 KB each, about 6.6 MB in total, out of 32 MB.
- **Refresh:** a new `radar/updated` value starts the script
  `radar_refresh`, which downloads f0. Each slot's `on_download_finished`
  starts the next one. After f9, `radar_refresh_done` updates the caption and
  restarts the loop. While this runs (`radar_busy`), the screen shows a frame
  that isn't being replaced, because re-downloading a slot can move its
  memory.
- **Animation:** the 200 ms `interval` points the one `radar_img` widget at
  the next slot. `radar_hold = 7` pauses about 1.5 s on the newest frame.

### 8. Changing things

| To change... | Edit | Cost |
|---|---|---|
| Layout, colors, text, formatting | `lvgl:` / lambdas in `tab5-weather.yaml` | rebuild + OTA, about 1–3 min |
| Add a component type (new sensor kind, etc.) | new YAML block | a long rebuild, possibly 20+ min |
| Radar area, home dot, refresh rate | `radar/fetch_radar.py`, `docker-compose.yml` | `docker compose up -d --build radar-fetch`, no reflash |
| What weewx publishes | `weewxrtlsdr/data/bin/user/tab5mqtt.py` | restart weewx, no reflash |

The workflow:

1. Validate: `docker exec esphome esphome config /project/config/tab5-weather.yaml`
2. Build and install: the `esphome run ... --device 192.168.100.124` command in [Flashing](#flashing-the-tab5).
3. Watch: the `esphome logs` command. A lambda can print to these logs with
   `ESP_LOGD("tab5", "value %f", x);`.
4. If it goes wrong: `git checkout` the previous YAML and install again. If the
   Tab5 won't boot after 3 tries, `safe_mode` still accepts OTA, and the last
   resort is USB-C.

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
- **Red home dot:** `MARKER_LAT`/`MARKER_LON`/`MARKER_RADIUS` on radar-fetch in
  `docker-compose.yml`, set to the station location (41.79, -88.12). The fetcher
  draws it into every frame. To drop it, remove those lines and run
  `docker compose up -d radar-fetch`.
- **`loop.jpg`:** the same frames stacked in one picture, for the Home Assistant
  page ([homeassistant/](homeassistant/README.md)). The Tab5 doesn't use it.
- **Refresh:** NWS posts a new loop about every 5 min. The fetcher checks every
  2 min, and the Tab5 downloads it about 6 s after that.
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
| 4 | Dashboard layout (LVGL): big temp (tinted) + rain, tiles, clock, freshness dot | done 2026-12-06 |
| 5 | Radar loop (left half): radar-fetch + radar-web containers, 10 frames, home dot | done 2026-12-07 |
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
