import { countByType, sample, verifiedShare } from "@/lib/sample";

const typeLabel: Record<string, string> = {
  prior_work: "Prior work",
};

function label(type: string): string {
  return typeLabel[type] ?? type.charAt(0).toUpperCase() + type.slice(1);
}

export default function Home() {
  const gist = sample.nodes.find((n) => n.id === sample.root_id);
  const quote = gist?.spans?.[0];
  const stats = [
    { name: "Nodes", value: sample.nodes.length },
    { name: "Edges", value: sample.edges.length },
    { name: "Verified", value: `${Math.round(verifiedShare(sample) * 100)}%` },
    { name: "Contributions", value: sample.nodes.filter((n) => n.contribution).length },
  ];

  return (
    <div className="mx-auto max-w-5xl px-6">
      <header className="flex items-center justify-between border-b border-line py-5">
        <span className="font-mono text-lg text-ink">paprish</span>
        <span className="eyebrow">M0 foundation</span>
      </header>

      <main className="py-16">
        <p className="eyebrow">Sample PaperGraph v{sample.schema_version}</p>
        <h1 className="mt-3 text-4xl leading-tight">{sample.paper.title}</h1>
        <p className="mt-2 text-muted">
          {(sample.paper.authors ?? []).slice(0, 3).join(", ")} and others, {sample.paper.venue}{" "}
          {sample.paper.year}
        </p>

        {gist && (
          <section className="mt-12 max-w-[70ch]">
            <p className="eyebrow">Gist</p>
            <p className="mt-3 text-xl text-emphasis">{gist.label}</p>
            {quote && (
              <figure className="mt-6 border-l-2 border-accent pl-4">
                <blockquote className="quote text-lg leading-relaxed">{quote.quote}</blockquote>
                <figcaption className="eyebrow mt-2">
                  Page {quote.page}
                  {quote.section ? `, ${quote.section}` : ""}
                </figcaption>
              </figure>
            )}
          </section>
        )}

        <dl className="mt-16 grid grid-cols-2 border-t border-line md:grid-cols-4">
          {stats.map((s) => (
            <div key={s.name} className="border-b border-line py-6 pr-6">
              <dt className="eyebrow">{s.name}</dt>
              <dd className="mt-2 font-mono text-3xl text-ink">{s.value}</dd>
            </div>
          ))}
        </dl>

        <section className="mt-16">
          <h2 className="text-xl">Node types</h2>
          <ul className="mt-4 divide-y divide-line border-y border-line">
            {countByType(sample).map(([type, count]) => (
              <li key={type} className="flex justify-between py-3">
                <span className="text-emphasis">{label(type)}</span>
                <span className="font-mono text-muted">{count}</span>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
