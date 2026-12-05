import { DateTime } from "luxon";
import { Flash, PageHeader, type Search } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { listAutomations } from "@/lib/automations";
import { testAutomation, toggleAutomation } from "./actions";

export const dynamic = "force-dynamic";

export default async function Automations({ searchParams }: { searchParams: Search }) {
  const { profile } = await requireAdmin();
  const sp = await searchParams;
  const items = await listAutomations();
  const fmt = (iso: string | null) =>
    iso ? DateTime.fromISO(iso, { zone: profile.timezone }).setLocale("pt-BR").toFormat("dd/LL/yyyy 'às' HH:mm") : "nunca";

  return (
    <>
      <PageHeader title="Automações" subtitle="Webhooks que o sistema envia automaticamente. Ative, desative ou envie um teste." />
      <Flash {...sp} />

      <section className="space-y-4">
        {items.length === 0 && <p className="card p-6 text-sm text-neutral-500">Nenhuma automação cadastrada.</p>}
        {items.map((a) => (
          <div key={a.key} className="card p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-semibold">{a.name}</p>
                {a.description && <p className="mt-1 text-sm text-neutral-600">{a.description}</p>}
                <p className="mt-2 break-all font-mono text-xs text-neutral-500">POST {a.webhook_url}</p>
              </div>
              <form action={toggleAutomation} className="flex items-center gap-3">
                <input type="hidden" name="key" value={a.key} />
                <input type="hidden" name="enabled" value={a.enabled ? "0" : "1"} />
                <span className={"text-sm font-medium " + (a.enabled ? "text-emerald-700" : "text-neutral-500")}>
                  {a.enabled ? "Ativa" : "Desativada"}
                </span>
                <button
                  role="switch"
                  aria-checked={a.enabled}
                  aria-label={a.enabled ? "Desativar automação" : "Ativar automação"}
                  title={a.enabled ? "Clique para desativar" : "Clique para ativar"}
                  className={
                    "relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors " +
                    (a.enabled ? "bg-emerald-600" : "bg-neutral-300")
                  }
                >
                  <span
                    className={
                      "inline-block size-5 rounded-full bg-white shadow transition-transform " +
                      (a.enabled ? "translate-x-6" : "translate-x-1")
                    }
                  />
                </button>
              </form>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-100 pt-4">
              <div className="space-y-0.5 text-xs text-neutral-500">
                <p>
                  Último envio real: {fmt(a.last_sent_at)}
                  {a.last_sent_status ? ` · ${a.last_sent_status}` : ""}
                </p>
                <p>
                  Último teste: {fmt(a.last_test_at)}
                  {a.last_test_status ? ` · ${a.last_test_status}` : ""}
                </p>
              </div>
              <form action={testAutomation}>
                <input type="hidden" name="key" value={a.key} />
                <button className="btn-outline">Enviar Webhook Teste</button>
              </form>
            </div>
            <p className="mt-2 text-xs text-neutral-400">
              O teste usa dados fictícios (cliente &quot;Cliente Teste&quot;) e vai com &quot;teste&quot;: true, para o n8n poder separar.
            </p>
          </div>
        ))}
      </section>
    </>
  );
}
