"""
fetch_radar.py -- keep the NWS KLOT radar loop split into JPEG frames for the
M5Stack Tab5 dashboard.

Every CHECK_SECONDS it asks radar.weather.gov for the KLOT loop GIF with a
conditional GET (ETag), so nothing is downloaded unless NWS has a new loop.
On a new loop it writes frame0.jpg (oldest) .. frameN-1.jpg (newest) into
OUT_DIR, each atomically (temp file + rename) so the web server never serves a
half-written frame, then publishes retained MQTT messages:

    radar/updated   epoch seconds of the loop (its Last-Modified header)
    radar/frames    number of frames written
    radar/status    online / offline (last will)

The Tab5 re-downloads the frames when radar/updated changes.

It also writes loop.jpg: the same frames stacked top to bottom in one picture,
oldest first, for the Home Assistant dashboard (../homeassistant). One file
means Home Assistant can never show a mix of old and new frames. The Tab5
doesn't use it, and a failure writing it never holds up the Tab5's frames.

If MARKER_LAT and MARKER_LON are set, a small red dot (white rim) is drawn at
that spot on every frame. The pixel position comes from a linear fit of the
KLOT "standard" image (600x550), measured 2026-12-07 against the IL/WI line
(42.4945 N, y=169), the IN/MI line (41.7597 N, y=263), the west edge of DuPage
County (88.263 W, x=275) and the IL/IN line (87.525 W, x=377.5). Good to about
1-2 px over the Chicago area. Leave either one unset to skip the dot.
"""

import email.utils
import io
import logging
import os
import time
import urllib.error
import urllib.request

import paho.mqtt.client as mqtt
from PIL import Image, ImageDraw

URL = os.environ.get("RADAR_URL", "https://radar.weather.gov/ridge/standard/KLOT_loop.gif")
OUT_DIR = os.environ.get("OUT_DIR", "/www")
CHECK_SECONDS = int(os.environ.get("CHECK_SECONDS", "120"))
MAX_FRAMES = int(os.environ.get("MAX_FRAMES", "10"))
MQTT_HOST = os.environ.get("MQTT_HOST", "192.168.100.174")
MQTT_PORT = int(os.environ.get("MQTT_PORT", "1883"))
USER_AGENT = "tab5-radar-fetch/1.0 (home weather display; https://napervilleweather.com)"
MARKER_LAT = os.environ.get("MARKER_LAT")
MARKER_LON = os.environ.get("MARKER_LON")
MARKER_RADIUS = int(os.environ.get("MARKER_RADIUS", "4"))


def marker_xy():
    """Pixel position of MARKER_LAT/LON on the KLOT standard image, or None."""
    if not (MARKER_LAT and MARKER_LON):
        return None
    lat, lon = float(MARKER_LAT), float(MARKER_LON)
    x = 275 + (lon + 88.263) * 138.6
    y = 263 - (lat - 41.7597) * 128.0
    return round(x), round(y)

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("radar")


def mqtt_client():
    c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="tab5-radar-fetch")
    c.will_set("radar/status", "offline", retain=True)
    c.on_connect = lambda cl, u, f, rc, p: cl.publish("radar/status", "online", retain=True)
    c.connect_async(MQTT_HOST, MQTT_PORT, keepalive=60)
    c.loop_start()   # reconnects by itself
    return c


def fetch(etag):
    """Return (gif_bytes, etag, last_modified_epoch), or None if unchanged."""
    req = urllib.request.Request(URL, headers={"User-Agent": USER_AGENT})
    if etag:
        req.add_header("If-None-Match", etag)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            data = r.read()
            lm = r.headers.get("Last-Modified")
            ts = int(email.utils.parsedate_to_datetime(lm).timestamp()) if lm else int(time.time())
            return data, r.headers.get("ETag"), ts
    except urllib.error.HTTPError as e:
        if e.code == 304:
            return None
        raise


def write_frames(gif_bytes, marker=None):
    im = Image.open(io.BytesIO(gif_bytes))
    n = min(im.n_frames, MAX_FRAMES)
    first = im.n_frames - n          # keep the newest n frames
    frames = []
    for out_i, src_i in enumerate(range(first, im.n_frames)):
        im.seek(src_i)
        frame = im.convert("RGB")
        if marker:
            x, y, r = marker[0], marker[1], MARKER_RADIUS
            ImageDraw.Draw(frame).ellipse((x - r, y - r, x + r, y + r),
                                          fill=(255, 0, 0), outline=(255, 255, 255), width=2)
        tmp = os.path.join(OUT_DIR, f".frame{out_i}.tmp")
        # baseline (not progressive) JPEG: ESPHome decodes it while downloading
        frame.save(tmp, "JPEG", quality=85, optimize=True, progressive=False)
        os.replace(tmp, os.path.join(OUT_DIR, f"frame{out_i}.jpg"))
        frames.append(frame)
    try:
        write_strip(frames)
    except Exception as e:           # never hold up the Tab5's frames
        log.warning("loop.jpg not written: %s", e)
    return n


def write_strip(frames):
    """loop.jpg: all frames in one picture, oldest on top."""
    w, h = frames[0].size
    strip = Image.new("RGB", (w, h * len(frames)))
    for i, frame in enumerate(frames):
        strip.paste(frame, (0, i * h))
    tmp = os.path.join(OUT_DIR, ".loop.tmp")
    strip.save(tmp, "JPEG", quality=85, optimize=True)
    os.replace(tmp, os.path.join(OUT_DIR, "loop.jpg"))


def main():
    client = mqtt_client()
    etag = None
    last_ts = None
    marker = marker_xy()
    log.info("watching %s every %ss -> %s; marker at %s", URL, CHECK_SECONDS, OUT_DIR, marker)
    while True:
        try:
            got = fetch(etag)
            if got is None:
                log.debug("unchanged")
            else:
                data, etag, ts = got
                if ts == last_ts:
                    # NWS's servers don't all share one ETag: same loop, new ETag
                    log.debug("same loop (%s), different ETag; skipped", ts)
                    time.sleep(CHECK_SECONDS)
                    continue
                last_ts = ts
                n = write_frames(data, marker)
                client.publish("radar/frames", str(n), retain=True)
                client.publish("radar/updated", str(ts), retain=True)
                log.info("new loop: %d frames, %d bytes, loop time %s", n, len(data),
                         time.strftime("%H:%M:%S", time.localtime(ts)))
        except Exception as e:      # network/NWS hiccup: try again next cycle
            log.warning("fetch failed: %s", e)
        time.sleep(CHECK_SECONDS)


if __name__ == "__main__":
    main()
