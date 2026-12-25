// VER-ÍA – idioma de la interfaz (v2.7): castellano, català, galego, euskara, English.
// Traduce la pantalla principal y el veredicto. Los textos del análisis detallado se
// generan en castellano. Traducciones pendientes de revisión por hablantes nativos.
(function () {
  const LANGS = { es: "Castellano", ca: "Català", gl: "Galego", eu: "Euskara", en: "English" };
  const T = {
    ca: {
      "x3.why": "Per què aquest resultat",
      "x3.checked": "Què s'ha pogut comprovar", "x3.evidence": "Què ho sosté", "x3.unproven": "Què continua sense demostrar-se",
      "how.summary": "Quantes coses comprova VER-ÍA?", "tri.title": "Contrast entre fonts (triangulació)", "g.desinformacion": "Conté desinformació", "g.enganoso": "Conté informació enganyosa", "g.sin_desinformacion": "Sense desinformació detectada", "g.en_parte": "Comprovat només en part", "g.sin_comprobar": "No s'ha pogut comprovar", "g.sin_datos": "No conté dades comprovables", "g.pagina_verificacion": "És una verificació publicada",
      "nav.analyze": "Analitza", "nav.learn": "Aprèn", "nav.history": "Historial", "nav.method": "Com funciona",
      "h1": "Comprova una afirmació",
      "lead": "Enganxa un text, un enllaç, un PDF o una captura. VER-ÍA separa les afirmacions, cerca si ja s'han desmentit i les compara amb estadístiques oficials. <strong>És una ajuda, no un jutge:</strong> revisa sempre les fonts.",
      "legend": "Què vols analitzar?", "seg.text": "Text", "seg.url": "Enllaç a una notícia", "seg.pdf": "Document PDF", "seg.image": "Captura o imatge",
      "text.label": "Text per analitzar",
      "text.hint": "Entre 20 i 20.000 caràcters. S'analitzen com a màxim 8 afirmacions. Pots enganxar-lo en qualsevol idioma: les afirmacions es tradueixen al castellà per comprovar-les.",
      "examples": "No saps per on començar? Prova un exemple:", "ex.stat": "Una dada de l'atur", "ex.hoax": "Un bulo de salut", "ex.opinion": "Una opinió",
      "country": "País al qual es refereix", "refdate": "Data del contingut (opcional)", "refdate.hint": "Ajuda a saber si una dada era al dia quan es va publicar.",
      "ack": "Entenc que el text s'enviarà per analitzar-lo i que no he d'incloure dades personals de ningú (noms de particulars, telèfons, adreces, salut…).",
      "submit": "Analitza", "results": "Resultat", "history": "El teu historial", "share": "Comparteix el resultat",
      "why": "Per què?", "keysources": "Fonts clau", "checkyourself": "Comprova-ho tu", "full": "Mostra l'anàlisi completa (sentit comú, fonts i conclusió)",
      "listen": "Escolta el resultat", "listen.stop": "Atura la lectura", "summary": "Resultat:", "summary.global": "Valoració del text:", "notice": "Traducció pendent de revisió. L'anàlisi detallada es mostra en castellà.",
    },
    gl: {
      "x3.why": "Por que este resultado",
      "x3.checked": "Que se puido comprobar", "x3.evidence": "Que o sostén", "x3.unproven": "Que segue sen demostrarse",
      "how.summary": "Cantas cousas comproba VER-ÍA?", "tri.title": "Contraste entre fontes (triangulación)", "g.desinformacion": "Contén desinformación", "g.enganoso": "Contén información enganosa", "g.sin_desinformacion": "Sen desinformación detectada", "g.en_parte": "Comprobado só en parte", "g.sin_comprobar": "Non se puido comprobar", "g.sin_datos": "Non contén datos comprobables", "g.pagina_verificacion": "É unha verificación publicada",
      "nav.analyze": "Analizar", "nav.learn": "Aprende", "nav.history": "Historial", "nav.method": "Como funciona",
      "h1": "Comproba unha afirmación",
      "lead": "Pega un texto, unha ligazón, un PDF ou unha captura. VER-ÍA separa as afirmacións, busca se xa foron desmentidas e compáraas con estatísticas oficiais. <strong>É unha axuda, non un xuíz:</strong> revisa sempre as fontes.",
      "legend": "Que queres analizar?", "seg.text": "Texto", "seg.url": "Ligazón a unha noticia", "seg.pdf": "Documento PDF", "seg.image": "Captura ou imaxe",
      "text.label": "Texto para analizar",
      "text.hint": "Entre 20 e 20.000 caracteres. Analízanse como máximo 8 afirmacións. Podes pegalo en calquera idioma: as afirmacións tradúcense ao castelán para comprobalas.",
      "examples": "Non sabes por onde comezar? Proba un exemplo:", "ex.stat": "Un dato do paro", "ex.hoax": "Un bulo de saúde", "ex.opinion": "Unha opinión",
      "country": "País ao que se refire", "refdate": "Data do contido (opcional)", "refdate.hint": "Axuda a saber se un dato estaba ao día cando se publicou.",
      "ack": "Entendo que o texto se enviará para analizalo e que non debo incluír datos persoais de ninguén (nomes de particulares, teléfonos, enderezos, saúde…).",
      "submit": "Analizar", "results": "Resultado", "history": "O teu historial", "share": "Compartir o resultado",
      "why": "Por que?", "keysources": "Fontes clave", "checkyourself": "Compróbao ti", "full": "Ver a análise completa (sentido común, fontes e conclusión)",
      "listen": "Escoita o resultado", "listen.stop": "Deter a lectura", "summary": "Resultado:", "summary.global": "Valoración do texto:", "notice": "Tradución pendente de revisión. A análise detallada móstrase en castelán.",
    },
    eu: {
      "x3.why": "Zergatik emaitza hau",
      "x3.checked": "Zer egiaztatu ahal izan den", "x3.evidence": "Zerk eusten dion", "x3.unproven": "Zer dagoen oraindik frogatu gabe",
      "how.summary": "Zenbat gauza egiaztatzen ditu VER-ÍAk?", "tri.title": "Iturrien arteko kontrastea (triangulazioa)", "g.desinformacion": "Desinformazioa du", "g.enganoso": "Informazio engainagarria du", "g.sin_desinformacion": "Ez da desinformaziorik antzeman", "g.en_parte": "Zati batean bakarrik egiaztatua", "g.sin_comprobar": "Ezin izan da egiaztatu", "g.sin_datos": "Ez du datu egiaztagarririk", "g.pagina_verificacion": "Argitaratutako egiaztapen bat da",
      "nav.analyze": "Aztertu", "nav.learn": "Ikasi", "nav.history": "Historia", "nav.method": "Nola dabil",
      "h1": "Egiaztatu baieztapen bat",
      "lead": "Itsatsi testu bat, esteka bat, PDF bat edo pantaila-argazki bat. VER-ÍAk baieztapenak bereizten ditu, jada gezurtatu diren bilatzen du eta estatistika ofizialekin alderatzen ditu. <strong>Laguntza bat da, ez epaile bat:</strong> berrikusi beti iturriak.",
      "legend": "Zer aztertu nahi duzu?", "seg.text": "Testua", "seg.url": "Albiste baten esteka", "seg.pdf": "PDF dokumentua", "seg.image": "Pantaila-argazkia edo irudia",
      "text.label": "Aztertzeko testua",
      "text.hint": "20 eta 20.000 karaktere artean. Gehienez 8 baieztapen aztertzen dira. Edozein hizkuntzatan itsats dezakezu: baieztapenak gaztelaniara itzultzen dira egiaztatzeko.",
      "examples": "Ez dakizu nondik hasi? Probatu adibide bat:", "ex.stat": "Langabeziaren datu bat", "ex.hoax": "Osasunari buruzko gezur bat", "ex.opinion": "Iritzi bat",
      "country": "Zein herrialderi buruzkoa den", "refdate": "Edukiaren data (aukerakoa)", "refdate.hint": "Argitaratu zenean datu bat eguneratuta zegoen jakiten laguntzen du.",
      "ack": "Ulertzen dut testua aztertzeko bidaliko dela eta ez dudala inoren datu pertsonalik sartu behar (partikularren izenak, telefonoak, helbideak, osasuna…).",
      "submit": "Aztertu", "results": "Emaitza", "history": "Zure historia", "share": "Partekatu emaitza",
      "why": "Zergatik?", "keysources": "Iturri nagusiak", "checkyourself": "Egiaztatu zuk zeuk", "full": "Ikusi azterketa osoa (zentzu ona, iturriak eta ondorioa)",
      "listen": "Entzun emaitza", "listen.stop": "Gelditu irakurketa", "summary": "Emaitza:", "summary.global": "Testuaren balorazioa:", "notice": "Itzulpena berrikusteko dago. Azterketa xehatua gaztelaniaz erakusten da.",
    },
    en: {
      "x3.why": "Why this result",
      "x3.checked": "What could be checked", "x3.evidence": "What supports it", "x3.unproven": "What remains unproven",
      "how.summary": "How many things does VER-ÍA check?", "tri.title": "Cross-checking sources (triangulation)", "g.desinformacion": "Contains disinformation", "g.enganoso": "Contains misleading information", "g.sin_desinformacion": "No disinformation detected", "g.en_parte": "Only partly checked", "g.sin_comprobar": "Could not be checked", "g.sin_datos": "No checkable facts", "g.pagina_verificacion": "This is a published fact-check",
      "nav.analyze": "Check", "nav.learn": "Learn", "nav.history": "History", "nav.method": "How it works",
      "h1": "Check a claim",
      "lead": "Paste a text, a link, a PDF or a screenshot. VER-ÍA splits it into claims, looks for published fact-checks and compares them with official statistics. <strong>It is a helper, not a judge:</strong> always review the sources.",
      "legend": "What do you want to check?", "seg.text": "Text", "seg.url": "Link to a news story", "seg.pdf": "PDF document", "seg.image": "Screenshot or image",
      "text.label": "Text to check",
      "text.hint": "Between 20 and 20,000 characters. Up to 8 claims are checked. You can paste it in any language: claims are translated into Spanish to check them.",
      "examples": "Not sure where to start? Try an example:", "ex.stat": "An unemployment figure", "ex.hoax": "A health hoax", "ex.opinion": "An opinion",
      "country": "Country it refers to", "refdate": "Date of the content (optional)", "refdate.hint": "Helps tell whether a figure was up to date when it was published.",
      "ack": "I understand the text will be sent for analysis and that I must not include anyone's personal data (private names, phone numbers, addresses, health…).",
      "submit": "Check", "results": "Result", "history": "Your history", "share": "Share the result",
      "why": "Why?", "keysources": "Key sources", "checkyourself": "Check it yourself", "full": "See the full analysis (common sense, sources and conclusion)",
      "listen": "Listen to the result", "listen.stop": "Stop reading", "summary": "Result:", "summary.global": "Overall assessment of the text:", "notice": "Translation pending review. The detailed analysis is shown in Spanish.",
    },
  };
  // Veredicto: palabra, frase y consejo por clave (la frase lleva ** ** en la palabra).
  const V = {
    en: {
      bulo: ["Hoax", "It has been debunked: it is a **Hoax**.", "Don't share it."],
      falso: ["False", "Official data or reference sources say otherwise: it is **False**.", "Check the correct figure in the official source."],
      enganoso: ["Misleading", "Partly true, but exaggerated or out of context: it is **Misleading**.", "Read the full context before sharing."],
      parcialmente_cierto: ["Partly true", "A fact-checker found part true and part not: **Partly true**.", "Separate what is true from what is not."],
      mayoritariamente_cierto: ["Mostly true", "A fact-checker found it essentially true, with some error: **Mostly true**.", "Share it with the fact-checker's nuance."],
      verdadero: ["True", "Reliable sources back it: it is **True**.", "Share it citing the source."],
      no_verificado: ["Not verified", "Not enough evidence either way: **Not verified**.", "Don't share it until you check it in a reliable source."],
      no_verificable: ["Not verifiable", "Essential details are missing to know what to check: **Not verifiable**.", "Don't share it: look for the full version or the original source."],
      en_disputa: ["Disputed", "Reliable sources disagree: it is **Disputed**.", "Don't present it as a settled fact."],
      opinion: ["Opinion", "It is an **Opinion**, not a fact.", "Weigh the arguments."],
      prediccion: ["Prediction", "It is about the future: a **Prediction**.", "For official alerts, check the official source."],
      humor: ["Humour", "It is **Humour** or satire, not news.", "If you share it, make clear it is humour."],
    },
    ca: {
      bulo: ["Bulo", "S'ha desmentit: és un **Bulo**.", "No el comparteixis."],
      falso: ["Fals", "Les dades oficials o les fonts de referència diuen una altra cosa: és **Fals**.", "Consulta la dada correcta a la font oficial."],
      enganoso: ["Enganyós", "Té part de veritat, però exagera o li falta context: és **Enganyós**.", "Llegeix el context complet abans de compartir-lo."],
      parcialmente_cierto: ["Parcialment cert", "Un verificador conclou que una part és certa i una altra no: **Parcialment cert**.", "Separa el que és cert del que no ho és."],
      mayoritariamente_cierto: ["Majoritàriament cert", "Un verificador conclou que és cert en l'essencial: **Majoritàriament cert**.", "Comparteix-lo amb el matís del verificador."],
      verdadero: ["Cert", "Fonts fiables ho confirmen: és **Cert**.", "Pots compartir-lo citant la font."],
      no_verificado: ["No verificat", "No hi ha proves suficients ni a favor ni en contra: **No verificat**.", "No el comparteixis fins a comprovar-lo en una font fiable."],
      no_verificable: ["No verificable", "Hi falten dades essencials per saber què s'ha de comprovar: **No verificable**.", "No el comparteixis: cerca la versió completa o la font original."],
      en_disputa: ["En disputa", "Fonts fiables diuen coses diferents: està **En disputa**.", "No ho presentis com un fet segur."],
      opinion: ["Opinió", "És una **Opinió**, no una dada.", "Valora els arguments."],
      prediccion: ["Predicció", "Parla del futur: és una **Predicció**.", "Per a avisos oficials, consulta la font oficial."],
      humor: ["Humor", "És **Humor** o sàtira, no una notícia.", "Si el comparteixes, deixa clar que és humor."],
    },
    gl: {
      bulo: ["Bulo", "Foi desmentido: é un **Bulo**.", "Non o compartas."],
      falso: ["Falso", "Os datos oficiais ou as fontes de referencia din outra cousa: é **Falso**.", "Consulta o dato correcto na fonte oficial."],
      enganoso: ["Enganoso", "Ten parte de verdade, pero esaxera ou fáltalle contexto: é **Enganoso**.", "Le o contexto completo antes de compartilo."],
      parcialmente_cierto: ["Parcialmente certo", "Un verificador conclúe que unha parte é certa e outra non: **Parcialmente certo**.", "Separa o que é certo do que non."],
      mayoritariamente_cierto: ["Maioritariamente certo", "Un verificador conclúe que é certo no esencial: **Maioritariamente certo**.", "Compárteo co matiz do verificador."],
      verdadero: ["Verdadeiro", "Fontes fiables confírmano: é **Verdadeiro**.", "Podes compartilo citando a fonte."],
      no_verificado: ["Non verificado", "Non hai probas suficientes nin a favor nin en contra: **Non verificado**.", "Non o compartas ata comprobalo nunha fonte fiable."],
      no_verificable: ["Non verificable", "Fáltanlle datos esenciais para saber que comprobar: **Non verificable**.", "Non o compartas: busca a versión completa ou a fonte orixinal."],
      en_disputa: ["En disputa", "Fontes fiables din cousas distintas: está **En disputa**.", "Non o presentes como un feito seguro."],
      opinion: ["Opinión", "É unha **Opinión**, non un dato.", "Valora os argumentos."],
      prediccion: ["Predición", "Fala do futuro: é unha **Predición**.", "Para avisos oficiais, consulta a fonte oficial."],
      humor: ["Humor", "É **Humor** ou sátira, non unha noticia.", "Se o compartes, deixa claro que é humor."],
    },
    eu: {
      bulo: ["Gezurra", "Gezurtatu egin da: **Gezurra** da.", "Ez partekatu."],
      falso: ["Faltsua", "Datu ofizialek edo erreferentziazko iturriek beste zerbait diote: **Faltsua** da.", "Kontsultatu datu zuzena iturri ofizialean."],
      enganoso: ["Engainagarria", "Egiaren zati bat du, baina gehiegizkoa da edo testuingurua falta zaio: **Engainagarria** da.", "Irakurri testuinguru osoa partekatu aurretik."],
      parcialmente_cierto: ["Partzialki egia", "Egiaztatzaile batek zati bat egia dela eta beste bat ez dela ondorioztatu du: **Partzialki egia**.", "Bereizi egia dena eta ez dena."],
      mayoritariamente_cierto: ["Gehienbat egia", "Egiaztatzaile baten arabera funtsean egia da: **Gehienbat egia**.", "Partekatu egiaztatzailearen ñabardurarekin."],
      verdadero: ["Egia", "Iturri fidagarriek berresten dute: **Egia** da.", "Partekatu dezakezu iturria aipatuz."],
      no_verificado: ["Egiaztatu gabea", "Ez dago froga nahikorik, ez alde ez aurka: **Egiaztatu gabea**.", "Ez partekatu iturri fidagarri batean egiaztatu arte."],
      no_verificable: ["Ezin da egiaztatu", "Funtsezko datuak falta dira zer egiaztatu jakiteko: **Ezin da egiaztatu**.", "Ez partekatu: bilatu bertsio osoa edo jatorrizko iturria."],
      en_disputa: ["Eztabaidan", "Iturri fidagarriek gauza desberdinak diote: **Eztabaidan** dago.", "Ez aurkeztu gertaera seguru gisa."],
      opinion: ["Iritzia", "**Iritzia** da, ez datu bat.", "Baloratu argudioak."],
      prediccion: ["Iragarpena", "Etorkizunari buruzkoa da: **Iragarpena** da.", "Abisu ofizialetarako, kontsultatu iturri ofiziala."],
      humor: ["Umorea", "**Umorea** edo satira da, ez albiste bat.", "Partekatzen baduzu, argi utzi umorea dela."],
    },
  };
  const get = () => { try { return localStorage.getItem("verificaia.lang") || "es"; } catch { return "es"; } };
  const set = (l) => { try { localStorage.setItem("verificaia.lang", l); } catch { /* sin almacenamiento */ } };
  let lang = get();
  if (!LANGS[lang]) lang = "es";
  const original = new Map();

  function apply() {
    document.documentElement.lang = lang;
    const dict = T[lang];
    for (const n of document.querySelectorAll("[data-i18n]")) {
      const k = n.dataset.i18n;
      if (!original.has(n)) original.set(n, n.innerHTML);
      n.innerHTML = dict?.[k] ?? original.get(n);
    }
    const note = document.getElementById("i18n-note");
    if (note) { note.hidden = lang === "es"; note.textContent = T[lang]?.notice ?? ""; }
    document.dispatchEvent(new CustomEvent("verificaia:lang", { detail: lang }));
  }

  /** API para app.js: traduce el veredicto (si no hay traducción, devuelve el original). */
  window.VerificaIAi18n = {
    lang: () => lang,
    t: (k, fallback) => T[lang]?.[k] ?? fallback,
    verdict: (v) => {
      const tr = V[lang]?.[v?.key];
      return tr ? { ...v, word: tr[0], sentence: tr[1], advice: tr[2] } : v;
    },
  };

  function build() {
    const bar = document.querySelector(".a11y-bar");
    if (!bar || document.getElementById("lang-select") || !document.querySelector("[data-i18n]")) return;
    const label = document.createElement("label");
    label.className = "lang-label";
    label.htmlFor = "lang-select";
    label.textContent = "Idioma";
    const sel = document.createElement("select");
    sel.id = "lang-select";
    for (const [code, name] of Object.entries(LANGS)) {
      const o = document.createElement("option");
      o.value = code; o.textContent = name; o.lang = code;
      if (code === lang) o.selected = true;
      sel.append(o);
    }
    sel.addEventListener("change", () => { lang = sel.value; set(lang); apply(); });
    bar.prepend(label, sel);
  }
  const start = () => { build(); if (lang !== "es") apply(); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else setTimeout(start, 0);
})();
