import { appConfig } from "@/lib/config";

export default function HomePage() {
  const modules = [
    {
      title: "Auth & Tenants",
      branch: "backend/dev1-auth-and-tenants",
      summary: "RS256 JWT, RBAC middleware, Firm → Business → Branch hierarchy",
    },
    {
      title: "Accounting Engine",
      branch: "backend/dev2-accounting-engine",
      summary: "Chart of Accounts, 4 Books, double-entry journal state machine",
    },
    {
      title: "Auth & App Shell",
      branch: "frontend/dev1-auth-and-shell",
      summary: "Login flows, role-adaptive sidebar navigation, branch dashboard",
    },
    {
      title: "Accounting UI",
      branch: "frontend/dev2-accounting-ui",
      summary: "Journal entry forms, Cash/Sales/Petty Cash/Bank ledgers, reports",
    },
  ];

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center px-6 py-16">
      <div className="mb-10 flex items-center justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-[#16181F] px-3 py-1 text-xs font-medium text-emerald-400">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            Development Environment Ready
          </span>
          <h1 className="mt-4 text-3xl font-semibold tracking-tight text-white">
            Book-Keeper Workspace
          </h1>
          <p className="mt-2 text-sm text-white/60">
            Multi-tenant SaaS accounting platform · Base currency{" "}
            <span className="font-mono text-white/80">{appConfig.currency}</span> · Default VAT{" "}
            <span className="font-mono text-white/80">{appConfig.defaultVatPercent}%</span>
          </p>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#16181F] px-4 py-3 text-right">
          <div className="text-xs uppercase tracking-wider text-white/50">API Endpoint</div>
          <div className="mt-1 font-mono text-xs text-white/85">{appConfig.apiUrl}</div>
        </div>
      </div>

      <section className="grid gap-4 sm:grid-cols-2">
        {modules.map((item) => (
          <div
            key={item.branch}
            className="rounded-2xl border border-white/[0.08] bg-[#16181F] p-5 transition hover:border-white/20"
          >
            <h2 className="text-base font-semibold text-white/95">{item.title}</h2>
            <p className="mt-1.5 text-sm text-white/60">{item.summary}</p>
            <div className="mt-4 inline-block rounded-md border border-white/10 bg-[#0D0E12] px-2.5 py-1 font-mono text-xs text-emerald-300">
              {item.branch}
            </div>
          </div>
        ))}
      </section>
    </main>
  );
}
