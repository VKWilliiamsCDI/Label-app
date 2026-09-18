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
        <nav className="flex items-center gap-6 text-sm font-medium">
          <span className="hidden border-l border-primary-foreground/30 pl-4 text-[13px] opacity-85 sm:inline">
            Product Match
          </span>
          <a
            href="https://chemicaldynamics.com/find-a-rep"
            className="rounded-sm bg-background px-4 py-2 text-sm font-semibold text-primary transition-opacity hover:opacity-90"
          >
            Find a rep
          </a>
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
            Values come from product labels — always read and follow the label. Rate
            equivalence is a nutrient-load calculation, not a recommendation.
          </p>
        </div>
        <div>
          <p className="text-[11px] tracking-widest uppercase opacity-60">Need a hand?</p>
          <p className="mt-3 text-sm opacity-70">
            Your rep can confirm rates, tank-mix order, and availability for your account.
          </p>
        </div>
      </div>
    </footer>
  );
}
