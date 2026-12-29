import { useCallback, useEffect, useRef, useState } from 'react';

// ต่อ relay ที่โฮสต์เดียวกับหน้าเว็บอัตโนมัติ และต่อใหม่เองเมื่อหลุด
export function useRelay(key) {
  const [connected, setConnected] = useState(false);
  const [accounts, setAccounts] = useState([]);
  const [logs, setLogs] = useState([]);
  const wsRef = useRef(null);
  const pending = useRef(new Map());
  const seq = useRef(0);

  const log = useCallback((msg, cls = '') => {
    const line = { id: ++seq.current, cls, text: '[' + new Date().toLocaleTimeString('th-TH') + '] ' + msg };
    setLogs(l => [line, ...l].slice(0, 80));
  }, []);

  useEffect(() => {
    let stopped = false;
    let timer;

    const settleAll = () => {
      pending.current.forEach(p => p.done?.());
      pending.current.clear();
    };

    const connect = () => {
      const url = new URL('/ws', location.href);
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      url.searchParams.set('role', 'web');
      if (key) url.searchParams.set('key', key);

      const ws = new WebSocket(url);
      wsRef.current = ws;
      let rejected = false;

      ws.onopen = () => { setConnected(true); log('เชื่อมต่อเซิร์ฟเวอร์แล้ว', 'ok'); };
      ws.onclose = () => {
        if (stopped) return;
        setConnected(false);
        setAccounts([]);
        settleAll();
        if (rejected) return;
        log('ขาดการเชื่อมต่อ กำลังต่อใหม่...', 'err');
        timer = setTimeout(connect, 3000);
      };
      ws.onmessage = e => {
        let m;
        try { m = JSON.parse(e.data); } catch { return; }
        if (m.type === 'accounts') {
          setAccounts(m.list || []);
        } else if (m.type === 'stats') {
          setAccounts(list => list.map(a => (a.id === m.id ? { ...a, stats: m.data } : a)));
        } else if (m.type === 'result') {
          const p = pending.current.get(m.id);
          pending.current.delete(m.id);
          p?.done?.();
          log((p?.name ? p.name + ' — ' : '') + (m.ok ? 'สำเร็จ: ' : 'ล้มเหลว: ') + (m.msg || ''), m.ok ? 'ok' : 'err');
        } else if (m.type === 'error') {
          rejected = m.msg === 'bad key';
          log(rejected ? 'DASH_KEY ไม่ถูกต้อง ใส่ key แล้วกดเชื่อมต่อ' : 'server: ' + m.msg, 'err');
        }
      };
    };

    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      settleAll();
      wsRef.current?.close();
      setConnected(false);
      setAccounts([]);
    };
  }, [key, log]);

  // ส่งคำสั่งเดียวกันไปทุกตัวที่เลือก คืนจำนวนตัวที่ส่งได้
  const send = useCallback((targets, payload, done) => {
    const ws = wsRef.current;
    if (ws?.readyState !== 1) { log('ยังไม่ได้ต่อเซิร์ฟเวอร์', 'err'); return 0; }
    if (!targets.length) { log('ยังไม่ได้เลือกตัวที่จะสั่งการ', 'err'); return 0; }
    for (const { id: targetId, name } of targets) {
      const id = 'c' + (++seq.current);
      pending.current.set(id, { name, done });
      ws.send(JSON.stringify({ ...payload, type: 'cmd', id, targetId }));
    }
    return targets.length;
  }, [log]);

  return { connected, accounts, logs, log, send };
}
