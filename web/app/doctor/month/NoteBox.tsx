'use client';
import { useState } from 'react';
import { setNoteAction } from './actions';

const ar = (n: number | string) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);

// ملاحظة بسيطة للدكتور على زيارة خلصت — تصير جزء من سجل المريض الموحّد
export default function NoteBox({ id, note, rating }: { id: string; note: string | null; rating: number | null }) {
  const [open, setOpen] = useState(false);
  const [val, setVal] = useState(note ?? '');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  return (
    <div style={{ marginTop: 6 }}>
      {rating != null && <div className="muted" style={{ fontSize: 13, marginBottom: 4 }}>تقييم المريض: {'★'.repeat(rating)}{'☆'.repeat(5 - rating)} ({ar(rating)}/٥)</div>}
      {!open && note ? (
        <div style={{ padding: '4px 0', cursor: 'pointer' }} onClick={() => setOpen(true)}>
          <span className="muted" style={{ fontSize: 13 }}>📝 {note}</span>
        </div>
      ) : !open && !note ? (
        <button type="button" className="btn ghost sm" onClick={() => setOpen(true)}>أضف ملاحظة</button>
      ) : open ? (
        <form
          action={async (fd) => { setSaving(true); await setNoteAction(fd); setSaving(false); setSaved(true); setOpen(false); }}
          style={{ display: 'grid', gap: 6 }}
        >
          <input type="hidden" name="id" value={id} />
          <textarea name="note" value={val} onChange={(e) => setVal(e.target.value)} rows={2} placeholder="ملاحظة طبية بسيطة عالزيارة…" style={{ fontSize: 13.5 }} />
          <div style={{ display: 'flex', gap: 6 }}>
            <button className="btn sm" disabled={saving}>{saving ? 'عم يحفظ…' : 'احفظ'}</button>
            <button type="button" className="btn ghost sm" onClick={() => setOpen(false)}>إلغاء</button>
          </div>
        </form>
      ) : null}
      {saved && <div className="muted" style={{ fontSize: 12 }}>انحفظت ✓</div>}
    </div>
  );
}
