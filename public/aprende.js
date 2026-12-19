// Sección «Aprende»: corrección de las actividades y fichas imprimibles. No guarda nada.
const LABELS = {};

function setupQuiz(quiz) {
  const qs = [...quiz.querySelectorAll(".quiz-q")];
  const score = quiz.querySelector(".quiz-score");
  const results = new Map();
  for (const q of qs) {
    for (const input of q.querySelectorAll("input")) LABELS[input.value] = input.parentElement.textContent.trim();
    q.querySelector(".quiz-check").addEventListener("click", () => {
      const chosen = q.querySelector("input:checked");
      const fb = q.querySelector(".quiz-feedback");
      const expl = q.querySelector(".quiz-expl");
      if (!chosen) { fb.textContent = "Elige una opción antes de comprobar."; fb.className = "quiz-feedback"; return; }
      const ok = chosen.value === q.dataset.answer;
      results.set(q, ok);
      fb.textContent = ok ? "✓ ¡Correcto!" : `✗ No es eso. La respuesta es: ${LABELS[q.dataset.answer]}.`;
      fb.className = `quiz-feedback tone-${ok ? "ok" : "bad"}`;
      expl.hidden = false;
      if (results.size === qs.length) {
        const n = [...results.values()].filter(Boolean).length;
        score.hidden = false;
        score.textContent = `Has acertado ${n} de ${qs.length}. ${n === qs.length ? "¡Excelente!" : n >= qs.length / 2 ? "¡Buen trabajo! Repasa las que fallaste." : "Repasa las técnicas y vuelve a intentarlo."}`;
      }
    });
  }
  quiz.querySelector(".quiz-reset")?.addEventListener("click", () => {
    results.clear();
    for (const q of qs) {
      q.querySelectorAll("input").forEach((i) => (i.checked = false));
      const fb = q.querySelector(".quiz-feedback");
      fb.textContent = ""; fb.className = "quiz-feedback";
      q.querySelector(".quiz-expl").hidden = true;
    }
    score.hidden = true;
    qs[0]?.querySelector("input")?.focus();
  });
}

function setupPause(box) {
  const boxes = [...box.querySelectorAll("input[type=checkbox]")];
  const out = box.querySelector(".pause-result");
  const update = () => {
    const n = boxes.filter((b) => b.checked).length;
    out.textContent = n === boxes.length
      ? "Has hecho todas las comprobaciones: si todo encaja, puedes compartirlo con más tranquilidad."
      : `${n} de ${boxes.length} comprobaciones. Si te falta alguna, espera antes de compartir.`;
  };
  boxes.forEach((b) => b.addEventListener("change", update));
}

function setupPrint() {
  for (const btn of document.querySelectorAll(".print-ws")) {
    btn.addEventListener("click", () => {
      const target = document.getElementById(btn.dataset.target);
      if (!target) return;
      document.body.classList.add("printing-one");
      target.classList.add("print-target");
      const done = () => {
        document.body.classList.remove("printing-one");
        target.classList.remove("print-target");
        window.removeEventListener("afterprint", done);
      };
      window.addEventListener("afterprint", done);
      window.print();
    });
  }
}

document.querySelectorAll(".quiz").forEach(setupQuiz);
document.querySelectorAll(".pause-check").forEach(setupPause);
setupPrint();
