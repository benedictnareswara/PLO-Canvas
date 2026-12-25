/**
 * The sign-in page (the landing page of the site). Left: the login form, or one button per role in
 * demo mode. Right: what the app does, shown with its own chart on example numbers. The right side
 * is hidden on phones so the form stays easy to use. The form itself is in login-form.tsx.
 */
import type { Metadata } from "next";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { BrandLogo } from "@/components/BrandMark";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { formatPct } from "@/components/AtRiskBadge";
import { PloRadar } from "@/components/charts/PloRadar";
import { DEFAULT_THRESHOLD } from "@/lib/obe/engine";
import { explainPlo, neededScore, ploOutlook } from "@/lib/obe/evidence";
import { DEMO_ROLES, isDemo } from "@/lib/demo";
import { DemoRoles } from "./demo-roles";
import { LoginForm } from "./login-form";
import { EXAMPLE_COURSES, EXAMPLE_PLO, EXAMPLE_PLOS, EXAMPLE_VALUES } from "./example";

/** Sets the browser tab title, in the language the visitor chose. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("login");
  return { title: t("title") };
}

/** Builds the whole login screen. Text comes from the translation files (English and Indonesian). */
export default async function LoginPage() {
  const t = await getTranslations();
  const demo = isDemo();
  // The example runs through the real formulas, so the sentence and the chart can't drift from them.
  const value = explainPlo(EXAMPLE_COURSES, EXAMPLE_PLO, DEFAULT_THRESHOLD)!.value;
  const score = neededScore(ploOutlook(EXAMPLE_COURSES, EXAMPLE_PLO)!, DEFAULT_THRESHOLD)!;

  return (
    <div className="flex min-h-dvh flex-col bg-surface lg:grid lg:grid-cols-[minmax(26rem,2fr)_3fr]">
      <div className="flex flex-1 flex-col px-6 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-10">
        <header className="flex items-center justify-between gap-4">
          <BrandLogo className="h-14 sm:h-16" label="The American University of Indonesia" />
          <LanguageSwitcher />
        </header>
        <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
          <p className="text-sm font-bold text-highlight">
            {t("common.appName")} · {t("common.registry")}
          </p>
          <h1 className="mt-2 text-3xl font-bold">{demo ? t("demo.title") : t("login.title")}</h1>
          <p className="mt-1.5 mb-7 text-sm text-muted">{demo ? t("demo.subtitle") : t("login.subtitle")}</p>
          {demo ? (
            <DemoRoles roles={DEMO_ROLES} />
          ) : (
            <Suspense>
              <LoginForm />
            </Suspense>
          )}
        </main>
        <footer className="text-xs text-muted">{t("login.footer")}</footer>
      </div>

      <section className="hidden flex-col justify-center border-l border-border bg-background px-12 py-12 lg:flex xl:px-20">
        <h2 className="max-w-2xl text-3xl leading-[1.15] font-bold text-brand xl:text-4xl">{t("login.heroTitle")}</h2>
        <p className="mt-4 max-w-xl text-base text-muted">{t("login.heroBody")}</p>
        <figure className="mt-8 max-w-2xl rounded-xl border border-border bg-surface p-6 shadow-e1">
          <div className="mb-3 flex items-baseline justify-between gap-4">
            <span className="text-sm font-semibold">{t("login.sampleTitle")}</span>
            <figcaption className="text-xs text-muted">{t("login.sampleCaption")}</figcaption>
          </div>
          <PloRadar plos={EXAMPLE_PLOS} threshold={DEFAULT_THRESHOLD} series={[{ key: "example", label: t("login.sampleStudent"), values: EXAMPLE_VALUES }]} showTable={false} className="mx-auto max-w-[26rem]" />
          <p className="mt-4 border-t border-border pt-4 text-sm">
            {t("login.sampleAnswer", { plo: `PLO ${EXAMPLE_PLO}`, value: formatPct(value, DEFAULT_THRESHOLD), score, target: DEFAULT_THRESHOLD })}
          </p>
        </figure>
      </section>
    </div>
  );
}
