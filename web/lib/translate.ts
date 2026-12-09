// ترجمة التقرير للعربي وشرح معنى كل فحص — بدون أي رأي طبي.
// ممنوع: تصنيف طبيعي/مرتفع، ملخص مطمئن، توصيات، أدوية، جرعات. الموظف بيراجع قبل الإرسال.
import { readFile } from 'node:fs/promises';

export type Item = { name_ar: string; name_orig: string; value: string; unit: string; range: string; meaning: string };
export type Translation = { intro: string; items: Item[]; notes: string };

const SYSTEM = `أنت مترجم تقارير طبية للعربية لعامة الناس. مهمتك الترجمة والتوضيح فقط.
القواعد:
- انقل القيم والوحدات والمعدلات المرجعية حرفيًا كما في التقرير، لا تحسب ولا تقارن ولا تستنتج.
- لكل فحص: اسمه بالعربية، اسمه الأصلي، وجملة واحدة تشرح ما الذي يقيسه هذا الفحص بشكل عام.
- ممنوع منعًا باتًا: الحكم على أي قيمة (طبيعي/مرتفع/منخفض/حرج)، التشخيص، الطمأنة، التحذير، النصائح، الأدوية، الجرعات.
- intro: جملة أو جملتان تصف نوع التقرير فقط (مثل: "هذا تقرير فحص دم شامل").
- notes: ترجمة حرفية مبسطة لأي ملاحظات مكتوبة في التقرير نفسه، أو فارغ.
- إذا كان شيء غير مقروء اكتب "غير واضح في التقرير".`;

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    intro: { type: 'STRING' },
    notes: { type: 'STRING' },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name_ar: { type: 'STRING' }, name_orig: { type: 'STRING' }, value: { type: 'STRING' },
          unit: { type: 'STRING' }, range: { type: 'STRING' }, meaning: { type: 'STRING' },
        },
        required: ['name_ar', 'name_orig', 'value', 'unit', 'range', 'meaning'],
      },
    },
  },
  required: ['intro', 'items', 'notes'],
};

const s = (v: unknown, max = 400) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** بناخد الحقول المسموحة بس — أي إشي ثاني بينرمى */
export function clean(raw: unknown): Translation {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const items = Array.isArray(r.items) ? r.items : [];
  return {
    intro: s(r.intro, 500),
    notes: s(r.notes, 1500),
    items: items.slice(0, 150).map((x) => {
      const i = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
      return { name_ar: s(i.name_ar, 120), name_orig: s(i.name_orig, 120), value: s(i.value, 60), unit: s(i.unit, 40), range: s(i.range, 80), meaning: s(i.meaning, 300) };
    }).filter((i) => i.name_ar || i.name_orig),
  };
}

export class TranslateError extends Error {}

export async function translateFile(path: string, mime: string): Promise<Translation> {
  if (process.env.GEMINI_MOCK === '1') {
    return clean({
      intro: 'هذا تقرير فحص دم شامل.',
      notes: '',
      items: [
        { name_ar: 'الهيموغلوبين', name_orig: 'Hemoglobin (Hb)', value: '12.1', unit: 'g/dL', range: '13.0 - 17.0', meaning: 'بروتين في كريات الدم الحمراء بيحمل الأكسجين لأنحاء الجسم.' },
        { name_ar: 'كريات الدم البيضاء', name_orig: 'WBC', value: '7.2', unit: '10^3/µL', range: '4.0 - 11.0', meaning: 'خلايا بتدافع عن الجسم ضد الالتهابات.' },
      ],
    });
  }
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new TranslateError('مفتاح الترجمة مش مضبوط (GEMINI_API_KEY)');
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash';
  const data = (await readFile(path)).toString('base64');
  let res: Response;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: [{ role: 'user', parts: [{ text: 'ترجم هذا التقرير حسب القواعد.' }, { inlineData: { mimeType: mime, data } }] }],
        generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA, temperature: 0 },
      }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch {
    throw new TranslateError('ما قدرنا نوصل لخدمة الترجمة. جرّب كمان شوي.');
  }
  if (!res.ok) throw new TranslateError(`خدمة الترجمة رفضت الطلب (${res.status})`);
  const j = await res.json().catch(() => null);
  const text = j?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new TranslateError('الترجمة رجعت فاضية. جرّب مرة ثانية.');
  try { return clean(JSON.parse(text)); } catch { throw new TranslateError('الترجمة رجعت بشكل مش مفهوم. جرّب مرة ثانية.'); }
}
