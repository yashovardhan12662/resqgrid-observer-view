alter table public.user_roles add column if not exists camp_id uuid references public.relief_camps(id) on delete set null;
create index if not exists user_roles_camp_id_idx on public.user_roles(camp_id);

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean
language sql
stable security definer
set search_path to 'public'
as $function$
  select _user_id = auth.uid()
    and exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$function$;

create or replace function public.set_recipient_camp(p_user_id uuid, p_camp_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if not public.has_role(auth.uid(), 'emergency_manager') then
    raise exception 'Only an emergency manager can change roles';
  end if;
  if p_camp_id is not null and not exists (select 1 from public.relief_camps where id = p_camp_id) then
    raise exception 'Relief camp not found';
  end if;
  update public.user_roles set camp_id = p_camp_id where user_id = p_user_id and role = 'field_recipient';
  if not found then raise exception 'This person is not a field recipient'; end if;
  perform public.write_audit('role.camp_assigned', 'user', p_user_id, jsonb_build_object('camp_id', p_camp_id));
end $function$;

revoke execute on function public.set_recipient_camp(uuid, uuid) from public, anon;
grant execute on function public.set_recipient_camp(uuid, uuid) to authenticated, service_role;

create or replace function public.confirm_delivery(p_delivery_id uuid, p_received_quantity numeric, p_evidence_reference text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_d public.deliveries; v_order public.relief_orders; v_camp public.relief_camps; v_total numeric; v_manager boolean;
begin
  v_manager := public.has_role(auth.uid(), 'emergency_manager');
  if not (v_manager or public.has_role(auth.uid(), 'field_recipient')) then
    raise exception 'Only an authorised recipient or emergency manager can confirm a delivery';
  end if;
  if p_received_quantity is null or p_received_quantity < 0 then raise exception 'Received quantity must be zero or more'; end if;
  if coalesce(trim(p_evidence_reference), '') = '' then raise exception 'An evidence reference is required'; end if;
  select * into v_d from public.deliveries where id = p_delivery_id for update;
  if not found then raise exception 'Delivery not found'; end if;
  select * into v_order from public.relief_orders where id = v_d.order_id;
  if not v_manager and not exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and role = 'field_recipient' and camp_id = v_order.camp_id
  ) then
    raise exception 'Only an authorised recipient for this camp can confirm this delivery';
  end if;
  if v_d.status = 'delivered' then raise exception 'Delivery was already confirmed'; end if;
  if v_d.status <> 'in_transit' or public.delivery_progress(v_d) < 1 then raise exception 'Delivery has not arrived at the camp yet'; end if;
  select * into v_camp from public.relief_camps where id = v_order.camp_id;
  select coalesce(sum(quantity), 0) into v_total from public.order_items where order_id = v_order.id;
  if p_received_quantity > v_total then raise exception 'Received quantity % exceeds the dispatched quantity %', p_received_quantity, v_total; end if;
  update public.deliveries set status = 'delivered', received_quantity = p_received_quantity, recipient_id = auth.uid(), evidence_reference = p_evidence_reference, delivered_at = now(), progress_base = 1, progress_started_at = null where id = p_delivery_id;
  update public.relief_orders set status = 'delivered', updated_at = now() where id = v_order.id;
  update public.vehicles set status = 'available', lat = v_camp.lat, lng = v_camp.lng, speed_kmh = 0, updated_at = now() where id = v_d.vehicle_id;
  update public.routes set status = 'completed' where id = v_d.route_id;
  update public.resource_requests set status = 'fulfilled' where camp_id = v_order.camp_id and status in ('open','allocated') and product_id in (select product_id from public.order_items where order_id = v_order.id);
  perform public.write_audit('delivery.completed', 'delivery', p_delivery_id, jsonb_build_object('received_quantity', p_received_quantity, 'evidence', p_evidence_reference));
  insert into public.notifications (event, title, body, entity_type, entity_id) values ('delivery.completed', 'Delivery confirmed', 'Supplies received at ' || v_camp.name, 'delivery', p_delivery_id);
  return jsonb_build_object('delivery_confirmation', 'confirmed', 'delivered_quantity', p_received_quantity, 'remaining_quantity', v_total - p_received_quantity);
end $function$;