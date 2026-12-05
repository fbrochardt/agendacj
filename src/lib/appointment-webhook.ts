import "server-only";
import { DateTime } from "luxon";
import { ACTION_LABELS, logActivity, type ActivityAction } from "./activity";
import { syncAppointmentToGoogle } from "./google-sync";
import { admin } from "./supabase/admin";
import { JOB_LABELS, ROLE_LABELS, type Job } from "./types";

export const APPOINTMENT_WEBHOOK_KEY = "agendamento_alterado";

const STATUS_LABELS: Record<string, string> = { confirmed: "Confirmado", completed: "Concluído", cancelled: "No Show" };
const ACTION_TEXT: Record<ActivityAction, string> = {
  created: "criado",
  updated: "editado",
  rescheduled: "reagendado",
  completed: "concluido",
  reopened: "retomado",
  cancelled: "no_show",
};

type Person = { id: string; name: string; email: string; phone: string | null; job: Job | null; role: "admin" | "member" } | null;
const person = (p: Person) =>
  p
    ? {
        id: p.id, nome: p.name, email: p.email, telefone: p.phone,
        funcao: p.job ? JOB_LABELS[p.job] : null, nivel_de_acesso: ROLE_LABELS[p.role],
      }
    : null;

type Row = {
  id: string; title: string; start_at: string; end_at: string; notes: string | null; status: string;
  client_name: string | null; client_phone: string | null; client_email: string | null;
  meet_url: string | null; wants_meet: boolean; google_event_id: string | null; google_sync_error: string | null;
  created_at: string; status_changed_at: string | null;
};

/** Monta o corpo do webhook (também usado no teste, com dados fictícios). */
export function buildAppointmentPayload(x: {
  action: ActivityAction;
  details?: Record<string, unknown>;
  test: boolean;
  a: Row;
  agenda: { id: string; name: string };
  owner: Person;
  creator: Person;
  actor: Person;
  statusChangedBy: Person;
  zone: string;
}) {
  const s = DateTime.fromISO(x.a.start_at, { zone: x.zone });
  const e = DateTime.fromISO(x.a.end_at, { zone: x.zone });
  const local = (iso: unknown) => (typeof iso === "string" ? DateTime.fromISO(iso, { zone: x.zone }).toFormat("dd/LL/yyyy HH:mm") : null);
  return {
    evento: "agendamento_alterado",
    acao: ACTION_TEXT[x.action],
    acao_descricao: `${x.actor?.name ?? "Alguém"} ${ACTION_LABELS[x.action]} o agendamento`,
    teste: x.test,
    data_da_acao: new Date().toISOString(),
    realizado_por: person(x.actor),
    reagendamento:
      x.action === "rescheduled" && x.details
        ? { de: x.details.de ?? null, para: x.details.para ?? null, de_local: local(x.details.de), para_local: local(x.details.para) }
        : null,
    agendamento: {
      id: x.a.id,
      titulo: x.a.title,
      situacao: x.a.status,
      situacao_descricao: STATUS_LABELS[x.a.status] ?? x.a.status,
      inicio: x.a.start_at,
      fim: x.a.end_at,
      data: s.toFormat("dd/LL/yyyy"),
      hora_inicio: s.toFormat("HH:mm"),
      hora_fim: e.toFormat("HH:mm"),
      duracao_min: Math.round(e.diff(s, "minutes").minutes),
      fuso: x.zone,
      observacoes: x.a.notes,
      reuniao_no_meet: x.a.wants_meet,
      link_meet: x.a.meet_url,
      no_google_agenda: Boolean(x.a.google_event_id),
      aviso_google: x.a.google_sync_error,
      criado_em: x.a.created_at,
      situacao_alterada_em: x.a.status_changed_at,
      situacao_alterada_por: person(x.statusChangedBy),
    },
    cliente: { nome: x.a.client_name, telefone: x.a.client_phone, email: x.a.client_email },
    agenda: { id: x.agenda.id, nome: x.agenda.name },
    dono_da_agenda: person(x.owner),
    agendado_por: person(x.creator),
  };
}

export async function postWebhook(url: string, body: unknown): Promise<{ ok: boolean; status: string }> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    const text = (await res.text().catch(() => "")).slice(0, 120);
    return { ok: res.ok, status: `HTTP ${res.status}${text ? ` · ${text}` : ""}` };
  } catch (err) {
    const timeout = err instanceof Error && err.name === "TimeoutError";
    return { ok: false, status: timeout ? "Sem resposta em 8 s" : `Falha: ${err instanceof Error ? err.message : String(err)}` };
  }
}

const PERSON_COLS = "id, name, email, phone, job, role";

/** Envia o webhook de agendamento alterado, se a automação estiver ativa. Nunca lança erro. */
export async function sendAppointmentWebhook(e: {
  appointmentId: string; actorId: string; action: ActivityAction; details?: Record<string, unknown>;
}) {
  try {
    const db = admin();
    const cfg = await db.from("automations").select("webhook_url, enabled").eq("key", APPOINTMENT_WEBHOOK_KEY).maybeSingle();
    if (!cfg.data?.enabled) return;
    const { data: a } = await db.from("appointments").select("*").eq("id", e.appointmentId).maybeSingle();
    if (!a) return;
    const { data: ag } = await db.from("agendas").select("id, name, owner_id").eq("id", a.agenda_id).maybeSingle();
    const ids = [...new Set([ag?.owner_id, a.created_by, e.actorId, a.status_changed_by].filter(Boolean))] as string[];
    const { data: people } = await db.from("profiles").select(`${PERSON_COLS}, timezone`).in("id", ids);
    const byId = new Map((people ?? []).map((p) => [p.id as string, p]));
    const get = (id: string | null | undefined) => (id ? ((byId.get(id) as Person) ?? null) : null);
    const owner = get(ag?.owner_id);
    const zone = (owner && (byId.get(owner.id) as { timezone?: string })?.timezone) || "America/Recife";

    const body = buildAppointmentPayload({
      action: e.action, details: e.details, test: false, a: a as Row,
      agenda: { id: a.agenda_id, name: ag?.name ?? "Agenda removida" },
      owner, creator: get(a.created_by), actor: get(e.actorId), statusChangedBy: get(a.status_changed_by), zone,
    });
    const r = await postWebhook(cfg.data.webhook_url as string, body);
    await db.from("automations")
      .update({ last_sent_at: new Date().toISOString(), last_sent_status: r.status })
      .eq("key", APPOINTMENT_WEBHOOK_KEY);
    if (!r.ok) console.error("webhook agendamento", r.status);
  } catch (err) {
    console.error("webhook agendamento", err);
  }
}

/** Depois de criar/alterar um agendamento: histórico, Google Agenda (gera o Meet) e webhook. */
export async function afterAppointmentChange(e: {
  appointmentId: string; agendaId: string; actorId: string; action: ActivityAction; details?: Record<string, unknown>;
}) {
  await logActivity(e);
  await syncAppointmentToGoogle(e.appointmentId);
  await sendAppointmentWebhook(e);
}
