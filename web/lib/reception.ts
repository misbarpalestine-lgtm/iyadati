import 'server-only';
import { asUser } from './db';
import { waLink } from './phone';

export type Doctor = { id: string; full_name: string; specialty: string | null; department_id: string | null; state: 'available' | 'late' | 'break'; state_until: string | null };
export type Slot = {
  starts_at: string; time: string; appointment_id: string | null; patient_name: string | null;
  phone: string | null; status: 'free' | 'off' | 'booked' | 'arrived' | 'in_room' | 'done' | 'cancelled' | 'no_show';
  queue_no: number | null; source: string | null; referral_note?: string | null;
};
export type Waiting = { id: string; patient_name: string; phone: string; status: string; created_at: string; has_appt: string | null };
export type Offer = {
  id: string; status: 'draft' | 'pending'; expires_at: string | null; patient_name: string; phone: string;
  doctor_name: string; starts_at: string; time: string; day: string;
};
export type NewBooking = {
  id: string; patient_name: string; phone: string; doctor_name: string; doctor_id: string;
  starts_at: string; day: string; time: string; created_at: string;
};
export type AllBooking = {
  id: string; patient_name: string; phone: string; doctor_name: string; doctor_id: string;
  day: string; time: string; status: string; source: string;
};

export class UserError extends Error {}

function friendly(e: unknown): never {
  const err = e as { code?: string; message?: string };
  if (err.code === '23P01') throw new UserError('هالوقت محجوز لمريض ثاني');
  if (err.code === '23514') throw new UserError('تأكد: الاسم رباعي، والرقم صحيح');
  if (err.code === '23503') throw new UserError('البيانات مش تابعة لعيادتك');
  if (err.code === '42501') throw new UserError('ما عندك صلاحية');
  if (err.message?.startsWith('offer is') || err.message === 'offer expired') throw new UserError('العرض مش فعّال');
  if (err.message === 'doctor off') throw new UserError('الدكتور بإجازة أو مغادرة بهالوقت');
  throw e;
}

export async function getContext(uid: string) {
  return asUser(uid, async (c) => {
    const cl = await c.query(`select c.id, c.name, c.timezone, c.offer_minutes from clinics c
                                join clinic_members m on m.clinic_id = c.id and m.user_id = auth.uid()
                              order by c.name limit 1`);
    if (!cl.rowCount) return null;
    const docs = await c.query<Doctor>('select id, full_name, specialty, department_id, state, state_until from doctors where clinic_id = $1 and active order by full_name', [cl.rows[0].id]);
    const today = await c.query("select to_char(now() at time zone $1, 'YYYY-MM-DD') d", [cl.rows[0].timezone]);
    return { clinic: cl.rows[0] as { id: string; name: string; timezone: string; offer_minutes: number }, doctors: docs.rows, today: today.rows[0].d as string };
  });
}

export async function getDay(uid: string, clinicId: string, doctorId: string, day: string) {
  return asUser(uid, async (c) => {
    const sched = await c.query(
      `select to_char(min(start_time),'HH24:MI') s, to_char(max(end_time),'HH24:MI') e, min(slot_minutes) m
         from schedules where doctor_id = $1 and weekday = extract(dow from $2::date)`, [doctorId, day]);
    const slots = await c.query<Slot>(
      `with cl as (select timezone tz from clinics where id = $3),
       grid as (
         select gs t, sc.slot_minutes m from schedules sc, cl,
           generate_series(($2::date + sc.start_time) at time zone cl.tz,
                           ($2::date + sc.end_time) at time zone cl.tz - make_interval(mins => sc.slot_minutes),
                           make_interval(mins => sc.slot_minutes)) gs
         where sc.doctor_id = $1 and sc.weekday = extract(dow from $2::date)),
       appts as (
         select distinct on (a.starts_at) a.* from appointments a, cl
          where a.doctor_id = $1 and (a.starts_at at time zone cl.tz)::date = $2::date
          order by a.starts_at, (a.status = 'cancelled'), a.created_at desc),
       allt as (select t from grid union select starts_at from appts)
       select allt.t as starts_at, to_char(allt.t at time zone (select tz from cl), 'HH24:MI') as time,
              a.id as appointment_id, p.full_name as patient_name, p.phone,
              coalesce(a.status, case when exists (select 1 from doctor_time_off t where t.doctor_id = $1
                 and tstzrange(t.starts_at, t.ends_at) && tstzrange(allt.t, allt.t + interval '1 minute')) then 'off' else 'free' end) as status, a.queue_no, a.source, a.referral_note
         from allt left join appts a on a.starts_at = allt.t left join patients p on p.id = a.patient_id
        order by allt.t`, [doctorId, day, clinicId]);
    const stats = await c.query(
      `select count(*) filter (where status <> 'cancelled') total,
              count(*) filter (where status in ('arrived','in_room','done')) arrived,
              count(*) filter (where status = 'cancelled') cancelled,
              count(*) filter (where source = 'recovery' and status <> 'cancelled') recovered
         from appointments a, clinics cl where cl.id = $1 and a.clinic_id = $1
          and (a.starts_at at time zone cl.timezone)::date = $2::date`, [clinicId, day]);
    const waiting = await c.query<Waiting>(
      `select w.id, p.full_name patient_name, p.phone, w.status, w.created_at,
              to_char(r.starts_at at time zone 'Asia/Hebron', 'DD/MM HH24:MI') has_appt
         from waiting_list w join patients p on p.id = w.patient_id left join appointments r on r.id = w.replaces_appointment
        where w.doctor_id = $1 and w.wanted_date = $2 and w.status in ('waiting','offered')
        order by w.created_at, w.id`, [doctorId, day]);
    const off = await c.query<{ id: string; from: string; to: string; reason: string | null; full_day: boolean }>(
      `select t.id, to_char(greatest(t.starts_at, ($2::date::timestamp) at time zone cl.timezone) at time zone cl.timezone, 'HH24:MI') "from",
              to_char(least(t.ends_at, (($2::date + 1)::timestamp) at time zone cl.timezone) at time zone cl.timezone, 'HH24:MI') "to", t.reason,
              t.starts_at <= ($2::date::timestamp) at time zone cl.timezone and t.ends_at >= (($2::date + 1)::timestamp) at time zone cl.timezone full_day
         from doctor_time_off t, clinics cl where cl.id = $3 and t.doctor_id = $1
          and tstzrange(t.starts_at, t.ends_at) && tstzrange(($2::date::timestamp) at time zone cl.timezone, (($2::date + 1)::timestamp) at time zone cl.timezone)
        order by t.starts_at`, [doctorId, day, clinicId]);
    return { schedule: sched.rows[0]?.s ? sched.rows[0] as { s: string; e: string; m: number } : null,
             slots: slots.rows, stats: stats.rows[0], waiting: waiting.rows, timeOff: off.rows };
  });
}

export async function getOpenOffers(uid: string, clinicId: string) {
  return asUser(uid, async (c) => (await c.query<Offer>(
    `select o.id, o.status, o.expires_at, p.full_name patient_name, p.phone, d.full_name doctor_name,
            a.starts_at, to_char(a.starts_at at time zone cl.timezone, 'HH24:MI') as time,
            to_char(a.starts_at at time zone cl.timezone, 'YYYY-MM-DD') as day
       from slot_offers o join waiting_list w on w.id = o.waiting_id join patients p on p.id = w.patient_id
       join appointments a on a.id = o.cancelled_appointment_id join doctors d on d.id = a.doctor_id
       join clinics cl on cl.id = o.clinic_id
      where o.clinic_id = $1 and o.status in ('draft','pending') order by o.offered_at`, [clinicId])).rows);
}

async function findOrCreatePatient(c: import('pg').PoolClient, clinicId: string, name: string, phone: string) {
  const n = name.trim().replace(/\s+/g, ' ');
  const ph = phone.replace(/[\s-]/g, '');
  const f = await c.query('select id from patients where clinic_id = $1 and phone = $2 and full_name = $3', [clinicId, ph, n]);
  if (f.rowCount) return f.rows[0].id as string;
  return (await c.query('insert into patients (clinic_id, phone, full_name) values ($1,$2,$3) returning id', [clinicId, ph, n])).rows[0].id as string;
}

export async function book(uid: string, clinicId: string, doctorId: string, startsAt: string, name: string, phone: string) {
  try {
    return await asUser(uid, async (c) => {
      const m = await c.query(
        `select sc.slot_minutes from schedules sc, clinics cl where cl.id = $3 and sc.doctor_id = $1
          and sc.weekday = extract(dow from ($2::timestamptz at time zone cl.timezone))
          and ($2::timestamptz at time zone cl.timezone)::time >= sc.start_time
          and ($2::timestamptz at time zone cl.timezone)::time < sc.end_time limit 1`, [doctorId, startsAt, clinicId]);
      if (!m.rowCount) throw new UserError('الوقت خارج دوام الدكتور');
      const pid = await findOrCreatePatient(c, clinicId, name, phone);
      return (await c.query(
        `insert into appointments (clinic_id, doctor_id, patient_id, starts_at, ends_at, source)
         values ($1,$2,$3,$4::timestamptz, $4::timestamptz + make_interval(mins => $5), 'reception') returning id`,
        [clinicId, doctorId, pid, startsAt, m.rows[0].slot_minutes])).rows[0].id as string;
    });
  } catch (e) { if (e instanceof UserError) throw e; friendly(e); }
}

/** الإلغاء بيشغّل المحرك فورًا: مسودة عرض لأول منتظر (إن وُجد). */
export async function cancel(uid: string, appointmentId: string) {
  try {
    return await asUser(uid, async (c) => {
      const r = await c.query(`update appointments set status = 'cancelled' where id = $1 and status = 'booked' returning id`, [appointmentId]);
      if (!r.rowCount) throw new UserError('الموعد مش موجود أو مش قابل للإلغاء');
      return (await c.query('select offer_next($1) id', [appointmentId])).rows[0].id as string | null;
    });
  } catch (e) { if (e instanceof UserError) throw e; friendly(e); }
}

export async function arrive(uid: string, appointmentId: string) {
  try {
    return await asUser(uid, async (c) => {
      const r = await c.query(`update appointments set status = 'arrived' where id = $1 and status = 'booked' returning queue_no`, [appointmentId]);
      if (!r.rowCount) throw new UserError('الموعد مش موجود أو مسجّل وصوله');
      return r.rows[0].queue_no as number;
    });
  } catch (e) { if (e instanceof UserError) throw e; friendly(e); }
}

/** حضر → خلص */
export async function markDone(uid: string, appointmentId: string) {
  return asUser(uid, async (c) => {
    const r = await c.query(`update appointments set status = 'done' where id = $1 and status in ('arrived','in_room') returning id`, [appointmentId]);
    if (!r.rowCount) throw new UserError('لازم المريض يكون واصل');
  });
}

/** محجوز → ما إجا. بس بعد ما يمرق وقت الموعد. */
export async function markNoShow(uid: string, appointmentId: string) {
  return asUser(uid, async (c) => {
    const r = await c.query(`update appointments set status = 'no_show' where id = $1 and status = 'booked' and starts_at <= now() returning id`, [appointmentId]);
    if (!r.rowCount) throw new UserError('ما بتقدر تسجّل «ما إجا» قبل وقت الموعد');
  });
}

export async function addWaiting(uid: string, clinicId: string, doctorId: string, day: string, name: string, phone: string) {
  try {
    return await asUser(uid, async (c) => {
      const pid = await findOrCreatePatient(c, clinicId, name, phone);
      const dup = await c.query(`select 1 from waiting_list where patient_id = $1 and doctor_id = $2 and wanted_date = $3 and status in ('waiting','offered')`, [pid, doctorId, day]);
      if (dup.rowCount) throw new UserError('المريض أصلًا بقائمة الانتظار لهاليوم');
      await c.query('insert into waiting_list (clinic_id, doctor_id, patient_id, wanted_date) values ($1,$2,$3,$4)', [clinicId, doctorId, pid, day]);
    });
  } catch (e) { if (e instanceof UserError) throw e; friendly(e); }
}

/** الحجوزات الجديدة من الصفحة العامة يلي الاستقبال لسا ما شافها */
export async function listNewBookings(uid: string, clinicId: string) {
  return asUser(uid, async (c) => (await c.query<NewBooking>(
    `select a.id, p.full_name patient_name, p.phone, d.full_name doctor_name, d.id doctor_id,
            a.starts_at::text, to_char(a.starts_at at time zone cl.timezone, 'YYYY-MM-DD') as day,
            to_char(a.starts_at at time zone cl.timezone, 'HH24:MI') as time,
            to_char(a.created_at at time zone cl.timezone, 'YYYY-MM-DD HH24:MI') created_at
       from appointments a join patients p on p.id = a.patient_id join doctors d on d.id = a.doctor_id join clinics cl on cl.id = a.clinic_id
      where a.clinic_id = $1 and a.source = 'public' and a.seen_at is null and a.status <> 'cancelled'
      order by a.created_at desc`, [clinicId])).rows);
}

/** كل الحجوزات (مش بس الجديدة) المرتبطة باليوم/الأسبوع/الشهر الحالي — بتوقيت العيادة */
export async function listBookings(uid: string, clinicId: string, period: 'day' | 'week' | 'month') {
  const trunc = period === 'day' ? 'day' : period === 'week' ? 'week' : 'month';
  const span = period === 'day' ? '1 day' : period === 'week' ? '7 days' : '1 month';
  return asUser(uid, async (c) => (await c.query<AllBooking>(
    `select a.id, p.full_name patient_name, p.phone, d.full_name doctor_name, d.id doctor_id,
            to_char(a.starts_at at time zone cl.timezone, 'YYYY-MM-DD') as day,
            to_char(a.starts_at at time zone cl.timezone, 'HH24:MI') as time, a.status, a.source
       from appointments a join patients p on p.id = a.patient_id join doctors d on d.id = a.doctor_id join clinics cl on cl.id = a.clinic_id
      where a.clinic_id = $1 and a.status <> 'cancelled'
        and (a.starts_at at time zone cl.timezone) >= date_trunc($2, now() at time zone cl.timezone)
        and (a.starts_at at time zone cl.timezone) < date_trunc($2, now() at time zone cl.timezone) + $3::interval
      order by a.starts_at`, [clinicId, trunc, span])).rows);
}

export async function markBookingSeen(uid: string, apptId: string) {
  await asUser(uid, (c) => c.query('select mark_booking_seen($1)', [apptId]));
}

export async function removeWaiting(uid: string, waitingId: string) {
  await asUser(uid, (c) => c.query(`update waiting_list set status = 'left' where id = $1 and status = 'waiting'`, [waitingId]));
}

/** بشيل كل صفوف "بدي أقرب" المجمّعة سوا (نفس الموعد يلي بدها تتبدّل)، للعرض المجمّع بصفحة الانتظار. */
export async function removeWaitingGroup(uid: string, replacesAppointment: string) {
  await asUser(uid, (c) => c.query(`update waiting_list set status = 'left' where replaces_appointment = $1 and status = 'waiting'`, [replacesAppointment]));
}

/** بيجهّز رابط واتساب للعرض، مع رابط عيلة إضافي (الروابط القديمة بتضل شغّالة). */
export async function offerWhatsapp(uid: string, offerId: string, baseUrl: string) {
  return asUser(uid, async (c) => {
    const o = await c.query(
      `select o.clinic_id, p.phone, d.full_name doctor, cl.name clinic,
              to_char(a.starts_at at time zone cl.timezone, 'HH24:MI') t, to_char(a.starts_at at time zone cl.timezone, 'YYYY-MM-DD') dd
         from slot_offers o join waiting_list w on w.id = o.waiting_id join patients p on p.id = w.patient_id
         join appointments a on a.id = o.cancelled_appointment_id join doctors d on d.id = a.doctor_id
         join clinics cl on cl.id = o.clinic_id where o.id = $1 and o.status in ('draft','pending')`, [offerId]);
    if (!o.rowCount) throw new UserError('العرض مش فعّال');
    const x = o.rows[0];
    // رابط إضافي بدون ما نبطّل رابط العيلة الموجود (0011)
    const tok = (await c.query('select issue_patient_link($1,$2,false) t', [x.clinic_id, x.phone])).rows[0].t as string;
    const dayAr = new Intl.DateTimeFormat('ar-PS', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(x.dd + 'T00:00:00Z'));
    const text = `${x.clinic}: صار في موعد فاضي عند ${x.doctor} يوم ${dayAr} الساعة ${x.t}.\n` +
                 `بدك إياه؟ ردّ من هون خلال ١٠ دقايق: ${baseUrl}/p/${tok}?offer=${offerId}`;
    return waLink(x.phone, text);
  });
}

export async function markSent(uid: string, offerId: string) {
  try { return await asUser(uid, async (c) => (await c.query('select mark_offer_sent($1) e', [offerId])).rows[0].e as string); }
  catch (e) { if (e instanceof UserError) throw e; friendly(e); }
}

/** إجازة/مغادرة: يوم كامل أو من–لـ بتوقيت العيادة (الاستقبال والمدير) */
export async function addTimeOff(uid: string, clinicId: string, doctorId: string, day: string, from: string | null, to: string | null, toDay: string | null, reason: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new UserError('اختار اليوم');
  const full = !from && !to;
  if (!full && (!/^\d{2}:\d{2}$/.test(from || '') || !/^\d{2}:\d{2}$/.test(to || ''))) throw new UserError('اكتب من ولـ، أو اختار «اليوم كله»');
  const endDay = toDay && /^\d{4}-\d{2}-\d{2}$/.test(toDay) ? toDay : day;
  try {
    await asUser(uid, (c) => c.query(
      `insert into doctor_time_off (clinic_id, doctor_id, starts_at, ends_at, reason, created_by)
       select $1, $2,
              case when $4::text is null then ($3::date::timestamp) at time zone cl.timezone else ($3::date + $4::time) at time zone cl.timezone end,
              case when $5::text is null then (($6::date + 1)::timestamp) at time zone cl.timezone else ($6::date + $5::time) at time zone cl.timezone end,
              nullif(btrim($7), ''), auth.uid()
         from clinics cl where cl.id = $1`, [clinicId, doctorId, day, full ? null : from, full ? null : to, endDay, reason.slice(0, 120)]));
  } catch (e) {
    const err = e as { code?: string };
    if (err.code === '23514') throw new UserError('النهاية لازم تكون بعد البداية (وأقصى مدة شهرين)');
    if (err.code === '42501') throw new UserError('ما عندك صلاحية');
    throw e;
  }
}

export async function deleteTimeOff(uid: string, id: string) {
  await asUser(uid, async (c) => { const r = await c.query('delete from doctor_time_off where id = $1', [id]); if (!r.rowCount) throw new UserError('ما عندك صلاحية'); });
}
