import { useAuth } from "@/lib/auth";
import { PARTNER_DASHBOARD_URL, PARTNER_SITE } from "@/lib/supabase";

function AccountControls() {
  const { status, user, staff, signOut } = useAuth();
  if (status === "signed-in" && user) {
    return (
      <>
        {staff && (
          <a href="/insights" className="text-[13px] font-semibold opacity-90 hover:opacity-100">
            Insights
          </a>
        )}
        {staff && (
          <a
            href="/label-studio"
            className="text-[13px] font-semibold opacity-90 hover:opacity-100"
          >
            Label Studio
          </a>
        )}
        <span
          className="hidden max-w-[220px] truncate text-[13px] opacity-85 md:inline"
          title={user.email ?? ""}
        >
          {user.email}
        </span>
        <a
          href={PARTNER_DASHBOARD_URL}
          className="text-[13px] font-semibold opacity-90 hover:opacity-100"
        >
          Partner dashboard
        </a>
        <button
          type="button"
          onClick={() => void signOut()}
          className="rounded-sm bg-background px-4 py-2 text-sm font-semibold text-primary transition-opacity hover:opacity-90"
        >
          Sign out
        </button>
      </>
    );
  }
  return (
    <a
      href={`${PARTNER_SITE}/find-a-rep`}
      className="rounded-sm bg-background px-4 py-2 text-sm font-semibold text-primary transition-opacity hover:opacity-90"
    >
      Find a rep
    </a>
  );
}

export function SiteHeader() {
  return (
    <header className="bg-primary text-primary-foreground">
      <div className="border-b border-primary-foreground/15">
        <div className="mx-auto flex max-w-6xl justify-end gap-6 px-6 py-2 text-[11px] tracking-widest uppercase">
          <span className="opacity-80">1-813-752-4950</span>
          <span className="opacity-80">Plant City, FL</span>
        </div>
      </div>
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-5">
        <a href="/" className="leading-none">
          <span className="block text-xl font-extrabold tracking-tight italic">
            CHEMICAL DYNAMICS
          </span>
          <span className="block text-[10px] tracking-[0.22em] opacity-80 uppercase">
            Liquid Nutritionals Since 1973
          </span>
        </a>
        <nav className="flex flex-wrap items-center gap-4 text-sm font-medium sm:gap-6">
          <span className="hidden border-l border-primary-foreground/30 pl-4 text-[13px] opacity-85 sm:inline">
            Product Match
          </span>
          <AccountControls />
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="bg-foreground px-6 py-14 text-background">
      <div className="mx-auto grid max-w-6xl gap-10 md:grid-cols-3">
        <div>
          <p className="text-lg font-extrabold italic">CHEMICAL DYNAMICS, INC.</p>
          <p className="mt-2 text-sm opacity-70">
            Liquid nutritionals manufactured in Plant City, Florida. Family-owned.
          </p>
          <p className="mt-4 text-sm opacity-70">1-813-752-4950</p>
        </div>
        <div>
          <p className="text-[11px] tracking-widest uppercase opacity-60">Product Match</p>
          <p className="mt-3 text-sm opacity-70">
            Values come from product labels — always read and follow the label. Rate equivalence is
            a nutrient-load calculation, not a recommendation.
          </p>
        </div>
        <div>
          <p className="text-[11px] tracking-widest uppercase opacity-60">Partners</p>
          <p className="mt-3 text-sm opacity-70">
            Product Match is for Chemical Dynamics partners. Manage your account at the{" "}
            <a href={PARTNER_DASHBOARD_URL} className="underline">
              partner dashboard
            </a>
            .
          </p>
        </div>
      </div>
    </footer>
  );
}
