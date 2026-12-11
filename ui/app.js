"use strict";

const $ = (selector) => document.querySelector(selector);
const months = ["Қаңтар", "Ақпан", "Наурыз", "Сәуір", "Мамыр", "Маусым", "Шілде", "Тамыз", "Қыркүйек", "Қазан", "Қараша", "Желтоқсан"];
const shortMonths = ["Қаң", "Ақп", "Нау", "Сәу", "Мам", "Мау", "Шіл", "Там", "Қыр", "Қаз", "Қар", "Жел"];
const modelNames = { ridge: "Ridge регрессиясы", persistence: "Соңғы мәнді қайталау" };
const cityColors = { almaty: "#5c8064", astana: "#89a4a0", shymkent: "#c98a57" };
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

// Layered cross-sections form the atlas illustration. It is decorative artwork.
function drawLandscape() {
  const { ctx, width: w, height: h } = fitCanvas($("#landscape"));
  if (!w || !h) return;
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#214a3c"); sky.addColorStop(1, "#41624b");
  ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#bcd39917"; ctx.lineWidth = .6;
  for (let x = w % 37; x < w; x += 37) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  for (let y = 17; y < h; y += 37) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  const sunX = w * .786, sunY = h * .34, radius = h * .153;
  ctx.beginPath(); ctx.arc(sunX, sunY, radius, 0, Math.PI * 2); ctx.fillStyle = "#d4bf7e"; ctx.fill();
  ctx.save(); ctx.clip(); ctx.strokeStyle = "#928d5c"; ctx.lineWidth = .6;
  for (let y = sunY + 1; y < sunY + radius; y += 3.3) { ctx.beginPath(); ctx.moveTo(sunX - radius, y); ctx.lineTo(sunX + radius, y); ctx.stroke(); }
  ctx.restore();
  function silhouette(x, d) {
    const t = x + .15 * Math.sin(d * 2.9) - d * .035;
    const peaks = [[.17,.26,.19],[.31,.45,.14],[.48,.51,.16],[.6,.34,.105],[.75,.4,.16],[.91,.32,.125],[1.04,.40,.11]];
    let mountain = 0;
    for (const [pos, amp, spread] of peaks) mountain = Math.max(mountain, amp * Math.max(0, 1 - Math.abs(t-pos)/spread));
    const texture = .027*Math.sin(t*61+d*4) + .017*Math.sin(t*112+d*3) + .009*Math.sin(t*237+d*9);
    return h * (.84 + d*.46 - (.98 - d*.3) * mountain + texture + d * .038 * Math.cos(t * 27 + d * 7));
  }
  for (let i = 0; i < 39; i++) {
    const d = i/38;
    ctx.beginPath(); ctx.moveTo(-2, h + 1);
    for (let x = -2; x <= w + 3; x += 2.5) ctx.lineTo(x, silhouette(x/w, d));
    ctx.lineTo(w + 3, h + 1); ctx.closePath();
    ctx.fillStyle = "rgb(" + Math.round(51-25*d) + "," + Math.round(86-24*d) + "," + Math.round(62-14*d) + ")";
    ctx.fill();
    ctx.strokeStyle = i === 0 ? "#aec197" : "rgba(176,199,150," + (.66 - .28*d) + ")";
    ctx.lineWidth = i === 0 ? 1.5 : .8; ctx.stroke();
  }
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
    button.append(title, track);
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
    renderComparison();
  });
});

function renderForecast() {
  $("#forecast-note").textContent = "Соңғы дерек күні — " + dateLabel(data.forecast_cutoff) + ". Болжам осы күннен кейінгі аптаға есептелген.";
  $("#forecast-location").textContent = data.city.name + " · статистикалық модель, °C";
  const dow = ["Жс", "Дс", "Сс", "Ср", "Бс", "Жм", "Сб"];
  $("#forecast-days").replaceChildren(...data.forecast.map(row => {
    const item = element("li");
    const [year, month, day] = row.date.split("-").map(Number);
    const weekday = dow[new Date(Date.UTC(year, month-1, day)).getUTCDay()];
    item.append(element("span", "forecast-weekday", weekday), element("strong", "forecast-temp", displayNumber(row.tmean) + "°"), element("span", "forecast-date", String(day) + " " + shortMonths[month-1].toLowerCase()));
    item.title = dateLabel(row.date) + " · " + displayTemp(row.tmean);
    return item;
  }));
  const ordered = [...data.metrics].sort((a,b) => Number(b.is_selected) - Number(a.is_selected));
  $("#model-rows").replaceChildren(...ordered.map(row => {
    const line = element("div", "model-row");
    const name = element("span", "model-row-name", modelNames[row.model] || row.model);
    if (row.is_selected) name.append(element("span", "selected-model", "Таңдалды"));
    line.append(name, element("strong", "", displayTemp(row.mae)));
    return line;
  }));
  const test = ordered[0];
  $("#test-period").textContent = test && test.test_start && test.test_end
    ? "Сынақ кезеңі · " + periodLabel(test.test_start, test.test_end)
    : "Қате бөлек сынақ кезеңінде есептелді.";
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
    ctx.strokeStyle = v===0 ? "#acb8a8" : "#dce2d5"; ctx.lineWidth = v===0 ? 1 : .8;
    ctx.setLineDash(v===0 ? [] : [2.5, 3.5]); ctx.stroke();
    ctx.fillStyle="#67746b"; ctx.fillText(String(v).replace("-", "−")+"°", left-6, y(v));
  }
  ctx.setLineDash([]);
  ctx.textAlign = "center"; ctx.textBaseline = "top"; ctx.fillStyle="#627167";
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
    ctx.closePath(); ctx.fillStyle="#dbe7d1b5"; ctx.fill();
    ctx.lineWidth = 1.15; ctx.strokeStyle="#b4c8a7";
    for (const key of ["min", "max"]) {
      ctx.beginPath();
      part.forEach((i,j) => j ? ctx.lineTo(x(i), y(rows[i][key])) : ctx.moveTo(x(i), y(rows[i][key])));
      ctx.stroke();
    }
  }
  for (const part of segments(["mean"])) {
    ctx.beginPath(); part.forEach((i,j) => j ? ctx.lineTo(x(i), y(rows[i].mean)) : ctx.moveTo(x(i), y(rows[i].mean)));
    ctx.lineWidth=2.6; ctx.strokeStyle="#bd613f"; ctx.stroke();
    for (const i of part) {
      ctx.beginPath(); ctx.arc(x(i), y(rows[i].mean), 2.8, 0, 2*Math.PI);
      ctx.fillStyle="#fffefa"; ctx.fill(); ctx.lineWidth=1.65; ctx.stroke();
    }
  }
  if (activeMonth !== null && valid(rows[activeMonth]?.mean)) {
    const i = activeMonth;
    ctx.strokeStyle="#81917c"; ctx.lineWidth=.8; ctx.setLineDash([2,3]);
    ctx.beginPath(); ctx.moveTo(x(i),yTop); ctx.lineTo(x(i),yBottom); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(x(i),y(rows[i].mean),4.5,0,2*Math.PI); ctx.fillStyle="#bd613f"; ctx.fill(); ctx.strokeStyle="#fffefa"; ctx.lineWidth=1.5; ctx.stroke();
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

function render() {
  $("#dashboard").hidden=false;
  selectOptions("#city", data.cities.map(c => [c.id,c.name]), data.city.id);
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
  renderComparison(); renderForecast(); renderTable();
  $("#source-summary").textContent = "ERA5 реанализінің күндік деректері · " + periodLabel(data.coverage.start, data.coverage.end) + ".";
  const link = $("#source-link");
  link.textContent = data.source.name + " ↗"; link.href = data.source.url;
  clearHighlight(); drawIcons();
}

async function load(city = "almaty", year, push=false) {
  if (request) request.abort();
  const controller = new AbortController(); request=controller;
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
    if (data) { $("#city").value=data.city.id; $("#year").value=data.year; }
  } finally {
    if (request===controller) $("#dashboard").setAttribute("aria-busy","false");
  }
}
$("#city").addEventListener("change", () => load($("#city").value,$("#year").value,true));
$("#year").addEventListener("change", () => load($("#city").value,$("#year").value,true));
function loadAddress() {
  const params=new URLSearchParams(location.search);
  return load(params.get("city") || "almaty",params.get("year"));
}
$("#retry").addEventListener("click", () => data ? load(data.city.id, data.year) : load("almaty"));
window.addEventListener("popstate",loadAddress);
function setNav() {
  const hash=location.hash || "#overview";
  document.querySelectorAll("nav a").forEach(a => {
    if (a.hash===hash || (a.hash==="#overview" && hash==="#top")) a.setAttribute("aria-current","location");
    else a.removeAttribute("aria-current");
  });
}
window.addEventListener("hashchange",setNav);
const resize = new ResizeObserver(() => { drawLandscape(); drawIcons(); chart(); });
resize.observe($("#landscape")); resize.observe($("#monthly-chart"));
setNav(); drawLandscape(); drawIcons(); loadAddress();
document.fonts.ready.then(() => { drawIcons(); chart(); });
