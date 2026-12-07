-- Automação "Sem desfecho": 2 horas depois do horário marcado, se o agendamento continua
-- só "confirmado" (ninguém marcou Concluído, No Show nem reagendou), envia um webhook.
alter table public.appointments add column if not exists overdue_sent_at timestamptz;

-- Reagendou: os dois avisos voltam a valer para o novo horário.
create or replace function public.reset_reminder_on_reschedule()
returns trigger language plpgsql as $$
begin
  if new.start_at is distinct from old.start_at then
    new.reminder_sent_at := null;
    new.overdue_sent_at := null;
  end if;
  return new;
end $$;

insert into public.automations (key, name, description, webhook_url)
values (
  'agendamento_sem_desfecho',
  'Agendamento sem desfecho (2h depois)',
  'Envia os dados do agendamento quando já se passaram 2 horas do horário marcado e ninguém marcou Concluído, No Show nem reagendou.',
  'https://n8n-api.cjconsultoria.cloud/webhook/attagenda'
) on conflict (key) do nothing;

-- Os que já passaram antes desta automação existir não disparam (evita uma enxurrada de avisos antigos).
update public.appointments set overdue_sent_at = now()
where overdue_sent_at is null and start_at + interval '2 hours' <= now();

create or replace function public.send_overdue_appointment_webhooks()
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
  select webhook_url, enabled into cfg from automations where key = 'agendamento_sem_desfecho';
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
      and ap.overdue_sent_at is null
      and ap.start_at + interval '2 hours' <= now()
      and ap.start_at > now() - interval '3 days'
    for update of ap skip locked
  loop
    tz := coalesce(r.owner_tz, 'America/Recife');
    perform net.http_post(
      url := cfg.webhook_url,
      headers := '{"Content-Type": "application/json"}'::jsonb,
      body := jsonb_build_object(
        'evento', 'agendamento_sem_desfecho',
        'teste', false,
        'horas_desde_o_inicio', round((extract(epoch from (now() - r.start_at)) / 3600)::numeric, 1),
        'agendamento', jsonb_build_object(
          'id', r.id,
          'titulo', r.title,
          'situacao', r.status,
          'situacao_descricao', 'Sem desfecho',
          'inicio', r.start_at,
          'fim', r.end_at,
          'data', to_char(r.start_at at time zone tz, 'DD/MM/YYYY'),
          'hora_inicio', to_char(r.start_at at time zone tz, 'HH24:MI'),
          'hora_fim', to_char(r.end_at at time zone tz, 'HH24:MI'),
          'fuso', tz,
          'observacoes', r.notes,
          'link_meet', r.meet_url,
          'criado_em', r.created_at
        ),
        'cliente', jsonb_build_object('nome', r.client_name, 'telefone', r.client_phone, 'email', r.client_email),
        'agenda', jsonb_build_object('id', r.agenda_id, 'nome', r.agenda_name),
        'dono_da_agenda', jsonb_build_object('nome', r.owner_name, 'email', r.owner_email, 'telefone', r.owner_phone),
        'agendado_por', jsonb_build_object('nome', r.creator_name, 'email', r.creator_email, 'telefone', r.creator_phone)
      ),
      timeout_milliseconds := 10000
    );
    update appointments set overdue_sent_at = now() where id = r.id;
    n := n + 1;
  end loop;

  if n > 0 then
    update automations set last_sent_at = now() where key = 'agendamento_sem_desfecho';
  end if;
  return n;
end $$;

revoke all on function public.send_overdue_appointment_webhooks() from public, anon, authenticated;

select cron.unschedule('agendamento-sem-desfecho') where exists (select 1 from cron.job where jobname = 'agendamento-sem-desfecho');
select cron.schedule('agendamento-sem-desfecho', '* * * * *', 'select public.send_overdue_appointment_webhooks()');
