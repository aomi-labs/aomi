const nodes = [
  [0, 520],
  [190, 560],
  [285, 250],
  [490, 109],
  [785, 530],
  [930, 625],
  [1050, 255],
  [1200, 300],
];

export function OnboardingAmbient({
  index,
  ticker,
}: {
  index: number;
  ticker: readonly string[];
}) {
  const facts = [...new Set(ticker.filter(Boolean))];
  const line = facts.length ? facts.join("  ·  ") + "  ·  " : "";
  // Two identical runs loop without a jump. Fill wide windows even with few facts.
  const run = line && line.repeat(Math.ceil(320 / line.length));
  return (
    <div
      aria-hidden="true"
      className="aomi-ambient"
      data-environment={index === 0 ? "market" : index % 2 ? "liquid" : "minimal"}
      style={{ backgroundPosition: `${-index * 6}px ${index * 2}px` }}
    >
      {run && (
        <div className="aomi-market">
          {[0, 1].map((row) => (
            <div className="aomi-tape" key={row}>
              {run}
              {run}
            </div>
          ))}
        </div>
      )}
      <div
        className="aomi-horizon"
        style={{ transform: `translateX(${((index * 7) % 17) - 8}%)` }}
      >
        <svg
          className="aomi-curves"
          viewBox="0 0 1200 800"
          preserveAspectRatio="none"
          fill="none"
          stroke="currentColor"
        >
          {[0, 1, 2].map((i) => (
            <path
              key={i}
              transform={`translate(0 ${i * 34})`}
              d="M0 460 Q130 90 240 235 T470 370 T710 310 T970 480 T1200 130"
            />
          ))}
        </svg>
        <div className="aomi-orbits" />
        <svg
          className="aomi-links"
          viewBox="0 0 1200 800"
          preserveAspectRatio="xMidYMid slice"
          fill="currentColor"
        >
          {nodes.map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r={5} />
          ))}
          <polyline
            points={nodes.join(" ")}
            fill="none"
            stroke="currentColor"
          />
        </svg>
        <div className="aomi-wash" />
      </div>
    </div>
  );
}
