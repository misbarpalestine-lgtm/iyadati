-- 0026: خانة "الحجوزات الجديدة" بالاستقبال — عمود seen_at إضافي على appointments
-- (ما بيأثر على أي شي تاني، كل الحجوزات القديمة seen_at = null افتراضياً وهاد طبيعي).

alter table appointments add column seen_at timestamptz;

create or replace function mark_booking_seen(p_appt uuid) returns void
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  select clinic_id into cid from appointments where id = p_appt;
  if cid is null or not is_front(cid) then raise exception 'not allowed'; end if;
  update appointments set seen_at = now() where id = p_appt;
end $$;
revoke all on function mark_booking_seen(uuid) from public;
grant execute on function mark_booking_seen(uuid) to authenticated;
