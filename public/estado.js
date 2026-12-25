// Estado del servicio: consulta /api/v1/health (sin datos de la persona) y lo muestra.
const box = document.getElementById("status-box");
const yes = (v) => (v ? "sí" : "no");

function row(dl, k, v, bad = false) {
  const dt = document.createElement("dt"); dt.textContent = k;
  const dd = document.createElement("dd"); dd.textContent = v;
  if (bad) dd.className = "tone-warn";
  dl.append(dt, dd);
}

async function check() {
  box.replaceChildren(Object.assign(document.createElement("p"), { className: "hint", textContent: "Comprobando…" }));
  const t0 = performance.now();
  try {
    const r = await fetch("/api/v1/health", { cache: "no-store" });
    const ms = Math.round(performance.now() - t0);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const h = await r.json();
    const live = h.mode === "live";
    const head = document.createElement("p");
    head.className = `notice ${live ? "notice-info" : "notice-warn"}`;
    head.innerHTML = "";
    const strong = document.createElement("strong");
    strong.textContent = live ? "Funciona con IA real." : "Modo demostración.";
    head.append(strong, ` Respuesta en ${ms} ms. Comprobado el ${new Date().toLocaleString("es-ES")}.`);
    const dl = document.createElement("dl");
    dl.className = "status-list";
    row(dl, "Verificaciones publicadas (Google Fact Check)", yes(h.factcheck_configured), !h.factcheck_configured);
    row(dl, "Literatura científica con clave (OpenAlex)", yes(h.academic_configured));
    row(dl, "Protección anti-bots (Turnstile)", yes(h.turnstile_configured), !h.turnstile_configured);
    row(dl, "Versión publicada", `${h.versions?.pipeline ?? "?"} · reglas ${h.versions?.policy ?? "?"}`);
    box.replaceChildren(head, dl);
  } catch (e) {
    const p = document.createElement("p");
    p.className = "notice notice-error";
    p.textContent = `No se ha podido contactar con el servicio (${e.message}). Puede ser un fallo temporal o de tu conexión.`;
    box.replaceChildren(p);
  }
}
document.getElementById("status-refresh").addEventListener("click", check);
check();
