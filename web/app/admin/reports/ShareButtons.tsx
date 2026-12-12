'use client';
// مشاركة ملخّص التقرير (بدون API واتساب): بيفتح واتساب/البريد عالجهاز بنص جاهز.
// ملاحظة مهمة: ما في إرفاق تلقائي للملف — لازم تطبع/تحفظ PDF (زر الطباعة) وترفقه يدوي.
export default function ShareButtons({ summary }: { summary: string }) {
  const wa = `https://wa.me/?text=${encodeURIComponent(summary)}`;
  const mail = `mailto:?subject=${encodeURIComponent('تقرير إداري')}&body=${encodeURIComponent(summary)}`;
  return (
    <div className="no-print" style={{ marginTop: 10, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
      <a className="btn ghost sm" href={wa} target="_blank" rel="noopener noreferrer">مشاركة واتساب</a>
      <a className="btn ghost sm" href={mail}>مشاركة بالبريد</a>
      <span className="muted" style={{ fontSize: 12.5 }}>بترسل ملخّص نصّي بس — لإرفاق الجدول نفسه: اطبع (فوق) واحفظه PDF وأرفقه يدوي.</span>
    </div>
  );
}
