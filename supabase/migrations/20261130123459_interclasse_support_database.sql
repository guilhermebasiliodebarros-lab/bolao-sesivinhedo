begin;

create schema interclasse_private;
revoke all on schema interclasse_private from public;
grant usage on schema interclasse_private to authenticated;

create function interclasse_private.is_support()
returns boolean language sql stable security invoker set search_path = '' as $$
  select coalesce(
    (select auth.jwt())->>'email' = 'suporte@bolao-sesivinhedo.local'
    and (select auth.jwt())->>'sub' = 't8bBaLlPcfYWWw9zRfbeMIoZzcM2'
    and (select auth.jwt())->>'aud' = 'bolao-sesivinhedo'
    and (select auth.jwt())->>'iss' = 'https://securetoken.google.com/bolao-sesivinhedo', false);
$$;
revoke all on function interclasse_private.is_support() from public, anon;
grant execute on function interclasse_private.is_support() to authenticated;

create table public.interclasse_state (
  id integer primary key check (id = 1),
  revision bigint not null default 0 check (revision >= 0),
  updated_at timestamptz not null default now()
);
insert into public.interclasse_state (id) values (1);

create table public.interclasse_documents (
  key text collate "C" primary key check (key ~ '^[0-9a-f]+$'),
  path text not null unique,
  value text not null check (jsonb_typeof(value::jsonb) = 'object'),
  revision bigint not null default 0,
  check (key = encode(convert_to(path, 'UTF8'), 'hex'))
);
create index interclasse_documents_revision_idx on public.interclasse_documents (revision);
create table public.interclasse_deleted_documents (
  key text collate "C" primary key,
  revision bigint not null
);
create index interclasse_deleted_revision_idx on public.interclasse_deleted_documents (revision);

alter table public.interclasse_state enable row level security;
alter table public.interclasse_documents enable row level security;
alter table public.interclasse_deleted_documents enable row level security;
create policy support_only on public.interclasse_state to authenticated
  using ((select interclasse_private.is_support())) with check ((select interclasse_private.is_support()));
create policy support_only on public.interclasse_documents to authenticated
  using ((select interclasse_private.is_support())) with check ((select interclasse_private.is_support()));
create policy support_only on public.interclasse_deleted_documents to authenticated
  using ((select interclasse_private.is_support())) with check ((select interclasse_private.is_support()));
revoke all on public.interclasse_state, public.interclasse_documents, public.interclasse_deleted_documents from public, anon, authenticated;
grant select, update on public.interclasse_state to authenticated;
grant select, insert, update, delete on public.interclasse_documents, public.interclasse_deleted_documents to authenticated;

create function public.interclasse_read_documents(
  p_keys text[] default null, p_prefix text default null,
  p_since bigint default null, p_expected bigint default null
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare current_revision bigint; items jsonb; removed jsonb;
begin
  select revision into current_revision from public.interclasse_state where id = 1;
  if current_revision is null then raise insufficient_privilege using message = 'Acesso exclusivo da conta Suporte'; end if;
  if p_expected is not null and p_expected <> current_revision then return jsonb_build_object('conflict', true); end if;
  select coalesce(jsonb_object_agg(d.key, jsonb_build_object('path', d.path, 'value', d.value)), '{}'::jsonb)
    into items from public.interclasse_documents d
    where (p_keys is null or d.key = any(p_keys))
      and (p_prefix is null or (d.key >= p_prefix and d.key < p_prefix || 'g'))
      and (p_since is null or d.revision > p_since);
  select coalesce(jsonb_agg(d.key), '[]'::jsonb) into removed
    from public.interclasse_deleted_documents d where p_since is not null and d.revision > p_since;
  return jsonb_build_object('etag', current_revision::text, 'value', items, 'deleted', removed, 'incremental', p_since is not null);
end;
$$;

create function public.interclasse_commit_documents(p_expected bigint, p_changes jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare current_revision bigint; next_revision bigint; item jsonb;
begin
  if p_expected is null or jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) > 500 then
    raise invalid_parameter_value using message = 'Transação inválida';
  end if;
  select revision into current_revision from public.interclasse_state where id = 1 for update;
  if current_revision is null then raise insufficient_privilege using message = 'Acesso exclusivo da conta Suporte'; end if;
  if current_revision <> p_expected then return jsonb_build_object('conflict', true); end if;
  if jsonb_array_length(p_changes) = 0 then return jsonb_build_object('etag', current_revision::text); end if;
  next_revision := current_revision + 1;
  for item in select * from jsonb_array_elements(p_changes) loop
    if coalesce((item->>'deleted')::boolean, false) then
      delete from public.interclasse_documents where key = item->>'key';
      insert into public.interclasse_deleted_documents (key, revision) values (item->>'key', next_revision)
        on conflict (key) do update set revision = excluded.revision;
    else
      insert into public.interclasse_documents (key, path, value, revision)
        values (item->>'key', item->>'path', item->>'value', next_revision)
        on conflict (key) do update set path = excluded.path, value = excluded.value, revision = excluded.revision;
      delete from public.interclasse_deleted_documents where key = item->>'key';
    end if;
  end loop;
  update public.interclasse_state set revision = next_revision, updated_at = now() where id = 1;
  return jsonb_build_object('etag', next_revision::text);
end;
$$;
revoke all on function public.interclasse_read_documents(text[], text, bigint, bigint) from public, anon;
revoke all on function public.interclasse_commit_documents(bigint, jsonb) from public, anon;
grant execute on function public.interclasse_read_documents(text[], text, bigint, bigint) to authenticated;
grant execute on function public.interclasse_commit_documents(bigint, jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
