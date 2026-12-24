# The Tab5 screen in Home Assistant

A "Naperville Weather" page in Home Assistant (HA) on **osprey** (Florida) that
looks like the Tab5 and shows the same live data.

```
 Naperville, weewx VM (.174)                    Florida, osprey
 ───────────────────────────                    ─────────────────────────────────────────────
 mosquitto-weewxrtlsdr :1883                    Mosquitto :1883
   weather/#, radar/#   ───── Tailscale ──────►   naperville/weather/#, naperville/radar/#
                          (osprey dials in,              │
                           receive only)                 ▼
 radar-web :8097                                Home Assistant
   loop.jpg  ◄──── fetched only while someone ──   sensors + radar picture
                   has the page open                     │
                                                         ▼
                                                tab5-weather-card in the browser
```

| File | Goes to on osprey |
|---|---|
| `mosquitto/bridge-naperville-weather.conf` | `~/projects/osprey-mqtt/mosquitto/config/conf.d/` |
| `packages/naperville_weather.yaml` | `<HA config>/packages/` |
| `dashboards/naperville-weather.yaml` | `<HA config>/dashboards/` |
| `www/tab5-weather-card.js` | `<HA config>/www/` |

`<HA config>` is `~/projects/homeassistant/config`. The only edit to an existing
file is one line in `configuration.yaml`, under `homeassistant:`

```yaml
  packages: !include_dir_named packages
```

## Good to know

- **Numbers** are pushed about every 10 s, whether or not the page is open. They
  are left out of HA's history database.
- **Radar:** `radar-fetch` stacks the 10 frames into one `loop.jpg` (about 1.5 MB).
  HA downloads it when a browser showing the page asks, once per new loop.
- **Clock, sunrise and sunset** are Naperville's (marked CT), not Florida's.
- **If the link drops,** the last numbers stay and the dot turns red after a
  minute, as on the Tab5.
- **Units:** the card shows US units even if HA is set to metric.
- **After editing the card,** raise `v=` in the package file, or browsers and
  Cloudflare keep serving the old one. A new `v=` needs an HA restart.
- **Another station** (Sanibel, someday): a second package file and a second
  dashboard file with their own settings. The card itself doesn't change.

## What depends on what

Nothing on the Tab5 or in ESPHome depends on Home Assistant. HA depends on four
things in Naperville. Keep these and either side can change freely:

| HA needs | Provided by |
|---|---|
| Topics `weather/...`: same names, US units | `tab5mqtt.py` in the **weewxrtlsdr** repo |
| `radar/updated`: epoch seconds, sent after the picture is written | `radar/fetch_radar.py` |
| `loop.jpg`: 600x550 frames stacked top to bottom, oldest first (any number) | `radar/fetch_radar.py` |
| weewx174 at 100.64.139.88, ports 1883 and 8097 | Tailscale, the two compose files |

The first two feed the Tab5 as well. The Tab5 layout (`config/tab5-weather.yaml`)
and the card are separate copies of one design: a change to one doesn't reach the
other. osprey runs its own copies of these files, so a push here changes nothing
there until someone installs it.

## Back out

1. Remove the `packages:` line from `configuration.yaml`, then `docker restart homeassistant`.
2. Delete `conf.d/bridge-naperville-weather.conf`, then `docker restart mosquitto`.

Rehearsed 2026-12-23 on the weewx VM with osprey's versions (HA 2026.5.3,
Mosquitto 2.0.22), its `configuration.yaml` and its broker ACL.
