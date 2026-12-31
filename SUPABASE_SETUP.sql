-- ============================================================================
-- Horizon PDF Vector v2.0.7 — Supabase Cloud Sync Setup (Chay 1 lan trong SQL Editor)
-- ============================================================================

-- 1. Bang luu rieng tung ban ve PDF theo ma phong (room_key)
create table if not exists public.horizon_workspaces (
  room_key text not null,
  pdf_key text not null,
  pdf_name text not null default '',
  state_json jsonb not null,
  checkpoints_json jsonb not null default '[]'::jsonb,
  pdf_storage_path text,
  updated_at timestamptz not null default now(),
  updated_by text not null default '',
  primary key (room_key, pdf_key)
);

-- Bat RLS va chan truy van bang truc tiep tu anon (chi cho phep qua 3 ham RPC co room_key)
alter table public.horizon_workspaces enable row level security;
revoke all on public.horizon_workspaces from anon, authenticated;

-- 2. RPC: Lay danh sach ban ve thuoc dung ma phong (room_key)
create or replace function public.horizon_list_docs(p_room_key text)
returns table (
  pdf_key text,
  pdf_name text,
  state_json jsonb,
  checkpoints_json jsonb,
  pdf_storage_path text,
  updated_at timestamptz,
  updated_by text
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_room_key is null or length(trim(p_room_key)) < 4 then
    raise exception 'Ma phong dong bo (room_key) phai tu 4 ky tu tro len';
  end if;
  return query
    select
      w.pdf_key,
      w.pdf_name,
      w.state_json,
      w.checkpoints_json,
      w.pdf_storage_path,
      w.updated_at,
      w.updated_by
    from public.horizon_workspaces w
    where w.room_key = trim(p_room_key)
    order by w.updated_at desc;
end;
$$;

-- 3. RPC: Luu / cap nhat ban ve cua dung ma phong
create or replace function public.horizon_upsert_doc(
  p_room_key text,
  p_pdf_key text,
  p_pdf_name text,
  p_state_json jsonb,
  p_checkpoints_json jsonb default '[]'::jsonb,
  p_pdf_storage_path text default null,
  p_updated_by text default ''
)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
begin
  if p_room_key is null or length(trim(p_room_key)) < 4 then
    raise exception 'Ma phong dong bo (room_key) phai tu 4 ky tu tro len';
  end if;
  if p_pdf_key is null or length(trim(p_pdf_key)) = 0 then
    raise exception 'Thieu pdf_key';
  end if;

  insert into public.horizon_workspaces (
    room_key, pdf_key, pdf_name, state_json, checkpoints_json,
    pdf_storage_path, updated_at, updated_by
  ) values (
    trim(p_room_key),
    trim(p_pdf_key),
    coalesce(p_pdf_name, ''),
    p_state_json,
    coalesce(p_checkpoints_json, '[]'::jsonb),
    p_pdf_storage_path,
    v_now,
    coalesce(p_updated_by, '')
  )
  on conflict (room_key, pdf_key) do update set
    pdf_name = excluded.pdf_name,
    state_json = excluded.state_json,
    checkpoints_json = excluded.checkpoints_json,
    pdf_storage_path = coalesce(excluded.pdf_storage_path, horizon_workspaces.pdf_storage_path),
    updated_at = v_now,
    updated_by = excluded.updated_by;

  return v_now;
end;
$$;

-- 4. RPC: Xoa mot ban ve thuoc dung ma phong
create or replace function public.horizon_delete_doc(
  p_room_key text,
  p_pdf_key text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_room_key is null or length(trim(p_room_key)) < 4 then
    raise exception 'Ma phong dong bo (room_key) phai tu 4 ky tu tro len';
  end if;
  delete from public.horizon_workspaces
  where room_key = trim(p_room_key) and pdf_key = trim(p_pdf_key);
  return true;
end;
$$;

grant execute on function public.horizon_list_docs(text) to anon, authenticated;
grant execute on function public.horizon_upsert_doc(text, text, text, jsonb, jsonb, text, text) to anon, authenticated;
grant execute on function public.horizon_delete_doc(text, text) to anon, authenticated;

-- 5. Storage Bucket luu file PDF goc (tuy chon dong bo PDF giua cac may)
insert into storage.buckets (id, name, public)
values ('horizon-pdfs', 'horizon-pdfs', false)
on conflict (id) do nothing;

drop policy if exists "horizon_pdfs_select" on storage.objects;
create policy "horizon_pdfs_select" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'horizon-pdfs');

drop policy if exists "horizon_pdfs_insert" on storage.objects;
create policy "horizon_pdfs_insert" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'horizon-pdfs');

drop policy if exists "horizon_pdfs_update" on storage.objects;
create policy "horizon_pdfs_update" on storage.objects
  for update to anon, authenticated
  using (bucket_id = 'horizon-pdfs')
  with check (bucket_id = 'horizon-pdfs');

drop policy if exists "horizon_pdfs_delete" on storage.objects;
create policy "horizon_pdfs_delete" on storage.objects
  for delete to anon, authenticated
  using (bucket_id = 'horizon-pdfs');
