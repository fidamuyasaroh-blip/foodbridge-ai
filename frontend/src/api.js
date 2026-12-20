const BASE = (import.meta.env.VITE_API_BASE || "/api").replace(/\/$/, "");

async function req(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const msg = (data && (data.detail || data.error || data.message)) || `HTTP ${res.status}`;
    throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
  }
  return data;
}

export const api = {
  base: BASE,
  donors: () => req("/donors"),
  recipients: () => req("/recipients"),
  tps: () => req("/tps"),
  nearestTps: (lat, lon) => req(`/tps/nearest?lat=${lat}&lon=${lon}`),
  surplus: () => req("/surplus"),
  pending: () => req("/surplus/pending"),
  createSurplus: (body) => req("/surplus", { method: "POST", body: JSON.stringify(body) }),
  process: (id) => req(`/surplus/${id}/process`, { method: "POST" }),
  match: (id) => req(`/surplus/${id}/match?top_n=3`),
  approve: (id, body) => req(`/surplus/${id}/approve`, { method: "POST", body: JSON.stringify(body) }),
  dispose: (id, body) => req(`/surplus/${id}/dispose`, { method: "POST", body: JSON.stringify(body) }),
  logs: () => req("/logs"),
  dashboard: () => req("/logs/dashboard"),
};
