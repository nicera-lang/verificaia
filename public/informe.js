// Informe de verificación de un análisis guardado en este navegador (?id=…).
import { buildReportModel, reportBody, reportDocument } from "./report-core.js";

const $ = (id) => document.getElementById(id);

function getAnalysis(id) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("verificaia", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("analyses", { keyPath: "id" });
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const g = req.result.transaction("analyses").objectStore("analyses").get(id);
      g.onsuccess = () => resolve(g.result ?? null);
      g.onerror = () => reject(g.error);
    };
  });
}

async function main() {
  const box = $("report");
  const id = new URLSearchParams(location.search).get("id") ?? "";
  let a = null;
  try {
    if (/^[0-9a-f-]{36}$/i.test(id)) a = await getAnalysis(id);
  } catch { /* sin almacenamiento disponible */ }
  if (!a) {
    box.innerHTML = '<p class="notice notice-error">No se ha encontrado este análisis en tu historial. Los informes solo se pueden abrir en el navegador donde se hizo el análisis, y desaparecen si borras el historial.</p>';
    return;
  }
  const model = buildReportModel(a);
  box.innerHTML = reportBody(model); // todo el texto está escapado en report-core.js
  document.title = `Informe de verificación · ${new Date(a.created_at).toLocaleDateString("es-ES")} · VerificaIA`;
  $("btn-print").disabled = false;
  $("btn-download").disabled = false;
  $("btn-print").addEventListener("click", () => window.print());
  $("btn-download").addEventListener("click", () => {
    const blob = new Blob([reportDocument(model)], { type: "text/html;charset=utf-8" });
    const a2 = document.createElement("a");
    a2.href = URL.createObjectURL(blob);
    a2.download = `informe-verificacion-${a.created_at.slice(0, 10)}.html`;
    document.body.append(a2);
    a2.click();
    a2.remove();
    setTimeout(() => URL.revokeObjectURL(a2.href), 10_000);
    $("report-status").textContent = "Informe descargado.";
  });
}
main();
