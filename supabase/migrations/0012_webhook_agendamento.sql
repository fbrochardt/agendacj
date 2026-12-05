-- Webhook enviado sempre que um agendamento é criado, editado, reagendado, concluído, marcado No Show ou retomado.
alter table public.automations add column if not exists last_sent_status text;

insert into public.automations (key, name, description, webhook_url)
values (
  'agendamento_alterado',
  'Agendamento criado ou alterado',
  'Envia todos os dados do agendamento e de quem fez a ação sempre que um agendamento é criado, editado, reagendado, concluído, marcado como No Show ou retomado.',
  'https://n8n-api.cjconsultoria.cloud/webhook/agendamento'
) on conflict (key) do nothing;
