import React, { useEffect, useMemo, useState } from "react";
import { api } from "./api.js";
import MapView from "./components/MapView.jsx";

function fmt(iso) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
}
function minutesLeft(iso) {
  const ms = new Date(iso).getTime() - Date.now();
  return Math.round(ms / 60000);
}
function pill(status) {
  const s = (status || "").toUpperCase();
  if (["DELIVERED"].includes(s)) return "pill ok";
  if (["TIDAK_LAYAK", "DISPOSED_TO_TPS", "CANCELLED", "AWAITING_DISPOSAL"].includes(s)) return "pill bad";
  if (["READY_TO_MATCH", "PENDING", "IN_TRANSIT"].includes(s)) return "pill wait";
  return "pill info";
}

export default function App() {
  const [tab, setTab] = useState("mbg");
  const [donors, setDonors] = useState([]);
  const [recipients, setRecipients] = useState([]);
  const [tps, setTps] = useState([]);
  const [surplus, setSurplus] = useState([]);
  const [pending, setPending] = useState([]);
  const [logs, setLogs] = useState([]);
  const [dash, setDash] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  // form
  const [form, setForm] = useState({
    donor_id: "",
    food_name: "",
    portions: 50,
    production_time: "",
    expiry_time: "",
  });

  // selection / results
  const [selectedFood, setSelectedFood] = useState(null);
  const [matchResult, setMatchResult] = useState(null); // {recommendations, ...}
  const [disposalInfo, setDisposalInfo] = useState(null); // nearest_tps etc

  async function refreshAll() {
    const [d, r, t, s, p, l, db] = await Promise.all([
      api.donors(), api.recipients(), api.tps(), api.surplus(), api.pending(), api.logs(), api.dashboard(),
    ]);
    setDonors(d); setRecipients(r); setTps(t); setSurplus(s); setPending(p); setLogs(l); setDash(db);
    if (!form.donor_id && d[0]) setForm((f) => ({ ...f, donor_id: String(d[0].id) }));
  }

  useEffect(() => {
    // default times: production now, expiry +3 hours
    const now = new Date();
    const prod = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const exp = new Date(now.getTime() - now.getTimezoneOffset() * 60000 + 3 * 3600 * 1000).toISOString().slice(0, 16);
    setForm((f) => ({ ...f, production_time: prod, expiry_time: exp }));
    refreshAll().catch((e) => setErr(e.message));
  }, []);

  function toastError(e) { setErr(e.message || String(e)); setTimeout(() => setErr(""), 5000); }
  function toastOk(m) { setMsg(m); setTimeout(() => setMsg(""), 4000); }

  async function submitSurplus(e) {
    e.preventDefault();
    setErr(""); setMsg(""); setLoading(true);
    try {
      const body = {
        donor_id: Number(form.donor_id),
        food_name: form.food_name,
        portions: Number(form.portions),
        production_time: new Date(form.production_time).toISOString(),
        expiry_time: new Date(form.expiry_time).toISOString(),
      };
      const created = await api.createSurplus(body);
      toastOk(`Surplus tercatat (#${created.id}). Klik "Proses Redistribusi".`);
      setForm((f) => ({ ...f, food_name: "" }));
      await refreshAll();
      setSelectedFood(created);
    } catch (e) { toastError(e); } finally { setLoading(false); }
  }

  async function processFood(food) {
    setErr(""); setMsg(""); setLoading(true);
    setSelectedFood(food); setMatchResult(null); setDisposalInfo(null);
    try {
      const res = await api.process(food.id);
      if (res.eligibility === "LAYAK") {
        const m = await api.match(food.id);
        setMatchResult(m);
        toastOk("LAYAK: rekomendasi panti siap dipilih.");
      } else {
        setDisposalInfo(res);
        toastOk("TIDAK LAYAK: diarahkan ke TPS terdekat.");
      }
      await refreshAll();
    } catch (e) { toastError(e); } finally { setLoading(false); }
  }

  async function approve(recipientId) {
    if (!selectedFood) return;
    setLoading(true); setErr("");
    try {
      await api.approve(selectedFood.id, { food_id: selectedFood.id, recipient_id: recipientId });
      toastOk("Distribusi disetujui (IN_TRANSIT ke panti).");
      setMatchResult(null); setSelectedFood(null);
      await refreshAll();
    } catch (e) { toastError(e); } finally { setLoading(false); }
  }

  async function dispose(tpsId) {
    if (!selectedFood) return;
    setLoading(true); setErr("");
    try {
      await api.dispose(selectedFood.id, { food_id: selectedFood.id, tps_id: tpsId, reason: disposalInfo?.reason || "Tidak layak makan" });
      toastOk("Pembuangan ke TPS tercatat (DISPOSED_TO_TPS).");
      setDisposalInfo(null); setSelectedFood(null);
      await refreshAll();
    } catch (e) { toastError(e); } finally { setLoading(false); }
  }

  async function openPending(p) {
    setTab("mbg");
    const food = surplus.find((s) => s.id === p.id) || p;
    await processFood(food);
  }

  const selectedLabel = selectedFood ? `#${selectedFood.id} — ${selectedFood.food_name}` : "belum ada";

  return (
    <div className="wrap">
      <header>
        <div className="brand">
          <h1>FoodBridge AI</h1>
          <p>Sistem Redistribusi Surplus Makanan MBG Berbasis GIS &amp; AI Matching</p>
        </div>
        <nav>
          <button className={tab==="mbg"?"active":""} onClick={()=>setTab("mbg")}>Input MBG &amp; Matching</button>
          <button className={tab==="map"?"active":""} onClick={()=>setTab("map")}>Peta &amp; Data Lokasi</button>
          <button className={tab==="dash"?"active":""} onClick={()=>setTab("dash")}>Dashboard Dampak</button>
        </nav>
      </header>

      {err && <div className="error" style={{marginBottom:10}}>{err}</div>}
      {msg && <div className="okmsg" style={{marginBottom:10}}>{msg}</div>}

      {tab === "mbg" && (
        <div className="grid">
          <div className="stack">
            <div className="card">
              <h2>1) Input Surplus Makanan (MBG)</h2>
              <p className="muted">Masukkan data surplus, lalu sistem akan memfilter kelayakan dan mencarikan tujuan terbaik.</p>
              <form onSubmit={submitSurplus} className="stack">
                <div className="row">
                  <div>
                    <label>Donor MBG</label>
                    <select value={form.donor_id} onChange={(e)=>setForm({...form, donor_id:e.target.value})}>
                      {donors.map((d)=><option key={d.id} value={d.id}>{d.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label>Nama makanan</label>
                    <input required value={form.food_name} onChange={(e)=>setForm({...form, food_name:e.target.value})} placeholder="mis. Nasi ayam sayur" />
                  </div>
                </div>
                <div className="row">
                  <div>
                    <label>Porsi (jumlah)</label>
                    <input type="number" min="1" required value={form.portions} onChange={(e)=>setForm({...form, portions:e.target.value})} />
                  </div>
                  <div>
                    <label>Waktu produksi</label>
                    <input type="datetime-local" required value={form.production_time} onChange={(e)=>setForm({...form, production_time:e.target.value})} />
                  </div>
                  <div>
                    <label>Expiry time (batas aman)</label>
                    <input type="datetime-local" required value={form.expiry_time} onChange={(e)=>setForm({...form, expiry_time:e.target.value})} />
                  </div>
                </div>
                <div>
                  <button className="btn btn-primary" disabled={loading} type="submit">Simpan Surplus</button>
                </div>
              </form>
            </div>

            <div className="card">
              <h2>2) Antrean / Data Surplus</h2>
              <p className="muted">Klik <b>Proses Redistribusi</b> untuk cek kelayakan. Dipilih: <b>{selectedLabel}</b></p>
              <div className="list">
                {surplus.slice(0,8).map((s) => (
                  <div className="item" key={s.id}>
                    <div className="item-head">
                      <div>
                        <div className="item-title">#{s.id} — {s.food_name} <span className={pill(s.eligibility || s.status)}>{s.eligibility || s.status}</span></div>
                        <div className="meta">{s.donor_name} · {s.portions} porsi · produksi {fmt(s.production_time)} · <b>expiry {fmt(s.expiry_time)}</b> ({minutesLeft(s.expiry_time)} mnt lagi)</div>
                      </div>
                      <div className="row" style={{flex:"0 0 auto"}}>
                        <button className="btn btn-primary" disabled={loading} onClick={()=>processFood(s)}>Proses Redistribusi</button>
                      </div>
                    </div>
                  </div>
                ))}
                {surplus.length === 0 && <div className="empty">Belum ada data surplus. Tambahkan lewat form di atas.</div>}
              </div>
            </div>
          </div>

          <div className="stack">
            <div className="card">
              <h2>3) Hasil Keputusan</h2>
              {!matchResult && !disposalInfo && <div className="empty">Belum ada hasil. Pilih data surplus lalu klik <b>Proses Redistribusi</b>.</div>}

              {matchResult && (
                <div className="stack">
                  <div className="okmsg"><b>LAYAK MAKAN.</b> {matchResult.portions} porsi "{matchResult.food_name}" dari {matchResult.donor_name}. Pilih salah satu panti terbaik di bawah.</div>
                  <h3>Top-3 Rekomendasi Panti (AI Matching)</h3>
                  <div className="list">
                    {matchResult.recommendations.map((r) => (
                      <div className="item" key={r.recipient_id}>
                        <div className="item-head">
                          <div>
                            <div className="item-title">#{r.rank} {r.name}</div>
                            <div className="meta">{r.address}<br/>Jarak <b>{r.distance_km} km</b> · kebutuhan {r.need} porsi · kapasitas {r.capacity} porsi</div>
                            <div className="meta">Skor: urgency {r.scores.expiry_urgency} · jarak {r.scores.distance} · need {r.scores.need_match} · kapasitas {r.scores.capacity}</div>
                          </div>
                          <div style={{textAlign:"right"}}>
                            <div className="score">{(r.total_score*100).toFixed(1)}<small>/100</small></div>
                            <button className="btn btn-primary" style={{marginTop:8}} disabled={loading} onClick={()=>approve(r.recipient_id)}>Setujui Distribusi</button>
                          </div>
                        </div>
                      </div>
                    ))}
                    {matchResult.recommendations.length === 0 && <div className="empty">Tidak ada rekomendasi (cek data panti / expiry).</div>}
                  </div>
                </div>
              )}

              {disposalInfo && (
                <div className="stack">
                  <div className="error"><b>TIDAK LAYAK MAKAN.</b> {disposalInfo.reason}</div>
                  {disposalInfo.nearest_tps && (
                    <div className="item">
                      <div className="item-head">
                        <div>
                          <div className="item-title">TPS Terdekat: {disposalInfo.nearest_tps.name}</div>
                          <div className="meta">{disposalInfo.nearest_tps.address}<br/>Jarak <b>{disposalInfo.nearest_tps.distance_km} km</b> dari lokasi MBG.</div>
                        </div>
                        <div>
                          <button className="btn btn-danger" disabled={loading} onClick={()=>dispose(disposalInfo.nearest_tps.id)}>Kirim ke TPS</button>
                        </div>
                      </div>
                    </div>
                  )}
                  <p className="muted small">Catatan: saat diproses, sistem otomatis membuat record pembuangan ke TPS terdekat (status AWAITING_DISPOSAL). Tombol di atas mengonfirmasi pembuangan (DISPOSED_TO_TPS).</p>
                </div>
              )}
            </div>

            <div className="card">
              <h2>Antrean Siap Matching</h2>
              <div className="list">
                {pending.map((p) => (
                  <div className="item" key={p.pending_id}>
                    <div className="item-head">
                      <div>
                        <div className="item-title">#{p.id} — {p.food_name} <span className="pill wait">READY_TO_MATCH</span></div>
                        <div className="meta">{p.donor_name} · {p.portions} porsi · expiry {fmt(p.expiry_time)}</div>
                      </div>
                      <button className="btn btn-outline" onClick={()=>openPending(p)}>Buka Matching</button>
                    </div>
                  </div>
                ))}
                {pending.length === 0 && <div className="empty">Tidak ada antrean layak saat ini.</div>}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === "map" && (
        <div className="stack">
          <div className="card">
            <h2>Peta Sebaran Lokasi</h2>
            <p className="muted">Marker: <b style={{color:"#1f8a5b"}}>hijau</b> = MBG, <b style={{color:"#2f6fd6"}}>biru</b> = Panti, <b style={{color:"#d0642a"}}>oranye</b> = TPS.</p>
            {dash ? <MapView points={dash.map_points} /> : <div className="empty">Memuat peta...</div>}
          </div>
          <div className="split">
            <div className="card">
              <h2>Panti Asuhan / Penerima</h2>
              <table>
                <thead><tr><th>Nama</th><th>Kebutuhan</th><th>Kapasitas</th><th>Koordinat</th></tr></thead>
                <tbody>
                  {recipients.map((r)=>(<tr key={r.id}><td><b>{r.name}</b><div className="muted small">{r.address}</div></td><td>{r.need}</td><td>{r.capacity}</td><td className="small">{r.lat}, {r.lon}</td></tr>))}
                </tbody>
              </table>
            </div>
            <div className="card">
              <h2>TPS (Pembuangan)</h2>
              <table>
                <thead><tr><th>Nama</th><th>Alamat</th><th>Koordinat</th></tr></thead>
                <tbody>
                  {tps.map((t)=>(<tr key={t.id}><td><b>{t.name}</b></td><td className="small">{t.address}</td><td className="small">{t.lat}, {t.lon}</td></tr>))}
                </tbody>
              </table>
              <hr className="sep" />
              <h3>Donor MBG</h3>
              <table>
                <thead><tr><th>Nama</th><th>Alamat</th><th>Koordinat</th></tr></thead>
                <tbody>
                  {donors.map((d)=>(<tr key={d.id}><td><b>{d.name}</b></td><td className="small">{d.address}</td><td className="small">{d.lat}, {d.lon}</td></tr>))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === "dash" && (
        <div className="stack">
          <div className="kpi-grid">
            <div className="kpi"><div className="v">{dash?.totals?.portions_to_recipients ?? 0}</div><div className="l">Porsi layak → panti</div></div>
            <div className="kpi"><div className="v">{dash?.totals?.portions_delivered ?? 0}</div><div className="l">Porsi sudah DELIVERED</div></div>
            <div className="kpi"><div className="v">{dash?.totals?.portions_to_tps ?? 0}</div><div className="l">Porsi tidak layak → TPS</div></div>
            <div className="kpi"><div className="v">{(dash?.totals?.recipient_distributions ?? 0) + (dash?.totals?.tps_disposals ?? 0)}</div><div className="l">Total kejadian distribusi</div></div>
          </div>
          <div className="split">
            <div className="card">
              <h2>Peta Sebaran Distribusi</h2>
              {dash ? <MapView points={dash.map_points} /> : <div className="empty">Memuat...</div>}
            </div>
            <div className="card">
              <h2>Ringkasan Status</h2>
              <table>
                <thead><tr><th>Status</th><th>Jumlah</th><th>Porsi</th></tr></thead>
                <tbody>
                  {(dash?.by_status || []).map((s)=>(<tr key={s.status}><td><span className={pill(s.status)}>{s.status}</span></td><td>{s.count}</td><td>{s.portions}</td></tr>))}
                  {(!dash?.by_status || dash.by_status.length===0) && <tr><td colSpan="3" className="muted">Belum ada data.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
          <div className="card">
            <h2>Riwayat Distribusi (distribution_logs)</h2>
            <div style={{overflowX:"auto"}}>
              <table>
                <thead><tr><th>ID</th><th>Makanan</th><th>Donor</th><th>Tujuan</th><th>Porsi</th><th>Jarak</th><th>Status</th><th>Waktu</th><th>Alasan</th></tr></thead>
                <tbody>
                  {logs.map((l)=>(
                    <tr key={l.id}>
                      <td>#{l.id}</td>
                      <td><b>{l.food_name}</b></td>
                      <td className="small">{l.donor_name}</td>
                      <td className="small">{l.destination_type}: {l.destination_name || "-"}</td>
                      <td>{l.portions}</td>
                      <td>{l.distance_km ?? "-"} km</td>
                      <td><span className={pill(l.status)}>{l.status}</span></td>
                      <td className="small">{fmt(l.created_at)}</td>
                      <td className="small">{l.reason || "-"}</td>
                    </tr>
                  ))}
                  {logs.length===0 && <tr><td colSpan="9" className="muted">Belum ada log.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <div className="footer-note">FoodBridge AI - demo FastAPI + SQLite/Haversine + React/Leaflet. API docs: <a href={(api.base.startsWith("http") ? api.base : "") + "/docs"} target="_blank" rel="noreferrer">/docs</a></div>
    </div>
  );
}
