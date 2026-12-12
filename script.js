const GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";
const WEATHER_URL = "https://api.open-meteo.com/v1/forecast";
const $ = (id) => document.getElementById(id);

let selectedLocation = { name: "تهران", latitude: 35.6892, longitude: 51.3890, admin1: "تهران", country: "ایران", timezone: "Asia/Tehran" };
let isCelsius = true;
let chartInstance = null;
let searchTimer = null;
let searchAbort = null;

const faWeekdays = ["یکشنبه","دوشنبه","سه‌شنبه","چهارشنبه","پنجشنبه","جمعه","شنبه"];
const faMonths = ["ژانویه","فوریه","مارس","آوریل","مه","ژوئن","ژوئیه","اوت","سپتامبر","اکتبر","نوامبر","دسامبر"];

function weatherInfo(code, isDay = 1) {
  if (code === 0) return { text: isDay ? "آسمان صاف" : "آسمان صاف", icon: isDay ? "☀️" : "🌙", scene: isDay ? "sunny" : "clear-night" };
  if ([1,2].includes(code)) return { text: code === 1 ? "کمی ابری" : "نیمه‌ابری", icon: "🌤️", scene: "partly" };
  if (code === 3) return { text: "ابری", icon: "☁️", scene: "cloudy" };
  if ([45,48].includes(code)) return { text: "مه‌آلود", icon: "🌫️", scene: "cloudy" };
  if ([51,53,55,56,57].includes(code)) return { text: "نم‌نم باران", icon: "🌦️", scene: "rain" };
  if ([61,63,65,66,67,80,81,82].includes(code)) return { text: "بارانی", icon: "🌧️", scene: "rain" };
  if ([71,73,75,77,85,86].includes(code)) return { text: "برفی", icon: "❄️", scene: "snow" };
  if ([95,96,99].includes(code)) return { text: "رعدوبرق", icon: "⛈️", scene: "storm" };
  return { text: "متغیر", icon: "🌤️", scene: "cloudy" };
}

function displayTemp(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "--";
  const converted = isCelsius ? Number(value) : Number(value) * 9 / 5 + 32;
  return Math.round(converted);
}
function degreeText() { return isCelsius ? "°C" : "°F"; }
function formatTime(iso) { return iso ? iso.slice(11,16) : "--:--"; }
function formatDay(iso, index) {
  if (index === 0) return "امروز";
  if (index === 1) return "فردا";
  const d = new Date(`${iso}T12:00:00`);
  return faWeekdays[d.getDay()];
}
function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2800);
}
function setStatus(message) { $("statusText").textContent = message; }

async function searchIranCities(query) {
  const url = new URL(GEOCODING_URL);
  url.search = new URLSearchParams({ name: query, count: "100", language: "fa", countryCode: "IR", format: "json" });
  if (searchAbort) searchAbort.abort();
  searchAbort = new AbortController();
  const response = await fetch(url, { signal: searchAbort.signal });
  if (!response.ok) throw new Error("خطا در جست‌وجوی شهرها");
  const data = await response.json();
  return (data.results || []).filter(item => item.country_code === "IR");
}

function renderSearchResults(results) {
  const box = $("searchResults");
  box.innerHTML = "";
  if (!results.length) {
    box.innerHTML = '<div class="search-result"><span>شهری با این نام پیدا نشد.</span></div>';
    box.classList.add("show");
    return;
  }
  results.forEach(place => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "search-result";
    button.setAttribute("role", "option");
    const placeName = document.createElement("span");
    placeName.textContent = place.name;
    const meta = document.createElement("small");
    meta.textContent = [place.admin1, place.country].filter(Boolean).join("، ");
    button.append(placeName, meta);
    button.addEventListener("click", () => {
      selectedLocation = {
        name: place.name, latitude: place.latitude, longitude: place.longitude,
        admin1: place.admin1 || "", country: place.country || "ایران", timezone: place.timezone || "auto"
      };
      $("cityInput").value = "";
      box.classList.remove("show");
      loadWeather();
    });
    box.appendChild(button);
  });
  box.classList.add("show");
}

async function performSearch(query) {
  if (query.trim().length < 2) {
    $("searchResults").classList.remove("show");
    return;
  }
  try {
    const results = await searchIranCities(query.trim());
    renderSearchResults(results);
  } catch (error) {
    if (error.name !== "AbortError") showToast("جست‌وجوی شهرها با خطا روبه‌رو شد.");
  }
}

async function loadWeather() {
  setStatus("در حال دریافت آخرین پیش‌بینی...");
  $("cityName").textContent = selectedLocation.name;
  const params = new URLSearchParams({
    latitude: selectedLocation.latitude,
    longitude: selectedLocation.longitude,
    current: "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,pressure_msl,wind_speed_10m",
    hourly: "temperature_2m,precipitation_probability,weather_code",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max",
    timezone: selectedLocation.timezone || "auto",
    forecast_days: "7"
  });
  try {
    const response = await fetch(`${WEATHER_URL}?${params}`);
    if (!response.ok) throw new Error("Weather API error");
    const data = await response.json();
    renderWeather(data);
    setStatus(`آب‌وهوای ${selectedLocation.name} با موفقیت به‌روز شد`);
    $("updatedAt").textContent = `آخرین دریافت: ${new Date().toLocaleTimeString("fa-IR", {hour:"2-digit",minute:"2-digit"})}`;
  } catch (error) {
    setStatus("دریافت اطلاعات ناموفق بود.");
    showToast("اتصال به سرویس هواشناسی برقرار نشد. دوباره تلاش کن.");
  }
}

function renderWeather(data) {
  const c = data.current, d = data.daily, h = data.hourly;
  const nowWeather = weatherInfo(c.weather_code, c.is_day);
  $("temperature").textContent = displayTemp(c.temperature_2m);
  $("degree").textContent = degreeText();
  $("condition").textContent = nowWeather.text;
  $("feelsLike").textContent = `${displayTemp(c.apparent_temperature)}${degreeText()}`;
  $("humidity").textContent = `${c.relative_humidity_2m}%`;
  $("wind").textContent = `${Math.round(c.wind_speed_10m)} km/h`;
  $("pressure").textContent = `${Math.round(c.pressure_msl)} hPa`;
  $("uv").textContent = d.uv_index_max?.[0] ?? "--";
  $("maxTemp").textContent = `${displayTemp(d.temperature_2m_max[0])}${degreeText()}`;
  $("minTemp").textContent = `${displayTemp(d.temperature_2m_min[0])}${degreeText()}`;
  $("rainChance").textContent = `${d.precipitation_probability_max?.[0] ?? 0}%`;
  $("sunrise").textContent = formatTime(d.sunrise?.[0]);
  $("sunset").textContent = formatTime(d.sunset?.[0]);

  const date = new Date(`${c.time.slice(0,10)}T12:00:00`);
  $("dateText").textContent = `${faWeekdays[date.getDay()]}، ${date.toLocaleDateString("fa-IR")}`;
  $("weatherScene").dataset.weather = nowWeather.scene;

  renderHourly(h, c.time);
  renderWeekly(d);
  renderChart(h, c.time);
}

function renderHourly(hourly, currentTime) {
  const list = $("hourlyList");
  list.innerHTML = "";
  const start = Math.max(0, hourly.time.findIndex(t => t >= currentTime));
  const indices = Array.from({length:8}, (_,i) => start + i * 3).filter(i => i < hourly.time.length);
  indices.forEach((i, idx) => {
    const info = weatherInfo(hourly.weather_code[i]);
    const item = document.createElement("div");
    item.className = "hour-item";
    item.innerHTML = `<span class="hour-time">${idx === 0 ? "اکنون" : formatTime(hourly.time[i])}</span><span class="hour-icon">${info.icon}</span><b>${displayTemp(hourly.temperature_2m[i])}${degreeText()}</b>`;
    list.appendChild(item);
  });
}
function renderWeekly(daily) {
  const list = $("weeklyList");
  list.innerHTML = "";
  daily.time.forEach((day, i) => {
    const info = weatherInfo(daily.weather_code[i]);
    const item = document.createElement("div");
    item.className = "day-item";
    item.innerHTML = `<div class="day-name">${formatDay(day,i)}</div><span class="day-icon">${info.icon}</span><div class="day-desc">${info.text}</div><div class="day-temps"><b>${displayTemp(daily.temperature_2m_max[i])}°</b><span>${displayTemp(daily.temperature_2m_min[i])}°</span></div>`;
    list.appendChild(item);
  });
}
function renderChart(hourly, currentTime) {
  const canvas = $("temperatureChart");
  if (!window.Chart || !canvas) return;
  const start = Math.max(0, hourly.time.findIndex(t => t >= currentTime));
  const labels = [], values = [];
  for (let i=start; i<Math.min(start+24,hourly.time.length); i+=3) {
    labels.push(formatTime(hourly.time[i]));
    values.push(displayTemp(hourly.temperature_2m[i]));
  }
  if (chartInstance) chartInstance.destroy();
  chartInstance = new Chart(canvas, {
    type: "line",
    data: { labels, datasets: [{ data: values, borderColor: "#69b7ff", backgroundColor: "rgba(91,168,246,.13)", fill: true, tension: .42, borderWidth: 2.5, pointRadius: 3, pointBackgroundColor: "#c5e5ff" }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display:false }, tooltip: { rtl:true, titleFont:{family:"Vazirmatn"}, bodyFont:{family:"Vazirmatn"}, callbacks:{label:(ctx)=>` ${ctx.raw}${degreeText()}`} } }, scales: { x:{ grid:{display:false}, ticks:{color:"#829bb5",font:{family:"Vazirmatn",size:9}} }, y:{ grid:{color:"rgba(151,183,220,.08)"}, ticks:{color:"#829bb5",font:{family:"Vazirmatn",size:9},callback:(v)=>`${v}°`} } } }
  });
}

$("searchForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const query = $("cityInput").value.trim();
  if (query.length < 2) return showToast("نام شهر را کامل‌تر وارد کن.");
  await performSearch(query);
});
$("cityInput").addEventListener("input", () => {
  clearTimeout(searchTimer);
  const query = $("cityInput").value;
  searchTimer = setTimeout(() => performSearch(query), 300);
});
document.addEventListener("click", (event) => {
  if (!event.target.closest(".search-wrap")) $("searchResults").classList.remove("show");
});
$("cityChips").addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-city]");
  if (!button) return;
  try {
    const results = await searchIranCities(button.dataset.city);
    const match = results[0];
    if (!match) return showToast("این شهر در فهرست پیدا نشد.");
    selectedLocation = { name:match.name, latitude:match.latitude, longitude:match.longitude, admin1:match.admin1||"", country:"ایران", timezone:match.timezone||"auto" };
    loadWeather();
  } catch { showToast("جست‌وجوی شهر ناموفق بود."); }
});
$("unitToggle").addEventListener("click", () => {
  isCelsius = !isCelsius;
  $("unitToggle").textContent = degreeText();
  loadWeather();
});
$("locationBtn").addEventListener("click", () => {
  if (!navigator.geolocation) return showToast("مرورگر از موقعیت مکانی پشتیبانی نمی‌کند.");
  setStatus("در انتظار اجازه دسترسی به موقعیت مکانی...");
  navigator.geolocation.getCurrentPosition(async (position) => {
    selectedLocation = { name:"موقعیت فعلی شما", latitude:position.coords.latitude, longitude:position.coords.longitude, timezone:"auto" };
    loadWeather();
  }, () => {
    setStatus("موقعیت مکانی در دسترس نیست.");
    showToast("برای استفاده از موقعیت مکانی، اجازه دسترسی مرورگر را فعال کن.");
  }, { enableHighAccuracy:true, timeout:10000 });
});

loadWeather();
