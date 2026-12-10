
-- ============ roles ============
create type public.app_role as enum ('emergency_manager','logistics_coordinator','field_recipient','observer');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  created_at timestamptz not null default now()
);
create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  unique (user_id, role)
);
grant select, update on public.profiles to authenticated;
grant all on public.profiles to service_role;
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;
create or replace function public.current_can_operate()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = auth.uid() and role in ('emergency_manager','logistics_coordinator'))
$$;
revoke execute on function public.has_role(uuid, public.app_role) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated, service_role;
revoke execute on function public.current_can_operate() from public, anon;
grant execute on function public.current_can_operate() to authenticated, service_role;

create policy "Signed-in users read profiles" on public.profiles for select to authenticated using (true);
create policy "Users update own profile" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy "Signed-in users read roles" on public.user_roles for select to authenticated using (true);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(coalesce(new.email,'user'), '@', 1)))
  on conflict (id) do nothing;
  if not exists (select 1 from public.user_roles where role = 'emergency_manager') then
    insert into public.user_roles (user_id, role) values (new.id, 'emergency_manager') on conflict do nothing;
  else
    insert into public.user_roles (user_id, role) values (new.id, 'observer') on conflict do nothing;
  end if;
  return new;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============ domain tables ============
create table public.settings (
  id boolean primary key default true check (id),
  auto_reserve_cost_limit numeric not null default 5000,
  sim_speed_factor integer not null default 30,
  min_essential_share numeric not null default 0.5,
  planning_horizon_days integer not null default 1,
  updated_at timestamptz not null default now()
);
create table public.disasters (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  disaster_type text not null check (disaster_type in ('flood','earthquake','cyclone','wildfire','supply_disruption','other')),
  severity text not null default 'moderate' check (severity in ('low','moderate','high','critical')),
  status text not null default 'active' check (status in ('monitoring','active','contained','closed')),
  description text not null default '',
  source text not null default 'manual',
  region text not null default '',
  lat double precision not null,
  lng double precision not null,
  affected_population integer not null default 0,
  is_simulated boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.affected_areas (
  id uuid primary key default gen_random_uuid(),
  disaster_id uuid not null references public.disasters(id) on delete cascade,
  name text not null,
  lat double precision not null,
  lng double precision not null,
  radius_km double precision not null default 1,
  population integer not null default 0,
  risk_level text not null default 'moderate' check (risk_level in ('low','moderate','high','critical')),
  is_simulated boolean not null default true,
  created_at timestamptz not null default now()
);
create index affected_areas_disaster_idx on public.affected_areas (disaster_id);
create table public.relief_camps (
  id uuid primary key default gen_random_uuid(),
  disaster_id uuid not null references public.disasters(id) on delete cascade,
  area_id uuid references public.affected_areas(id) on delete set null,
  name text not null,
  lat double precision not null,
  lng double precision not null,
  population integer not null default 0,
  capacity integer not null default 0,
  priority integer not null default 2 check (priority between 1 and 5),
  status text not null default 'open' check (status in ('open','full','closed')),
  is_simulated boolean not null default true,
  created_at timestamptz not null default now()
);
create index relief_camps_disaster_idx on public.relief_camps (disaster_id);
create index relief_camps_area_idx on public.relief_camps (area_id);
create table public.hospitals (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  lat double precision not null,
  lng double precision not null,
  beds integer not null default 0,
  note text not null default ''
);
create table public.road_closures (
  id uuid primary key default gen_random_uuid(),
  disaster_id uuid references public.disasters(id) on delete cascade,
  name text not null,
  reason text not null default '',
  lat double precision not null,
  lng double precision not null,
  radius_km double precision not null default 0.5,
  active boolean not null default true,
  source text not null default 'field report',
  is_simulated boolean not null default true,
  reported_at timestamptz not null default now()
);
create index road_closures_disaster_idx on public.road_closures (disaster_id);
create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text not null default '',
  contact_phone text not null default '',
  contact_email text not null default '',
  lat double precision not null,
  lng double precision not null,
  operating_status text not null default 'operational' check (operating_status in ('operational','limited','closed')),
  verification_status text not null default 'unverified' check (verification_status in ('verified','unverified','pending')),
  reliability numeric not null default 0.8,
  lead_time_hours numeric not null default 6,
  is_simulated boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.warehouses (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text not null default '',
  lat double precision not null,
  lng double precision not null,
  is_simulated boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null check (category in ('water','food','medicine','shelter','hygiene','equipment')),
  unit text not null,
  per_person_per_day numeric not null default 0,
  per_person_once numeric not null default 0,
  unit_cost numeric not null default 0,
  unit_weight_kg numeric not null default 1,
  essential boolean not null default true
);
create table public.inventory (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  warehouse_id uuid references public.warehouses(id) on delete cascade,
  supplier_id uuid references public.suppliers(id) on delete cascade,
  quantity numeric not null default 0 check (quantity >= 0),
  reserved_quantity numeric not null default 0 check (reserved_quantity >= 0),
  unit_price numeric,
  expiry_date date,
  is_simulated boolean not null default true,
  updated_at timestamptz not null default now(),
  check ((warehouse_id is not null) <> (supplier_id is not null)),
  check (reserved_quantity <= quantity)
);
create unique index inventory_wh_product_idx on public.inventory (warehouse_id, product_id) where warehouse_id is not null;
create unique index inventory_sup_product_idx on public.inventory (supplier_id, product_id) where supplier_id is not null;
create index inventory_product_idx on public.inventory (product_id);
create table public.inventory_transactions (
  id uuid primary key default gen_random_uuid(),
  inventory_id uuid not null references public.inventory(id) on delete cascade,
  quantity_change numeric not null,
  transaction_type text not null check (transaction_type in ('reserve','release','dispatch','receive','adjust')),
  reference_type text,
  reference_id uuid,
  actor_id uuid,
  created_at timestamptz not null default now()
);
create index inventory_tx_inventory_idx on public.inventory_transactions (inventory_id, created_at desc);
create index inventory_tx_ref_idx on public.inventory_transactions (reference_id);
create table public.resource_requests (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.relief_camps(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  quantity numeric not null check (quantity > 0),
  priority text not null default 'medium' check (priority in ('low','medium','high','critical')),
  status text not null default 'open' check (status in ('open','allocated','fulfilled','cancelled')),
  note text not null default '',
  is_simulated boolean not null default true,
  created_at timestamptz not null default now()
);
create index resource_requests_camp_idx on public.resource_requests (camp_id);
create index resource_requests_product_idx on public.resource_requests (product_id);
create table public.demand_forecasts (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid references public.relief_camps(id) on delete cascade,
  area_id uuid references public.affected_areas(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  horizon_days integer not null,
  quantity numeric not null,
  confidence numeric not null default 0.5,
  method text not null default '',
  assumptions jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index demand_forecasts_camp_idx on public.demand_forecasts (camp_id);
create index demand_forecasts_area_idx on public.demand_forecasts (area_id);
create index demand_forecasts_product_idx on public.demand_forecasts (product_id);
create table public.vehicles (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  vehicle_type text not null check (vehicle_type in ('truck','medium_truck','van','boat')),
  capacity_kg numeric not null,
  status text not null default 'available' check (status in ('available','in_transit','maintenance','incident')),
  home_warehouse_id uuid references public.warehouses(id) on delete set null,
  lat double precision not null,
  lng double precision not null,
  speed_kmh numeric not null default 0,
  incident_details text,
  is_simulated boolean not null default true,
  updated_at timestamptz not null default now()
);
create index vehicles_home_idx on public.vehicles (home_warehouse_id);
create table public.vehicle_locations (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles(id) on delete cascade,
  lat double precision not null,
  lng double precision not null,
  speed_kmh numeric not null default 0,
  is_simulated boolean not null default true,
  recorded_at timestamptz not null default now()
);
create index vehicle_locations_vehicle_idx on public.vehicle_locations (vehicle_id, recorded_at desc);
create table public.workflow_runs (
  id uuid primary key default gen_random_uuid(),
  disaster_id uuid not null references public.disasters(id) on delete cascade,
  status text not null default 'running' check (status in ('running','awaiting_approval','completed','failed','cancelled')),
  current_step integer not null default 0,
  state jsonb not null default '{}'::jsonb,
  error text,
  started_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index workflow_runs_disaster_idx on public.workflow_runs (disaster_id, created_at desc);
create table public.relief_orders (
  id uuid primary key default gen_random_uuid(),
  disaster_id uuid references public.disasters(id) on delete set null,
  source_type text not null check (source_type in ('warehouse','supplier')),
  warehouse_id uuid references public.warehouses(id) on delete restrict,
  supplier_id uuid references public.suppliers(id) on delete restrict,
  camp_id uuid not null references public.relief_camps(id) on delete restrict,
  priority text not null default 'medium' check (priority in ('low','medium','high','critical')),
  status text not null default 'proposed' check (status in ('proposed','pending_approval','approved','rejected','reserved','dispatched','delivered','cancelled')),
  total_cost numeric not null default 0,
  total_weight_kg numeric not null default 0,
  created_by uuid,
  created_by_agent text,
  workflow_run_id uuid references public.workflow_runs(id) on delete set null,
  idempotency_key text unique,
  is_simulated boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((source_type = 'warehouse' and warehouse_id is not null and supplier_id is null) or (source_type = 'supplier' and supplier_id is not null and warehouse_id is null))
);
create index relief_orders_camp_idx on public.relief_orders (camp_id);
create index relief_orders_wh_idx on public.relief_orders (warehouse_id);
create index relief_orders_sup_idx on public.relief_orders (supplier_id);
create index relief_orders_disaster_idx on public.relief_orders (disaster_id);
create index relief_orders_run_idx on public.relief_orders (workflow_run_id);
create index relief_orders_status_idx on public.relief_orders (status, created_at desc);
create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.relief_orders(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  quantity numeric not null check (quantity > 0),
  unit_price numeric not null default 0
);
create index order_items_order_idx on public.order_items (order_id);
create index order_items_product_idx on public.order_items (product_id);
create table public.approvals (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.relief_orders(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  justification text not null default '',
  requested_by uuid,
  requested_by_agent text,
  decided_by uuid,
  decision_note text,
  requested_at timestamptz not null default now(),
  decided_at timestamptz
);
create index approvals_order_idx on public.approvals (order_id);
create index approvals_status_idx on public.approvals (status, requested_at desc);
create table public.routes (
  id uuid primary key default gen_random_uuid(),
  origin_lat double precision not null,
  origin_lng double precision not null,
  dest_lat double precision not null,
  dest_lng double precision not null,
  geometry jsonb not null default '[]'::jsonb,
  distance_km numeric not null default 0,
  duration_min numeric not null default 0,
  known_hazards jsonb not null default '[]'::jsonb,
  confidence numeric not null default 0.5,
  provider text not null default 'simulated',
  status text not null default 'active' check (status in ('planned','active','superseded','completed')),
  change_reason text,
  is_simulated boolean not null default false,
  created_at timestamptz not null default now()
);
create table public.deliveries (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.relief_orders(id) on delete cascade,
  vehicle_id uuid not null references public.vehicles(id) on delete restrict,
  route_id uuid references public.routes(id) on delete set null,
  status text not null default 'in_transit' check (status in ('in_transit','blocked','delivered','failed')),
  progress_base numeric not null default 0,
  progress_started_at timestamptz,
  sim_duration_s numeric not null default 60,
  delay_minutes integer not null default 0,
  delay_reason text,
  received_quantity numeric,
  recipient_id uuid,
  evidence_reference text,
  is_simulated boolean not null default false,
  started_at timestamptz not null default now(),
  delivered_at timestamptz
);
create index deliveries_order_idx on public.deliveries (order_id);
create index deliveries_vehicle_idx on public.deliveries (vehicle_id);
create index deliveries_route_idx on public.deliveries (route_id);
create index deliveries_status_idx on public.deliveries (status);
create table public.delivery_incidents (
  id uuid primary key default gen_random_uuid(),
  delivery_id uuid not null references public.deliveries(id) on delete cascade,
  incident_type text not null check (incident_type in ('road_blocked','vehicle_breakdown','delay','damaged_goods','security','other')),
  description text not null default '',
  lat double precision,
  lng double precision,
  status text not null default 'open' check (status in ('open','resolved')),
  recommended_action text not null default '',
  reported_by uuid,
  is_simulated boolean not null default false,
  created_at timestamptz not null default now()
);
create index delivery_incidents_delivery_idx on public.delivery_incidents (delivery_id);
create table public.agent_executions (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.workflow_runs(id) on delete cascade,
  agent_key text not null,
  step integer not null,
  status text not null default 'running' check (status in ('running','completed','failed','waiting')),
  summary text not null default '',
  output jsonb not null default '{}'::jsonb,
  llm_used boolean not null default false,
  error text,
  attempts integer not null default 1,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (run_id, step)
);
create index agent_executions_started_idx on public.agent_executions (started_at desc);
create table public.agent_messages (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.workflow_runs(id) on delete cascade,
  from_agent text not null,
  to_agent text not null,
  content text not null,
  created_at timestamptz not null default now()
);
create index agent_messages_run_idx on public.agent_messages (run_id, created_at);
create table public.mcp_tool_logs (
  id uuid primary key default gen_random_uuid(),
  tool_name text not null,
  source text not null check (source in ('agent','mcp','console')),
  agent_key text,
  run_id uuid references public.workflow_runs(id) on delete set null,
  actor_id uuid,
  input jsonb not null default '{}'::jsonb,
  output jsonb,
  status text not null check (status in ('success','error')),
  error text,
  duration_ms integer not null default 0,
  created_at timestamptz not null default now()
);
create index mcp_tool_logs_created_idx on public.mcp_tool_logs (created_at desc);
create index mcp_tool_logs_run_idx on public.mcp_tool_logs (run_id);
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  event text not null,
  title text not null,
  body text not null default '',
  severity text not null default 'info' check (severity in ('info','warning','critical')),
  entity_type text,
  entity_id uuid,
  created_at timestamptz not null default now()
);
create index notifications_created_idx on public.notifications (created_at desc);
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,
  actor_label text,
  action text not null,
  entity_type text,
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_created_idx on public.audit_logs (created_at desc);

-- ============ grants + read policies ============
do $$
declare t text;
begin
  foreach t in array array['settings','disasters','affected_areas','relief_camps','hospitals','road_closures','suppliers','warehouses','products','inventory','inventory_transactions','resource_requests','demand_forecasts','vehicles','vehicle_locations','workflow_runs','relief_orders','order_items','approvals','routes','deliveries','delivery_incidents','agent_executions','agent_messages','mcp_tool_logs','notifications','audit_logs']
  loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "Signed-in users can read" on public.%I for select to authenticated using (true)', t);
  end loop;
  -- tables that managers and coordinators edit directly
  foreach t in array array['disasters','affected_areas','relief_camps','road_closures','resource_requests','demand_forecasts','vehicles','vehicle_locations','workflow_runs','agent_executions','agent_messages','notifications']
  loop
    execute format('grant insert, update on public.%I to authenticated', t);
    execute format('create policy "Operators can add" on public.%I for insert to authenticated with check ((select public.current_can_operate()))', t);
    execute format('create policy "Operators can change" on public.%I for update to authenticated using ((select public.current_can_operate())) with check ((select public.current_can_operate()))', t);
  end loop;
end $$;

grant update on public.settings to authenticated;
create policy "Managers change settings" on public.settings for update to authenticated
  using ((select public.has_role((select auth.uid()), 'emergency_manager'))) with check ((select public.has_role((select auth.uid()), 'emergency_manager')));
grant insert on public.mcp_tool_logs, public.audit_logs, public.delivery_incidents to authenticated;
create policy "Callers log their own tool calls" on public.mcp_tool_logs for insert to authenticated with check (actor_id = (select auth.uid()));
create policy "Callers write their own audit entries" on public.audit_logs for insert to authenticated with check (actor_id = (select auth.uid()));
create policy "Operators and recipients report incidents" on public.delivery_incidents for insert to authenticated
  with check (reported_by = (select auth.uid()) and ((select public.current_can_operate()) or (select public.has_role((select auth.uid()), 'field_recipient'))));

-- ============ guarded operations ============
create or replace function public.delivery_progress(d public.deliveries)
returns numeric language sql stable set search_path = public as $$
  select least(1, greatest(0, d.progress_base + case when d.progress_started_at is null then 0
    else extract(epoch from (now() - d.progress_started_at)) / greatest(d.sim_duration_s, 1) end))::numeric
$$;

create or replace function public.write_audit(p_action text, p_entity_type text, p_entity_id uuid, p_details jsonb)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details) values (auth.uid(), p_action, p_entity_type, p_entity_id, coalesce(p_details, '{}'::jsonb))
$$;
revoke execute on function public.write_audit(text, text, uuid, jsonb) from public, anon, authenticated;

create or replace function public.set_user_role(p_user_id uuid, p_role public.app_role)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(auth.uid(), 'emergency_manager') then raise exception 'Only an emergency manager can change roles'; end if;
  if p_user_id = auth.uid() and p_role <> 'emergency_manager'
     and (select count(*) from public.user_roles where role = 'emergency_manager') <= 1 then
    raise exception 'The last emergency manager cannot be demoted';
  end if;
  delete from public.user_roles where user_id = p_user_id;
  insert into public.user_roles (user_id, role) values (p_user_id, p_role);
  perform public.write_audit('role.changed', 'user', p_user_id, jsonb_build_object('role', p_role));
end $$;

create or replace function public.create_relief_order(p_source_type text, p_source_id uuid, p_camp_id uuid, p_priority text, p_items jsonb, p_agent text default null, p_run_id uuid default null, p_idempotency_key text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_order public.relief_orders; v_item jsonb; v_product public.products; v_inv public.inventory; v_qty numeric; v_price numeric; v_cost numeric := 0; v_weight numeric := 0; v_disaster uuid;
begin
  if not public.current_can_operate() then raise exception 'Not authorised: coordinator or manager role required'; end if;
  if p_idempotency_key is not null then
    select * into v_order from public.relief_orders where idempotency_key = p_idempotency_key;
    if found then
      return jsonb_build_object('order_id', v_order.id, 'total_cost', v_order.total_cost, 'order_status', v_order.status, 'approval_required', true, 'idempotent_replay', true);
    end if;
  end if;
  if p_source_type not in ('warehouse','supplier') then raise exception 'source_type must be warehouse or supplier'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'At least one item is required'; end if;
  select disaster_id into v_disaster from public.relief_camps where id = p_camp_id;
  if not found then raise exception 'Relief camp not found'; end if;
  insert into public.relief_orders (disaster_id, source_type, warehouse_id, supplier_id, camp_id, priority, status, created_by, created_by_agent, workflow_run_id, idempotency_key)
  values (v_disaster, p_source_type, case when p_source_type = 'warehouse' then p_source_id end, case when p_source_type = 'supplier' then p_source_id end, p_camp_id, coalesce(p_priority, 'medium'), 'proposed', auth.uid(), p_agent, p_run_id, p_idempotency_key)
  returning * into v_order;
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::numeric;
    if v_qty is null or v_qty <= 0 then raise exception 'Item quantity must be positive'; end if;
    select * into v_product from public.products where id = (v_item->>'product_id')::uuid;
    if not found then raise exception 'Unknown product %', v_item->>'product_id'; end if;
    select * into v_inv from public.inventory where product_id = v_product.id
      and ((p_source_type = 'warehouse' and warehouse_id = p_source_id) or (p_source_type = 'supplier' and supplier_id = p_source_id));
    if not found then raise exception 'The source holds no stock record for %', v_product.name; end if;
    v_price := case when p_source_type = 'supplier' then coalesce(v_inv.unit_price, v_product.unit_cost) else 0 end;
    insert into public.order_items (order_id, product_id, quantity, unit_price) values (v_order.id, v_product.id, v_qty, v_price);
    v_cost := v_cost + v_qty * v_price;
    v_weight := v_weight + v_qty * v_product.unit_weight_kg;
  end loop;
  update public.relief_orders set total_cost = v_cost, total_weight_kg = v_weight where id = v_order.id;
  perform public.write_audit('order.created', 'relief_order', v_order.id, jsonb_build_object('agent', p_agent, 'total_cost', v_cost));
  insert into public.notifications (event, title, body, entity_type, entity_id) values ('order.created', 'Relief order proposed', 'A relief order was proposed and needs approval before it can be executed.', 'relief_order', v_order.id);
  return jsonb_build_object('order_id', v_order.id, 'total_cost', v_cost, 'total_weight_kg', v_weight, 'order_status', 'proposed', 'approval_required', true);
end $$;

create or replace function public.request_order_approval(p_order_id uuid, p_justification text, p_agent text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_order public.relief_orders; v_approval public.approvals;
begin
  if not public.current_can_operate() then raise exception 'Not authorised: coordinator or manager role required'; end if;
  select * into v_order from public.relief_orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  select * into v_approval from public.approvals where order_id = p_order_id and status = 'pending';
  if found then return jsonb_build_object('approval_id', v_approval.id, 'approval_status', 'pending', 'idempotent_replay', true); end if;
  if v_order.status <> 'proposed' then raise exception 'Only proposed orders can be submitted for approval (current status: %)', v_order.status; end if;
  insert into public.approvals (order_id, justification, requested_by, requested_by_agent) values (p_order_id, coalesce(p_justification, ''), auth.uid(), p_agent) returning * into v_approval;
  update public.relief_orders set status = 'pending_approval', updated_at = now() where id = p_order_id;
  perform public.write_audit('approval.requested', 'approval', v_approval.id, jsonb_build_object('order_id', p_order_id, 'agent', p_agent));
  return jsonb_build_object('approval_id', v_approval.id, 'approval_status', 'pending');
end $$;

create or replace function public.decide_approval(p_approval_id uuid, p_approve boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_approval public.approvals;
begin
  if not public.has_role(auth.uid(), 'emergency_manager') then raise exception 'Only an emergency manager can decide approvals'; end if;
  select * into v_approval from public.approvals where id = p_approval_id for update;
  if not found then raise exception 'Approval not found'; end if;
  if v_approval.status <> 'pending' then raise exception 'This approval was already decided'; end if;
  update public.approvals set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decision_note = p_note, decided_at = now() where id = p_approval_id;
  update public.relief_orders set status = case when p_approve then 'approved' else 'rejected' end, updated_at = now() where id = v_approval.order_id;
  perform public.write_audit(case when p_approve then 'approval.approved' else 'approval.rejected' end, 'approval', p_approval_id, jsonb_build_object('order_id', v_approval.order_id, 'note', p_note));
  insert into public.notifications (event, title, body, entity_type, entity_id)
  values (case when p_approve then 'order.approved' else 'order.rejected' end, case when p_approve then 'Relief order approved' else 'Relief order rejected' end, coalesce(p_note, ''), 'relief_order', v_approval.order_id);
  return jsonb_build_object('approval_id', p_approval_id, 'approval_status', case when p_approve then 'approved' else 'rejected' end, 'order_id', v_approval.order_id);
end $$;

create or replace function public.reserve_inventory(p_inventory_id uuid, p_quantity numeric, p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_inv public.inventory; v_order public.relief_orders; v_product public.products; v_limit numeric; v_value numeric; v_tx uuid;
begin
  if not public.current_can_operate() then raise exception 'Not authorised: coordinator or manager role required'; end if;
  if p_quantity is null or p_quantity <= 0 then raise exception 'Quantity must be positive'; end if;
  select * into v_order from public.relief_orders where id = p_order_id;
  if not found then raise exception 'Relief order not found'; end if;
  if v_order.status in ('rejected','cancelled','delivered') then raise exception 'Order status % does not allow reservation', v_order.status; end if;
  select * into v_inv from public.inventory where id = p_inventory_id for update;
  if not found then raise exception 'Inventory record not found'; end if;
  select * into v_product from public.products where id = v_inv.product_id;
  if v_order.status not in ('approved','reserved') then
    select auto_reserve_cost_limit into v_limit from public.settings limit 1;
    v_value := p_quantity * coalesce(v_inv.unit_price, v_product.unit_cost);
    if v_value > coalesce(v_limit, 0) then
      raise exception 'Approval required: reservation value % exceeds the configured threshold % and the order is not approved', v_value, v_limit;
    end if;
  end if;
  if v_inv.quantity - v_inv.reserved_quantity < p_quantity then
    raise exception 'Insufficient stock: % available, % requested', v_inv.quantity - v_inv.reserved_quantity, p_quantity;
  end if;
  update public.inventory set reserved_quantity = reserved_quantity + p_quantity, updated_at = now() where id = p_inventory_id;
  insert into public.inventory_transactions (inventory_id, quantity_change, transaction_type, reference_type, reference_id, actor_id)
  values (p_inventory_id, p_quantity, 'reserve', 'relief_order', p_order_id, auth.uid()) returning id into v_tx;
  perform public.write_audit('inventory.reserved', 'inventory', p_inventory_id, jsonb_build_object('quantity', p_quantity, 'order_id', p_order_id));
  return jsonb_build_object('reservation_id', v_tx, 'reserved_quantity', p_quantity, 'reservation_status', 'reserved');
end $$;

create or replace function public.update_inventory(p_inventory_id uuid, p_quantity_change numeric, p_transaction_type text, p_reference_id uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_inv public.inventory; v_new numeric;
begin
  if not public.current_can_operate() then raise exception 'Not authorised: coordinator or manager role required'; end if;
  if p_transaction_type not in ('receive','dispatch','adjust') then raise exception 'transaction_type must be receive, dispatch or adjust'; end if;
  if p_transaction_type = 'receive' and p_quantity_change <= 0 then raise exception 'A receipt must add stock'; end if;
  if p_transaction_type = 'dispatch' and p_quantity_change >= 0 then raise exception 'A dispatch must remove stock'; end if;
  select * into v_inv from public.inventory where id = p_inventory_id for update;
  if not found then raise exception 'Inventory record not found'; end if;
  v_new := v_inv.quantity + p_quantity_change;
  if v_new < v_inv.reserved_quantity then raise exception 'Change would drop stock (%) below the reserved quantity (%)', v_new, v_inv.reserved_quantity; end if;
  update public.inventory set quantity = v_new, updated_at = now() where id = p_inventory_id;
  insert into public.inventory_transactions (inventory_id, quantity_change, transaction_type, reference_type, reference_id, actor_id)
  values (p_inventory_id, p_quantity_change, p_transaction_type, 'manual', p_reference_id, auth.uid());
  perform public.write_audit('inventory.updated', 'inventory', p_inventory_id, jsonb_build_object('change', p_quantity_change, 'type', p_transaction_type));
  return jsonb_build_object('updated_quantity', v_new, 'transaction_status', 'recorded');
end $$;

create or replace function public.execute_approved_order(p_order_id uuid, p_approval_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_order public.relief_orders; v_approval public.approvals; v_item record; v_inv public.inventory; v_already numeric; v_need numeric;
begin
  if not public.current_can_operate() then raise exception 'Not authorised: coordinator or manager role required'; end if;
  select * into v_order from public.relief_orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  select * into v_approval from public.approvals where id = p_approval_id;
  if not found or v_approval.order_id <> p_order_id then raise exception 'Approval does not belong to this order'; end if;
  if v_approval.status <> 'approved' then raise exception 'Order cannot be executed: approval status is %', v_approval.status; end if;
  if v_order.status in ('reserved','dispatched','delivered') then
    return jsonb_build_object('execution_status', 'already_executed', 'reservation_status', 'reserved', 'dispatch_status', case when v_order.status = 'reserved' then 'awaiting_vehicle' else v_order.status end, 'idempotent_replay', true);
  end if;
  if v_order.status <> 'approved' then raise exception 'Order cannot be executed in status %', v_order.status; end if;
  for v_item in select oi.*, p.name as product_name from public.order_items oi join public.products p on p.id = oi.product_id where oi.order_id = p_order_id loop
    select * into v_inv from public.inventory where product_id = v_item.product_id
      and ((v_order.source_type = 'warehouse' and warehouse_id = v_order.warehouse_id) or (v_order.source_type = 'supplier' and supplier_id = v_order.supplier_id)) for update;
    if not found then raise exception 'No stock record for %', v_item.product_name; end if;
    select coalesce(sum(quantity_change), 0) into v_already from public.inventory_transactions where inventory_id = v_inv.id and reference_id = p_order_id and transaction_type = 'reserve';
    v_need := v_item.quantity - v_already;
    if v_need > 0 then
      if v_inv.quantity - v_inv.reserved_quantity < v_need then
        raise exception 'Insufficient stock for %: % available, % needed', v_item.product_name, v_inv.quantity - v_inv.reserved_quantity, v_need;
      end if;
      update public.inventory set reserved_quantity = reserved_quantity + v_need, updated_at = now() where id = v_inv.id;
      insert into public.inventory_transactions (inventory_id, quantity_change, transaction_type, reference_type, reference_id, actor_id) values (v_inv.id, v_need, 'reserve', 'relief_order', p_order_id, auth.uid());
    end if;
  end loop;
  update public.relief_orders set status = 'reserved', updated_at = now() where id = p_order_id;
  perform public.write_audit('order.executed', 'relief_order', p_order_id, jsonb_build_object('approval_id', p_approval_id));
  return jsonb_build_object('execution_status', 'executed', 'reservation_status', 'reserved', 'dispatch_status', 'awaiting_vehicle');
end $$;

create or replace function public.assign_vehicle(p_vehicle_id uuid, p_order_id uuid, p_geometry jsonb, p_distance_km numeric, p_duration_min numeric, p_hazards jsonb, p_confidence numeric, p_provider text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_order public.relief_orders; v_vehicle public.vehicles; v_camp public.relief_camps; v_route uuid; v_delivery uuid; v_speed integer; v_item record; v_inv public.inventory; v_olat double precision; v_olng double precision;
begin
  if not public.current_can_operate() then raise exception 'Not authorised: coordinator or manager role required'; end if;
  select * into v_order from public.relief_orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.status <> 'reserved' then raise exception 'A vehicle can only be assigned to an approved order with reserved stock (current status: %)', v_order.status; end if;
  select * into v_vehicle from public.vehicles where id = p_vehicle_id for update;
  if not found then raise exception 'Vehicle not found'; end if;
  if v_vehicle.status <> 'available' then raise exception 'Vehicle % is not available (status: %)', v_vehicle.name, v_vehicle.status; end if;
  if v_order.total_weight_kg > v_vehicle.capacity_kg then raise exception 'Load % kg exceeds vehicle capacity % kg', v_order.total_weight_kg, v_vehicle.capacity_kg; end if;
  select * into v_camp from public.relief_camps where id = v_order.camp_id;
  if v_order.source_type = 'warehouse' then select lat, lng into v_olat, v_olng from public.warehouses where id = v_order.warehouse_id;
  else select lat, lng into v_olat, v_olng from public.suppliers where id = v_order.supplier_id; end if;
  select sim_speed_factor into v_speed from public.settings limit 1;
  insert into public.routes (origin_lat, origin_lng, dest_lat, dest_lng, geometry, distance_km, duration_min, known_hazards, confidence, provider, status)
  values (v_olat, v_olng, v_camp.lat, v_camp.lng, coalesce(p_geometry, '[]'::jsonb), coalesce(p_distance_km, 0), coalesce(p_duration_min, 0), coalesce(p_hazards, '[]'::jsonb), coalesce(p_confidence, 0.3), coalesce(p_provider, 'unknown'), 'active')
  returning id into v_route;
  insert into public.deliveries (order_id, vehicle_id, route_id, status, progress_base, progress_started_at, sim_duration_s)
  values (p_order_id, p_vehicle_id, v_route, 'in_transit', 0, now(), greatest(20, coalesce(p_duration_min, 10) * 60 / greatest(coalesce(v_speed, 30), 1)))
  returning id into v_delivery;
  for v_item in select * from public.order_items where order_id = p_order_id loop
    select * into v_inv from public.inventory where product_id = v_item.product_id
      and ((v_order.source_type = 'warehouse' and warehouse_id = v_order.warehouse_id) or (v_order.source_type = 'supplier' and supplier_id = v_order.supplier_id)) for update;
    update public.inventory set quantity = quantity - v_item.quantity, reserved_quantity = greatest(0, reserved_quantity - v_item.quantity), updated_at = now() where id = v_inv.id;
    insert into public.inventory_transactions (inventory_id, quantity_change, transaction_type, reference_type, reference_id, actor_id) values (v_inv.id, -v_item.quantity, 'dispatch', 'delivery', v_delivery, auth.uid());
  end loop;
  update public.vehicles set status = 'in_transit', updated_at = now() where id = p_vehicle_id;
  update public.relief_orders set status = 'dispatched', updated_at = now() where id = p_order_id;
  perform public.write_audit('delivery.started', 'delivery', v_delivery, jsonb_build_object('order_id', p_order_id, 'vehicle_id', p_vehicle_id));
  insert into public.notifications (event, title, body, entity_type, entity_id) values ('delivery.started', 'Delivery dispatched', v_vehicle.name || ' is en route to ' || v_camp.name, 'delivery', v_delivery);
  return jsonb_build_object('assignment_id', v_delivery, 'delivery_id', v_delivery, 'route_id', v_route, 'assignment_status', 'dispatched');
end $$;

create or replace function public.hold_delivery(p_delivery_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_d public.deliveries; v_p numeric;
begin
  if not public.current_can_operate() then raise exception 'Not authorised: coordinator or manager role required'; end if;
  select * into v_d from public.deliveries where id = p_delivery_id for update;
  if not found then raise exception 'Delivery not found'; end if;
  if v_d.status <> 'in_transit' then raise exception 'Only deliveries in transit can be held (status: %)', v_d.status; end if;
  v_p := public.delivery_progress(v_d);
  if v_p >= 1 then raise exception 'Delivery has already arrived'; end if;
  update public.deliveries set status = 'blocked', progress_base = v_p, progress_started_at = null, delay_reason = p_reason where id = p_delivery_id;
  perform public.write_audit('delivery.blocked', 'delivery', p_delivery_id, jsonb_build_object('reason', p_reason, 'progress', v_p));
  insert into public.notifications (event, title, body, severity, entity_type, entity_id) values ('delivery.delayed', 'Delivery blocked', coalesce(p_reason, ''), 'warning', 'delivery', p_delivery_id);
  return jsonb_build_object('delivery_id', p_delivery_id, 'delivery_status', 'blocked', 'progress', v_p);
end $$;

create or replace function public.reroute_delivery(p_delivery_id uuid, p_geometry jsonb, p_distance_km numeric, p_duration_min numeric, p_hazards jsonb, p_confidence numeric, p_provider text, p_reason text, p_origin_lat double precision, p_origin_lng double precision, p_added_delay_min integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_d public.deliveries; v_camp public.relief_camps; v_route uuid; v_speed integer;
begin
  if not public.current_can_operate() then raise exception 'Not authorised: coordinator or manager role required'; end if;
  select * into v_d from public.deliveries where id = p_delivery_id for update;
  if not found then raise exception 'Delivery not found'; end if;
  if v_d.status not in ('in_transit','blocked') then raise exception 'Delivery cannot be rerouted in status %', v_d.status; end if;
  select c.* into v_camp from public.relief_camps c join public.relief_orders o on o.camp_id = c.id where o.id = v_d.order_id;
  select sim_speed_factor into v_speed from public.settings limit 1;
  update public.routes set status = 'superseded' where id = v_d.route_id;
  insert into public.routes (origin_lat, origin_lng, dest_lat, dest_lng, geometry, distance_km, duration_min, known_hazards, confidence, provider, status, change_reason)
  values (p_origin_lat, p_origin_lng, v_camp.lat, v_camp.lng, coalesce(p_geometry, '[]'::jsonb), coalesce(p_distance_km, 0), coalesce(p_duration_min, 0), coalesce(p_hazards, '[]'::jsonb), coalesce(p_confidence, 0.3), coalesce(p_provider, 'unknown'), 'active', p_reason)
  returning id into v_route;
  update public.deliveries set route_id = v_route, status = 'in_transit', progress_base = 0, progress_started_at = now(),
    sim_duration_s = greatest(20, coalesce(p_duration_min, 10) * 60 / greatest(coalesce(v_speed, 30), 1)),
    delay_minutes = delay_minutes + greatest(coalesce(p_added_delay_min, 0), 0), delay_reason = coalesce(p_reason, delay_reason)
  where id = p_delivery_id;
  update public.delivery_incidents set status = 'resolved' where delivery_id = p_delivery_id and status = 'open';
  perform public.write_audit('route.updated', 'delivery', p_delivery_id, jsonb_build_object('reason', p_reason, 'route_id', v_route));
  insert into public.notifications (event, title, body, severity, entity_type, entity_id) values ('route.updated', 'Delivery rerouted', coalesce(p_reason, ''), 'warning', 'delivery', p_delivery_id);
  return jsonb_build_object('delivery_id', p_delivery_id, 'route_id', v_route, 'delivery_status', 'in_transit');
end $$;

create or replace function public.confirm_delivery(p_delivery_id uuid, p_received_quantity numeric, p_evidence_reference text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_d public.deliveries; v_order public.relief_orders; v_camp public.relief_camps; v_total numeric;
begin
  if not (public.has_role(auth.uid(), 'field_recipient') or public.has_role(auth.uid(), 'emergency_manager')) then
    raise exception 'Only an authorised recipient or emergency manager can confirm a delivery';
  end if;
  if p_received_quantity is null or p_received_quantity < 0 then raise exception 'Received quantity must be zero or more'; end if;
  if coalesce(trim(p_evidence_reference), '') = '' then raise exception 'An evidence reference is required'; end if;
  select * into v_d from public.deliveries where id = p_delivery_id for update;
  if not found then raise exception 'Delivery not found'; end if;
  if v_d.status = 'delivered' then raise exception 'Delivery was already confirmed'; end if;
  if v_d.status <> 'in_transit' or public.delivery_progress(v_d) < 1 then raise exception 'Delivery has not arrived at the camp yet'; end if;
  select * into v_order from public.relief_orders where id = v_d.order_id;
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
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.set_user_role(uuid, public.app_role)',
    'public.create_relief_order(text, uuid, uuid, text, jsonb, text, uuid, text)',
    'public.request_order_approval(uuid, text, text)',
    'public.decide_approval(uuid, boolean, text)',
    'public.reserve_inventory(uuid, numeric, uuid)',
    'public.update_inventory(uuid, numeric, text, uuid)',
    'public.execute_approved_order(uuid, uuid)',
    'public.assign_vehicle(uuid, uuid, jsonb, numeric, numeric, jsonb, numeric, text)',
    'public.hold_delivery(uuid, text)',
    'public.reroute_delivery(uuid, jsonb, numeric, numeric, jsonb, numeric, text, text, double precision, double precision, integer)',
    'public.confirm_delivery(uuid, numeric, text)']
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
revoke execute on function public.delivery_progress(public.deliveries) from public, anon;
grant execute on function public.delivery_progress(public.deliveries) to authenticated, service_role;

-- ============ realtime ============
alter publication supabase_realtime add table public.disasters, public.road_closures, public.inventory, public.vehicles, public.relief_orders, public.approvals, public.deliveries, public.delivery_incidents, public.workflow_runs, public.agent_executions, public.mcp_tool_logs, public.notifications, public.resource_requests;

-- ============ simulated Hyderabad flood scenario ============
insert into public.settings (id) values (true);
insert into public.disasters (id, name, disaster_type, severity, status, description, source, region, lat, lng, affected_population) values
 ('d0000000-0000-0000-0000-000000000001', 'Musi River Flood (simulated)', 'flood', 'high', 'active', 'Simulated demonstration scenario: sustained heavy rainfall causes the Musi River to overflow across low-lying parts of Hyderabad. Not a real event.', 'simulation', 'Hyderabad, Telangana', 17.3850, 78.4867, 41500);
insert into public.affected_areas (id, disaster_id, name, lat, lng, radius_km, population, risk_level) values
 ('a0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'Chaderghat – Malakpet lowlands', 17.3745, 78.4960, 1.2, 14500, 'critical'),
 ('a0000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000001', 'Moosarambagh', 17.3708, 78.5160, 1.0, 9800, 'high'),
 ('a0000000-0000-0000-0000-000000000003', 'd0000000-0000-0000-0000-000000000001', 'Amberpet riverside', 17.3900, 78.5180, 1.1, 11200, 'high'),
 ('a0000000-0000-0000-0000-000000000004', 'd0000000-0000-0000-0000-000000000001', 'Nagole – Uppal bank', 17.3790, 78.5560, 1.3, 6000, 'moderate');
insert into public.relief_camps (id, disaster_id, area_id, name, lat, lng, population, capacity, priority) values
 ('c0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Malakpet School Camp', 17.3720, 78.5000, 1800, 2200, 5),
 ('c0000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000003', 'Amberpet Stadium Camp', 17.3925, 78.5165, 2600, 3000, 4),
 ('c0000000-0000-0000-0000-000000000003', 'd0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000004', 'Uppal Community Hall Camp', 17.3984, 78.5583, 1200, 1500, 3);
insert into public.hospitals (name, lat, lng, beds, note) values
 ('Osmania General Hospital', 17.3716, 78.4747, 1100, 'Location only; bed count is illustrative'),
 ('Gandhi Hospital', 17.4239, 78.5040, 1500, 'Location only; bed count is illustrative'),
 ('NIMS Punjagutta', 17.4217, 78.4520, 1300, 'Location only; bed count is illustrative');
insert into public.road_closures (id, disaster_id, name, reason, lat, lng, radius_km, source) values
 ('b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'Chaderghat causeway', 'Simulated report: causeway submerged, impassable for road vehicles', 17.3765, 78.4932, 0.45, 'simulated field report');
insert into public.suppliers (id, name, address, contact_phone, contact_email, lat, lng, operating_status, verification_status, reliability, lead_time_hours) values
 ('50000000-0000-0000-0000-000000000001', 'Deccan Foods Wholesale (simulated)', 'Secunderabad', '+91 00000 00001', 'orders@deccanfoods.example', 17.4399, 78.4983, 'operational', 'verified', 0.92, 4),
 ('50000000-0000-0000-0000-000000000002', 'Charminar Pharma Distributors (simulated)', 'Old City', '+91 00000 00002', 'supply@charminarpharma.example', 17.3616, 78.4747, 'limited', 'verified', 0.85, 6),
 ('50000000-0000-0000-0000-000000000003', 'Golconda Aqua Bottlers (simulated)', 'Tolichowki', '+91 00000 00003', 'dispatch@golcondaaqua.example', 17.3833, 78.4011, 'operational', 'verified', 0.88, 3),
 ('50000000-0000-0000-0000-000000000004', 'Kukatpally Shelter Supplies (simulated)', 'Kukatpally', '+91 00000 00004', 'sales@kpshelter.example', 17.4849, 78.4138, 'operational', 'pending', 0.74, 8),
 ('50000000-0000-0000-0000-000000000005', 'LB Nagar Medical Stores (simulated)', 'LB Nagar', '+91 00000 00005', 'orders@lbnmedical.example', 17.3457, 78.5522, 'operational', 'unverified', 0.66, 5);
insert into public.warehouses (id, name, address, lat, lng) values
 ('e0000000-0000-0000-0000-000000000001', 'Sanathnagar Relief Depot', 'Sanathnagar', 17.4563, 78.4433),
 ('e0000000-0000-0000-0000-000000000002', 'Uppal Logistics Hub', 'Uppal', 17.4050, 78.5700),
 ('e0000000-0000-0000-0000-000000000003', 'Shamshabad Central Store', 'Shamshabad', 17.2600, 78.3970);
insert into public.products (id, name, category, unit, per_person_per_day, per_person_once, unit_cost, unit_weight_kg) values
 ('f0000000-0000-0000-0000-000000000001', 'Drinking water', 'water', 'litre', 3, 0, 8, 1),
 ('f0000000-0000-0000-0000-000000000002', 'Dry food ration', 'food', 'kg', 0.6, 0, 55, 1),
 ('f0000000-0000-0000-0000-000000000003', 'ORS sachets', 'medicine', 'sachet', 2, 0, 6, 0.03),
 ('f0000000-0000-0000-0000-000000000004', 'Essential medicine kit', 'medicine', 'kit', 0.02, 0, 950, 2),
 ('f0000000-0000-0000-0000-000000000005', 'Blankets', 'shelter', 'piece', 0, 0.5, 320, 1.2),
 ('f0000000-0000-0000-0000-000000000006', 'Tarpaulin sheets', 'shelter', 'sheet', 0, 0.2, 780, 3),
 ('f0000000-0000-0000-0000-000000000007', 'Hygiene kit', 'hygiene', 'kit', 0, 0.25, 410, 1.5);
insert into public.inventory (warehouse_id, product_id, quantity, reserved_quantity, expiry_date) values
 ('e0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000001', 6000, 0, current_date + 180),
 ('e0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000002', 2400, 0, current_date + 120),
 ('e0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000003', 5000, 0, current_date + 300),
 ('e0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000005', 900, 0, null),
 ('e0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000007', 400, 0, null),
 ('e0000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000001', 4000, 0, current_date + 150),
 ('e0000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000002', 1100, 0, current_date + 90),
 ('e0000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000004', 40, 0, current_date + 200),
 ('e0000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000006', 300, 0, null),
 ('e0000000-0000-0000-0000-000000000003', 'f0000000-0000-0000-0000-000000000001', 3000, 0, current_date + 200),
 ('e0000000-0000-0000-0000-000000000003', 'f0000000-0000-0000-0000-000000000003', 3500, 0, current_date + 25),
 ('e0000000-0000-0000-0000-000000000003', 'f0000000-0000-0000-0000-000000000004', 35, 0, current_date + 260),
 ('e0000000-0000-0000-0000-000000000003', 'f0000000-0000-0000-0000-000000000005', 1200, 0, null),
 ('e0000000-0000-0000-0000-000000000003', 'f0000000-0000-0000-0000-000000000006', 450, 0, null),
 ('e0000000-0000-0000-0000-000000000003', 'f0000000-0000-0000-0000-000000000007', 600, 0, null);
insert into public.inventory (supplier_id, product_id, quantity, reserved_quantity, unit_price, expiry_date) values
 ('50000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000002', 9000, 0, 58, current_date + 150),
 ('50000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000001', 5000, 0, 9, current_date + 200),
 ('50000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000004', 120, 0, 1020, current_date + 300),
 ('50000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000003', 20000, 0, 5.5, current_date + 400),
 ('50000000-0000-0000-0000-000000000003', 'f0000000-0000-0000-0000-000000000001', 40000, 0, 7.5, current_date + 240),
 ('50000000-0000-0000-0000-000000000004', 'f0000000-0000-0000-0000-000000000005', 3000, 0, 340, null),
 ('50000000-0000-0000-0000-000000000004', 'f0000000-0000-0000-0000-000000000006', 1500, 0, 760, null),
 ('50000000-0000-0000-0000-000000000005', 'f0000000-0000-0000-0000-000000000004', 60, 0, 890, current_date + 180),
 ('50000000-0000-0000-0000-000000000005', 'f0000000-0000-0000-0000-000000000007', 2000, 0, 395, null);
insert into public.vehicles (id, name, vehicle_type, capacity_kg, status, home_warehouse_id, lat, lng, speed_kmh) values
 ('70000000-0000-0000-0000-000000000001', 'TS-09 Truck 01', 'truck', 9000, 'in_transit', 'e0000000-0000-0000-0000-000000000002', 17.4050, 78.5700, 28),
 ('70000000-0000-0000-0000-000000000002', 'TS-09 Truck 02', 'truck', 9000, 'in_transit', 'e0000000-0000-0000-0000-000000000001', 17.4563, 78.4433, 0),
 ('70000000-0000-0000-0000-000000000003', 'TS-09 Truck 03', 'truck', 9000, 'available', 'e0000000-0000-0000-0000-000000000001', 17.4563, 78.4433, 0),
 ('70000000-0000-0000-0000-000000000004', 'TS-10 Medium 04', 'medium_truck', 4000, 'available', 'e0000000-0000-0000-0000-000000000001', 17.4563, 78.4433, 0),
 ('70000000-0000-0000-0000-000000000005', 'TS-10 Medium 05', 'medium_truck', 4000, 'available', 'e0000000-0000-0000-0000-000000000002', 17.4050, 78.5700, 0),
 ('70000000-0000-0000-0000-000000000006', 'TS-10 Medium 06', 'medium_truck', 4000, 'available', 'e0000000-0000-0000-0000-000000000003', 17.2600, 78.3970, 0),
 ('70000000-0000-0000-0000-000000000007', 'TS-11 Van 07', 'van', 1200, 'available', 'e0000000-0000-0000-0000-000000000002', 17.4050, 78.5700, 0),
 ('70000000-0000-0000-0000-000000000008', 'TS-11 Van 08', 'van', 1200, 'available', 'e0000000-0000-0000-0000-000000000003', 17.2600, 78.3970, 0),
 ('70000000-0000-0000-0000-000000000009', 'TS-11 Van 09', 'van', 1200, 'available', 'e0000000-0000-0000-0000-000000000001', 17.4563, 78.4433, 0),
 ('70000000-0000-0000-0000-000000000010', 'TS-12 Truck 10', 'truck', 9000, 'maintenance', 'e0000000-0000-0000-0000-000000000003', 17.2600, 78.3970, 0);
insert into public.resource_requests (camp_id, product_id, quantity, priority, status, note) values
 ('c0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000001', 5400, 'critical', 'open', 'Simulated request'),
 ('c0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000002', 1080, 'critical', 'open', 'Simulated request'),
 ('c0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000003', 3600, 'high', 'open', 'Simulated request'),
 ('c0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000004', 36, 'high', 'open', 'Simulated request'),
 ('c0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000005', 900, 'medium', 'open', 'Simulated request'),
 ('c0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000006', 360, 'medium', 'open', 'Simulated request'),
 ('c0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000007', 450, 'low', 'open', 'Simulated request'),
 ('c0000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000001', 7800, 'critical', 'open', 'Simulated request'),
 ('c0000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000002', 1560, 'high', 'open', 'Simulated request'),
 ('c0000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000003', 5200, 'high', 'open', 'Simulated request'),
 ('c0000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000004', 52, 'high', 'open', 'Simulated request'),
 ('c0000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000005', 1300, 'medium', 'open', 'Simulated request'),
 ('c0000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000006', 520, 'medium', 'open', 'Simulated request'),
 ('c0000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000007', 650, 'low', 'open', 'Simulated request'),
 ('c0000000-0000-0000-0000-000000000003', 'f0000000-0000-0000-0000-000000000001', 3600, 'high', 'allocated', 'Simulated request'),
 ('c0000000-0000-0000-0000-000000000003', 'f0000000-0000-0000-0000-000000000002', 720, 'high', 'open', 'Simulated request'),
 ('c0000000-0000-0000-0000-000000000003', 'f0000000-0000-0000-0000-000000000003', 2400, 'medium', 'open', 'Simulated request'),
 ('c0000000-0000-0000-0000-000000000003', 'f0000000-0000-0000-0000-000000000004', 24, 'medium', 'open', 'Simulated request'),
 ('c0000000-0000-0000-0000-000000000003', 'f0000000-0000-0000-0000-000000000005', 600, 'low', 'fulfilled', 'Simulated request'),
 ('c0000000-0000-0000-0000-000000000003', 'f0000000-0000-0000-0000-000000000006', 240, 'low', 'open', 'Simulated request');

-- seeded orders: one arriving, one blocked and delayed, one delivered, one awaiting approval
insert into public.relief_orders (id, disaster_id, source_type, warehouse_id, supplier_id, camp_id, priority, status, total_cost, total_weight_kg, created_by_agent, is_simulated) values
 ('90000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'warehouse', 'e0000000-0000-0000-0000-000000000002', null, 'c0000000-0000-0000-0000-000000000003', 'high', 'dispatched', 0, 2000, 'simulation', true),
 ('90000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000001', 'warehouse', 'e0000000-0000-0000-0000-000000000001', null, 'c0000000-0000-0000-0000-000000000001', 'critical', 'dispatched', 0, 1500, 'simulation', true),
 ('90000000-0000-0000-0000-000000000003', 'd0000000-0000-0000-0000-000000000001', 'warehouse', 'e0000000-0000-0000-0000-000000000003', null, 'c0000000-0000-0000-0000-000000000003', 'low', 'delivered', 0, 720, 'simulation', true),
 ('90000000-0000-0000-0000-000000000004', 'd0000000-0000-0000-0000-000000000001', 'supplier', null, '50000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000002', 'critical', 'pending_approval', 60000, 8000, 'simulation', true);
insert into public.order_items (order_id, product_id, quantity, unit_price) values
 ('90000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000001', 2000, 0),
 ('90000000-0000-0000-0000-000000000002', 'f0000000-0000-0000-0000-000000000002', 1500, 0),
 ('90000000-0000-0000-0000-000000000003', 'f0000000-0000-0000-0000-000000000005', 600, 0),
 ('90000000-0000-0000-0000-000000000004', 'f0000000-0000-0000-0000-000000000001', 8000, 7.5);
insert into public.approvals (id, order_id, status, justification, requested_by_agent, decision_note, decided_at) values
 ('91000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000001', 'approved', 'Simulated: water for Uppal camp', 'simulation', 'Pre-approved in the simulated scenario', now()),
 ('91000000-0000-0000-0000-000000000002', '90000000-0000-0000-0000-000000000002', 'approved', 'Simulated: food for Malakpet camp', 'simulation', 'Pre-approved in the simulated scenario', now()),
 ('91000000-0000-0000-0000-000000000003', '90000000-0000-0000-0000-000000000003', 'approved', 'Simulated: blankets for Uppal camp', 'simulation', 'Pre-approved in the simulated scenario', now()),
 ('91000000-0000-0000-0000-000000000004', '90000000-0000-0000-0000-000000000004', 'pending', 'Simulated: warehouse water stock cannot cover Amberpet Stadium Camp; procure 8,000 litres from Golconda Aqua Bottlers.', 'simulation', null, null);
insert into public.routes (id, origin_lat, origin_lng, dest_lat, dest_lng, geometry, distance_km, duration_min, known_hazards, confidence, provider, status, is_simulated) values
 ('92000000-0000-0000-0000-000000000001', 17.4050, 78.5700, 17.3984, 78.5583, '[[17.4050,78.5700],[17.4032,78.5668],[17.4010,78.5630],[17.3992,78.5600],[17.3984,78.5583]]', 1.6, 9, '[]', 0.4, 'simulated', 'active', true),
 ('92000000-0000-0000-0000-000000000002', 17.4563, 78.4433, 17.3720, 78.5000, '[[17.4563,78.4433],[17.4420,78.4560],[17.4250,78.4680],[17.4080,78.4760],[17.3920,78.4860],[17.3800,78.4920],[17.3765,78.4932],[17.3735,78.4965],[17.3720,78.5000]]', 12.4, 41, '[{"name":"Chaderghat causeway","type":"road_closure"}]', 0.2, 'simulated', 'active', true),
 ('92000000-0000-0000-0000-000000000003', 17.2600, 78.3970, 17.3984, 78.5583, '[[17.2600,78.3970],[17.3100,78.4500],[17.3600,78.5200],[17.3984,78.5583]]', 24.0, 58, '[]', 0.4, 'simulated', 'completed', true);
insert into public.deliveries (id, order_id, vehicle_id, route_id, status, progress_base, progress_started_at, sim_duration_s, delay_minutes, delay_reason, received_quantity, evidence_reference, is_simulated, delivered_at) values
 ('93000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000001', '92000000-0000-0000-0000-000000000001', 'in_transit', 0.6, now(), 600, 0, null, null, null, true, null),
 ('93000000-0000-0000-0000-000000000002', '90000000-0000-0000-0000-000000000002', '70000000-0000-0000-0000-000000000002', '92000000-0000-0000-0000-000000000002', 'blocked', 0.55, null, 90, 45, 'Simulated: Chaderghat causeway submerged ahead of the vehicle', null, null, true, null),
 ('93000000-0000-0000-0000-000000000003', '90000000-0000-0000-0000-000000000003', '70000000-0000-0000-0000-000000000008', '92000000-0000-0000-0000-000000000003', 'delivered', 1, null, 60, 0, null, 600, 'SIM-RECEIPT-0001', true, now() - interval '3 hours');
insert into public.delivery_incidents (delivery_id, incident_type, description, lat, lng, status, recommended_action, is_simulated) values
 ('93000000-0000-0000-0000-000000000002', 'road_blocked', 'Simulated: driver reports the Chaderghat causeway is under water.', 17.3765, 78.4932, 'open', 'Recalculate the route to avoid the closure and notify the camp of the delay.', true);
insert into public.notifications (event, title, body, severity, entity_type, entity_id) values
 ('disaster.detected', 'Flood emergency registered (simulated)', 'Musi River Flood scenario loaded for demonstration.', 'critical', 'disaster', 'd0000000-0000-0000-0000-000000000001'),
 ('delivery.delayed', 'Delivery blocked at Chaderghat (simulated)', 'TS-09 Truck 02 is held short of the submerged causeway.', 'warning', 'delivery', '93000000-0000-0000-0000-000000000002');
insert into public.audit_logs (actor_label, action, entity_type, entity_id, details) values
 ('simulation', 'scenario.loaded', 'disaster', 'd0000000-0000-0000-0000-000000000001', '{"note":"Simulated Hyderabad flood scenario seeded"}');
