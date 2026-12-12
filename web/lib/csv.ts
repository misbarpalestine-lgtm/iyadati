import 'server-only';

/** تحويل بسيط لـ CSV — بيهرب الفواصل والاقتباس والسطور الجديدة. BOM حتى يفتح صح بإكسل مع العربي. */
export function toCsv(headers: string[], rows: (string | number | null)[][]) {
  const cell = (v: string | number | null) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [headers.map(cell).join(','), ...rows.map((r) => r.map(cell).join(','))];
  return '﻿' + lines.join('\r\n');
}
