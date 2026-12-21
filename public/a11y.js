// VerificaIA – barra de accesibilidad: tamaño de letra y alto contraste.
// Las preferencias se guardan solo en este navegador (si el almacenamiento está disponible).
(function () {
  const root = document.documentElement;
  const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } };
  let size = Number(get("verificaia.fs") || 0);
  if (!(size >= 0 && size <= 3)) size = 0;
  let hc = get("verificaia.hc") === "1";
  const apply = () => {
    root.classList.remove("fs-1", "fs-2", "fs-3");
    if (size > 0) root.classList.add(`fs-${size}`);
    root.classList.toggle("hc", hc);
  };
  apply();
  const build = () => {
    const host = document.querySelector(".site-header .header-row");
    if (!host || document.querySelector(".a11y-bar")) return;
    const bar = document.createElement("div");
    bar.className = "a11y-bar";
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", "Opciones de accesibilidad");
    const mk = (text, hidden, onClick, pressed) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = text;
      if (hidden) {
        const h = document.createElement("span");
        h.className = "visually-hidden";
        h.textContent = ` ${hidden}`;
        b.append(h);
      }
      if (pressed !== undefined) b.setAttribute("aria-pressed", String(pressed));
      b.addEventListener("click", () => onClick(b));
      return b;
    };
    const status = document.createElement("span");
    status.className = "visually-hidden";
    status.setAttribute("role", "status");
    const say = (t) => { status.textContent = t; };
    bar.append(
      mk("A−", "(reducir el tamaño de la letra)", () => { size = Math.max(0, size - 1); apply(); set("verificaia.fs", String(size)); say(`Tamaño de letra ${size + 1} de 4`); }),
      mk("A+", "(aumentar el tamaño de la letra)", () => { size = Math.min(3, size + 1); apply(); set("verificaia.fs", String(size)); say(`Tamaño de letra ${size + 1} de 4`); }),
      mk("Contraste", "alto", (b) => { hc = !hc; apply(); set("verificaia.hc", hc ? "1" : "0"); b.setAttribute("aria-pressed", String(hc)); say(hc ? "Alto contraste activado" : "Alto contraste desactivado"); }, hc),
      status,
    );
    host.append(bar);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build); else build();
})();
