/* Préstamos en pareja (Supabase REST) */

const SUPABASE_URL = "https://emuiehygpvljttissemq.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_H0laVcna9XKMdR6X0_NYow_FyUczxev";

// Debe coincidir con el pair_id usado en las políticas RLS
const PAIR_ID = "matias-patty-2026-01";

const TABLE = "couple_txs";

const $ = (id) => document.getElementById(id);

const form = $("txForm");
const msg = $("msg");

const typeEl = $("type");
const dateEl = $("date");
const fromEl = $("from");
const toEl = $("to");
const amountEl = $("amount");
const noteEl = $("note");

const whoOwesEl = $("whoOwes");
const balMatiasEl = $("balMatias");
const balPattyEl = $("balPatty");
const totalLoansEl = $("totalLoans");
const totalPaymentsEl = $("totalPayments");
const countTxEl = $("countTx");

const tbody = $("txTbody");
const emptyEl = $("empty");

const filterEl = $("filter");
const btnClear = $("btnClear");
const btnExport = $("btnExport");
const btnSettle = $("btnSettle");
const settleText = $("settleText");

let txs = [];

init();

function init() {
  dateEl.value = isoToday();

  fromEl.addEventListener("change", () => {
    if (fromEl.value === toEl.value) toEl.value = otherPerson(fromEl.value);
  });
  toEl.addEventListener("change", () => {
    if (fromEl.value === toEl.value) fromEl.value = otherPerson(toEl.value);
  });

  form.addEventListener("submit", onSubmit);
  filterEl.addEventListener("change", renderAll);

  btnClear.addEventListener("click", async () => {
    if (!confirm("¿Seguro que quieres borrar TODO el historial?")) return;
    try {
      await supabaseDeleteAll();
      txs = [];
      toast("Historial borrado.", "ok");
      renderAll();
    } catch (e) {
      toast(`Error borrando: ${e.message}`, "err");
    }
  });

  btnExport.addEventListener("click", exportJson);

  btnSettle.addEventListener("click", () => {
    const b = computeBalances(txs);
    settleText.textContent = settlementText(b.net);
  });

  // Cargar desde Supabase
  loadAndRender();
}

async function loadAndRender() {
  try {
    txs = await supabaseList();
    renderAll();
  } catch (e) {
    toast(`No se pudo cargar de Supabase: ${e.message}`, "err");
    renderAll();
  }
}

async function onSubmit(e) {
  e.preventDefault();
  msg.className = "msg";
  msg.textContent = "";

  const type = typeEl.value; // loan | payment
  const date = dateEl.value; // YYYY-MM-DD
  const from = fromEl.value; // Matias | Patty
  const to = toEl.value;     // Matias | Patty
  const note = (noteEl.value || "").trim();
  const amount = Number(amountEl.value);

  if (!date) return toast("Falta la fecha.", "err");
  if (!from || !to) return toast("Selecciona De y Para.", "err");
  if (from === to) return toast("De y Para no pueden ser iguales.", "err");
  if (!isFinite(amount) || amount <= 0) return toast("Monto inválido.", "err");

  const row = {
    pair_id: PAIR_ID,
    type,
    date,
    from_person: from,
    to_person: to,
    amount: round2(amount),
    note: note || null
  };

  try {
    const inserted = await supabaseInsert(row);
    // Inserted puede venir como array con el registro insertado
    if (inserted && inserted[0]) {
      txs.unshift(mapFromDb(inserted[0]));
    } else {
      // si supabase no retorna, recargamos
      txs = await supabaseList();
    }

    form.reset();
    typeEl.value = "loan";
    dateEl.value = isoToday();
    fromEl.value = "Matias";
    toEl.value = "Patty";
    settleText.textContent = "";

    toast("Guardado ✅", "ok");
    renderAll();
  } catch (e) {
    toast(`Error guardando: ${e.message}`, "err");
  }
}

function renderAll() {
  renderSummary();
  renderTable();
}

function renderSummary() {
  const b = computeBalances(txs);

  balMatiasEl.textContent = money(b.net);
  balPattyEl.textContent = money(-b.net);

  totalLoansEl.textContent = money(b.totalLoans);
  totalPaymentsEl.textContent = money(b.totalPayments);
  countTxEl.textContent = String(txs.length);

  whoOwesEl.textContent = pillText(b.net);
}

function renderTable() {
  const f = filterEl.value;
  const view = (f === "all") ? txs : txs.filter(t => t.type === f);

  tbody.innerHTML = "";
  emptyEl.style.display = (txs.length === 0) ? "block" : "none";

  for (const t of view) {
    const tr = document.createElement("tr");

    const tdDate = tdText(formatDate(t.date));
    const tdType = document.createElement("td");
    tdType.innerHTML = badgeHtml(t.type);

    const tdFlow = tdText(`${t.from} → ${t.to}`);

    const tdAmount = tdText(money(t.amount));
    tdAmount.classList.add("right");

    const tdNote = tdText(t.note || "—");

    const tdAct = document.createElement("td");
    tdAct.classList.add("right");

    const btn = document.createElement("button");
    btn.className = "iconbtn danger";
    btn.type = "button";
    btn.textContent = "Eliminar";
    btn.addEventListener("click", () => removeTx(t.id));

    tdAct.appendChild(btn);

    tr.append(tdDate, tdType, tdFlow, tdAmount, tdNote, tdAct);
    tbody.appendChild(tr);
  }
}

async function removeTx(id) {
  if (!confirm("¿Eliminar este registro?")) return;
  try {
    await supabaseDeleteById(id);
    txs = txs.filter(t => t.id !== id);
    toast("Registro eliminado.", "ok");
    renderAll();
  } catch (e) {
    toast(`Error eliminando: ${e.message}`, "err");
  }
}

/* === Cálculos === */
function computeBalances(list) {
  let net = 0;
  let totalLoans = 0;
  let totalPayments = 0;

  for (const t of list) {
    const delta = deltaNetMatias(t.from, t.to, t.amount);
    net += delta;

    if (t.type === "loan") totalLoans += t.amount;
    if (t.type === "payment") totalPayments += t.amount;
  }

  return {
    net: round2(net),
    totalLoans: round2(totalLoans),
    totalPayments: round2(totalPayments)
  };
}

function deltaNetMatias(from, to, amount) {
  if (to === "Matias" && from === "Patty") return amount;
  if (to === "Patty" && from === "Matias") return -amount;
  return 0;
}

/* === Textos UI === */
function pillText(net) {
  if (Math.abs(net) < 0.01) return "✅ Están en cero (nadie debe nada)";
  if (net > 0) return `Patty le debe a Matias: ${money(net)}`;
  return `Matias le debe a Patty: ${money(Math.abs(net))}`;
}

function settlementText(net) {
  if (Math.abs(net) < 0.01) return "Ya están en cero ✅";
  if (net > 0) return `Para quedar en cero: Patty paga a Matias ${money(net)}.`;
  return `Para quedar en cero: Matias paga a Patty ${money(Math.abs(net))}.`;
}

function badgeHtml(type) {
  const label = (type === "loan") ? "Préstamo" : "Pago";
  const cls = (type === "loan") ? "loan" : "payment";
  return `<span class="badge ${cls}">${label}</span>`;
}

/* === Supabase REST helpers === */
function sbHeaders(extra = {}) {
  return {
    "apikey": SUPABASE_ANON_KEY,
    "Authorization": `Bearer ${SUPABASE_ANON_KEY}`,
    ...extra
  };
}

async function sbFetch(path, options = {}) {
  const url = `${SUPABASE_URL}${path}`;
  const res = await fetch(url, options);

  // Supabase a veces devuelve body vacío en DELETE
  const text = await res.text();
  const data = text ? safeJson(text) : null;

  if (!res.ok) {
    const msg = data?.message || data?.error || text || `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data;
}

function safeJson(text) {
  try { return JSON.parse(text); } catch { return null; }
}

function mapFromDb(r) {
  return {
    id: r.id,
    type: r.type,
    date: r.date,
    from: r.from_person,
    to: r.to_person,
    amount: Number(r.amount),
    note: r.note || ""
  };
}

async function supabaseList() {
  // Trae solo nuestro PAIR_ID, ordenado por date y created_at
  const q = encodeURIComponent(`pair_id=eq.${PAIR_ID}&select=id,type,date,from_person,to_person,amount,note,created_at&order=date.desc,created_at.desc`);
  const data = await sbFetch(`/rest/v1/${TABLE}?${q}`, {
    method: "GET",
    headers: sbHeaders({ "Accept": "application/json" })
  });
  return (data || []).map(mapFromDb);
}

async function supabaseInsert(row) {
  // Prefer: return=representation para que devuelva el registro insertado
  return await sbFetch(`/rest/v1/${TABLE}`, {
    method: "POST",
    headers: sbHeaders({
      "Content-Type": "application/json",
      "Prefer": "return=representation"
    }),
    body: JSON.stringify(row)
  });
}

async function supabaseDeleteById(id) {
  const q = encodeURIComponent(`id=eq.${id}&pair_id=eq.${PAIR_ID}`);
  await sbFetch(`/rest/v1/${TABLE}?${q}`, {
    method: "DELETE",
    headers: sbHeaders({
      "Prefer": "return=minimal"
    })
  });
}

async function supabaseDeleteAll() {
  // borra todo de ese pair_id
  const q = encodeURIComponent(`pair_id=eq.${PAIR_ID}`);
  await sbFetch(`/rest/v1/${TABLE}?${q}`, {
    method: "DELETE",
    headers: sbHeaders({ "Prefer": "return=minimal" })
  });
}

/* === Utilidades === */
function toast(text, kind) {
  msg.textContent = text;
  msg.className = "msg " + (kind === "ok" ? "ok" : "err");
  window.setTimeout(() => {
    msg.textContent = "";
    msg.className = "msg";
  }, 2600);
}

function isoToday() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatDate(iso) {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function money(n) {
  const x = Number(n) || 0;
  return x.toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " Bs";
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function otherPerson(name) {
  return name === "Matias" ? "Patty" : "Matias";
}

function tdText(text) {
  const td = document.createElement("td");
  td.textContent = text;
  return td;
}

function exportJson() {
  const blob = new Blob([JSON.stringify(txs, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "prestamos_pareja.json";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
