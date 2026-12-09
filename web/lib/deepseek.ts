import 'server-only';
import { TranslateError, type Item } from './translate';

/**
 * DeepSeek: بيكتب شرح مبسّط للمريض من قيم انكتبت نص (مش من صورة).
 * ممنوع نفس اللي ممنوع بالترجمة: ولا حكم على قيمة، ولا تشخيص، ولا دواء، ولا نصيحة.
 * التصنيف (ضمن النطاق/أعلى/أقل/حرجة) بيطلع من محرك القاعدة الحتمي، مش من الذكاء الاصطناعي.
 */
const SYSTEM = `أنت تشرح لمريض معنى فحوصات مخبرية بالعربية المبسطة.
القواعد الصارمة:
- اشرح ما الذي يقيسه كل فحص بشكل عام فقط، بجملة واحدة قصيرة.
- ممنوع منعًا باتًا: الحكم على أي قيمة (طبيعي/مرتفع/منخفض/خطير)، التشخيص، الطمأنة، التحذير، النصائح، الأدوية، الجرعات، أي توصية.
- لا تحسب ولا تقارن القيمة بالمعدل المرجعي ولا تستنتج منها شيئًا.
- اكتب بلغة بسيطة يفهمها شخص عادي، وبدون مصطلحات معقدة.
أعد النتيجة JSON فقط بالشكل: {"intro":"...","items":[{"name_ar":"...","meaning":"..."}],"notes":""}`;

export type Explained = { intro: string; items: { name_ar: string; meaning: string }[]; notes: string };

export async function explainTests(
  key: string,
  tests: { name: string; unit: string }[],
  model = process.env.DEEPSEEK_MODEL || 'deepseek-chat',
): Promise<Explained> {
  if (!key) throw new TranslateError('مفتاح DeepSeek مش مضبوط');
  if (tests.length === 0) return { intro: '', items: [], notes: '' };
  // بنبعت أسماء الفحوصات والوحدات بس — ولا قيمة مريض ولا اسم ولا رقم.
  const list = tests.map((t) => `- ${t.name} (${t.unit})`).join('\n');
  let res: Response;
  try {
    res = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: `اشرح هذه الفحوصات:\n${list}` },
        ],
      }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new TranslateError('ما قدرنا نوصل لخدمة DeepSeek. جرّب كمان شوي.');
  }
  if (!res.ok) throw new TranslateError(`DeepSeek رفض الطلب (${res.status})`);
  const j = await res.json().catch(() => null);
  const text = j?.choices?.[0]?.message?.content;
  if (!text) throw new TranslateError('DeepSeek رجّع رد فاضي.');
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new TranslateError('رد DeepSeek مش مفهوم.'); }
  return cleanExplained(raw);
}

const s = (v: unknown, max = 400) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** بناخد الحقول المسموحة بس، ومنرمي أي حكم أو توصية حتى لو النموذج كتبها */
export function cleanExplained(raw: unknown): Explained {
  const o = (raw ?? {}) as Record<string, unknown>;
  const items = Array.isArray(o.items) ? o.items : [];
  return {
    intro: s(o.intro, 300),
    notes: s(o.notes, 300),
    items: items.slice(0, 60).map((i) => {
      const it = (i ?? {}) as Record<string, unknown>;
      return { name_ar: s(it.name_ar, 80), meaning: s(it.meaning, 300) };
    }).filter((i) => i.name_ar),
  };
}

/** للتوافق مع نوع عناصر الترجمة */
export const toItems = (e: Explained): Pick<Item, 'name_ar' | 'meaning'>[] => e.items;
