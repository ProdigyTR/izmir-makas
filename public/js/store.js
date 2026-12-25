// Kalıcı ayarlar (tarayıcıda)
const DEF = { name: '', car: 'golf', color: '', finish: 'metalik', spot: 0, mouse: true, lock: true, sens: 1, center: 0, kbs: 1, auto: true, abs: true, tc: true, esp: true, vol: .7, q: 'orta', fov: 1, cam: 0, tod: 'canli', wx: 'canli', line: true, dyn: true, best: 0, st: {} };
/** Ağ kesintisine dayanıklı istek: 5 kez dener */
export const get = async (u, n = 0) => { try { const r = await fetch(u); if (r.ok) return r; if (r.status < 500 || n >= 4) throw Object.assign(new Error(`${u} alınamadı (${r.status})`), { son: true }); } catch (e) { if (e.son || n >= 4) throw e; } await new Promise(q => setTimeout(q, 300 * (n + 1))); return get(u, n + 1); };
/** Sürücü karnesi */
export const stat = (k, v, max) => { const q = S.st ||= {}; q[k] = max ? Math.max(q[k] || 0, v) : (q[k] || 0) + v; };
export const S = { ...DEF }; try { Object.assign(S, JSON.parse(localStorage.getItem('izmir-makas') || '{}')); } catch { }
export const save = () => { try { localStorage.setItem('izmir-makas', JSON.stringify({ ...S, mouse: S.mouse0 ?? S.mouse, mouse0: undefined })); } catch { } };
export const fmt = ms => { const s = ms / 1000, m = Math.floor(s / 60); return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`; };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const $ = id => document.getElementById(id);
