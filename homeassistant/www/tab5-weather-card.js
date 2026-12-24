/*
 * tab5-weather-card: the M5Stack Tab5 weather screen as a Home Assistant card.
 *
 * Copies the layout of ../../config/tab5-weather.yaml (landscape 1280x720:
 * radar loop on the left, numbers on the right) and scales it to fit. In a
 * narrow window or on a phone the two halves stack.
 *
 * No dependencies and no build step. Everything site-specific is a setting in
 * the dashboard YAML (see ../dashboards/naperville-weather.yaml).
 *
 * The numbers arrive through Home Assistant's own live connection. The radar
 * picture (loop.jpg: every frame stacked top to bottom, oldest first) is
 * requested only while this card is on screen, once per new NWS loop.
 */
const VERSION = "1.0.0";
const FRAME_MS = 200;          // same timing as the Tab5
const HOLD_TICKS = 7;          // extra ticks on the newest frame (about 1.5 s)
const RADAR_OLD_S = 20 * 60;   // caption turns orange after this
const RADAR_RETRY_MS = 60000;
const FRAME_W = 600, FRAME_H = 550;

const DEFAULTS = {
  title: "Naperville",
  radar_title: "KLOT RADAR",
  time_zone: "America/Chicago",
  clock_suffix: "",
  latitude: 41.79,
  longitude: -88.12,
  stale_seconds: 60,
  entities: {},
};

const STYLE = `
  :host { display: block; height: 100%; }
  .wrap { position: relative; width: 100%; background: #0E1621; overflow: hidden;
          font-family: Roboto, "Helvetica Neue", Arial, sans-serif; }
  .panel { position: absolute; width: 640px; height: 720px; transform-origin: 0 0; }
  .panel > * { position: absolute; white-space: nowrap; }
  .label { font-size: 20px; font-weight: 500; letter-spacing: 2px; color: #8899AA; }
  .value { font-size: 40px; font-weight: 500; color: #E8EEF4; }
  .head  { font-size: 24px; color: #A0B4C8; }
  .mid   { font-size: 28px; color: #81D4FA; }
  .big   { display: flex; align-items: flex-start; }
  .temp  { font-size: 170px; font-weight: 500; color: #FFFFFF; }
  .temp .unit { font-size: 56px; font-weight: 400; margin: 28px 0 0 6px; }
  .rain  { font-size: 110px; font-weight: 500; color: #4FC3F7; align-items: flex-end; }
  .rain .unit { font-size: 28px; font-weight: 400; color: #81D4FA; margin: 0 0 20px 6px; }
  .big, .value, .label, .head { line-height: 1.172; }
  .rule  { left: 30px; width: 590px; height: 2px; background: #22303F; }
  .radar { left: 18px; top: 48px; width: 600px; height: 550px; overflow: hidden;
           background: #0A1018; border: 2px solid #22303F; border-radius: 6px; }
  .radar img { position: absolute; left: 0; top: 0; width: 600px; display: none; }
  .radar .wait { position: absolute; inset: 0; display: flex; align-items: center;
                 justify-content: center; font-size: 28px; color: #4A5A6A; }
  .caption { font-size: 20px; font-weight: 500; color: #6A7A8A; }
  .credit  { font-size: 16px; color: #4A5A6A; }
  .baro  { display: flex; align-items: center; }
  .baro svg { width: 28px; height: 28px; margin-left: 8px; }
  .fresh { right: 20px; bottom: 14px; display: flex; align-items: center;
           font-size: 20px; font-weight: 500; color: #8899AA; }
  .dot   { width: 14px; height: 14px; border-radius: 7px; margin-right: 10px; background: #FF4D4D; }
`;

const BODY = `
  <div class="wrap">
    <div class="panel" id="left">
      <div class="label" id="radar_title" style="left:20px;top:12px"></div>
      <div class="radar"><img id="strip" alt="NWS radar loop"><div class="wait" id="wait">loading radar...</div></div>
      <div class="caption" id="caption" style="left:20px;top:612px">waiting for radar</div>
      <div class="credit" style="left:20px;top:664px">Radar: NOAA / National Weather Service - radar.weather.gov</div>
    </div>
    <div class="panel" id="right">
      <div class="head" id="title" style="left:30px;top:10px"></div>
      <div class="head" id="date" style="left:260px;top:10px"></div>
      <div class="head" id="clock" style="right:20px;top:10px;color:#FFFFFF">--:--</div>

      <div class="label" style="left:40px;top:52px">OUTSIDE</div>
      <div class="big temp" id="temp_box" style="left:28px;top:62px"><span id="temp">--.-</span><span class="unit">°F</span></div>
      <div class="rule" style="top:282px"></div>

      <div class="label" style="left:40px;top:296px">RAIN TODAY</div>
      <div class="label" style="left:335px;top:296px">RAIN RATE</div>
      <div class="big rain" style="left:30px;top:318px"><span id="rain">-.--</span><span class="unit">in</span></div>
      <div class="big rain" style="left:325px;top:318px"><span id="rate">-.--</span><span class="unit">in/hr</span></div>
      <div class="rule" style="top:476px"></div>

      <div class="label" style="left:40px;top:492px">WIND</div>
      <div class="label" style="left:240px;top:492px">HUMIDITY</div>
      <div class="label" style="left:440px;top:492px">BAROMETER</div>
      <div class="value" id="wind" style="left:40px;top:516px">--</div>
      <div class="value" id="hum" style="left:240px;top:516px">--</div>
      <div class="value baro" style="left:440px;top:516px"><span id="baro">--.--</span>
        <svg id="arrow" viewBox="0 0 24 24" style="display:none"><path fill="currentColor" d="M12 2 L22 12 H16 V22 H8 V12 H2 Z"/></svg></div>

      <div class="label" style="left:40px;top:580px">INDOOR</div>
      <div class="label" style="left:240px;top:580px">SUNRISE</div>
      <div class="label" style="left:440px;top:580px">SUNSET</div>
      <div class="value" id="indoor" style="left:40px;top:604px">--</div>
      <div class="value" id="sunrise" style="left:240px;top:604px">--</div>
      <div class="value" id="sunset" style="left:440px;top:604px">--</div>

      <div class="fresh"><span class="dot" id="dot"></span><span id="updated">waiting for data</span></div>
    </div>
  </div>`;

// The card shows US units. Home Assistant may hand over metric ones (its unit
// system, or a unit chosen for one entity), so convert by the unit it reports.
const TO_US = {
  "°C": (v) => v * 1.8 + 32,
  "km/h": (v) => v / 1.609344, "m/s": (v) => v / 0.44704, "kn": (v) => v * 1.150779,
  "hPa": (v) => v / 33.86389, "mbar": (v) => v / 33.86389, "kPa": (v) => v / 3.386389, "mmHg": (v) => v / 25.4,
  "mm": (v) => v / 25.4, "cm": (v) => v / 2.54,
  "mm/h": (v) => v / 25.4,
};

function tempColor(f) {
  if (f < 10) return "#5E9BFF";
  if (f < 32) return "#8FC3FF";
  if (f < 50) return "#CDE6FF";
  if (f < 75) return "#FFFFFF";
  if (f < 90) return "#FFB347";
  return "#FF6B5A";
}

/* Sunrise and sunset (Date or null) for a calendar day, NOAA's equations. */
function sunTimes(y, m, d, lat, lon) {
  const rad = Math.PI / 180;
  const event = (rising) => {
    let ms = Date.UTC(y, m - 1, d, 12) - lon * 240000;     // about solar noon
    for (let i = 0; i < 3; i++) {
      const T = (ms / 86400000 + 2440587.5 - 2451545) / 36525;
      const L0 = 280.46646 + T * (36000.76983 + T * 0.0003032);
      const M = (357.52911 + T * (35999.05029 - 0.0001537 * T)) * rad;
      const e = 0.016708634 - T * 0.000042037;
      const C = Math.sin(M) * (1.914602 - T * 0.004817) + Math.sin(2 * M) * 0.019993 + Math.sin(3 * M) * 0.000289;
      const om = (125.04 - 1934.136 * T) * rad;
      const lam = (L0 + C - 0.00569 - 0.00478 * Math.sin(om)) * rad;
      const eps = (23.439291 - 0.0130042 * T + 0.00256 * Math.cos(om)) * rad;
      const dec = Math.asin(Math.sin(eps) * Math.sin(lam));
      const t = Math.tan(eps / 2) ** 2, L = L0 * rad;
      const eot = 4 / rad * (t * Math.sin(2 * L) - 2 * e * Math.sin(M) + 4 * e * t * Math.sin(M) * Math.cos(2 * L)
                  - 0.5 * t * t * Math.sin(4 * L) - 1.25 * e * e * Math.sin(2 * M));
      const cosH = Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(dec)) - Math.tan(lat * rad) * Math.tan(dec);
      if (Math.abs(cosH) > 1) return null;
      const H = Math.acos(cosH) / rad;
      ms = Date.UTC(y, m - 1, d) + (720 - 4 * (lon + (rising ? H : -H)) - eot) * 60000;
    }
    return new Date(ms);
  };
  return { rise: event(true), set: event(false) };
}

class Tab5WeatherCard extends HTMLElement {
  setConfig(config) {
    if (!config.entities) throw new Error("tab5-weather-card: 'entities' is required");
    this._config = { ...DEFAULTS, ...config };
    const tz = this._config.time_zone;
    this._hm = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" });
    this._hms = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", second: "2-digit" });
    this._parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "2-digit" });
    this._ymd = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
    if (!this.shadowRoot) {
      this.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = STYLE;
      const holder = document.createElement("template");
      holder.innerHTML = BODY;
      this.shadowRoot.append(style, holder.content);
      this._el = {};
      this.shadowRoot.querySelectorAll("[id]").forEach((n) => { this._el[n.id] = n; });
      this._wrap = this.shadowRoot.querySelector(".wrap");
    }
    this._el.title.textContent = this._config.title;
    this._el.radar_title.textContent = this._config.radar_title;
    this._sunDay = null;
    if (this._hass) this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._config) this._render();
  }

  getCardSize() { return 12; }

  connectedCallback() {
    this._resize = new ResizeObserver(() => this._fit());
    this._resize.observe(this);
    this._onWindow = () => this._fit();
    window.addEventListener("resize", this._onWindow);
    this._onVisible = () => { if (!document.hidden) { this._tick(); this._radar(); } };
    document.addEventListener("visibilitychange", this._onVisible);
    this._clockTimer = setInterval(() => this._tick(), 1000);
    this._frameTimer = setInterval(() => this._animate(), FRAME_MS);
    this._fit();
    if (this._hass) this._render();
  }

  disconnectedCallback() {
    this._resize.disconnect();
    window.removeEventListener("resize", this._onWindow);
    document.removeEventListener("visibilitychange", this._onVisible);
    clearInterval(this._clockTimer);
    clearInterval(this._frameTimer);
    clearTimeout(this._radarTimer);
    this._radarTimer = null;
  }

  /* ---- scaling: side by side when wide, stacked when narrow ---- */
  _fit() {
    if (!this._wrap) return;
    const w = this.clientWidth;
    if (!w) return;
    const top = Math.max(0, this.getBoundingClientRect().top);
    const h = Math.max(200, window.innerHeight - top);
    const { left, right } = this._el;
    if (w >= 700 || w > h) {
      const s = Math.min(w / 1280, h / 720);
      const x = (w - 1280 * s) / 2, y = Math.max(0, (h - 720 * s) / 2);
      left.style.transform = `translate(${x}px,${y}px) scale(${s})`;
      right.style.transform = `translate(${x + 640 * s}px,${y}px) scale(${s})`;
      this._wrap.style.height = `${h}px`;
    } else {
      const s = w / 640;
      right.style.transform = `scale(${s})`;                    // numbers first on a phone
      left.style.transform = `translate(0px,${720 * s}px) scale(${s})`;
      this._wrap.style.height = `${Math.max(h, 1440 * s)}px`;
    }
  }

  /* ---- numbers ---- */
  _state(key) {
    const s = this._hass && this._hass.states[this._config.entities[key]];
    return s && s.state !== "unavailable" && s.state !== "unknown" ? s : null;
  }
  _num(key) {
    const s = this._state(key);
    const n = s ? parseFloat(s.state) : NaN;
    if (!Number.isFinite(n)) return null;
    const convert = TO_US[s.attributes.unit_of_measurement];
    return convert ? convert(n) : n;
  }
  _time(key) {
    const s = this._state(key);
    const ms = s ? Date.parse(s.state) : NaN;
    return Number.isFinite(ms) ? ms : null;
  }
  _show(id, n, digits, empty, suffix = "") {
    this._el[id].textContent = n === null ? empty : n.toFixed(digits) + suffix;
  }

  _render() {
    const t = this._num("temperature");
    this._show("temp", t, 1, "--.-");
    this._el.temp_box.style.color = t === null ? "#FFFFFF" : tempColor(t);
    this._show("rain", this._num("rain_today"), 2, "-.--");
    this._show("rate", this._num("rain_rate"), 2, "-.--");
    this._show("wind", this._num("wind_speed"), 0, "--", " mph");
    this._show("hum", this._num("humidity"), 0, "--", " %");
    this._show("baro", this._num("barometer"), 2, "--.--");
    this._show("indoor", this._num("indoor_temperature"), 1, "--", " °F");

    const trend = this._num("barometer_trend");
    const a = this._el.arrow.style;
    a.display = trend === null ? "none" : "";
    if (trend !== null) {
      const [turn, color] = trend >= 0.02 ? [0, "#7CD992"] : trend <= -0.02 ? [180, "#FFB347"] : [90, "#8899AA"];
      a.transform = `rotate(${turn}deg)`;
      a.color = color;
    }
    this._tick();
    this._radar();
  }

  /* ---- clock, sunrise/sunset, freshness: once a second ---- */
  _tick() {
    if (!this._config || document.hidden) return;
    const now = new Date(), c = this._config;
    this._el.clock.textContent = this._hm.format(now) + (c.clock_suffix ? ` ${c.clock_suffix}` : "");
    const p = {};
    this._parts.formatToParts(now).forEach((x) => { p[x.type] = x.value; });
    const date = `${p.weekday} ${p.month} ${p.day}`;
    this._el.date.textContent = date;

    const day = this._ymd.format(now);
    if (day !== this._sunDay) {
      this._sunDay = day;
      const [y, m, d] = day.split("-").map(Number);
      const s = sunTimes(y, m, d, c.latitude, c.longitude);
      this._el.sunrise.textContent = s.rise ? this._hm.format(s.rise) : "--";
      this._el.sunset.textContent = s.set ? this._hm.format(s.set) : "--";
    }

    const at = this._time("last_report");
    const status = this._state("status");
    const age = at === null ? Infinity : (now - at) / 1000;
    const fresh = age < c.stale_seconds && !!status && status.state === "online";
    this._el.dot.style.background = fresh ? "#3DDC84" : "#FF4D4D";
    if (at !== null) {
      const when = new Date(at);
      const q = {};
      this._parts.formatToParts(when).forEach((x) => { q[x.type] = x.value; });
      const other = this._ymd.format(when) === day ? "" : `${q.month} ${q.day}, `;
      this._el.updated.textContent = `updated ${other}${this._hms.format(when)}`;
    }
    if (this._loopAt) {
      this._el.caption.style.color = (now - this._loopAt) / 1000 > RADAR_OLD_S ? "#FFB347" : "#6A7A8A";
    }
  }

  /* ---- radar: fetch loop.jpg only while on screen, once per new loop ---- */
  _radar() {
    if (!this.isConnected || document.hidden || !this._hass) return;
    const img = this._hass.states[this._config.entities.radar_image];
    const at = this._time("radar_updated");
    if (!img || img.state === "unavailable" || at === null) return;
    const key = `${img.state}|${at}`;
    if (key === this._loadedKey || this._loading || this._radarTimer) return;
    // short wait: the time and the picture entity change a moment apart
    this._radarTimer = setTimeout(() => { this._radarTimer = null; this._loadRadar(); }, 1000);
  }

  _loadRadar() {
    if (!this.isConnected || document.hidden) return;
    const img = this._hass.states[this._config.entities.radar_image];
    const at = this._time("radar_updated");
    if (!img || !img.attributes.entity_picture || at === null) return;
    const key = `${img.state}|${at}`;
    const pic = img.attributes.entity_picture;
    const url = `${pic}${pic.includes("?") ? "&" : "?"}loop=${at}`;
    const next = new Image();
    this._loading = true;
    next.onload = () => {
      this._loading = false;
      this._loadedKey = key;
      this._loopAt = at;
      const strip = this._el.strip;
      strip.src = next.src;
      strip.style.display = "block";
      this._frames = Math.max(1, Math.round((next.naturalHeight * FRAME_W) / next.naturalWidth / FRAME_H));
      this._frame = this._frames - 1;
      this._hold = HOLD_TICKS;
      this._place();
      this._el.wait.style.display = "none";
      this._el.caption.textContent = `NWS loop of ${this._hm.format(new Date(at))}`;
      this._tick();
      this._radar();            // a newer loop may have arrived meanwhile
    };
    next.onerror = () => {      // keep the loop on screen, try again in a minute
      this._loading = false;
      if (!this._loopAt) this._el.wait.textContent = "radar unavailable, retrying...";
      if (this.isConnected) {
        this._radarTimer = setTimeout(() => { this._radarTimer = null; this._loadRadar(); }, RADAR_RETRY_MS);
      }
    };
    next.src = url;
  }

  _place() { this._el.strip.style.transform = `translateY(${-this._frame * FRAME_H}px)`; }

  _animate() {
    if (!this._frames || document.hidden) return;
    if (this._hold > 0) { this._hold--; return; }
    this._frame = (this._frame + 1) % this._frames;
    this._place();
    if (this._frame === this._frames - 1) this._hold = HOLD_TICKS;
  }
}

if (!customElements.get("tab5-weather-card")) {
  customElements.define("tab5-weather-card", Tab5WeatherCard);
  window.customCards = window.customCards || [];
  window.customCards.push({ type: "tab5-weather-card", name: "Tab5 weather", description: "The Tab5 weather screen" });
  console.info(`tab5-weather-card ${VERSION}`);
}
