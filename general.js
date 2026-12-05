// ════════════════════════════════════════════════════════════════════════════
// PANEL GENERAL · 6 locales (La Panchoneta x3, Venecia x2, Kiosco)
// Usa los helpers del index: apiFetch, n$, nPct, nN, today, charts, destroyChart, mk
// ════════════════════════════════════════════════════════════════════════════

// ─── Fuentes de datos ───────────────────────────────────────────────────────
const VENECIA_URL = "https://eusshllmrdwsudpskglz.supabase.co";
const VENECIA_KEY = "sb_publishable_E6PL44dHt2PI7HI5W8r6pg_XD4ddqhg";
const KIOSCO_URL_DEFAULT = "https://kiosco-pro-six.vercel.app";

// Locales: clave interna, nombre, negocio y color
const LOCALES = [
  { id: "pch_sarmiento", nombre: "Panchoneta Sarmiento", corto: "P. Sarmiento", negocio: "Panchoneta", color: "#e87828" },
  { id: "pch_terminal",  nombre: "Panchoneta Terminal",  corto: "P. Terminal",  negocio: "Panchoneta", color: "#48d888" },
  { id: "pch_shopping",  nombre: "Panchoneta Shopping",  corto: "P. Shopping",  negocio: "Panchoneta", color: "#f0c040" },
  { id: "ven_sarmiento", nombre: "Venecia Sarmiento",    corto: "V. Sarmiento", negocio: "Venecia",    color: "#a070e0" },
  { id: "ven_shopping",  nombre: "Venecia Shopping",     corto: "V. Shopping",  negocio: "Venecia",    color: "#40c8b0" },
  { id: "kiosco",        nombre: "Kiosco",               corto: "Kiosco",       negocio: "Kiosco",     color: "#4898e0" },
];
const LOC = Object.fromEntries(LOCALES.map((l) => [l.id, l]));

// Costos fijos mensuales: los de Panchoneta salen de costos.json → "sucursales" (los mismos de la pestaña PE);
// los de Venecia y Kiosco de costos.json → "general"
let CF_GENERAL = { ven_sarmiento: 5700000, ven_shopping: 4000000, kiosco: 0 };
const CF_PCH_NOMBRE = { pch_sarmiento: "Bv. Sarmiento", pch_terminal: "Terminal de Ómnibus", pch_shopping: "Villa María Shopping" };
const cfDe = (id) => Number(CF_PCH_NOMBRE[id] ? CF_DEFAULT[CF_PCH_NOMBRE[id]] : CF_GENERAL[id]) || 0;

// La dirección vieja (kiosco-pro.vercel.app) no es la del kiosco: si quedó guardada, se corrige sola
try { if (/\/\/kiosco-pro\.vercel\.app/.test(localStorage.getItem("kiosco_url") || "")) localStorage.removeItem("kiosco_url"); } catch (e) {}
const kioscoUrl = () => (localStorage.getItem("kiosco_url") || KIOSCO_URL_DEFAULT).trim().replace(/\/+$/, "");
const kioscoClave = () => localStorage.getItem("kiosco_clave") || "";

// ─── Utilidades de fecha ───────────────────────────────────────────────────
const isoMas = (iso, d) => { const x = new Date(iso + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };
const diasEntre = (a, b) => Math.round((new Date(b + "T12:00:00Z") - new Date(a + "T12:00:00Z")) / 86400000) + 1;
const horaNum = (h) => { const m = String(h || "").match(/(\d{1,2}):/); return m ? Math.min(23, Number(m[1])) : 0; };
const fmtFecha = (iso) => iso.split("-").reverse().join("/");

// ─── Lectura de cada sistema → filas normalizadas por ticket ───────────────
// { local, fecha, hora (0-23), ingresos, costo }

function localPanchoneta(suc) {
  const s = (suc || "").toLowerCase();
  if (s.includes("sarm") || s.includes("central")) return "pch_sarmiento";
  if (s.includes("term")) return "pch_terminal";
  if (s.includes("shop")) return "pch_shopping";
  return null;
}

async function leerPanchoneta(desde, hasta) {
  const raw = await apiFetch(`/ventas?fecha_desde=${desde}&fecha_hasta=${hasta}`);
  const ordenes = new Map();
  for (const v of raw || []) {
    if (v.es_venta === false) continue; // desperdicios, sorteos internos
    const local = localPanchoneta(v.sucursal);
    if (!local) continue;
    const k = local + "|" + v.orden_id;
    if (!ordenes.has(k)) ordenes.set(k, { local, fecha: String(v.fecha).slice(0, 10), hora: horaNum(v.hora), ingresos: 0, costo: 0 });
    const o = ordenes.get(k);
    o.ingresos += Number(v.ingresos) || 0;
    o.costo += Number(v.costo) || 0;
  }
  return [...ordenes.values()];
}

async function leerVenecia(desde, hasta) {
  const filas = [];
  const pag = 1000;
  for (let desdeFila = 0; desdeFila < 200000; desdeFila += pag) {
    const url = `${VENECIA_URL}/rest/v1/ventas?select=id,fecha,hora,sucursal_id,total,costo_total,forma_pago` +
      `&fecha=gte.${desde}&fecha=lte.${hasta}&order=id.asc&limit=${pag}&offset=${desdeFila}`;
    const r = await fetch(url, { headers: { apikey: VENECIA_KEY, Authorization: "Bearer " + VENECIA_KEY } });
    if (!r.ok) throw new Error("Venecia: error " + r.status);
    const lote = await r.json();
    for (const v of lote) {
      const local = Number(v.sucursal_id) === 1 ? "ven_sarmiento" : Number(v.sucursal_id) === 2 ? "ven_shopping" : null;
      if (!local) continue;
      filas.push({ local, fecha: String(v.fecha).slice(0, 10), hora: horaNum(v.hora), ingresos: Number(v.total) || 0, costo: Number(v.costo_total) || 0 });
    }
    if (lote.length < pag) break;
  }
  return filas;
}

async function leerKiosco(desde, hasta) {
  const clave = kioscoClave();
  if (!clave) throw new Error("Kiosco: falta cargar la clave en ⚙️");
  const r = await fetch(`${kioscoUrl()}/api/ventas?desde=${desde}&hasta=${hasta}`, { headers: { "x-clave": clave } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error("Kiosco: " + (j.error || "error " + r.status));
  // Incluye los consumos del personal (pagan con descuento), igual que el sistema del kiosco
  return (j.ventas || [])
    .map((v) => ({ local: "kiosco", fecha: v.fecha, hora: horaNum(v.hora), ingresos: Number(v.total) || 0, costo: Number(v.costo) || 0 }));
}

const FUENTES = [
  { nombre: "La Panchoneta", leer: leerPanchoneta },
  { nombre: "Venecia", leer: leerVenecia },
  { nombre: "Kiosco", leer: leerKiosco },
];

// Lee las 3 fuentes en paralelo; si una falla, sigue con las otras y avisa
async function leerTodo(desde, hasta) {
  const res = await Promise.allSettled(FUENTES.map((f) => f.leer(desde, hasta)));
  const filas = [];
  const errores = [];
  res.forEach((r, i) => {
    if (r.status === "fulfilled") filas.push(...r.value);
    else errores.push(FUENTES[i].nombre + ": " + (r.reason && r.reason.message ? r.reason.message.replace(/^\w+: /, "") : "sin datos"));
  });
  return { filas, errores };
}

// ─── Agregados ──────────────────────────────────────────────────────────────
function agregarPorLocal(filas) {
  const m = Object.fromEntries(LOCALES.map((l) => [l.id, { ordenes: 0, ingresos: 0, costo: 0 }]));
  for (const f of filas) { const x = m[f.local]; if (!x) continue; x.ordenes++; x.ingresos += f.ingresos; x.costo += f.costo; }
  return m;
}

// ─── Consulta principal ─────────────────────────────────────────────────────
let _gen = null;

async function consultarGeneral() {
  const desde = document.getElementById("inputDesde").value;
  const hasta = document.getElementById("inputHasta").value;
  const filtro = document.getElementById("inputLocalGeneral").value;
  if (!desde || !hasta) { alert("Seleccioná las fechas"); return; }
  if (desde > hasta) { alert("La fecha Desde es posterior a Hasta"); return; }

  await cargarCFGitHub();
  const btn = document.getElementById("btnConsultar");
  btn.disabled = true; btn.textContent = "CONSULTANDO...";
  document.getElementById("navBar").style.display = "none";
  document.getElementById("mainContent").innerHTML = `<div class="estado"><div class="spinner"></div><div class="estado-title">Cargando los 6 locales</div><div class="estado-sub">${fmtFecha(desde)} → ${fmtFecha(hasta)}</div></div>`;

  try {
    // Margen de los últimos 30 días (para el punto de equilibrio)
    const h30 = today();
    const d30 = isoMas(h30, -29);
    // Los últimos 30 días se leen una vez por día y por sesión (son pesados)
    const reusar = _gen && _gen.h30 === h30 && !_gen.ult30.errores.length && (Date.now() - _gen.t30) < 30 * 60000;
    const [periodo, ult30] = await Promise.all([leerTodo(desde, hasta), reusar ? _gen.ult30 : leerTodo(d30, h30)]);
    const t30 = reusar ? _gen.t30 : Date.now();
    _gen = { desde, hasta, filtro, periodo, ult30, d30, h30, t30 };
    renderGeneral();
  } catch (e) {
    document.getElementById("mainContent").innerHTML = `<div class="estado"><div class="estado-icon">⚠️</div><div class="estado-title">Error al cargar</div><div class="estado-sub">${e.message}</div></div>`;
  } finally {
    btn.disabled = false; btn.textContent = "CONSULTAR";
  }
}

// Si cambia el filtro de local, se re-dibuja sin volver a consultar
function cambiarLocalGeneral() {
  if (!_gen) return;
  _gen.filtro = document.getElementById("inputLocalGeneral").value;
  renderGeneral();
}

// ─── Render ─────────────────────────────────────────────────────────────────
function renderGeneral() {
  const { desde, hasta, filtro, periodo, ult30, d30, h30 } = _gen;
  const visibles = LOCALES.filter((l) => !filtro || l.id === filtro || (filtro.startsWith("neg:") && l.negocio === filtro.slice(4)));
  const ids = new Set(visibles.map((l) => l.id));
  const filas = periodo.filas.filter((f) => ids.has(f.local));
  const porLocal = agregarPorLocal(filas);
  const porLocal30 = agregarPorLocal(ult30.filas);
  const dias = diasEntre(desde, hasta);
  // Si el filtro arranca el día 1 y no sale de ese mes (Este mes / Mes anterior), el PE se mide contra el mes completo
  const modoMes = desde !== hasta && desde.endsWith("-01") && desde.slice(0, 7) === hasta.slice(0, 7);
  const cfDelPeriodo = (cf) => modoMes ? cf : cf * 12 / 365 * dias;
  const nomPE = modoMes ? "del mes" : "del período";

  const tot = visibles.reduce((a, l) => { const x = porLocal[l.id]; a.ordenes += x.ordenes; a.ingresos += x.ingresos; a.costo += x.costo; return a; }, { ordenes: 0, ingresos: 0, costo: 0 });
  const gan = tot.ingresos - tot.costo;
  const mg = tot.ingresos > 0 ? gan / tot.ingresos * 100 : 0;
  const ticket = tot.ordenes > 0 ? tot.ingresos / tot.ordenes : 0;

  document.getElementById("periodoLabel").textContent = `${fmtFecha(desde)} → ${fmtFecha(hasta)}`;
  const ahora = new Date();
  document.getElementById("generadoLabel").textContent = "Generado " + ahora.toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" });

  const errores = [...new Set([...periodo.errores, ...ult30.errores])];
  const avisos = errores.length ? `<div style="background:rgba(224,72,72,.08);border:1px solid rgba(224,72,72,.35);border-radius:10px;padding:10px 14px;margin-bottom:14px;font-size:12px;color:var(--text2)">⚠️ No se pudieron leer algunos datos: ${errores.join(" · ")}</div>` : "";

  // Tarjetas por local
  const cardsLocales = visibles.map((l) => {
    const x = porLocal[l.id];
    const g = x.ingresos - x.costo;
    const m = x.ingresos > 0 ? g / x.ingresos * 100 : 0;
    const part = tot.ingresos > 0 ? x.ingresos / tot.ingresos * 100 : 0;
    return `<div class="kc" style="border-left:3px solid ${l.color}">
      <div class="klbl" style="color:${l.color}">${l.nombre}</div>
      <div class="kval sm">${n$(x.ingresos)}</div>
      <div class="ksub">${nN(x.ordenes)} órdenes · ticket ${n$(x.ordenes ? x.ingresos / x.ordenes : 0)}</div>
      <div class="ksub">Ganancia ${n$(g)} · ${nPct(m)} · ${nPct(part)} del total</div>
    </div>`;
  }).join("");

  // Tabla por hora (de 00 a 23)
  const ordenHoras = [...Array(24).keys()];
  const hm = {};
  for (const f of filas) {
    hm[f.hora] = hm[f.hora] || { tot: 0, ord: 0 };
    hm[f.hora][f.local] = (hm[f.hora][f.local] || 0) + f.ingresos;
    hm[f.hora].tot += f.ingresos;
    hm[f.hora].ord++;
  }
  const horasConVenta = ordenHoras.filter((h) => hm[h] && hm[h].ord > 0);
  const maxHora = Math.max(1, ...horasConVenta.map((h) => hm[h].tot));
  const filasHora = horasConVenta.map((h) => {
    const x = hm[h];
    const pico = x.tot === maxHora ? ' style="background:rgba(240,192,64,.06)"' : "";
    return `<tr${pico}><td style="font-family:'DM Mono',monospace;color:var(--text)">${String(h).padStart(2, "0")}:00</td>
      ${visibles.map((l) => `<td class="num">${x[l.id] ? n$(x[l.id]) : "—"}</td>`).join("")}
      <td class="num" style="color:var(--text);font-weight:600">${n$(x.tot)}</td>
      <td class="num">${nN(x.ord)}</td>
      <td class="num">${nPct(tot.ingresos ? x.tot / tot.ingresos * 100 : 0)}</td></tr>`;
  }).join("");

  // Punto de equilibrio
  const pe = visibles.map((l) => {
    const cf = cfDe(l.id);
    const x30 = porLocal30[l.id];
    const mg30 = x30.ingresos > 0 ? (x30.ingresos - x30.costo) / x30.ingresos : 0;
    const peMes = mg30 > 0 ? cf / mg30 : 0;
    const cfPeriodo = cfDelPeriodo(cf);
    const pePeriodo = mg30 > 0 ? cfPeriodo / mg30 : 0;
    const x = porLocal[l.id];
    const contrib = x.ingresos - x.costo;
    const avance = pePeriodo > 0 ? x.ingresos / pePeriodo * 100 : 0;
    return { l, cf, mg30, peMes, cfPeriodo, pePeriodo, ventas: x.ingresos, contrib, resultado: contrib - cfPeriodo, avance, ventas30: x30.ingresos, gan30: x30.ingresos - x30.costo };
  });
  const cfTot = pe.reduce((s, r) => s + r.cf, 0);
  const ven30 = pe.reduce((s, r) => s + r.ventas30, 0);
  const gan30 = pe.reduce((s, r) => s + r.gan30, 0);
  const mgPond = ven30 > 0 ? gan30 / ven30 : 0;
  const peMesTot = mgPond > 0 ? cfTot / mgPond : 0;
  const cfPerTot = cfDelPeriodo(cfTot);
  const pePerTot = mgPond > 0 ? cfPerTot / mgPond : 0;
  const resTot = gan - cfPerTot;
  const avTot = pePerTot > 0 ? tot.ingresos / pePerTot * 100 : 0;
  const colorAv = (a) => a >= 100 ? "var(--green)" : a >= 85 ? "var(--mustard)" : "var(--red)";
  const sinCF = pe.filter((r) => !r.cf).map((r) => r.l.nombre);

  const cardPE = (titulo, color, cf, mg30, peMes, pePeriodo, ventas, avance, resultado) => `
    <div style="background:var(--s1);border:1px solid var(--border);border-left:4px solid ${color};border-radius:12px;padding:14px 16px;margin-bottom:10px">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap">
        <div>
          <div style="font-size:11px;font-weight:700;color:${color};letter-spacing:1px;text-transform:uppercase">${titulo}</div>
          <div style="font-size:10px;color:var(--muted);margin-top:2px">CF mensual ${n$(cf)} · Margen 30 días ${nPct(mg30 * 100)} · PE mensual ${n$(peMes)}</div>
        </div>
        <div style="text-align:right">
          <div style="font-size:9px;color:var(--muted);letter-spacing:1px;text-transform:uppercase">PE ${nomPE}</div>
          <div style="font-family:'Bebas Neue',sans-serif;font-size:22px;color:${color}">${n$(pePeriodo)}</div>
        </div>
      </div>
      <div style="display:flex;justify-content:space-between;font-size:10px;color:var(--muted);margin:10px 0 4px">
        <span>${modoMes ? "Acumulado del mes" : "Ventas del período"}: ${n$(ventas)}</span>
        <span style="color:${colorAv(avance)};font-weight:700">${avance.toFixed(1)}% del PE</span>
      </div>
      <div style="background:var(--border);border-radius:4px;height:8px"><div style="width:${Math.min(avance, 100)}%;background:${colorAv(avance)};height:100%;border-radius:4px"></div></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">
        <div style="background:var(--s2);border:1px solid var(--border);border-radius:8px;padding:8px 12px">
          <div style="font-size:9px;color:var(--muted);letter-spacing:1px;text-transform:uppercase">${ventas >= pePeriodo ? "PE superado por" : "Falta vender para el PE"}</div>
          <div style="font-family:'Bebas Neue',sans-serif;font-size:20px;color:${ventas >= pePeriodo ? "var(--green)" : "var(--red)"}">${pePeriodo > 0 ? n$(Math.abs(pePeriodo - ventas)) : "—"}</div>
        </div>
        <div style="background:var(--s2);border:1px solid var(--border);border-radius:8px;padding:8px 12px">
          <div style="font-size:9px;color:var(--muted);letter-spacing:1px;text-transform:uppercase">${modoMes ? "Resultado acumulado del mes" : "Resultado estimado"}</div>
          <div style="font-family:'Bebas Neue',sans-serif;font-size:20px;color:${resultado >= 0 ? "var(--green)" : "var(--red)"}">${resultado >= 0 ? "" : "−"}${n$(Math.abs(resultado))}</div>
        </div>
      </div>
    </div>`;

  const peHTML = pe.map((r) => cardPE(r.l.nombre, r.l.color, r.cf, r.mg30, r.peMes, r.pePeriodo, r.ventas, r.avance, r.resultado)).join("");
  const peGlobal = visibles.length > 1 ? cardPE(visibles.length === LOCALES.length ? "🏢 Total 6 locales (margen ponderado)" : "🏢 Total selección (margen ponderado)", "#ede8df", cfTot, mgPond, peMesTot, pePerTot, tot.ingresos, avTot, resTot) : "";

  document.getElementById("mainContent").innerHTML = `
    ${avisos}
    <div class="section">
      <div class="stitle">🏢 Resumen general</div>
      <div class="kg">
        <div class="kc green"><div class="klbl">Ingresos</div><div class="kval">${n$(tot.ingresos)}</div><div class="ksub">${n$(tot.ingresos / dias)} por día</div></div>
        <div class="kc yellow"><div class="klbl">Ganancia bruta</div><div class="kval">${n$(gan)}</div><div class="ksub">Margen ${nPct(mg)}</div></div>
        <div class="kc blue"><div class="klbl">Órdenes</div><div class="kval">${nN(tot.ordenes)}</div><div class="ksub">${nN(Math.round(tot.ordenes / dias))} por día</div></div>
        <div class="kc purple"><div class="klbl">Ticket promedio</div><div class="kval">${n$(ticket)}</div><div class="ksub">${dias} día${dias > 1 ? "s" : ""}</div></div>
      </div>
    </div>

    <div class="section">
      <div class="stitle">🏪 Ventas por local</div>
      <div class="kg3">${cardsLocales}</div>
      <div class="cc" style="margin-bottom:10px"><div class="ctitle">Ingresos y ganancia por local</div><div class="cbox" style="height:${Math.max(200, visibles.length * 44)}px"><canvas id="gLocales"></canvas></div></div>
      ${dias > 1 ? `<div class="cc"><div class="ctitle">Ingresos por día y local</div><div class="cbox" style="height:240px"><canvas id="gDias"></canvas></div></div>` : ""}
    </div>

    <div class="section">
      <div class="stitle">🕐 Ventas por hora</div>
      <div class="cc" style="margin-bottom:10px"><div class="ctitle">Ingresos por hora y local${dias > 1 ? " (suma del período)" : ""}</div><div class="cbox" style="height:260px"><canvas id="gHoras"></canvas></div></div>
      <div class="tw"><div class="tt">Detalle hora por hora · la fila resaltada es la hora pico</div>
        <table class="dt"><thead><tr><th>Hora</th>${visibles.map((l) => `<th class="num" style="color:${l.color}">${l.corto}</th>`).join("")}<th class="num">Total</th><th class="num">Órdenes</th><th class="num">% día</th></tr></thead>
        <tbody>${filasHora || `<tr><td colspan="${visibles.length + 4}" style="text-align:center;color:var(--muted)">Sin ventas en el período</td></tr>`}</tbody></table>
      </div>
    </div>

    <div class="section">
      <div class="stitle">⚖️ Punto de equilibrio</div>
      <div style="font-size:11px;color:var(--muted);margin:-4px 0 12px;line-height:1.5">
        PE mensual = costo fijo ÷ margen de los últimos 30 días (${fmtFecha(d30)} → ${fmtFecha(h30)}).
        ${modoMes ? "Con el mes seleccionado, lo vendido en el mes se compara contra el PE del mes completo." : `El PE del período es la parte proporcional a los ${dias} día${dias > 1 ? "s" : ""} filtrados.`}
        Los costos fijos se cargan en ⚙️.
      </div>
      ${sinCF.length ? `<div style="font-size:11px;color:var(--mustard);margin-bottom:10px">⚠️ Sin costo fijo cargado: ${sinCF.join(", ")}</div>` : ""}
      ${peGlobal}
      <div class="cc" style="margin-bottom:10px"><div class="ctitle">Avance sobre el punto de equilibrio ${nomPE}</div><div class="cbox" style="height:${Math.max(200, (visibles.length + 1) * 40)}px"><canvas id="gPE"></canvas></div></div>
      ${peHTML}
    </div>`;

  // ── Gráficos ──
  const ejeY$ = { grid: { color: "#2e2a24" }, ticks: { color: "#706860", callback: (v) => "$" + (v >= 1e6 ? (v / 1e6).toFixed(1) + "M" : Math.round(v / 1e3) + "k") } };
  const ejeX = { grid: { color: "#2e2a24" }, ticks: { color: "#706860" } };
  const tip$ = { callbacks: { label: (c) => `${c.dataset.label}: ${n$(c.raw)}` } };

  mk("gLocales", "bar", visibles.map((l) => l.corto), [
    { label: "Ingresos", data: visibles.map((l) => porLocal[l.id].ingresos), backgroundColor: visibles.map((l) => l.color + "cc"), borderRadius: 6 },
    { label: "Ganancia", data: visibles.map((l) => porLocal[l.id].ingresos - porLocal[l.id].costo), backgroundColor: visibles.map((l) => l.color + "55"), borderRadius: 6 },
  ], { indexAxis: "y", scales: { x: ejeY$, y: ejeX }, plugins: { legend: { display: false }, tooltip: tip$ } });

  if (dias > 1) {
    const fechas = []; for (let f = desde; f <= hasta; f = isoMas(f, 1)) fechas.push(f);
    const porDia = {};
    for (const f of filas) { porDia[f.local + f.fecha] = (porDia[f.local + f.fecha] || 0) + f.ingresos; }
    mk("gDias", "bar", fechas.map((f) => f.slice(8, 10) + "/" + f.slice(5, 7)), visibles.map((l) => ({
      label: l.corto, data: fechas.map((f) => porDia[l.id + f] || 0), backgroundColor: l.color + "cc", stack: "s",
    })), { scales: { x: { ...ejeX, stacked: true }, y: { ...ejeY$, stacked: true } }, plugins: { legend: { labels: { color: "#706860", boxWidth: 10 } }, tooltip: tip$ } });
  }

  mk("gHoras", "bar", ordenHoras.map((h) => String(h).padStart(2, "0") + "h"), visibles.map((l) => ({
    label: l.corto, data: ordenHoras.map((h) => (hm[h] && hm[h][l.id]) || 0), backgroundColor: l.color + "cc", stack: "s",
  })), { scales: { x: { ...ejeX, stacked: true }, y: { ...ejeY$, stacked: true } }, plugins: { legend: { labels: { color: "#706860", boxWidth: 10 } }, tooltip: tip$ } });

  const filasPE = [...(visibles.length > 1 ? [{ nombre: "TOTAL", color: "#ede8df", av: avTot }] : []), ...pe.map((r) => ({ nombre: r.l.corto, color: r.l.color, av: r.avance }))];
  mk("gPE", "bar", filasPE.map((r) => r.nombre), [
    { label: "% del PE", data: filasPE.map((r) => Math.round(r.av * 10) / 10), backgroundColor: filasPE.map((r) => r.av >= 100 ? "#48d888cc" : r.color + "aa"), borderRadius: 6 },
  ], {
    indexAxis: "y",
    scales: { x: { ...ejeX, suggestedMax: 120, ticks: { color: "#706860", callback: (v) => v + "%" } }, y: ejeX },
    plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => c.raw + "% del punto de equilibrio" } } },
  });

  document.getElementById("footerInfo").textContent = `${nN(tot.ordenes)} órdenes · ${visibles.length} local${visibles.length > 1 ? "es" : ""}`;
}

// ─── Modo de la pantalla: Panel General / La Panchoneta ────────────────────
let MODO = "general";
function setModo(modo, btn) {
  MODO = modo;
  document.querySelectorAll(".modo-btn").forEach((b) => b.classList.remove("active"));
  if (btn) btn.classList.add("active");
  const gen = modo === "general";
  document.getElementById("grupoLocalGeneral").style.display = gen ? "" : "none";
  document.getElementById("grupoSucursalPancho").style.display = gen ? "none" : "";
  document.querySelector(".logo-sub").textContent = gen ? "Panel General · 6 locales · Villa María" : "Consulta por Período · Villa María, Córdoba";
  document.getElementById("navBar").style.display = "none";
  document.getElementById("mainContent").innerHTML = `<div class="estado"><div class="estado-icon">${gen ? "🏢" : "🌭"}</div><div class="estado-title">${gen ? "Panel general" : "La Panchoneta"}</div><div class="estado-sub">Elegí el período y presioná Consultar</div></div>`;
  consultarActual();
}
function consultarActual() { return MODO === "general" ? consultarGeneral() : consultar(); }
