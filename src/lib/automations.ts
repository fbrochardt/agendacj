import "server-only";
import { DateTime } from "luxon";
import { admin } from "./supabase/admin";

export type Automation = {
  key: string;
  name: string;
  description: string | null;
  webhook_url: string;
  enabled: boolean;
  last_sent_at: string | null;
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
  return { evento: key, teste: true };
}
