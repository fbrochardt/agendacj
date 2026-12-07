import "server-only";
import { DateTime } from "luxon";
import { APPOINTMENT_WEBHOOK_KEY, buildAppointmentPayload } from "./appointment-webhook";
import { admin } from "./supabase/admin";

export type Automation = {
  key: string;
  name: string;
  description: string | null;
  webhook_url: string;
  enabled: boolean;
  last_sent_at: string | null;
  last_sent_status: string | null;
  last_test_at: string | null;
  last_test_status: string | null;
};

export async function listAutomations(): Promise<Automation[]> {
  const { data, error } = await admin().from("automations").select("*").order("name");
  if (error) throw new Error(error.message);
  return (data ?? []) as Automation[];
}

/** Exemplo com dados fictícios, no mesmo formato do envio real, marcado com "teste": true. */
export function samplePayload(key: string, zone: string) {
  const start = DateTime.now().setZone(zone).plus({ minutes: 10 }).startOf("minute");
  const end = start.plus({ minutes: 30 });
  if (key === "lembrete_agendamento") {
    return {
      evento: "lembrete_agendamento",
      teste: true,
      minutos_para_comecar: 10,
      agendamento: {
        id: "00000000-0000-0000-0000-000000000000",
        titulo: "Reunião de teste",
        inicio: start.toUTC().toISO(),
        fim: end.toUTC().toISO(),
        data: start.toFormat("dd/LL/yyyy"),
        hora_inicio: start.toFormat("HH:mm"),
        hora_fim: end.toFormat("HH:mm"),
        fuso: zone,
        observacoes: "Envio de teste feito pela área Automações.",
        link_meet: "https://meet.google.com/aaa-bbbb-ccc",
      },
      cliente: { nome: "Cliente Teste", telefone: "5500000000000", email: "cliente.teste@example.com" },
      agenda: { id: "00000000-0000-0000-0000-000000000000", nome: "Agenda de teste" },
      dono_da_agenda: { nome: "Vendedor Teste", email: "vendedor.teste@example.com", telefone: "5500000000001" },
      agendado_por: { nome: "SDR Teste", email: "sdr.teste@example.com", telefone: "5500000000002" },
    };
  }
  if (key === "agendamento_sem_desfecho") {
    const past = DateTime.now().setZone(zone).minus({ hours: 2 }).startOf("minute");
    return {
      evento: "agendamento_sem_desfecho",
      teste: true,
      horas_desde_o_inicio: 2,
      agendamento: {
        id: "00000000-0000-0000-0000-000000000000",
        titulo: "Reunião de teste",
        situacao: "confirmed",
        situacao_descricao: "Sem desfecho",
        inicio: past.toUTC().toISO(),
        fim: past.plus({ minutes: 30 }).toUTC().toISO(),
        data: past.toFormat("dd/LL/yyyy"),
        hora_inicio: past.toFormat("HH:mm"),
        hora_fim: past.plus({ minutes: 30 }).toFormat("HH:mm"),
        fuso: zone,
        observacoes: "Envio de teste feito pela área Automações.",
        link_meet: "https://meet.google.com/aaa-bbbb-ccc",
        criado_em: past.minus({ days: 1 }).toUTC().toISO(),
      },
      cliente: { nome: "Cliente Teste", telefone: "5500000000000", email: "cliente.teste@example.com" },
      agenda: { id: "00000000-0000-0000-0000-000000000000", nome: "Agenda de teste" },
      dono_da_agenda: { nome: "Vendedor Teste", email: "vendedor.teste@example.com", telefone: "5500000000001" },
      agendado_por: { nome: "SDR Teste", email: "sdr.teste@example.com", telefone: "5500000000002" },
    };
  }
  if (key === APPOINTMENT_WEBHOOK_KEY) {
    const fake = (n: number, nome: string, job: "vendedor" | "sdr" | null, role: "admin" | "member") => ({
      id: `00000000-0000-0000-0000-00000000000${n}`, name: nome, email: `teste${n}@example.com`,
      phone: `550000000000${n}`, job, role,
    });
    const sdr = fake(2, "SDR Teste", "sdr", "member");
    return buildAppointmentPayload({
      action: "created",
      test: true,
      zone,
      a: {
        id: "00000000-0000-0000-0000-000000000000", title: "Reunião de teste",
        start_at: start.toUTC().toISO()!, end_at: end.toUTC().toISO()!,
        notes: "Envio de teste feito pela área Automações.", status: "confirmed",
        client_name: "Cliente Teste", client_phone: "5500000000000", client_email: "cliente.teste@example.com",
        meet_url: "https://meet.google.com/aaa-bbbb-ccc", wants_meet: true, google_event_id: "teste",
        google_sync_error: null, created_at: new Date().toISOString(), status_changed_at: null,
      },
      agenda: { id: "00000000-0000-0000-0000-000000000000", name: "Agenda de teste" },
      owner: fake(1, "Vendedor Teste", "vendedor", "member"),
      creator: sdr,
      actor: sdr,
      statusChangedBy: null,
    });
  }
  return { evento: key, teste: true };
}
