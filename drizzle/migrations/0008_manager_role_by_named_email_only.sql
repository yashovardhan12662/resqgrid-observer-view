create table public.manager_invites (
  email text primary key check (email = lower(email) and position('@' in email) > 1),
  created_at timestamptz not null default now()
);
alter table public.manager_invites enable row level security;
revoke all on public.manager_invites from public, anon, authenticated;
comment on table public.manager_invites is 'Email addresses the project owner named as emergency managers. No policies on purpose: only the sign-up trigger reads it.';

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(coalesce(new.email,'user'), '@', 1)))
  on conflict (id) do nothing;
  -- Signing up grants nothing. Only an address the project owner named, once verified, becomes emergency manager.
  if new.email is not null and new.email_confirmed_at is not null
     and exists (select 1 from public.manager_invites where email = lower(new.email)) then
    insert into public.user_roles (user_id, role) values (new.id, 'emergency_manager') on conflict do nothing;
    delete from public.manager_invites where email = lower(new.email);
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
    values (new.id, 'role.granted_by_invite', 'user', new.id, jsonb_build_object('role', 'emergency_manager'));
  end if;
  return new;
end $$;