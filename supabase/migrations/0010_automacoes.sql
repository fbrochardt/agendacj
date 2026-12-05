-- Área "Automações": webhooks configuráveis, com liga/desliga e teste.
create table if not exists public.automations (
  key text primary key,
  name text not null,
  description text,
  webhook_url text not null,
  enabled boolean not null default true,
  last_sent_at timestamptz,
  last_test_at timestamptz,
  last_test_status text,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
alter table public.automations enable row level security; -- acesso só pelo servidor (service role)

insert into public.automations (key, name, description, webhook_url)
values (
  'lembrete_agendamento',
  'Lembrete 10 minutos antes',
  'Envia os dados do agendamento confirmado 10 minutos antes do horário marcado.',
  'https://n8n-api.cjconsultoria.cloud/webhook/lembreteagenda'
) on conflict (key) do nothing;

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
        'dono_da_agenda', jsonb_build_object('nome', r.owner_name, 'email', r.owner_email),
        'agendado_por', jsonb_build_object('nome', r.creator_name, 'email', r.creator_email)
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
