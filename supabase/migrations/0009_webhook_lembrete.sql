-- Lembrete por webhook (n8n): 10 minutos antes de cada agendamento confirmado,
-- o banco envia um POST com os dados do agendamento. Roda a cada minuto (pg_cron + pg_net).

create extension if not exists pg_net;
create extension if not exists pg_cron;

alter table public.appointments add column if not exists reminder_sent_at timestamptz;

-- Reagendou: o lembrete volta a valer para o novo horário.
create or replace function public.reset_reminder_on_reschedule()
returns trigger language plpgsql as $$
begin
  if new.start_at is distinct from old.start_at then
    new.reminder_sent_at := null;
  end if;
  return new;
end $$;

drop trigger if exists appointments_reset_reminder on public.appointments;
create trigger appointments_reset_reminder
  before update of start_at on public.appointments
  for each row execute function public.reset_reminder_on_reschedule();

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
begin
  for r in
    select ap.*, ag.name as agenda_name,
           o.name as owner_name, o.email as owner_email, o.timezone as owner_tz,
           c.name as creator_name, c.email as creator_email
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
      url := 'https://n8n-api.cjconsultoria.cloud/webhook/lembreteagenda',
      headers := '{"Content-Type": "application/json"}'::jsonb,
      body := jsonb_build_object(
        'evento', 'lembrete_agendamento',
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
        'dono_da_agenda', jsonb_build_object('nome', r.owner_name, 'email', r.owner_email),
        'agendado_por', jsonb_build_object('nome', r.creator_name, 'email', r.creator_email)
      ),
      timeout_milliseconds := 10000
    );
    update appointments set reminder_sent_at = now() where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function public.send_appointment_reminders() from public, anon, authenticated;

select cron.unschedule('lembrete-agenda') where exists (select 1 from cron.job where jobname = 'lembrete-agenda');
select cron.schedule('lembrete-agenda', '* * * * *', 'select public.send_appointment_reminders()');
