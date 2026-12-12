'use client';
import { useState } from 'react';
import { rateAction } from './actions';

// تقييم بسيط ١-٥ نجوم لزيارة خلصت
export default function RateVisit({ token, appointmentId }: { token: string; appointmentId: string }) {
  const [n, setN] = useState(0);
  const [showComment, setShowComment] = useState(false);

  return (
    <form action={rateAction} style={{ marginTop: 8, display: 'grid', gap: 8 }}>
      <input type="hidden" name="token" value={token} /><input type="hidden" name="id" value={appointmentId} /><input type="hidden" name="rating" value={n} />
      <div style={{ fontSize: 14, fontWeight: 600 }}>كيف كانت زيارتك؟</div>
      <div style={{ display: 'flex', gap: 4 }}>
        {[1, 2, 3, 4, 5].map((i) => (
          <button key={i} type="button" onClick={() => { setN(i); setShowComment(true); }} aria-label={`${i} نجوم`}
            style={{ fontSize: 26, background: 'none', border: 0, cursor: 'pointer', padding: 2, color: i <= n ? '#F5A623' : 'var(--c-muted)' }}>★</button>
        ))}
      </div>
      {showComment && (
        <>
          <textarea name="comment" rows={2} placeholder="تعليق (اختياري)" style={{ fontSize: 13.5 }} />
          <button className="btn sm" disabled={n === 0} style={{ justifySelf: 'start' }}>ابعت التقييم</button>
        </>
      )}
    </form>
  );
}
