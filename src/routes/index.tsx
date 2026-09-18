import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { MatchPage } from "@/components/match/MatchPage";
import { Catalog, MixCalculator } from "@/components/match/CatalogAndMix";
import { RequireAuth } from "@/lib/auth";

const TITLE = "Product Match — Chemical Dynamics";
const DESCRIPTION =
  "Show a competitor's fertilizer label and see which Chemical Dynamics liquid nutritionals replace it, with fit scores, rate equivalence, catalog and tank-mix calculator.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Index,
});

type Tab = "match" | "catalog" | "mix";

const TABS: [Tab, string][] = [
  ["match", "Match a competitor"],
  ["catalog", "Product catalog"],
  ["mix", "Mix calculator"],
];

function Index() {
  return (
    <RequireAuth>
      <ProductMatch />
    </RequireAuth>
  );
}

function ProductMatch() {
  const [tab, setTab] = useState<Tab>("match");

  return (
    <div className="mx-auto max-w-6xl px-5 pb-16">
      <nav role="tablist" className="flex overflow-x-auto border-b border-line">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`-mb-px border-b-[3px] px-4 pt-3.5 pb-3 font-bold whitespace-nowrap ${
              tab === key ? "border-cdi text-cdi" : "border-transparent text-ink-2"
            }`}
          >
            {label}
          </button>
        ))}
      </nav>
      <main className="pt-5">
        {tab === "match" && <MatchPage />}
        {tab === "catalog" && <Catalog />}
        {tab === "mix" && <MixCalculator />}
      </main>
      <p className="mt-10 border-t border-line pt-3 text-xs text-ink-3">
        Chemical Dynamics, Inc. · Plant City, FL · 813-752-4950. Values from product labels —
        always read and follow the label. Rate equivalence is a nutrient-load calculation, not
        a recommendation.
      </p>
    </div>
  );
}
