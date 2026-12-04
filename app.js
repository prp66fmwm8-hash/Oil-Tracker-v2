
const STORAGE_KEY = "a350_oil_tracker_flights_v1";
let flights = loadFlights();
let engineVersion = "XWB-84";

const $ = (id) => document.getElementById(id);
const fmt = (n, digits = 3) => Number(n).toFixed(digits);

function loadFlights() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(data) ? data.sort((a,b) => new Date(a.date)-new Date(b.date)) : [];
  } catch {
    return [];
  }
}

function saveFlights() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(flights));
}

function parseNumber(value) {
  const clean = String(value ?? "").trim().replace(",", ".");
  if (clean === "") return 0;
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

function parseFlightTime(value) {
  const raw = String(value ?? "").trim().toLowerCase().replace(/\s/g, "");
  if (!raw) return null;

  let match = raw.match(/^(\d+)(?:h|:|\.)(\d{1,2})$/);

  if (match) {
    const h = Number(match[1]);
    const m = Number(match[2]);
    if (m > 59) return null;
    return h + m / 60;
  }

  match = raw.match(/^(\d+)h$/);
  if (match) return Number(match[1]) > 0 ? Number(match[1]) : null;

  match = raw.match(/^(\d+)$/);
  if (match) return Number(match[1]) > 0 ? Number(match[1]) : null;

  return null;
}

function statusFor(value) {
  if (value > 0.48) return {
    cls:"critical",
    title:"LIMITE DÉPASSÉE",
    action:"Limite dépassée : demander une recommandation au MCC."
  };

  if (value > 0.30) return {
    cls:"warning",
    title:"PAS BON – HOC",
    action:"Contrôle HOC selon la procédure AMM applicable."
  };

  return {
    cls:"good",
    title:"BON",
    action:"Aucune action HOC déclenchée par ce seuil."
  };
}

function calculate(engine, data = flights) {
  const sorted = [...data].sort((a,b) => new Date(a.date)-new Date(b.date));

  if (sorted.length < 2) return null;

  const lastTwo = sorted.slice(-2);
  const hours = lastTwo.reduce((sum, f) => sum + f.hours, 0);

  const upliftKey = engine === 1 ? "uplift1" : "uplift2";
  const uplift = lastTwo.reduce((sum, f) => sum + f[upliftKey], 0);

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

  if (time === null || one === null || two === null || one < 0 || two < 0) {
    return flights;
  }

  return [...flights, {
    date:new Date().toISOString(),
    hours:time,
    uplift1:one,
    uplift2:two
  }];
}

function resultCard(engine, result) {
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
    <div class="result-value">${fmt(result.value)} <small>US qt/h</small></div>
    <div class="method">${result.method}</div>
    <p class="action" style="color:var(--${status.cls === "good" ? "green" : status.cls === "warning" ? "orange" : "red"})">
      ${status.action}
    </p>
  </article>`;
}

function render() {
  const preview = previewRecords();

  const r1 = calculate(1, preview);
  const r2 = calculate(2, preview);

  $("engineResults").innerHTML =
    resultCard(1, r1) + resultCard(2, r2);

  $("maintenanceResults").innerHTML = [[1,r1],[2,r2]].map(([engine,result]) => {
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
          <span>FH : ${fmt(f.hours, 3)}</span>
          <span>ENG 1 : ${fmt(f.uplift1, 2)} qt</span>
          <span>ENG 2 : ${fmt(f.uplift2, 2)} qt</span>
        </div>
      </div>
    `).join("");
  }
}

function addFlight() {
  $("formError").textContent = "";

  const hours = parseFlightTime($("flightTime").value);
  const one = parseNumber($("uplift1").value);
  const two = parseNumber($("uplift2").value);

  if (hours === null) {
    $("formError").textContent =
      "Durée invalide. Exemple attendu : 10h30 (minutes de 00 à 59).";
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

  flights.sort((a,b) => new Date(a.date)-new Date(b.date));

  saveFlights();

  $("uplift1").value = "";
  $("uplift2").value = "";
  $("flightTime").value = "";

  render();
}

// NOUVELLE FONCTION : RÉINITIALISER LE CALCUL

function resetCalculation() {
  if (!confirm(
    "ATTENTION !\n\n" +
    "Voulez-vous vraiment réinitialiser A350 Oil Tracker ?\n\n" +
    "Tous les vols enregistrés, les quantités UPLIFT " +
    "et l'historique seront définitivement supprimés sur cet appareil."
  )) {
    return;
  }

  // Effacer tous les vols enregistrés
  flights = [];

  // Mettre à jour le stockage local
  saveFlights();

  // Vider tous les champs de saisie
  $("flightTime").value = "";
  $("uplift1").value = "";
  $("uplift2").value = "";

  // Effacer les éventuels messages d'erreur
  $("formError").textContent = "";

  // Actualiser les résultats et l'historique
  render();

  // Revenir en haut de la page
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function switchTab(tab) {
  document.querySelectorAll(".tab").forEach(b =>
    b.classList.toggle("active", b.dataset.tab === tab)
  );

  document.querySelectorAll(".screen").forEach(s =>
    s.classList.remove("active")
  );

  $(`${tab}-screen`).classList.add("active");

  window.scrollTo({top:0, behavior:"instant"});
}

$("addFlight").addEventListener("click", addFlight);

// NOUVEAU BOUTON DE RÉINITIALISATION
$("resetCalculation").addEventListener("click", resetCalculation);

["uplift1","uplift2","flightTime"].forEach(id =>
  $(id).addEventListener("input", render)
);

document.querySelectorAll(".tab").forEach(button =>
  button.addEventListener("click", () => switchTab(button.dataset.tab))
);

document.querySelectorAll(".segment").forEach(button =>
  button.addEventListener("click", () => {
    engineVersion = button.dataset.version;

    document.querySelectorAll(".segment").forEach(b =>
      b.classList.toggle("selected", b === button)
    );
  })
);

$("exportData").addEventListener("click", () => {
  const blob = new Blob([
    JSON.stringify({aircraft:"A350", engineVersion, flights}, null, 2)
  ], {type:"application/json"});

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = url;
  a.download = "a350-oil-tracker-history.json";
  a.click();

  URL.revokeObjectURL(url);
});

$("importData").addEventListener("change", async (event) => {
  const file = event.target.files?.[0];

  if (!file) return;

  try {
    const data = JSON.parse(await file.text());
    const imported = Array.isArray(data) ? data : data.flights;

    if (!Array.isArray(imported) || !imported.every(f =>
      Number.isFinite(Number(f.hours)) &&
      Number.isFinite(Number(f.uplift1)) &&
      Number.isFinite(Number(f.uplift2)) &&
      f.date
    )) {
      throw new Error("Format invalide");
    }

    if (!confirm(
      "Remplacer l'historique A350 actuel par le fichier importé ?"
    )) return;

    flights = imported.map(f => ({
      date: new Date(f.date).toISOString(),
      hours: Number(f.hours),
      uplift1: Number(f.uplift1),
      uplift2: Number(f.uplift2)
    })).sort((a,b) => new Date(a.date)-new Date(b.date));

    saveFlights();
    render();

  } catch {
    alert("Impossible d'importer ce fichier. Vérifie son format.");
  }

  event.target.value = "";
});

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () =>
    navigator.serviceWorker.register("./sw.js").catch(console.error)
  );
}

render();
