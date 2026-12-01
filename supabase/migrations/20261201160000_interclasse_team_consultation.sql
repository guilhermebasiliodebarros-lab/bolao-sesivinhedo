begin;

create table interclasse_private.consultation_access (
  id boolean primary key default true check (id),
  token uuid not null default gen_random_uuid()
);
revoke all on interclasse_private.consultation_access from public, anon, authenticated;
insert into interclasse_private.consultation_access default values;

create function public.interclasse_consultation_link()
returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if not interclasse_private.is_support() then
    raise insufficient_privilege using message = 'Acesso exclusivo da conta Suporte';
  end if;
  return (select token from interclasse_private.consultation_access where id);
end;
$$;

create function public.interclasse_read_consultation(p_token uuid, p_since bigint default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare current_revision bigint;
begin
  if not exists (select 1 from interclasse_private.consultation_access where id and token = p_token) then
    raise insufficient_privilege using message = 'Link de consulta inválido';
  end if;

  select revision into current_revision from public.interclasse_state where id = 1;
  if current_revision = p_since then
    return jsonb_build_object('revision', current_revision::text);
  end if;

  -- Only top-level competition records and the fields used by the consultation screens.
  return (
    with documents as (
      select split_part(path, '/', 1) as collection, split_part(path, '/', 2) as id, value::jsonb as data
      from public.interclasse_documents
      where path ~ '^(games|sports|teams)/[^/]+$'
    ), fields(collection, keys) as (
      values
        ('games', array[
          'sportId', 'esporteId', 'esporteNome', 'sportName', 'nomeEsporte',
          'fase', 'phase', 'rodada', 'round', 'turno', 'shift', 'timeA', 'teamA', 'timeB', 'teamB',
          'dataHora', 'dateTime', 'status', 'liveStatus', 'matchCondition', 'walkoverWinner',
          'placarA', 'placarB', 'finalScoreA', 'finalScoreB', 'liveScoreA', 'liveScoreB', 'eventsAdjusted',
          'scoringMode', 'winPoints', 'drawPoints', 'lossPoints', 'venue', 'venueArea', 'durationMinutes', 'vestA', 'vestB',
          'teamIdA', 'teamIdB', 'turmaA', 'turmaB', 'tournamentId', 'tournamentName', 'nomeTorneio', 'groupName',
          'stageType', 'seedLabelA', 'seedLabelB', 'sourceGameIdA', 'sourceGameIdB'
        ]),
        ('sports', array['nome', 'name', 'scoringMode', 'winPoints', 'drawPoints', 'lossPoints', 'regulationRevision', 'regulationUpdatedAt']),
        ('teams', array['nome', 'name', 'teamName', 'sportId', 'esporteId', 'turma', 'turno'])
    ), projected as (
      select d.collection, d.id,
        jsonb_build_object('id', d.id) || coalesce((
          select jsonb_object_agg(key, case when jsonb_typeof(value) = 'object'
            then jsonb_build_object('__interclasseTimestamp', value->'__interclasseTimestamp') else value end)
          from jsonb_each(d.data)
          where key = any(f.keys) and (
            jsonb_typeof(value) in ('string', 'number', 'boolean', 'null')
            or (key in ('dataHora', 'dateTime', 'regulationUpdatedAt') and jsonb_typeof(value->'__interclasseTimestamp') = 'number')
          )
        ), '{}'::jsonb) || case d.collection
          when 'games' then jsonb_build_object(
            'scorerStats', coalesce((
              select jsonb_agg(jsonb_build_object(
                'side', stat->>'side', 'total', stat->'total',
                'playerName', split_part(btrim(regexp_replace(stat->>'playerName', '[[:space:]]+', ' ', 'g')), ' ', 1),
                'playerId', md5(p_token::text || ':' || (stat->>'playerId'))
              ))
              from jsonb_array_elements(case when jsonb_typeof(d.data->'scorerStats') = 'array' then d.data->'scorerStats' else '[]'::jsonb end) as stat
              where stat->>'side' in ('A', 'B') and jsonb_typeof(stat->'total') = 'number'
                and jsonb_typeof(stat->'playerId') = 'string' and jsonb_typeof(stat->'playerName') = 'string'
            ), '[]'::jsonb),
            'setScores', coalesce((
              select jsonb_agg(jsonb_build_object('a', partial->'a', 'b', partial->'b') order by position)
              from jsonb_array_elements(case when jsonb_typeof(d.data->'setScores') = 'array' then d.data->'setScores' else '[]'::jsonb end)
                with ordinality as sets(partial, position)
              where jsonb_typeof(partial->'a') = 'number' and jsonb_typeof(partial->'b') = 'number'
            ), '[]'::jsonb),
            'currentSet', case when jsonb_typeof(d.data#>'{currentSet,a}') = 'number' and jsonb_typeof(d.data#>'{currentSet,b}') = 'number'
              then jsonb_build_object('a', d.data#>'{currentSet,a}', 'b', d.data#>'{currentSet,b}') end,
            'tieBreak', case when d.data#>>'{tieBreak,method}' in ('penalties', 'extra-time')
              and jsonb_typeof(d.data#>'{tieBreak,scoreA}') = 'number' and jsonb_typeof(d.data#>'{tieBreak,scoreB}') = 'number'
              then jsonb_build_object('method', d.data#>'{tieBreak,method}', 'scoreA', d.data#>'{tieBreak,scoreA}', 'scoreB', d.data#>'{tieBreak,scoreB}') end
          )
          when 'sports' then jsonb_build_object('regulation', coalesce((
            select jsonb_object_agg(key, value)
            from jsonb_each(case when jsonb_typeof(d.data->'regulation') = 'object' then d.data->'regulation' else '{}'::jsonb end)
            where key in ('participation', 'classification', 'tieBreak', 'walkover', 'notes') and jsonb_typeof(value) = 'string'
          ), '{}'::jsonb))
          else '{}'::jsonb
        end as value
      from documents d join fields f using (collection)
      where coalesce(d.data->'deletionPending', 'null'::jsonb) in ('null'::jsonb, 'false'::jsonb)
    )
    select jsonb_build_object('revision', current_revision::text, 'data', jsonb_build_object(
      'games', coalesce(jsonb_agg(value order by id) filter (where collection = 'games'), '[]'::jsonb),
      'sports', coalesce(jsonb_agg(value order by id) filter (where collection = 'sports'), '[]'::jsonb),
      'teams', coalesce(jsonb_agg(value order by id) filter (where collection = 'teams'), '[]'::jsonb)
    )) from projected
  );
end;
$$;

revoke all on function public.interclasse_consultation_link() from public, anon, authenticated;
grant execute on function public.interclasse_consultation_link() to authenticated;
revoke all on function public.interclasse_read_consultation(uuid, bigint) from public, anon, authenticated;
grant execute on function public.interclasse_read_consultation(uuid, bigint) to anon, authenticated;
notify pgrst, 'reload schema';
commit;
