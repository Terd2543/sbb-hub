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
  const [picked, setPicked] = useState(null); // null = ยังไม่เคยเลือก
  const [target, setTarget] = useState('');
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [sending, setSending] = useState(0);

  // เริ่มที่ตัวแรกตัวเดียว หลังจากนั้นไม่เลือกตัวอื่นให้เอง กันโอนผิดตัว
  if (picked === null && accounts.length) setPicked([accounts[0].id]);

  const selected = accounts.filter(a => picked?.includes(a.id));
  const allPicked = accounts.length > 0 && selected.length === accounts.length;
  const toggle = id => setPicked(p => (p?.includes(id) ? p.filter(x => x !== id) : [...(p || []), id]));

  const stats = selected.map(a => a.stats).filter(Boolean);
  const s = stats.length > 0;
  const sum = field => stats.reduce((total, x) => total + (x[field] || 0), 0);
  const farming = stats.filter(x => x.autoFarm).length;
  const allFarming = s && farming === stats.length;

  const itemTotals = {};
  for (const x of stats) {
    for (const [k, v] of Object.entries(x.items || {})) itemTotals[k] = (itemTotals[k] || 0) + v;
  }
  const items = Object.keys(itemTotals).sort();
  const history = selected
    .flatMap(a => (Array.isArray(a.stats?.history) ? a.stats.history.map((x, i) => ({ ...x, owner: a.name, rowKey: a.id + ':' + i })) : []))
    .sort((a, b) => (b.time || 0) - (a.time || 0))
    .slice(0, 30);
  const online = connected && accounts.length > 0;

  const transfer = e => {
    e.preventDefault();
    const n = parseInt(amount, 10);
    if (!selected.length) return log('เลือกตัวที่จะโอนก่อน', 'err');
    if (!target.trim()) return log('ใส่เลขบัญชีผู้รับก่อน', 'err');
    if (!n || n <= 0) return log('ใส่จำนวนเงินให้ถูกต้อง', 'err');
    const who = selected.map(a => '• ' + a.name).join('\n');
    if (!confirm(`ยืนยันโอนตัวละ ${fmt(n)} ฿ (รวม ${fmt(n * selected.length)} ฿)\nจาก ${selected.length} ตัว:\n${who}\nไปบัญชี: ${target.trim()}`)) return;
    const count = send(
      selected,
      { action: 'transfer', targetType: 'account', target: target.trim(), amount: n, memo: memo.trim() },
      () => setSending(x => x - 1),
    );
    if (count) { setSending(count); setAmount(''); }
  };

  const cards = [
    ['เงินในธนาคาร', s && fmt(sum('bank')), 'green'],
    ['เงินสด', s && fmt(sum('cash')), 'blue'],
    ['รวมทั้งหมด', s && fmt(sum('total')), 'purple'],
    ['เลขบัญชี', selected.length > 1 ? `${selected.length} บัญชี` : s && (stats[0].accountDisplay || stats[0].account), ''],
    ['ฟามที่กำลังทำงาน', s && sum('farmLoops') + ' ตัว', 'yellow'],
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
        <h2>เลือกตัวที่ต้องการสั่งการ (เลือกแล้ว {selected.length}/{accounts.length})</h2>
        <label className="pick all">
          <input type="checkbox" checked={allPicked} disabled={!accounts.length} onChange={() => setPicked(allPicked ? [] : accounts.map(a => a.id))} />
          เลือกทั้งหมด
        </label>
        <div className="picks">
          {!accounts.length && <span className="muted">— ยังไม่มีตัวเชื่อมต่อ —</span>}
          {accounts.map(a => (
            <label className="pick" key={a.id}>
              <input type="checkbox" checked={!!picked?.includes(a.id)} onChange={() => toggle(a.id)} />
              <b>{a.name}</b>
              <span className="muted">
                {a.stats ? `${fmt(a.stats.bank)} ฿` : ''}
                {a.stats?.accountDisplay ? `  •  ${a.stats.accountDisplay}` : ''}
                {a.stats?.autoFarm ? '  •  AutoFarm' : ''}
              </span>
            </label>
          ))}
        </div>
        <div className="row">
          <button className="ghost" onClick={() => send(selected, { action: 'refresh' })}>รีเฟรชยอดเงิน</button>
          <button className="ghost" onClick={() => send(selected, { action: 'tap' })}>เก็บ Loop ทั้งหมด</button>
          <button className="ghost" onClick={() => send(selected, { action: 'autofarm', value: !allFarming })}>
            AutoFarm: {allFarming ? 'เปิด' : farming ? `เปิด ${farming}/${stats.length}` : 'ปิด'}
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
          <button disabled={sending > 0}>{sending > 0 ? `กำลังโอน ${sending} ตัว` : 'โอนเงิน'}</button>
        </form>
        <div className="hint">
          ผู้โอน: {selected.length ? `${selected.map(a => a.name).join(', ')}  •  จำนวนเงินคือยอดต่อตัว` : '—'}
        </div>
      </div>

      <div className="panel">
        <h2>ไอเทมในกระเป๋า</h2>
        <div className="items">
          {items.length
            ? items.map(k => <div className="item" key={k}>{k} <b>x{itemTotals[k]}</b></div>)
            : <span className="muted">{s ? 'ไม่มีไอเทม' : '—'}</span>}
        </div>
      </div>

      <div className="panel scroll">
        <h2>ประวัติธุรกรรม</h2>
        <table>
          <thead><tr><th>เวลา</th><th>ตัว</th><th>รายการ</th><th>จำนวน</th><th>คงเหลือ</th></tr></thead>
          <tbody>
            {!history.length && <tr><td colSpan="5" className="muted">{s ? 'ไม่มีประวัติ' : '—'}</td></tr>}
            {history.map(x => (
              <tr key={x.rowKey}>
                <td>{new Date((x.time || 0) * 1000).toLocaleString('th-TH', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
                <td>{x.owner}</td>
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
