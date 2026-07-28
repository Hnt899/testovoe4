const STORAGE_KEY = "crm.leads.v1";
const STAGES = [
  "Новый лид",
  "Квалифицирован",
  "Назначена консультация",
  "Отказ",
];

/** Порядок важен: сначала длинные коды (+375, +380, +971), потом короткие. */
const COUNTRIES = [
  { iso: "BY", dial: "375", flag: "🇧🇾", name: "Беларусь", localLen: 9, groups: "XX XXX-XX-XX" },
  { iso: "UA", dial: "380", flag: "🇺🇦", name: "Украина", localLen: 9, pattern: "XX XXX-XX-XX" },
  { iso: "AE", dial: "971", flag: "🇦🇪", name: "ОАЭ", localLen: 9, pattern: "XX XXX XXXX" },
  { iso: "TR", dial: "90", flag: "🇹🇷", name: "Турция", localLen: 10, pattern: "XXX XXX XX XX" },
  { iso: "CN", dial: "86", flag: "🇨🇳", name: "Китай", localLen: 11, pattern: "XXX XXXX XXXX" },
  { iso: "GB", dial: "44", flag: "🇬🇧", name: "Великобритания", localLen: 10, pattern: "XXXX XXXXXX" },
  { iso: "DE", dial: "49", flag: "🇩🇪", name: "Германия", localLen: 11, pattern: "XXX XXXXXXXX" },
  { iso: "US", dial: "1", flag: "🇺🇸", name: "США / Канада", localLen: 10, pattern: "(XXX) XXX-XXXX" },
  { iso: "KZ", dial: "7", flag: "🇰🇿", name: "Казахстан", localLen: 10, pattern: "XXX XXX-XX-XX",
    // мобильные KZ часто 7xx
    detectLocal: (local) => /^7\d{9}$/.test(local) },
  { iso: "RU", dial: "7", flag: "🇷🇺", name: "Россия", localLen: 10, pattern: "XXX XXX-XX-XX",
    detectLocal: (local) => /^[89]\d{9}$/.test(local) || /^\d{10}$/.test(local) },
];

const form = document.getElementById("lead-form");
const errorEl = document.getElementById("error");
const leadsEl = document.getElementById("leads");
const countEl = document.getElementById("count");
const clearBtn = document.getElementById("clear-all");
const phoneInput = document.getElementById("phone");
const countrySelect = document.getElementById("country");

function uid() {
  return `lead_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function loadLeads() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLeads(leads) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(leads));
}

function showError(message) {
  errorEl.hidden = !message;
  errorEl.textContent = message || "";
}

function getCountry(iso) {
  return COUNTRIES.find((c) => c.iso === iso) || COUNTRIES.find((c) => c.iso === "RU");
}

function onlyDigits(value) {
  return String(value || "").replace(/\D+/g, "");
}

function applyPattern(digits, pattern) {
  let i = 0;
  let out = "";
  for (const ch of pattern) {
    if (i >= digits.length) break;
    if (ch === "X") {
      out += digits[i++];
    } else {
      out += ch;
    }
  }
  // хвост цифр, если паттерн короче (не даём потерять ввод до обрезки)
  if (i < digits.length) out += digits.slice(i);
  return out.trim();
}

function formatLocal(digits, iso) {
  const country = getCountry(iso);
  const clipped = digits.slice(0, country.localLen);
  return applyPattern(clipped, country.pattern);
}

function formatE164(iso, localDigits) {
  const country = getCountry(iso);
  const local = localDigits.slice(0, country.localLen);
  return `+${country.dial} ${formatLocal(local, iso)}`.trim();
}

/**
 * Разбор сырого ввода: автоопределение страны по префиксу,
 * 8XXXXXXXXXX → RU, голые 10 цифр с 9 → RU и т.п.
 */
function parsePhoneInput(raw, currentIso) {
  let digits = onlyDigits(raw);
  if (!digits) {
    return { iso: currentIso, local: "", display: "" };
  }

  // Локальный российский/казахский ввод с ведущей 8
  if (/^8\d{10}$/.test(digits)) {
    const local = digits.slice(1);
    const iso = /^7/.test(local) ? "KZ" : "RU";
    return { iso, local, display: formatLocal(local, iso) };
  }

  // Уже с кодом страны (с плюсом или без)
  for (const country of COUNTRIES) {
    if (digits.startsWith(country.dial)) {
      const local = digits.slice(country.dial.length).slice(0, country.localLen);
      // для +7 различаем RU/KZ по первой цифре локальной части
      if (country.dial === "7") {
        const iso = /^7/.test(local) ? "KZ" : "RU";
        return { iso, local: local.slice(0, 10), display: formatLocal(local, iso) };
      }
      return { iso: country.iso, local, display: formatLocal(local, country.iso) };
    }
  }

  // Без кода — оставляем выбранную страну, только маска
  const country = getCountry(currentIso);
  const local = digits.slice(0, country.localLen);
  return { iso: currentIso, local, display: formatLocal(local, currentIso) };
}

function syncPhoneField(raw) {
  const currentIso = countrySelect.value || "RU";
  const parsed = parsePhoneInput(raw, currentIso);
  if (parsed.iso !== countrySelect.value) {
    countrySelect.value = parsed.iso;
  }
  phoneInput.value = parsed.display;
  phoneInput.dataset.local = parsed.local;
  phoneInput.dataset.iso = parsed.iso;
  phoneInput.placeholder = getCountry(parsed.iso).pattern.replaceAll("X", "0");
  return parsed;
}

function isPhoneComplete(iso, local) {
  const country = getCountry(iso);
  return onlyDigits(local).length === country.localLen;
}

function render() {
  const leads = loadLeads();
  countEl.textContent = String(leads.length);

  if (!leads.length) {
    leadsEl.innerHTML = `<p class="empty">Пока пусто — сохрани первого лида.</p>`;
    return;
  }

  leadsEl.innerHTML = leads
    .map((lead) => {
      const stageOptions = STAGES.map(
        (s) =>
          `<option value="${s}" ${s === lead.stage ? "selected" : ""}>${s}</option>`
      ).join("");
      const country = getCountry(lead.country || "RU");
      return `
      <article class="lead" data-id="${lead.id}">
        <div class="lead-top">
          <div>
            <div class="lead-name">${escapeHtml(lead.name)}</div>
            <div class="lead-phone">${escapeHtml(lead.phone)} <span class="tag">${country.flag} ${escapeHtml(country.name)}</span></div>
          </div>
          <div class="tags">
            <span class="tag ${lead.source === "Тёплый" ? "warm" : ""}">${escapeHtml(lead.source)}</span>
            <span class="tag">${escapeHtml(lead.owner)}</span>
            <span class="tag">${escapeHtml(lead.stage)}</span>
            ${lead.tzRequested ? `<span class="tag tz">ТЗ запрошено</span>` : ""}
          </div>
        </div>
        <div class="lead-actions">
          <label>
            Этап
            <select class="stage-select" aria-label="Сменить этап">
              ${stageOptions}
            </select>
          </label>
          <button type="button" class="btn ghost small js-api">POST /api/leads</button>
        </div>
      </article>`;
    })
    .join("");
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function demoApiPost(lead) {
  try {
    await fetch("/api/leads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(lead),
    });
  } catch (err) {
    console.info("API demo request fired (ожидаемо может упасть без бэкенда)", err);
  }
}

phoneInput.addEventListener("input", () => {
  const caretAtEnd = phoneInput.selectionStart === phoneInput.value.length;
  syncPhoneField(phoneInput.value);
  if (caretAtEnd) {
    const len = phoneInput.value.length;
    phoneInput.setSelectionRange(len, len);
  }
});

phoneInput.addEventListener("paste", (event) => {
  event.preventDefault();
  const text = event.clipboardData?.getData("text") || "";
  syncPhoneField(text);
});

countrySelect.addEventListener("change", () => {
  const local = onlyDigits(phoneInput.dataset.local || phoneInput.value);
  const iso = countrySelect.value;
  phoneInput.value = formatLocal(local, iso);
  phoneInput.dataset.local = local.slice(0, getCountry(iso).localLen);
  phoneInput.dataset.iso = iso;
  phoneInput.placeholder = getCountry(iso).pattern.replaceAll("X", "0");
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = form.name.value.trim();
  const parsed = syncPhoneField(phoneInput.value);
  const phone = formatE164(parsed.iso, parsed.local);

  if (!name) {
    showError("Заполни имя и телефон — без них лид не сохранить.");
    return;
  }
  if (!parsed.local) {
    showError("Укажи номер телефона.");
    return;
  }
  if (!isPhoneComplete(parsed.iso, parsed.local)) {
    const need = getCountry(parsed.iso).localLen;
    showError(`Номер неполный: нужно ${need} цифр после кода +${getCountry(parsed.iso).dial}.`);
    return;
  }

  showError("");

  const lead = {
    id: uid(),
    name,
    phone,
    country: parsed.iso,
    source: form.source.value,
    owner: form.owner.value,
    stage: form.stage.value,
    tzRequested: form.tz.checked,
    createdAt: new Date().toISOString(),
  };

  const leads = loadLeads();
  leads.unshift(lead);
  saveLeads(leads);
  form.reset();
  form.source.value = "Холодный";
  form.owner.value = "Лидоруб";
  form.stage.value = "Новый лид";
  countrySelect.value = "RU";
  phoneInput.value = "";
  phoneInput.dataset.local = "";
  phoneInput.dataset.iso = "RU";
  phoneInput.placeholder = getCountry("RU").pattern.replaceAll("X", "0");
  render();
});

leadsEl.addEventListener("change", (event) => {
  const select = event.target.closest(".stage-select");
  if (!select) return;
  const card = select.closest(".lead");
  const id = card?.dataset.id;
  if (!id) return;

  const leads = loadLeads();
  const idx = leads.findIndex((l) => l.id === id);
  if (idx === -1) return;
  leads[idx].stage = select.value;
  saveLeads(leads);
  render();
});

leadsEl.addEventListener("click", (event) => {
  const btn = event.target.closest(".js-api");
  if (!btn) return;
  const card = btn.closest(".lead");
  const id = card?.dataset.id;
  const lead = loadLeads().find((l) => l.id === id);
  if (lead) demoApiPost(lead);
});

clearBtn.addEventListener("click", () => {
  if (!confirm("Удалить все лиды из localStorage?")) return;
  localStorage.removeItem(STORAGE_KEY);
  render();
});

syncPhoneField("");
render();
