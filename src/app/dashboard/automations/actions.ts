"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { samplePayload } from "@/lib/automations";
import { admin } from "@/lib/supabase/admin";

const PATH = "/dashboard/automations";
const go = (key: "ok" | "error", msg: string): never => redirect(`${PATH}?${key}=${encodeURIComponent(msg)}`);
const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

export async function toggleAutomation(fd: FormData) {
  const { profile } = await requireAdmin();
  const key = s(fd, "key");
  const enabled = s(fd, "enabled") === "1";
  const { data, error } = await admin()
    .from("automations")
    .update({ enabled, updated_at: new Date().toISOString(), updated_by: profile.id })
    .eq("key", key)
    .select("name")
    .maybeSingle();
  if (error || !data) go("error", error?.message ?? "Automação não encontrada.");
  go("ok", `${data!.name}: ${enabled ? "ativada" : "desativada"}.`);
}

export async function testAutomation(fd: FormData) {
  const { profile } = await requireAdmin();
  const key = s(fd, "key");
  const db = admin();
  const { data } = await db.from("automations").select("name, webhook_url").eq("key", key).maybeSingle();
  if (!data) go("error", "Automação não encontrada.");

  let status: string;
  let ok = false;
  try {
    const res = await fetch(data!.webhook_url as string, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(samplePayload(key, profile.timezone)),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    ok = res.ok;
    const text = (await res.text().catch(() => "")).slice(0, 120);
    status = `HTTP ${res.status}${text ? ` · ${text}` : ""}`;
  } catch (err) {
    status = err instanceof Error && err.name === "TimeoutError" ? "Sem resposta em 10 s" : `Falha: ${err instanceof Error ? err.message : String(err)}`;
  }
  await db.from("automations").update({ last_test_at: new Date().toISOString(), last_test_status: status }).eq("key", key);
  if (ok) go("ok", `Webhook de teste enviado (${status}).`);
  go("error", `O webhook de teste não foi aceito: ${status}.`);
}
