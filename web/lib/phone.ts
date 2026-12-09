// رقم محلي (059/056…) → صيغة wa.me الدولية. الافتراض: أرقام فلسطينية 970.
// [استنتاج] أرقام الشبكات الإسرائيلية (05x بالداخل) بتحتاج 972 — مش مغطّاة هون.
export function toWaNumber(phone: string): string {
  const d = phone.replace(/\D/g, '');
  if (d.startsWith('970') || d.startsWith('972')) return d;
  if (d.startsWith('0')) return '970' + d.slice(1);
  return d;
}
export function waLink(phone: string, text: string) {
  return `https://wa.me/${toWaNumber(phone)}?text=${encodeURIComponent(text)}`;
}
export function prettyPhone(p: string) {
  const d = p.replace(/\D/g, '');
  return d.length === 10 ? `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}` : p;
}
