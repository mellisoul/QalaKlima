"use strict";

const $ = (selector) => document.querySelector(selector);
const months = ["Қаңтар", "Ақпан", "Наурыз", "Сәуір", "Мамыр", "Маусым", "Шілде", "Тамыз", "Қыркүйек", "Қазан", "Қараша", "Желтоқсан"];
const shortMonths = ["Қаң", "Ақп", "Нау", "Сәу", "Мам", "Мау", "Шіл", "Там", "Қыр", "Қаз", "Қар", "Жел"];
const modelNames = { ridge: "Ridge регрессиясы", climatology: "Климаттық орташа", persistence: "Соңғы мәнді қайталау" };
const cityColors = { almaty: "#298e95", astana: "#5889ad", shymkent: "#bd8052" };
const numberFormat = new Intl.NumberFormat("kk-KZ", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const valid = (n) => typeof n === "number" && Number.isFinite(n);
const displayNumber = (n) => valid(n) ? numberFormat.format(Object.is(n, -0) ? 0 : n).replace("-", "−") : "—";
const displayTemp = (n) => valid(n) ? displayNumber(n) + " °C" : "—";
let data, request, activeMonth = null, chartGeometry, comparisonMetric = "mean";

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function dateLabel(raw, withYear = true) {
  if (!raw) return "—";
  const [year, month, day] = raw.split("-").map(Number);
  return day + " " + months[month - 1].toLowerCase() + (withYear ? " " + year : "");
}

function periodLabel(start, end) {
  if (!start || !end) return "—";
  return dateLabel(start, start.slice(0, 4) !== end.slice(0, 4)) + " – " + dateLabel(end);
}

function fitCanvas(canvas) {
  const { width, height } = canvas.getBoundingClientRect();
  const ratio = Math.min(window.devicePixelRatio || 1, 3);
  const w = Math.round(width * ratio), h = Math.round(height * ratio);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}

const icons = {
  filters: "M3 6h18 M6 12h12 M9 18h6",
  moon: "M19.7 15.1A8.2 8.2 0 0 1 9 4.1 8.3 8.3 0 1 0 19.7 15.1z",
  tower: "M5 21h14 M9 20l2-10h2l2 10 M9 7a3 3 0 1 0 6 0 3 3 0 1 0-6 0 M12 2v2",
  mountains: "M1.5 18L8.7 7.5l4.1 6 3.8-8 6 12.5 M4 18l5-6.8 3.7 5.2 3.9-8 M7 19.2h12.4",
  layers: "M3 8l9-5 9 5-9 5z M3 12l9 5 9-5 M3 16l9 5 9-5",
  pin: "M19.5 10c0 5-7.5 11-7.5 11S4.5 15 4.5 10a7.5 7.5 0 1 1 15 0z M14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0",
  calendar: "M5 5h14a1 1 0 0 1 1 1v14H4V6a1 1 0 0 1 1-1z M8 3v5 M16 3v5 M4 10h16",
  thermo: "M9.5 5.5a2.5 2.5 0 0 1 5 0v8.1a4.7 4.7 0 1 1-5 0z M12 8v8 M13.3 17a1.3 1.3 0 1 1-2.6 0 1.3 1.3 0 1 1 2.6 0",
  up: "M5 17l5.3-5.4 3.1 3.1L20 7.9 M14.4 8H20v5.6",
  down: "M5 7l5.3 5.4 3.1-3.1L20 16.1 M14.4 16H20v-5.6",
  sun: "M16.3 12a4.3 4.3 0 1 1-8.6 0 4.3 4.3 0 1 1 8.6 0 M12 2v2.5 M12 19.5V22 M2 12h2.5 M19.5 12H22 M4.9 4.9l1.8 1.8 M17.3 17.3l1.8 1.8 M4.9 19.1l1.8-1.8 M17.3 6.7l1.8-1.8",
  bars: "M4 20h16 M6 16v-5 M12 16V4 M18 16V8",
  table: "M3.5 4.5h17v15h-17z M4 9.5h16 M4 14.5h16 M9 5v14",
  trend: "M3 19h18 M4 15l5-6 4 3 7-8 M15 4h5v5",
  book: "M4 4h14a2 2 0 0 1 2 2v14H6a2 2 0 0 1-2-2z M4 17h16 M8 8h8 M8 11h6",
  download: "M12 3v12 M7.5 10.5L12 15l4.5-4.5 M4 16v4h16v-4"
};
function drawIcons() {
  document.querySelectorAll("canvas[data-icon]").forEach((canvas) => {
    const { ctx, width, height } = fitCanvas(canvas);
    if (!width || !height) return;
    ctx.save();
    ctx.scale(width / 24, height / 24);
    ctx.strokeStyle = getComputedStyle(canvas).color;
    ctx.lineWidth = 1.7;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke(new Path2D(icons[canvas.dataset.icon]));
    ctx.restore();
  });
}

function selectOptions(selector, options, selected) {
  const select = $(selector);
  select.replaceChildren(...options.map(([value, label]) => new Option(label, String(value), false, String(value) === String(selected))));
}
function stat(selector, value, unit, formatter) {
  const node = $(selector);
  node.replaceChildren(document.createTextNode(valid(value) ? formatter(value) : "—"));
  if (valid(value)) node.append(element("span", "", unit));
}

function renderComparison() {
  const rows = [...data.comparison].sort((a,b) => (b[comparisonMetric] ?? -Infinity) - (a[comparisonMetric] ?? -Infinity));
  const values = rows.map(row => row[comparisonMetric]).filter(valid);
  const low = Math.min(0, ...values), high = Math.max(0, ...values);
  const range = high - low || 1, zero = -low / range * 100;
  const list = $("#compare-rows");
  list.replaceChildren(...rows.map(row => {
    const value = row[comparisonMetric];
    const formatted = comparisonMetric === "mean" ? displayTemp(value) : (valid(value) ? value + " күн" : "—");
    const button = element("button", "city-row");
    button.type = "button"; button.title = row.name + " бойынша шолу";
    button.setAttribute("aria-label", row.name + ", " + formatted + ". Осы қаланы таңдау");
    button.setAttribute("aria-pressed", String(data.city.id === row.id));
    const title = element("div", "city-title");
    title.append(element("span", "city-label", row.name), element("span", "city-value", formatted));
    const track = element("div", "bar-track");
    if (valid(value)) {
      const to = (value-low) / range * 100;
      const fill = element("i", "bar-fill");
      fill.style.left = Math.min(to, zero) + "%"; fill.style.width = Math.abs(to-zero) + "%";
      fill.style.background = cityColors[row.id] || "#688868";
      track.append(fill);
      if (low < 0 && high > 0) { const baseline = element("i", "baseline"); baseline.style.left = zero + "%"; track.append(baseline); }
    }
    const cityIcon = element("span", "city-icon " + row.id);
    const glyph = element("canvas");
    glyph.dataset.icon = {almaty:"mountains", astana:"tower", shymkent:"sun"}[row.id] || "pin";
    glyph.setAttribute("aria-hidden","true");
    cityIcon.append(glyph);
    button.append(cityIcon, title, track);
    button.addEventListener("click", () => {
      if (row.id === data.city.id) return;
      load(row.id, data.year, true);
    });
    return button;
  }));
  const info = comparisonMetric === "mean" ? "Үш қалаға ортақ кезең" : "Күндік максимум ≥ 30 °C";
  $("#compare-note").textContent = info + " · " + periodLabel(data.period.start, data.period.end);
}

document.querySelectorAll(".compare-metrics button").forEach(button => {
  button.addEventListener("click", () => {
    comparisonMetric = button.dataset.metric;
    document.querySelectorAll(".compare-metrics button").forEach(other => other.setAttribute("aria-pressed", String(other === button)));
    renderComparison(); drawIcons();
  });
});

function renderForecast() {
  $("#forecast-note").textContent = "Модельге берілген соңғы күн — " + dateLabel(data.forecast_cutoff) + ". ± белгісі сол мерзімнің тәуелсіз сынақтағы орташа қатесін көрсетеді.";
  $("#forecast-location").textContent = data.city.name + " · тәуліктік орташа температура, °C";
  const last = data.forecast.at(-1);
  if (last) {
    const first = data.forecast[0].date;
    $("#forecast-range").textContent = first.slice(0, 7) === last.date.slice(0, 7)
      ? Number(first.slice(8)) + "–" + dateLabel(last.date)
      : periodLabel(first, last.date);
  } else {
    $("#forecast-range").textContent = "";
  }
  const dow = ["Жс", "Дс", "Сс", "Ср", "Бс", "Жм", "Сб"];
  const dayNames = ["Жексенбі", "Дүйсенбі", "Сейсенбі", "Сәрсенбі", "Бейсенбі", "Жұма", "Сенбі"];
  $("#forecast-days").replaceChildren(...data.forecast.map((row, index) => {
    const item = element("li");
    const [year, month, day] = row.date.split("-").map(Number);
    const dayIndex = new Date(Date.UTC(year, month-1, day)).getUTCDay();
    const icon = element("img", "thermal-art");
    icon.src = index > 0 && row.tmean < 0 ? "/art/snowflake.png" : "/art/thermometer.png";
    icon.alt = "";
    const date = element("span", "forecast-date", String(day) + " " + shortMonths[month-1].toLowerCase());
    const weekday = element("span", "forecast-weekday", index === 0 ? dayNames[dayIndex] : dow[dayIndex]);
    item.classList.toggle("featured", index === 0);
    item.append(weekday, icon, element("strong", "forecast-temp", displayNumber(row.tmean) + "°"));
    if (row.mae != null) item.append(element("span", "forecast-margin", "± " + displayNumber(row.mae) + "°"));
    item.append(date);
    item.title = dateLabel(row.date) + " · " + displayTemp(row.tmean)
      + (row.mae != null ? " · күтілетін қате ± " + displayTemp(row.mae) : "");
    return item;
  }));
  const ordered = [...data.metrics].sort((a,b) => Number(b.is_selected) - Number(a.is_selected));
  const scale = Math.max(...ordered.map(row => row.mae), 0.001);
  $("#model-rows").replaceChildren(...ordered.map(row => {
    const line = element("div", "model-row");
    const name = element("span", "model-row-name", modelNames[row.model] || row.model);
    if (row.is_selected) name.append(element("span", "selected-model", "Таңдалды"));
    const track = element("span", "accuracy-track");
    const fill = element("i");
    fill.style.width = (row.mae / scale * 100) + "%";
    track.setAttribute("aria-hidden","true");
    track.append(fill);
    line.append(name, element("strong", "", displayTemp(row.mae)), track);
    return line;
  }));
  const test = ordered[0];
  $("#test-period").textContent = test && test.test_start && test.test_end
    ? "Сынақ кезеңі · " + periodLabel(test.test_start, test.test_end)
    : "Қате бөлек сынақ кезеңінде есептелді.";
}

// Relative positions use the same bounds as the offline Natural Earth map.
const cityLocations = {
  almaty: [76.8897, 43.2389], astana: [71.4491, 51.1694], shymkent: [69.5901, 42.3417]
};
function renderMap() {
  $("#map-year").textContent = data.year + " жыл";
  $("#map-cities").replaceChildren(...data.comparison.filter(row => row.id in cityLocations).map(row => {
    const [lon, lat] = cityLocations[row.id];
    const pin = element("button", "map-pin " + row.id);
    pin.type = "button";
    pin.style.left = ((lon - 35) / 67 * 100) + "%";
    pin.style.top = ((57.5 - lat) / 19.5 * 100) + "%";
    pin.setAttribute("aria-pressed", String(row.id === data.city.id));
    pin.setAttribute("aria-label", row.name + " · " + displayTemp(row.mean) + ". Қаланы таңдау");
    const label = element("span", "pin-label");
    label.append(element("span","",row.name),element("strong","",displayTemp(row.mean)));
    pin.append(element("i","pin-dot"), label);
    pin.addEventListener("click", () => {
      if (row.id !== data.city.id) load(row.id, data.year, true);
    });
    return pin;
  }));
}

function monthlyRows() {
  return Array.from({length: 12}, (_, i) => data.monthly.find(m => m.month === i+1));
}
function renderTable() {
  $("#month-table tbody").replaceChildren(...monthlyRows().map((m,i) => {
    const row = element("tr");
    row.append(element("td", "", months[i]));
    ["mean", "min", "max"].forEach(key => row.append(element("td", "", displayNumber(m?.[key]))));
    return row;
  }));
}

function chart() {
  if (!data || $("#chart-box").hidden || $("#dashboard").hidden) return;
  const { ctx, width: w, height: h } = fitCanvas($("#monthly-chart"));
  const rows = monthlyRows();
  const palette = getComputedStyle(canvasRoot);
  const color = token => palette.getPropertyValue(token).trim();
  const values = rows.flatMap(row => row ? [row.min, row.mean, row.max].filter(valid) : []);
  if (!w || !h || !values.length) { chartGeometry = null; return; }
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min;
  const tick = [1, 2, 5, 10, 20, 40].find(step => span / step <= 6) || 50;
  const bottom = Math.floor(min/tick) * tick;
  const top = Math.max(bottom+tick, Math.ceil(max/tick) * tick);
  const left = w < 440 ? 30 : 35, right = w-12, yTop=16, yBottom=h-26;
  const x = i => left + i / 11 * (right-left);
  const y = v => yBottom - (v-bottom)/(top-bottom)*(yBottom-yTop);
  chartGeometry = {left, right, x, y};
  ctx.font = (w < 430 ? "9px " : "10px ") + 'Inter, "Segoe UI", sans-serif';
  ctx.textAlign = "right"; ctx.textBaseline = "middle";
  for (let v=bottom; v<=top; v+=tick) {
    ctx.beginPath(); ctx.moveTo(left, y(v)); ctx.lineTo(right, y(v));
    ctx.strokeStyle = v===0 ? color("--axis") : color("--line"); ctx.lineWidth = v===0 ? 1 : .8;
    ctx.setLineDash(v===0 ? [] : [2.5, 3.5]); ctx.stroke();
    ctx.fillStyle=color("--muted"); ctx.fillText(String(v).replace("-", "−")+"°", left-6, y(v));
  }
  ctx.setLineDash([]);
  ctx.textAlign = "center"; ctx.textBaseline = "top"; ctx.fillStyle=color("--muted");
  for (let i=0; i<12; i++) ctx.fillText(shortMonths[i], x(i), yBottom+8);
  function segments(keys) {
    const output = []; let part = [];
    rows.forEach((row,i) => {
      if (row && keys.every(key => valid(row[key]))) part.push(i);
      else if (part.length) { output.push(part); part=[]; }
    });
    if (part.length) output.push(part);
    return output;
  }
  ctx.lineJoin="round"; ctx.lineCap="round";
  for (const part of segments(["min","max"])) {
    ctx.beginPath();
    part.forEach((i,j) => j ? ctx.lineTo(x(i), y(rows[i].max)) : ctx.moveTo(x(i), y(rows[i].max)));
    [...part].reverse().forEach(i => ctx.lineTo(x(i), y(rows[i].min)));
    ctx.closePath(); ctx.fillStyle=color("--band"); ctx.fill();
    ctx.lineWidth = 1.15; ctx.strokeStyle=color("--band-edge");
    for (const key of ["min", "max"]) {
      ctx.beginPath();
      part.forEach((i,j) => j ? ctx.lineTo(x(i), y(rows[i][key])) : ctx.moveTo(x(i), y(rows[i][key])));
      ctx.stroke();
    }
  }
  for (const part of segments(["mean"])) {
    ctx.beginPath(); part.forEach((i,j) => j ? ctx.lineTo(x(i), y(rows[i].mean)) : ctx.moveTo(x(i), y(rows[i].mean)));
    ctx.lineWidth=2.6; ctx.strokeStyle=color("--curve"); ctx.stroke();
    for (const i of part) {
      ctx.beginPath(); ctx.arc(x(i), y(rows[i].mean), 2.8, 0, 2*Math.PI);
      ctx.fillStyle=color("--panel"); ctx.fill(); ctx.lineWidth=1.65; ctx.stroke();
    }
  }
  if (activeMonth !== null && valid(rows[activeMonth]?.mean)) {
    const i = activeMonth;
    ctx.strokeStyle=color("--muted"); ctx.lineWidth=.8; ctx.setLineDash([2,3]);
    ctx.beginPath(); ctx.moveTo(x(i),yTop); ctx.lineTo(x(i),yBottom); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(x(i),y(rows[i].mean),4.5,0,2*Math.PI); ctx.fillStyle=color("--curve"); ctx.fill(); ctx.strokeStyle=color("--panel"); ctx.lineWidth=1.5; ctx.stroke();
  }
}

function highlightMonth(i) {
  const row = data?.monthly.find(m => m.month === i+1);
  if (!row || !valid(row.mean)) { clearHighlight(); return; }
  activeMonth = i; chart();
  if (!chartGeometry) return;
  const tip = $("#chart-tip");
  tip.replaceChildren(element("strong", "", months[i]), element("div", "", "Орташа · " + displayTemp(row.mean)), element("div", "", displayTemp(row.min) + " … " + displayTemp(row.max)));
  tip.hidden = false;
  const canvas = $("#monthly-chart");
  const x = chartGeometry.x(i), y = chartGeometry.y(row.mean);
  tip.style.left = Math.max(0, Math.min(canvas.clientWidth-tip.offsetWidth, x+8)) + "px";
  tip.style.top = Math.max(0, Math.min(canvas.clientHeight-tip.offsetHeight, y-tip.offsetHeight-8)) + "px";
}
function clearHighlight() { activeMonth=null; $("#chart-tip").hidden=true; chart(); }
$("#monthly-chart").addEventListener("pointermove", e => {
  if (!chartGeometry || !data) return;
  const {left,right} = chartGeometry;
  const px = e.clientX-e.currentTarget.getBoundingClientRect().left;
  highlightMonth(Math.max(0, Math.min(11, Math.round((px-left)/(right-left)*11))));
});
$("#monthly-chart").addEventListener("pointerleave", clearHighlight);
$("#monthly-chart").addEventListener("blur", clearHighlight);
$("#monthly-chart").addEventListener("keydown", e => {
  if (!data || !["ArrowLeft","ArrowRight","Escape"].includes(e.key)) return;
  e.preventDefault();
  if (e.key==="Escape") { clearHighlight(); return; }
  const indices = monthlyRows().flatMap((row,i) => valid(row?.mean) ? [i] : []);
  if (!indices.length) return;
  const delta = e.key==="ArrowRight" ? 1 : -1;
  const current = indices.indexOf(activeMonth);
  const i = current===-1 ? (delta>0 ? 0 : indices.length-1) : (current+delta+indices.length)%indices.length;
  highlightMonth(indices[i]);
});
$("#view-toggle").addEventListener("click", () => {
  const table = $("#month-table"), button = $("#view-toggle");
  table.hidden = !table.hidden; $("#chart-box").hidden = !table.hidden;
  button.querySelector("span").textContent = table.hidden ? "Кесте" : "График";
  button.querySelector("canvas").dataset.icon = table.hidden ? "table" : "trend";
  clearHighlight(); drawIcons();
});

let scenarioCity = null, scenarioResult = null, scenarioRequest = null;
const scenarioInputs = [];
for (let index = 0; index < 7; index++) {
  const label = element("label");
  const date = element("span", "", (index + 1) + "-күн");
  const field = element("input");
  field.type = "text"; field.autocomplete = "off";
  field.required = true; field.inputMode = "decimal"; field.id = "scenario-temp-" + index;
  label.append(date, field); $("#scenario-inputs").append(label);
  scenarioInputs.push({field, date});
}
function historyDates(origin) {
  const end = new Date(origin + "T00:00:00Z");
  if (!Number.isFinite(end.getTime())) return [];
  return scenarioInputs.map((_, i) => {
    const day = new Date(end);
    day.setUTCDate(day.getUTCDate() + i - 6);
    return day.toISOString().split("T")[0];
  });
}
function setHistoryLabels() {
  const origin = $("#scenario-origin");
  const dates = origin.validity.valid ? historyDates(origin.value) : [];
  scenarioInputs.forEach(({date,field}, i) => {
    date.textContent = dates[i] ? dateLabel(dates[i], false) : (i + 1) + "-күн";
    field.setAttribute("aria-label", (dates[i] ? dateLabel(dates[i]) : date.textContent) + " · орташа температура, °C");
  });
}
function celsius(field) {
  const text = field.value.trim().replace("−","-").replace(",",".");
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return NaN;
  const value = Number(text);
  return value >= -60 && value <= 55 ? value : NaN;
}
function scenarioMessage(message, kind="status") {
  const note = $("#scenario-feedback");
  note.textContent = message; note.dataset.kind = kind;
}
function clearScenario() {
  if (scenarioRequest) scenarioRequest.abort();
  scenarioRequest = null; scenarioResult = null;
  $("#scenario-submit").disabled = false;
  $("#scenario-form").setAttribute("aria-busy","false");
  $("#scenario-result").hidden = true;
  $("#scenario-days").replaceChildren();
  scenarioMessage("");
}
function restoreScenario() {
  clearScenario();
  const initial = data.scenario;
  $("#scenario-origin").value = initial.origin;
  scenarioInputs.forEach(({field}, i) => { field.value = initial.temperatures[i]; });
  setHistoryLabels();
  scenarioCity = data.city.id;
}
function drawScenarioChart() {
  if (!scenarioResult || $("#scenario").hidden || $("#scenario-result").hidden) return;
  const {ctx, width, height} = fitCanvas($("#scenario-chart"));
  if (!width || !height) return;
  const {values, dates} = scenarioResult;
  const styles = getComputedStyle(canvasRoot), color = name => styles.getPropertyValue(name).trim();
  const min = Math.min(...values), max = Math.max(...values), spread = Math.max(2, max-min);
  const step = [0.5,1,2,5,10,20,50].find(n => spread/n <= 5) || 100;
  const lo = Math.floor((min - step*.2)/step)*step, hi = Math.ceil((max + step*.2)/step)*step;
  const left=37, right=width-18, top=12, bottom=height-24;
  const x = i => left + i/(values.length-1)*(right-left);
  const y = v => bottom - (v-lo)/(hi-lo)*(bottom-top);
  ctx.font='10px Inter, "Segoe UI", sans-serif';
  ctx.fillStyle=color("--muted"); ctx.textAlign="right"; ctx.textBaseline="middle";
  for (let t=lo; t<hi+.01*step; t+=step) {
    ctx.strokeStyle=color("--line"); ctx.lineWidth=.8;
    ctx.beginPath(); ctx.moveTo(left,y(t)); ctx.lineTo(right,y(t)); ctx.stroke();
    ctx.fillText(String(t).replace("-","−")+"°",left-5,y(t));
  }
  ctx.textAlign="center"; ctx.textBaseline="top";
  for (const i of (width < 500 ? [0,6,9,13] : [0,2,4,6,8,10,13])) {
    const [,m,d]=dates[i].split("-").map(Number);
    ctx.fillText(d+" "+shortMonths[m-1].toLowerCase(),x(i),bottom+7);
  }
  const divider=(x(6)+x(7))/2;
  ctx.setLineDash([2,4]); ctx.strokeStyle=color("--axis");
  ctx.beginPath(); ctx.moveTo(divider,top); ctx.lineTo(divider,bottom); ctx.stroke();
  function series(first,last,stroke,dash) {
    ctx.strokeStyle=stroke; ctx.fillStyle=color("--panel"); ctx.lineWidth=2.5; ctx.setLineDash(dash);
    ctx.beginPath(); ctx.moveTo(x(first),y(values[first]));
    for (let i=first+1;i<=last;i++) ctx.lineTo(x(i),y(values[i]));
    ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth=1.8;
    for (let i=first===6 ? 7 : first; i<=last; i++) {
      ctx.beginPath(); ctx.arc(x(i),y(values[i]),2.8,0,Math.PI*2); ctx.fill();ctx.stroke();
    }
  }
  series(0,6,color("--curve"),[]); series(6,13,color("--future"),[5,4]);
}
function showScenario(payload, temperatures) {
  const rows = payload.forecast, dates = rows.map(r => r.date);
  scenarioResult = {values:temperatures.concat(rows.map(r => r.tmean)), dates:historyDates(payload.origin).concat(dates)};
  $("#scenario-range").textContent = data.city.name + " · " + periodLabel(dates[0],dates.at(-1)) + " · күндік орташа температура, °C";
  $("#scenario-model").textContent = modelNames[payload.model] || payload.model;
  $("#scenario-days").replaceChildren(...rows.map(row => {
    const li=element("li");
    li.append(element("span","forecast-date",dateLabel(row.date,false)),element("strong","forecast-temp",displayNumber(row.tmean)+"°"));
    if (row.mae != null) li.append(element("span","forecast-margin","± "+displayNumber(row.mae)+"°"));
    return li;
  }));
  $("#scenario-result").hidden=false;
  drawScenarioChart();
  scenarioMessage("Болжам есептелді. Жеті күндік нәтиже төменде көрсетілген.");
}
$("#scenario-form").noValidate=true;
$("#scenario-form").addEventListener("input", e => {
  if (e.target.id==="scenario-city") return;
  clearScenario(); setHistoryLabels();
});
$("#scenario-reset").addEventListener("click", () => { restoreScenario(); scenarioMessage("Соңғы жеті архив күнінің мәндері қайтарылды."); });
$("#scenario-city").addEventListener("change", e => load(e.target.value, data.year, true));
$("#scenario-form").addEventListener("submit", async e => {
  e.preventDefault(); clearScenario();
  const origin=$("#scenario-origin"), temperatures=scenarioInputs.map(({field}) => celsius(field));
  if (!origin.validity.valid) {
    scenarioMessage("Соңғы енгізілген күнді 0001-01-07 мен 9999-12-24 аралығынан таңдаңыз.","error");
    origin.focus(); return;
  }
  const invalid=scenarioInputs.find(({field}) => !Number.isFinite(celsius(field)));
  if (invalid) { scenarioMessage("Әр күнге −60 пен +55 °C аралығындағы санды енгізіңіз.","error"); invalid.field.focus(); return; }
  const controller=new AbortController(); scenarioRequest=controller;
  $("#scenario-submit").disabled=true; $("#scenario-form").setAttribute("aria-busy","true"); scenarioMessage("Модель болжамды есептеп жатыр…");
  try {
    const response=await fetch("/api/predict", {method:"POST",headers:{"Content-Type":"application/json"},signal:controller.signal,
      body:JSON.stringify({city:data.city.id,origin:origin.value,temperatures})});
    const result=await response.json();
    if (scenarioRequest!==controller) return;
    if (!response.ok) { scenarioMessage(result.error || "Енгізілген мәндерді тексеріңіз.","error"); return; }
    showScenario(result,temperatures);
  } catch (error) {
    if (error.name!=="AbortError") scenarioMessage("Есептеу орындалмады. Жергілікті серверге қосылуды тексеріңіз.","error");
  } finally {
    if (scenarioRequest===controller) { scenarioRequest=null; $("#scenario-submit").disabled=false; $("#scenario-form").setAttribute("aria-busy","false"); }
  }
});

function render() {
  $("#dashboard").hidden=false;
  selectOptions("#city", data.cities.map(c => [c.id,c.name]), data.city.id);
  selectOptions("#scenario-city", data.cities.map(c => [c.id,c.name]), data.city.id);
  if (scenarioCity !== data.city.id) restoreScenario();
  selectOptions("#year", [...data.years].sort((a,b) => b-a).map(y => [y,y]), data.year);
  $("#selected-name").textContent = data.city.name;
  $("#period").textContent = periodLabel(data.period.start,data.period.end);
  stat("#mean-stat",data.summary.mean,"°C",displayNumber);
  stat("#max-stat",data.summary.max,"°C",displayNumber);
  stat("#min-stat",data.summary.min,"°C",displayNumber);
  stat("#hot-stat",data.summary.hot_days,"күн",String);
  const partialMonths = data.monthly.filter(row => row.days < new Date(Date.UTC(data.year, row.month, 0)).getUTCDate());
  const partialNote = partialMonths.map(row => months[row.month-1] + " (" + row.days + " күн)").join(", ");
  $("#trend-description").textContent = data.city.name + " · " + data.year + " жыл · " + data.summary.days + " күн" + (partialNote ? " · " + partialNote : "");
  renderComparison(); renderForecast(); renderTable(); renderMap();
  $("#source-summary").textContent = "ERA5 реанализінің күндік деректері · " + periodLabel(data.coverage.start, data.coverage.end) + ".";
  const link = $("#source-link");
  link.textContent = data.source.name + " ↗"; link.href = data.source.url;
  clearHighlight(); drawIcons();
}

async function load(city = "almaty", year, push=false) {
  if (request) request.abort();
  const controller = new AbortController(); request=controller;
  if (data && data.city.id!==city) clearScenario();
  $("#scenario-form").inert=true;
  const params = new URLSearchParams({ city });
  if (year) params.set("year",year);
  $("#load-error").hidden=true;
  $("#status").textContent="Деректер жүктелуде…";
  if (!data) $("#status").hidden=false;
  $("#dashboard").setAttribute("aria-busy","true");
  try {
    const response = await fetch("/api/overview?" + params, {signal:controller.signal});
    if (!response.ok) throw new Error("HTTP " + response.status);
    const overview = await response.json();
    if (request!==controller) return;
    data=overview;
    render();
    $("#status").hidden=true;
    document.title=data.city.name + ", " + data.year + " · QalaKlima";
    if (push) {
      const url=new URL(location.href);
      url.search=new URLSearchParams({city:data.city.id,year:data.year}).toString();
      history.pushState(null,"",url);
    }
  } catch (e) {
    if (e.name==="AbortError") return;
    $("#status").hidden=true;
    $("#load-error span").textContent="Деректерді ашу мүмкін болмады. Жергілікті сервердің жұмысын тексеріңіз.";
    $("#load-error").hidden=false;
    if (data) { $("#city").value=data.city.id; $("#scenario-city").value=data.city.id; $("#year").value=data.year; }
  } finally {
    if (request===controller) { $("#dashboard").setAttribute("aria-busy","false"); $("#scenario-form").inert=false; }
  }
}
$("#city").addEventListener("change", () => load($("#city").value,$("#year").value,true));
$("#year").addEventListener("change", () => load($("#city").value,$("#year").value,true));
function loadAddress() {
  const params=new URLSearchParams(location.search);
  return load(params.get("city") || "almaty",params.get("year"));
}
$("#retry").addEventListener("click", () => data ? load(data.city.id, data.year) : load("almaty"));
window.addEventListener("popstate", () => {
  const params=new URLSearchParams(location.search);
  if (!data || data.city.id!==(params.get("city") || "almaty") || data.year!==(Number(params.get("year")) || data.years[0])) loadAddress();
});
function setNav() {
  const pages=Array.from(document.querySelectorAll("[data-page]"));
  const id=location.hash.slice(1), page=pages.find(p => p.id===id) || $("#overview");
  pages.forEach(p => {p.hidden=p!==page;});
  $("#crumb-page").textContent=page.dataset.page;
  document.querySelectorAll("nav a").forEach(a => {
    if (a.hash==="#"+page.id) a.setAttribute("aria-current","page");
    else a.removeAttribute("aria-current");
  });
  drawIcons(); chart(); drawScenarioChart();
}
window.addEventListener("hashchange",() => {setNav(); if (location.hash!=="#workspace") window.scrollTo({top:0,behavior:"instant"});});
const canvasRoot = document.documentElement;
function applyTheme(light) {
  canvasRoot.dataset.theme = light ? "light" : "dark";
  const theme = $("#theme");
  const label = light ? "Қою түсті режимге ауысу" : "Ашық түсті режимге ауысу";
  theme.setAttribute("aria-label",label);
  theme.title = label;
  theme.querySelector("canvas").dataset.icon = light ? "moon" : "sun";
  document.querySelector('meta[name="theme-color"]').content = light ? "#123d48" : "#102f38";
  drawIcons(); chart(); drawScenarioChart();
}
let savedLight = true;
try { savedLight = localStorage.getItem("qalaklima-report-theme") !== "dark"; } catch {}
applyTheme(savedLight);
$("#theme").addEventListener("click", () => {
  const light = canvasRoot.dataset.theme !== "light";
  applyTheme(light);
  try { localStorage.setItem("qalaklima-report-theme", light ? "light" : "dark"); } catch {}
});
const resize = new ResizeObserver(() => { drawIcons(); chart(); drawScenarioChart(); });
resize.observe($("#monthly-chart"));
resize.observe($("#scenario-chart"));
setNav(); loadAddress();
document.fonts.ready.then(() => { drawIcons(); chart(); });
