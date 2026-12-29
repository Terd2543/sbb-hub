'use strict';
// ============================================================
//  2K Dashboard Relay  —  วางไฟล์นี้บน host (VPS / Render / Railway / Fly.io)
//  รองรับ Roblox หลายตัวต่อพร้อมกัน + เลือกได้ว่าจะให้ตัวไหนโอน
//  รัน:  npm init -y && npm install ws && node server.js
// ============================================================
const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const KEY  = process.env.DASH_KEY || '';   // ถ้าตั้ง จะต้องใส่ key เดียวกันใน bridge.luau

const roblox  = new Map();  // id -> { id, name, ws, stats, lastSeen }
const webs    = new Set();  // web clients
const pending = new Map();  // cmdId -> { web, targetId }
let cmdSeq = 0;

// ---------- HTTP (health check + หน้าเช็คว่าออนไลน์) ----------
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      ok: true,
      web: webs.size,
      roblox: [...roblox.values()].map(r => ({
        id: r.id, name: r.name, lastSeen: r.lastSeen,
        bank: r.stats ? r.stats.bank : null,
        cash: r.stats ? r.stats.cash : null
      }))
    }, null, 2));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('2K Dashboard relay online — roblox: ' + roblox.size + ' / web: ' + webs.size + '\n');
});

const wss = new WebSocketServer({ server, path: '/ws' });

function sendJson(ws, obj) {
  if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify(obj)); } catch (e) {} }
}
function broadcastWebs(obj) {
  const s = JSON.stringify(obj);
  for (const w of webs) if (w.readyState === 1) { try { w.send(s); } catch (e) {} }
}
function accountList() {
  return [...roblox.values()].map(r => ({
    id: r.id, name: r.name, online: true, lastSeen: r.lastSeen, stats: r.stats || null
  }));
}
function broadcastAccounts() { broadcastWebs({ type: 'accounts', list: accountList() }); }

wss.on('connection', (ws, req) => {
  const url  = new URL(req.url, 'http://x');
  const role = url.searchParams.get('role') || 'web';
  const key  = url.searchParams.get('key')  || '';
  const name = url.searchParams.get('name') || '';

  if (KEY && key !== KEY) {
    sendJson(ws, { type: 'error', msg: 'bad key' });
    try { ws.close(); } catch (e) {}
    return;
  }

  // ================= ROBLOX BRIDGE =================
  if (role === 'roblox') {
    const id = (url.searchParams.get('id') || name || ('rbx-' + Date.now())).trim();
    const rec = { id, name: name || id, ws, stats: null, lastSeen: Date.now() };
    roblox.set(id, rec);
    ws.accId = id;
    console.log('[+] roblox connected:', id);
    sendJson(ws, { type: 'registered', id });
    broadcastAccounts();

    ws.on('message', raw => {
      let m; try { m = JSON.parse(raw.toString()); } catch (e) { return; }
      rec.lastSeen = Date.now();

      if (m.type === 'stats') {
        rec.stats = m;
        broadcastWebs({ type: 'stats', id, data: m });
      } else if (m.type === 'result') {
        const p = pending.get(m.id);
        if (p) {
          pending.delete(m.id);
          sendJson(p.web, { type: 'result', id: m.id, ok: !!m.ok, msg: m.msg || '' });
        }
      }
    });

    ws.on('close', () => {
      const cur = roblox.get(id);
      if (cur && cur.ws === ws) {
        roblox.delete(id);
        console.log('[-] roblox disconnected:', id);
        broadcastAccounts();
      }
    });
    ws.on('error', () => {});
    return;
  }

  // ================= WEB DASHBOARD =================
  webs.add(ws);
  console.log('[+] web connected — total', webs.size);
  sendJson(ws, { type: 'accounts', list: accountList() });

  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw.toString()); } catch (e) { return; }
    if (m.type !== 'cmd') return;

    const rec = roblox.get(m.targetId);
    if (!rec || rec.ws.readyState !== 1) {
      sendJson(ws, { type: 'result', id: m.id, ok: false, msg: 'ไม่พบเครื่องที่เลือก (ออฟไลน์)' });
      return;
    }

    const cid = 's' + (++cmdSeq);
    pending.set(cid, { web: ws, targetId: m.targetId });
    sendJson(rec.ws, {
      type: 'cmd', id: cid, action: m.action,
      target: m.target, targetType: m.targetType,
      amount: m.amount, memo: m.memo, value: m.value
    });

    setTimeout(() => {
      const p = pending.get(cid);
      if (p) {
        pending.delete(cid);
        sendJson(p.web, { type: 'result', id: m.id, ok: false, msg: 'timeout — Roblox ไม่ตอบกลับ' });
      }
    }, 25000);
  });

  ws.on('close', () => { webs.delete(ws); console.log('[-] web disconnected — total', webs.size); });
  ws.on('error', () => {});
});

// ---------- keepalive ----------
setInterval(() => {
  for (const r of roblox.values()) { try { r.ws.ping(); } catch (e) {} }
  for (const w of webs) { try { w.ping(); } catch (e) {} }
}, 25000);

server.listen(PORT, () => {
  console.log('==============================================');
  console.log(' 2K Dashboard Relay  ->  port ' + PORT);
  console.log(' ws://<host>:' + PORT + '/ws?role=roblox&name=Yugi');
  console.log(' ws://<host>:' + PORT + '/ws?role=web');
  console.log(' health: http://<host>:' + PORT + '/health');
  console.log('==============================================');
});
