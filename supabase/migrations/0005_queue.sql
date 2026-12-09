-- رقم الدور حسب ترتيب الوصول: لما الاستقبال يسجّل "وصل" بياخد الرقم التالي عند نفس الدكتور بنفس اليوم.
create table queue_counters (
  doctor_id uuid not null references doctors(id) on delete cascade,
  day date not null,
  last_no int not null default 0,
  primary key (doctor_id, day)
);
alter table queue_counters enable row level security;
alter table queue_counters force row level security;   -- بس عبر الـ trigger
-- التفرّد مضمون من العدّاد (صف واحد لكل دكتور/يوم يتحدّث ذرّيًا)

create or replace function assign_queue_no() returns trigger
language plpgsql security definer set search_path = public as $$
declare tz text; d date;
begin
  if new.status = 'arrived' and old.status = 'booked' and new.queue_no is null then
    select timezone into tz from clinics where id = new.clinic_id;
    d := (new.starts_at at time zone tz)::date;
    insert into queue_counters (doctor_id, day, last_no) values (new.doctor_id, d, 1)
      on conflict (doctor_id, day) do update set last_no = queue_counters.last_no + 1   -- قفل صف العدّاد
      returning last_no into new.queue_no;
  end if;
  return new;
end $$;
create trigger appt_queue before update of status on appointments for each row execute function assign_queue_no();
