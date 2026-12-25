"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ArrowRight } from "lucide-react";
import { Notice } from "@/components/ui/client";
import { Spinner } from "@/components/ui";

/** Demo mode only: one button per role, instead of an email and password. */
export function DemoRoles({ roles }: { roles: string[] }) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function enter(role: string) {
    setPending(role);
    setError(null);
    try {
      const res = await fetch("/api/auth/demo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? t("errors.network"));
      router.replace(data.redirect);
      router.refresh();
    } catch (err) {
      setError(err instanceof TypeError ? t("errors.network") : (err as Error).message);
      setPending(null);
    }
  }

  return (
    <div className="space-y-4">
      <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border-strong">
        {roles.map((role) => (
          <li key={role}>
            <button
              type="button"
              onClick={() => enter(role)}
              disabled={pending !== null}
              aria-busy={pending === role}
              className="group flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-brand-soft focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand disabled:opacity-60"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-brand">{t(`demo.roles.${role}.name`)}</span>
                <span className="block text-xs text-muted">{t(`demo.roles.${role}.body`)}</span>
              </span>
              {pending === role ? <Spinner className="size-4" /> : <ArrowRight className="size-4 shrink-0 text-muted group-hover:text-brand" aria-hidden />}
            </button>
          </li>
        ))}
      </ul>
      {error && <Notice tone="error">{error}</Notice>}
      <p className="text-xs text-muted">{t("demo.note")}</p>
    </div>
  );
}
