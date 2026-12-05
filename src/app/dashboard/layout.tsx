import Link from "next/link";
import AppointmentAlerts from "@/components/appointment-alerts";
import { requireUser } from "@/lib/auth";
import { signOut } from "./actions";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { profile } = await requireUser();
  // Usuários veem só Agendamentos, Disponibilidade e Perfil; administradores veem tudo.
  const links =
    profile.role === "admin"
      ? [
          { href: "/dashboard", label: "Agendamentos" },
          { href: "/dashboard/event-types", label: "Tipos de evento" },
          { href: "/dashboard/availability", label: "Disponibilidade" },
          { href: "/dashboard/agendas", label: "Agendas da equipe" },
          { href: "/dashboard/calendars", label: "Google e Apple" },
          { href: "/dashboard/team", label: "Equipe" },
          { href: "/dashboard/reports", label: "Relatórios" },
          { href: "/dashboard/automations", label: "Automações" },
          { href: "/dashboard/settings", label: "Perfil" },
        ]
      : [
          { href: "/dashboard", label: "Agendamentos" },
          { href: "/dashboard/availability", label: "Disponibilidade" },
          // SDR vê o próprio relatório.
          ...(profile.job === "sdr" ? [{ href: "/dashboard/reports", label: "Meu relatório" }] : []),
          { href: "/dashboard/settings", label: "Perfil" },
        ];
  return (
    <div className="mx-auto flex min-h-screen max-w-6xl flex-col md:flex-row">
      <aside className="shrink-0 print:hidden border-b border-neutral-200 px-4 py-4 md:w-56 md:border-b-0 md:border-r md:py-8">
        <div className="mb-4 flex items-center justify-between md:block">
          <div>
            <p className="text-sm font-semibold">{profile.name}</p>
            <Link href={`/${profile.username}`} target="_blank" className="text-xs text-neutral-500 hover:text-neutral-900">
              /{profile.username} ↗
            </Link>
          </div>
        </div>
        <nav className="-mx-1 flex gap-1 overflow-x-auto md:flex-col">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="whitespace-nowrap rounded-md px-2.5 py-1.5 text-sm text-neutral-700 hover:bg-neutral-200/70 hover:text-neutral-900"
            >
              {l.label}
            </Link>
          ))}
          <form action={signOut}>
            <button className="w-full cursor-pointer whitespace-nowrap rounded-md px-2.5 py-1.5 text-left text-sm text-neutral-500 hover:bg-neutral-200/70">
              Sair
            </button>
          </form>
        </nav>
        <AppointmentAlerts />
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 md:px-10 md:py-8 print:p-0">{children}</main>
    </div>
  );
}
