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
"""

import email.utils
import io
import logging
import os
import time
import urllib.error
import urllib.request

import paho.mqtt.client as mqtt
from PIL import Image

URL = os.environ.get("RADAR_URL", "https://radar.weather.gov/ridge/standard/KLOT_loop.gif")
OUT_DIR = os.environ.get("OUT_DIR", "/www")
CHECK_SECONDS = int(os.environ.get("CHECK_SECONDS", "120"))
MAX_FRAMES = int(os.environ.get("MAX_FRAMES", "10"))
MQTT_HOST = os.environ.get("MQTT_HOST", "192.168.100.174")
MQTT_PORT = int(os.environ.get("MQTT_PORT", "1883"))
USER_AGENT = "tab5-radar-fetch/1.0 (home weather display)"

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


def write_frames(gif_bytes):
    im = Image.open(io.BytesIO(gif_bytes))
    n = min(im.n_frames, MAX_FRAMES)
    first = im.n_frames - n          # keep the newest n frames
    for out_i, src_i in enumerate(range(first, im.n_frames)):
        im.seek(src_i)
        frame = im.convert("RGB")
        tmp = os.path.join(OUT_DIR, f".frame{out_i}.tmp")
        # baseline (not progressive) JPEG: ESPHome decodes it while downloading
        frame.save(tmp, "JPEG", quality=85, optimize=True, progressive=False)
        os.replace(tmp, os.path.join(OUT_DIR, f"frame{out_i}.jpg"))
    return n


def main():
    client = mqtt_client()
    etag = None
    last_ts = None
    log.info("watching %s every %ss -> %s", URL, CHECK_SECONDS, OUT_DIR)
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
                n = write_frames(data)
                client.publish("radar/frames", str(n), retain=True)
                client.publish("radar/updated", str(ts), retain=True)
                log.info("new loop: %d frames, %d bytes, loop time %s", n, len(data),
                         time.strftime("%H:%M:%S", time.localtime(ts)))
        except Exception as e:      # network/NWS hiccup: try again next cycle
            log.warning("fetch failed: %s", e)
        time.sleep(CHECK_SECONDS)


if __name__ == "__main__":
    main()
