import { useState } from 'react';

export default function Connector({ dashKey, log }) {
  const [copied, setCopied] = useState(false);
  const url = location.origin + '/connector.luau' + (dashKey ? '?key=' + encodeURIComponent(dashKey) : '');
  const script = `loadstring(game:HttpGet("${url}"))()`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(script);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      log('คัดลอกไม่ได้ ให้เลือกข้อความแล้วคัดลอกเอง', 'err');
    }
  };

  return (
    <div className="panel">
      <h2>เชื่อมต่อสคริปต์</h2>
      <div className="row">
        <code>{script}</code>
        <button onClick={copy}>{copied ? 'คัดลอกแล้ว' : 'คัดลอก'}</button>
      </div>
      <div className="hint">วางบรรทัดนี้ใน executor ของแต่ละตัว แล้วจะขึ้นในรายการด้านล่างเอง</div>
    </div>
  );
}
