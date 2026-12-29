import { useState } from 'react';
import { useRelay } from './useRelay.js';
import Connector from './Connector.jsx';

const fmt = n => (n || 0).toLocaleString('en-US');

export default function App() {
  const [dashKey, setDashKey] = useState(() => localStorage.getItem('dash_key') || '');
  const [keyInput, setKeyInput] = useState(dashKey);
  const [attempt, setAttempt] = useState(0);
  return (
    <Dashboard
      key={attempt}
      dashKey={dashKey}
      keyInput={keyInput}
      setKeyInput={setKeyInput}
      onApplyKey={() => {
        const k = keyInput.trim();
        localStorage.setItem('dash_key', k);
        setDashKey(k);
        setAttempt(n => n + 1);
      }}
    />
  );
}

function Dashboard({ dashKey, keyInput, setKeyInput, onApplyKey }) {
  const { connected, accounts, logs, log, send } = useRelay(dashKey);
  const [picked, setPicked] = useState('');
  const [target, setTarget] = useState('');
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [sending, setSending] = useState(false);

  const account = accounts.find(a => a.id === picked) || accounts[0];
  const selectedId = account?.id || '';
  const s = account?.stats;
  const autoFarm = !!s?.autoFarm;
  const items = Object.keys(s?.items || {}).sort();
  const history = Array.isArray(s?.history) ? s.history : [];
  const online = connected && accounts.length > 0;

  // จำตัวที่เลือกไว้ ไม่ให้สลับผู้โอนเองเมื่อรายการเปลี่ยน
  if (!picked && selectedId) setPicked(selectedId);

  const transfer = e => {
    e.preventDefault();
    const n = parseInt(amount, 10);
    if (!selectedId) return log('เลือกตัวที่จะโอนก่อน', 'err');
    if (picked !== selectedId) return log('ตัวที่เลือกไว้ออฟไลน์ เลือกใหม่ก่อนโอน', 'err');
    if (!target.trim()) return log('ใส่เลขบัญชีผู้รับก่อน', 'err');
    if (!n || n <= 0) return log('ใส่จำนวนเงินให้ถูกต้อง', 'err');
    const who = s?.player || selectedId;
    if (!confirm('ยืนยันโอน ' + fmt(n) + ' ฿\nจาก: ' + who + '\nไปบัญชี: ' + target.trim())) return;
    const ok = send(
      selectedId,
      { action: 'transfer', targetType: 'account', target: target.trim(), amount: n, memo: memo.trim() },
      () => { setSending(false); setAmount(''); },
    );
    if (ok) setSending(true);
  };

  const cards = [
    ['เงินในธนาคาร', s && fmt(s.bank), 'green'],
    ['เงินสด', s && fmt(s.cash), 'blue'],
    ['รวมทั้งหมด', s && fmt(s.total), 'purple'],
    ['เลขบัญชี', s && (s.accountDisplay || s.account), ''],
    ['ฟามที่กำลังทำงาน', s && (s.farmLoops || 0) + ' ตัว', 'yellow'],
  ];

  return (
    <div className="wrap">
      <header>
        <h1>2K <span>Dashboard</span></h1>
        <div className="pill">
          <div className={online ? 'dot on' : 'dot'} />
          <span>
            {!connected ? 'ไม่ได้ต่อเซิร์ฟเวอร์' : online ? `ออนไลน์ ${accounts.length} ตัว` : 'รอ Roblox เชื่อมต่อ...'}
          </span>
        </div>
      </header>

      <Connector dashKey={dashKey} log={log} />

      <div className="panel">
        <h2>เลือกตัวที่ต้องการสั่งการ</h2>
        <div className="row">
          <select value={selectedId} onChange={e => setPicked(e.target.value)} style={{ minWidth: 240 }}>
            {!accounts.length && <option value="">— ยังไม่มีตัวเชื่อมต่อ —</option>}
            {accounts.map(a => (
              <option key={a.id} value={a.id}>
                {a.name}
                {a.stats ? `  •  ${fmt(a.stats.bank)} ฿` : ''}
                {a.stats?.accountDisplay ? `  (${a.stats.accountDisplay})` : ''}
              </option>
            ))}
          </select>
          <button className="ghost" onClick={() => send(selectedId, { action: 'refresh' })}>รีเฟรชยอดเงิน</button>
          <button className="ghost" onClick={() => send(selectedId, { action: 'tap' })}>เก็บ Loop ทั้งหมด</button>
          <button className="ghost" onClick={() => send(selectedId, { action: 'autofarm', value: !autoFarm })}>
            AutoFarm: {autoFarm ? 'เปิด' : 'ปิด'}
          </button>
        </div>
      </div>

      <div className="grid">
        {cards.map(([label, value, cls]) => (
          <div className="card" key={label}>
            <div className="lbl">{label}</div>
            <div className={'val ' + cls} style={cls ? undefined : { fontSize: 15 }}>{value || '—'}</div>
          </div>
        ))}
      </div>

      <div className="panel">
        <h2>โอนเงิน (ผ่านเลขบัญชี)</h2>
        <form className="row" onSubmit={transfer}>
          <input value={target} onChange={e => setTarget(e.target.value)} placeholder="เลขบัญชีผู้รับ เช่น 807-3-79651-6" style={{ minWidth: 220 }} />
          <input value={amount} onChange={e => setAmount(e.target.value)} type="number" placeholder="จำนวนเงิน" style={{ maxWidth: 150 }} />
          <input value={memo} onChange={e => setMemo(e.target.value)} placeholder="บันทึก (ไม่บังคับ)" />
          <button disabled={sending}>โอนเงิน</button>
        </form>
        <div className="hint">
          ผู้โอน: {s ? `${s.player || selectedId}  •  เลขบัญชี ${s.accountDisplay || '—'}  •  ยอด ${fmt(s.bank)} ฿` : '—'}
        </div>
      </div>

      <div className="panel">
        <h2>ไอเทมในกระเป๋า</h2>
        <div className="items">
          {items.length
            ? items.map(k => <div className="item" key={k}>{k} <b>x{s.items[k]}</b></div>)
            : <span className="muted">{s ? 'ไม่มีไอเทม' : '—'}</span>}
        </div>
      </div>

      <div className="panel scroll">
        <h2>ประวัติธุรกรรม</h2>
        <table>
          <thead><tr><th>เวลา</th><th>รายการ</th><th>จำนวน</th><th>คงเหลือ</th></tr></thead>
          <tbody>
            {!history.length && <tr><td colSpan="4" className="muted">{s ? 'ไม่มีประวัติ' : '—'}</td></tr>}
            {history.map((x, i) => (
              <tr key={x.ref || i}>
                <td>{new Date((x.time || 0) * 1000).toLocaleString('th-TH', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
                <td>{(x.other || '-') + (x.memo ? ` (${x.memo})` : '')}</td>
                <td className={x.kind === 'credit' ? 'in' : x.kind === 'out' ? 'out' : 'chg'}>
                  {x.kind === 'credit' ? '+' : x.kind === 'out' ? '-' : ''}{fmt(x.amount)}
                </td>
                <td>{fmt(x.balance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="panel">
        <h2>DASH_KEY (ถ้าตั้งไว้บนเซิร์ฟเวอร์)</h2>
        <form className="row" onSubmit={e => { e.preventDefault(); onApplyKey(); }}>
          <input type="password" value={keyInput} onChange={e => setKeyInput(e.target.value)} placeholder="DASH_KEY" />
          <button className="ghost">เชื่อมต่อ</button>
        </form>
      </div>

      <div className="panel">
        <h2>Log</h2>
        <div id="log">{logs.map(l => <div key={l.id} className={l.cls}>{l.text}</div>)}</div>
      </div>
    </div>
  );
}
