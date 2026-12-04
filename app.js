
/* =====================================================
   A350 OIL TRACKER
   ===================================================== */

const STORAGE_KEY = "a350_oil_tracker_flights_v1";
const A320_STORAGE_KEY = "a320_oil_tracker_replenishments_v1";

let flights = loadFlights();
let a320Records = loadA320Records();
let engineVersion = "XWB-84";

const $ = id => document.getElementById(id);

const fmt = (n, digits = 3) => Number(n).toFixed(digits);

/* =====================================================
   STORAGE
   ===================================================== */

function loadStorage(key) {
  try {
    const data = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function loadFlights() {
  return loadStorage(STORAGE_KEY).sort(
    (a,b) => new Date(a.date)-new Date(b.date)
  );
}

function loadA320Records() {
  return loadStorage(A320_STORAGE_KEY).sort(
    (a,b) => new Date(a.date)-new Date(b.date)
  );
}

function saveFlights() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(flights));
}

function saveA320Records() {
  localStorage.setItem(
    A320_STORAGE_KEY,
    JSON.stringify(a320Records)
  );
}

/* =====================================================
   COMMON INPUT FUNCTIONS
   ===================================================== */

function parseNumber(value) {
  const clean = String(value ?? "").trim().replace(",", ".");

  if (clean === "") return 0;
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;

  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

function parseFlightTime(value) {
  const raw = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s/g, "");

  if (!raw) return null;

  let match = raw.match(/^(\d+)(?:h|:|\.)(\d{1,2})$/);

  if (match) {
    const h = Number(match[1]);
    const m = Number(match[2]);

    if (m > 59) return null;

    return h + m / 60;
  }

  match = raw.match(/^(\d+)h$/);

  if (match) {
    return Number(match[1]) > 0 ? Number(match[1]) : null;
  }

  match = raw.match(/^(\d+)$/);

  if (match) {
    return Number(match[1]) > 0 ? Number(match[1]) : null;
  }

  return null;
}

function formatHours(hours) {
  const totalMinutes = Math.round(hours * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;

  return m === 0
    ? `${h}h`
    : `${h}h${String(m).padStart(2,"0")}`;
}

/* =====================================================
   A350 - REAL TIME PROGRESS
   ===================================================== */

function updateA350Progress() {
  const raw = $("flightTime").value.trim();
  const currentHours = parseFlightTime(raw);

  if (raw && currentHours === null) {
    $("a350ProgressMessage").textContent =
      "Format invalide : exemple 10h30";

    return;
  }

  // Include the flight currently being entered.
  // The reference window remains the last two flights.

  let records = [...flights];

  if (currentHours !== null) {
    records.push({
      date: new Date().toISOString(),
      hours: currentHours
    });
  }

  const hours = records
    .slice(-2)
    .reduce((sum, flight) => sum + flight.hours, 0);

  const percentage = Math.min((hours / 25) * 100, 100);

  $("a350ProgressText").textContent =
    `${formatHours(hours)} / 25h`;

  $("a350ProgressBar").style.width =
    `${percentage}%`;

  if (hours >= 25) {
    $("a350ProgressMessage").textContent =
      "25 FH atteintes : période de référence atteinte.";
  } else {
    $("a350ProgressMessage").textContent =
      `Il reste ${formatHours(25 - hours)} avant 25 FH.`;
  }
}

/* =====================================================
   A350 - CALCULATION
   ===================================================== */

function statusFor(value) {
  if (value > 0.48) {
    return {
      cls:"critical",
      title:"LIMITE DÉPASSÉE",
      action:"Limite dépassée : demander une recommandation au MCC."
    };
  }

  if (value > 0.30) {
    return {
      cls:"warning",
      title:"PAS BON – HOC",
      action:"Contrôle HOC selon la procédure AMM applicable."
    };
  }

  return {
    cls:"good",
    title:"BON",
    action:"Aucune action HOC déclenchée par ce seuil."
  };
}

function calculate(engine, data = flights) {
  const sorted = [...data].sort(
    (a,b) => new Date(a.date)-new Date(b.date)
  );

  if (sorted.length < 2) return null;

  const lastTwo = sorted.slice(-2);

  const hours = lastTwo.reduce(
    (sum,f) => sum + f.hours, 0
  );

  const upliftKey = engine === 1 ? "uplift1" : "uplift2";

  const uplift = lastTwo.reduce(
    (sum,f) => sum + f[upliftKey], 0
  );

  if (hours <= 0) return null;

  if (hours >= 25) {
    return {
      value: uplift / hours,
      method: `2 derniers vols : ${fmt(hours)} FH`
    };
  }

  if (sorted.length < 3) return null;

  const previous = sorted[sorted.length - 3];

  if (!previous || previous.hours <= 0) return null;

  const previousRate = previous[upliftKey] / previous.hours;
  const missing = 25 - hours;

  return {
    value: (uplift + previousRate * missing) / 25,
    method: `25 FH : complément de ${fmt(missing)} FH`
  };
}

function previewRecords() {
  const time = parseFlightTime($("flightTime").value);
  const one = parseNumber($("uplift1").value);
  const two = parseNumber($("uplift2").value);

  if (
    time === null ||
    one === null ||
    two === null ||
    one < 0 ||
    two < 0
  ) {
    return flights;
  }

  return [
    ...flights,
    {
      date: new Date().toISOString(),
      hours: time,
      uplift1: one,
      uplift2: two
    }
  ];
}

function resultCard(engine,result) {
  if (!result) {
    return `<article class="result-card">
      <div class="result-top">
        <span class="engine-name">ENG ${engine}</span>
      </div>
      <div class="result-value">— <small>US qt/h</small></div>
      <div class="method">Données insuffisantes</div>
      <p class="action muted">
        Minimum : 2 vols et, si nécessaire, un vol précédent pour compléter les 25 FH.
      </p>
    </article>`;
  }

  const status = statusFor(result.value);

  return `<article class="result-card">
    <div class="result-top">
      <span class="engine-name">ENG ${engine}</span>
      <span class="status ${status.cls}">${status.title}</span>
    </div>
    <div class="result-value">
      ${fmt(result.value)} <small>US qt/h</small>
    </div>
    <div class="method">${result.method}</div>
    <p class="action">${status.action}</p>
  </article>`;
}

function render() {
  const preview = previewRecords();

  const r1 = calculate(1,preview);
  const r2 = calculate(2,preview);

  $("engineResults").innerHTML =
    resultCard(1,r1) + resultCard(2,r2);

  $("maintenanceResults").innerHTML = [
    [1,r1],
    [2,r2]
  ].map(([engine,result]) => {
    const action = result ? statusFor(result.value) : null;

    return `<div class="maintenance-card">
      <strong>ENG ${engine}</strong>
      <p class="${action ? action.cls : "muted"}">
        ${action ? action.action : "En attente de données suffisantes."}
      </p>
    </div>`;
  }).join("");

  $("flightCount").textContent =
    `${flights.length} flight${flights.length === 1 ? "" : "s"}`;

  if (!flights.length) {
    $("historyList").innerHTML =
      `<div class="empty-history">Aucun vol enregistré pour le moment.</div>`;
  } else {
    $("historyList").innerHTML = [...flights].reverse().map(f => `
      <div class="history-item">
        <div class="history-date">
          ${new Date(f.date).toLocaleString("fr-FR")}
        </div>
        <div class="history-details">
          <span>FH : ${fmt(f.hours,3)}</span>
          <span>ENG 1 : ${fmt(f.uplift1,2)} qt</span>
          <span>ENG 2 : ${fmt(f.uplift2,2)} qt</span>
        </div>
      </div>
    `).join("");
  }

  updateA350Progress();
}

function addFlight() {
  $("formError").textContent = "";

  const hours = parseFlightTime($("flightTime").value);
  const one = parseNumber($("uplift1").value);
  const two = parseNumber($("uplift2").value);

  if (hours === null) {
    $("formError").textContent =
      "Durée invalide. Exemple attendu : 10h30.";
    return;
  }

  if (one === null || two === null || one < 0 || two < 0) {
    $("formError").textContent =
      "Vérifie les quantités UPLIFT : nombres positifs ou zéro.";
    return;
  }

  flights.push({
    date: new Date().toISOString(),
    hours,
    uplift1: one,
    uplift2: two
  });

  flights.sort(
    (a,b) => new Date(a.date)-new Date(b.date)
  );

  saveFlights();

  $("uplift1").value = "";
  $("uplift2").value = "";
  $("flightTime").value = "";

  render();
}

function resetCalculation() {
  if (!confirm(
    "ATTENTION !\n\n" +
    "Supprimer tout l'historique A350 et les valeurs saisies ?"
  )) return;

  flights = [];

  saveFlights();

  $("flightTime").value = "";
  $("uplift1").value = "";
  $("uplift2").value = "";
  $("formError").textContent = "";

  render();

  window.scrollTo({top:0,behavior:"smooth"});
}

/* =====================================================
   A320 - CFM56-5B
   NT 79-004 REVISION 08
   ===================================================== */

// 1 US qt = 0.946352946 litres

const A320_L_PER_US_QT = 0.946352946;

// Original thresholds from the technical note

const A320_NORMAL_LH = 0.57;
const A320_HOC_LH = 0.85;
const A320_MAX_LH = 1.51;

// Convert the thresholds into US qt/h.
// Comparisons use unrounded values.

const A320_NORMAL_LIMIT =
  A320_NORMAL_LH / A320_L_PER_US_QT;

const A320_HOC_LIMIT =
  A320_HOC_LH / A320_L_PER_US_QT;

const A320_MAX_LIMIT =
  A320_MAX_LH / A320_L_PER_US_QT;

/* =====================================================
   A320 - REAL TIME PROGRESS
   ===================================================== */

function updateA320Progress() {
  const raw = $("a320Hours").value.trim();
  const hours = parseFlightTime(raw);

  if (raw && hours === null) {
    $("a320ProgressMessage").textContent =
      "Format invalide : exemple 10h30";

    return;
  }

  const current = hours || 0;
  const percentage = Math.min((current / 10) * 100,100);

  $("a320ProgressText").textContent =
    `${formatHours(current)} / 10h`;

  $("a320ProgressBar").style.width =
    `${percentage}%`;

  if (current >= 10) {
    $("a320ProgressMessage").textContent =
      "Minimum de 10 FH atteint : calcul possible.";
  } else {
    $("a320ProgressMessage").textContent =
      `Il reste ${formatHours(10-current)} avant le minimum requis.`;
  }
}

/* =====================================================
   A320 - CALCULATION
   ===================================================== */

function calculateA320(engine,record) {
  if (!record || record.hours < 10) return null;

  const upliftKey = engine === 1 ? "uplift1" : "uplift2";

  return {
    value: record[upliftKey] / record.hours,
    hours: record.hours,
    uplift: record[upliftKey]
  };
}

function a320Status(value) {
  if (value > A320_MAX_LIMIT) {
    return {
      cls:"critical",
      title:"MAXIMUM EXCEEDED",
      action:"Consommation supérieure à la limite maximale serviceable de la NT 79-004."
    };
  }

  if (value > A320_HOC_LIMIT) {
    return {
      cls:"warning",
      title:"HOC – TROUBLESHOOTING",
      action:"Seuil HOC dépassé. Appliquer les TSM 79-00-00-810-818, 819 et 840."
    };
  }

  if (value > A320_NORMAL_LIMIT) {
    return {
      cls:"warning",
      title:"ABOVE NORMAL",
      action:"Au-dessus de la consommation normale attendue. Surveiller la tendance et comparer aux autres moteurs."
    };
  }

  return {
    cls:"good",
    title:"NORMAL",
    action:"Consommation dans la plage normale attendue."
  };
}

function a320ResultCard(engine,result) {
  if (!result) {
    return `<article class="result-card">
      <div class="result-top">
        <span class="engine-name">ENG ${engine}</span>
      </div>
      <div class="result-value">— <small>US qt/h</small></div>
      <div class="method">Données insuffisantes</div>
      <p class="action muted">
        Minimum requis : 10 Flight Hours depuis le dernier appoint.
      </p>
    </article>`;
  }

  const status = a320Status(result.value);

  return `<article class="result-card">
    <div class="result-top">
      <span class="engine-name">ENG ${engine}</span>
      <span class="status ${status.cls}">${status.title}</span>
    </div>
    <div class="result-value">
      ${fmt(result.value,3)} <small>US qt/h</small>
    </div>
    <div class="method">
      ${fmt(result.uplift,2)} US qt / ${fmt(result.hours,2)} FH
    </div>
    <p class="action">${status.action}</p>
  </article>`;
}

function renderA320() {
  const latest = a320Records.length
    ? a320Records[a320Records.length-1]
    : null;

  const r1 = calculateA320(1,latest);
  const r2 = calculateA320(2,latest);

  $("a320Results").innerHTML =
    a320ResultCard(1,r1) + a320ResultCard(2,r2);

  $("a320Maintenance").innerHTML = [
    [1,r1],
    [2,r2]
  ].map(([engine,result]) => {
    const status = result ? a320Status(result.value) : null;

    return `<div class="maintenance-card">
      <strong>ENG ${engine}</strong>
      <p class="${status ? status.cls : "muted"}">
        ${status ? status.action : "En attente d'au moins 10 FH depuis le dernier appoint."}
      </p>
    </div>`;
  }).join("");

  $("a320Count").textContent =
    `${a320Records.length} record${a320Records.length === 1 ? "" : "s"}`;

  if (!a320Records.length) {
    $("a320History").innerHTML =
      `<div class="empty-history">Aucun appoint enregistré pour le moment.</div>`;
  } else {
    $("a320History").innerHTML = [...a320Records].reverse().map(record => {
      const eng1 = calculateA320(1,record);
      const eng2 = calculateA320(2,record);

      return `
        <div class="a320-history-item">
          <strong>${new Date(record.date).toLocaleString("fr-FR")}</strong>
          <p>Flight Hours : ${fmt(record.hours,2)} FH</p>
          <p>ENG 1 UPLIFT : ${fmt(record.uplift1,2)} US qt</p>
          <p>ENG 2 UPLIFT : ${fmt(record.uplift2,2)} US qt</p>
          <p>
            ENG 1 : ${eng1 ? fmt(eng1.value,3)+" US qt/h" : "Moins de 10 FH"}
          </p>
          <p>
            ENG 2 : ${eng2 ? fmt(eng2.value,3)+" US qt/h" : "Moins de 10 FH"}
          </p>
        </div>
      `;
    }).join("");
  }

  updateA320Progress();
}

function addA320Replenishment() {
  $("a320Error").textContent = "";

  const hours = parseFlightTime($("a320Hours").value);
  const one = parseNumber($("a320Uplift1").value);
  const two = parseNumber($("a320Uplift2").value);

  if (hours === null) {
    $("a320Error").textContent =
      "Flight Hours invalides. Exemple : 10h30.";
    return;
  }

  if (one === null || two === null || one < 0 || two < 0) {
    $("a320Error").textContent =
      "Vérifie les quantités d'huile des deux moteurs.";
    return;
  }

  if (hours < 10) {
    $("a320Error").textContent =
      "La NT 79-004 demande un minimum de 10 Flight Hours pour le calcul.";
    return;
  }

  a320Records.push({
    date:new Date().toISOString(),
    hours,
    uplift1:one,
    uplift2:two
  });

  a320Records.sort(
    (a,b) => new Date(a.date)-new Date(b.date)
  );

  saveA320Records();

  $("a320Hours").value = "";
  $("a320Uplift1").value = "";
  $("a320Uplift2").value = "";

  renderA320();
}

function resetA320() {
  if (!confirm(
    "ATTENTION !\n\n" +
    "Voulez-vous vraiment supprimer tout l'historique A320 ?\n\n" +
    "Les données A350 ne seront pas affectées."
  )) return;

  a320Records = [];

  saveA320Records();

  $("a320Hours").value = "";
  $("a320Uplift1").value = "";
  $("a320Uplift2").value = "";
  $("a320Error").textContent = "";

  renderA320();

  window.scrollTo({top:0,behavior:"smooth"});
}

/* =====================================================
   NAVIGATION
   ===================================================== */

function switchTab(tab) {
  document.querySelectorAll(".tab").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.tab === tab
    );
  });

  document.querySelectorAll(".screen").forEach(screen => {
    screen.classList.remove("active");
  });

  $(`${tab}-screen`).classList.add("active");

  window.scrollTo({top:0,behavior:"instant"});
}

document.querySelectorAll(".tab").forEach(button => {
  button.addEventListener("click",() => {
    switchTab(button.dataset.tab);
  });
});

/* =====================================================
   A350 EVENTS
   ===================================================== */

$("addFlight").addEventListener("click",addFlight);

$("resetCalculation").addEventListener(
  "click",
  resetCalculation
);

["uplift1","uplift2","flightTime"].forEach(id => {
  $(id).addEventListener("input",render);
});

document.querySelectorAll(".segment[data-version]").forEach(button => {
  button.addEventListener("click",() => {
    engineVersion = button.dataset.version;

    document.querySelectorAll(".segment[data-version]").forEach(b => {
      b.classList.toggle("selected",b === button);
    });
  });
});

$("exportData").addEventListener("click",() => {
  const blob = new Blob([
    JSON.stringify({
      aircraft:"A350",
      engineVersion,
      flights
    },null,2)
  ],{type:"application/json"});

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = url;
  a.download = "a350-oil-tracker-history.json";
  a.click();

  URL.revokeObjectURL(url);
});

$("importData").addEventListener("change",async event => {
  const file = event.target.files?.[0];

  if (!file) return;

  try {
    const data = JSON.parse(await file.text());
    const imported = Array.isArray(data) ? data : data.flights;

    if (!Array.isArray(imported) || !imported.every(f =>
      Number.isFinite(Number(f.hours)) &&
      Number.isFinite(Number(f.uplift1)) &&
      Number.isFinite(Number(f.uplift2)) &&
      f.date &&
      Number.isFinite(new Date(f.date).getTime())
    )) {
      throw new Error("Format invalide");
    }

    if (!confirm("Remplacer l'historique A350 actuel ?")) return;

    flights = imported.map(f => ({
      date:new Date(f.date).toISOString(),
      hours:Number(f.hours),
      uplift1:Number(f.uplift1),
      uplift2:Number(f.uplift2)
    })).sort((a,b) => new Date(a.date)-new Date(b.date));

    saveFlights();
    render();

  } catch {
    alert("Impossible d'importer ce fichier. Vérifie son format.");
  }

  event.target.value = "";
});

/* =====================================================
   A320 EVENTS
   ===================================================== */

$("a320Add").addEventListener(
  "click",
  addA320Replenishment
);

$("a320Reset").addEventListener(
  "click",
  resetA320
);

$("a320Hours").addEventListener(
  "input",
  updateA320Progress
);

$("a320Export").addEventListener("click",() => {
  const blob = new Blob([
    JSON.stringify({
      aircraft:"A320",
      engine:"CFM56-5B",
      source:"NT 79-004 Rev 08",
      records:a320Records
    },null,2)
  ],{type:"application/json"});

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = url;
  a.download = "a320-oil-tracker-history.json";
  a.click();

  URL.revokeObjectURL(url);
});

$("a320Import").addEventListener("change",async event => {
  const file = event.target.files?.[0];

  if (!file) return;

  try {
    const data = JSON.parse(await file.text());

    const imported = Array.isArray(data)
      ? data
      : data.records;

    if (!Array.isArray(imported) || !imported.every(r =>
      Number.isFinite(Number(r.hours)) &&
      Number.isFinite(Number(r.uplift1)) &&
      Number.isFinite(Number(r.uplift2)) &&
      r.date &&
      Number.isFinite(new Date(r.date).getTime()) &&
      Number(r.hours) > 0 &&
      Number(r.uplift1) >= 0 &&
      Number(r.uplift2) >= 0
    )) {
      throw new Error("Format invalide");
    }

    if (!confirm("Remplacer l'historique A320 actuel ?")) return;

    a320Records = imported.map(r => ({
      date:new Date(r.date).toISOString(),
      hours:Number(r.hours),
      uplift1:Number(r.uplift1),
      uplift2:Number(r.uplift2)
    })).sort((a,b) => new Date(a.date)-new Date(b.date));

    saveA320Records();
    renderA320();

  } catch {
    alert("Impossible d'importer ce fichier A320. Vérifie son format.");
  }

  event.target.value = "";
});

/* =====================================================
   SERVICE WORKER
   ===================================================== */

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load",() => {
    navigator.serviceWorker.register("./sw.js")
      .catch(console.error);
  });
}

/* =====================================================
   INITIALIZATION
   ===================================================== */

render();
renderA320();
