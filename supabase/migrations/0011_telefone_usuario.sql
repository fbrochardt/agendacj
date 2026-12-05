-- Telefone dos usuários (editável pelos administradores em Equipe) e no webhook de lembrete.
alter table public.profiles add column if not exists phone text;

create or replace function public.send_appointment_reminders()
returns integer
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  r record;
  n integer := 0;
  tz text;
  cfg record;
begin
  select webhook_url, enabled into cfg from automations where key = 'lembrete_agendamento';
  if cfg is null or not cfg.enabled then
    return 0;
  end if;

  for r in
    select ap.*, ag.name as agenda_name,
           o.name as owner_name, o.email as owner_email, o.phone as owner_phone, o.timezone as owner_tz,
           c.name as creator_name, c.email as creator_email, c.phone as creator_phone
    from appointments ap
    join agendas ag on ag.id = ap.agenda_id
    left join profiles o on o.id = ag.owner_id
    left join profiles c on c.id = ap.created_by
    where ap.status = 'confirmed'
      and ap.reminder_sent_at is null
      and ap.start_at > now()
      and ap.start_at <= now() + interval '10 minutes'
    for update of ap skip locked
  loop
    tz := coalesce(r.owner_tz, 'America/Recife');
    perform net.http_post(
      url := cfg.webhook_url,
      headers := '{"Content-Type": "application/json"}'::jsonb,
      body := jsonb_build_object(
        'evento', 'lembrete_agendamento',
        'teste', false,
        'minutos_para_comecar', greatest(0, ceil(extract(epoch from (r.start_at - now())) / 60))::int,
        'agendamento', jsonb_build_object(
          'id', r.id,
          'titulo', r.title,
          'inicio', r.start_at,
          'fim', r.end_at,
          'data', to_char(r.start_at at time zone tz, 'DD/MM/YYYY'),
          'hora_inicio', to_char(r.start_at at time zone tz, 'HH24:MI'),
          'hora_fim', to_char(r.end_at at time zone tz, 'HH24:MI'),
          'fuso', tz,
          'observacoes', r.notes,
          'link_meet', r.meet_url
        ),
        'cliente', jsonb_build_object('nome', r.client_name, 'telefone', r.client_phone, 'email', r.client_email),
        'agenda', jsonb_build_object('id', r.agenda_id, 'nome', r.agenda_name),
        'dono_da_agenda', jsonb_build_object('nome', r.owner_name, 'email', r.owner_email, 'telefone', r.owner_phone),
        'agendado_por', jsonb_build_object('nome', r.creator_name, 'email', r.creator_email, 'telefone', r.creator_phone)
      ),
      timeout_milliseconds := 10000
    );
    update appointments set reminder_sent_at = now() where id = r.id;
    n := n + 1;
  end loop;

  if n > 0 then
    update automations set last_sent_at = now() where key = 'lembrete_agendamento';
  end if;
  return n;
end $$;

revoke all on function public.send_appointment_reminders() from public, anon, authenticated;

