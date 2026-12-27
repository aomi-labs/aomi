import { useEffect, useState } from "react";
import { formatUsd } from "@aomi-labs/client/trace";
import { useOptionalPortfolio } from "@/portfolio/portfolio-context";
import type { Scene } from "./onboarding-scene";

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

/** Recent prices for the scene's asset, read once it is known. */
function usePrices(asset?: string) {
  const history = useOptionalPortfolio()?.history;
  const [read, setRead] = useState<{ asset: string; prices: number[] }>();
  useEffect(() => {
    if (!asset || !history) return;
    let current = true;
    history(asset, "30d").then(
      ({ points }) => {
        if (current) setRead({ asset, prices: points.map(([, usd]) => usd) });
      },
      // Without prices the page keeps its abstract background.
      () => {},
    );
    return () => {
      current = false;
    };
  }, [asset, history]);
  return read && read.asset === asset ? read.prices : undefined;
}

function RouteChart({ from, to }: NonNullable<Scene["route"]>) {
  return (
    <div className="aomi-scene-chart">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        <path className="aomi-scene-fill" d="M12 70C35 8 65 8 88 70Z" />
        <path className="aomi-scene-line" d="M12 70C35 8 65 8 88 70" />
      </svg>
      <span className="aomi-scene-stop type-address" style={{ left: "12%" }}>
        {from}
      </span>
      <span className="aomi-scene-stop type-address" style={{ left: "88%" }}>
        {to}
      </span>
    </div>
  );
}

function PriceChart({ scene }: { scene: Scene }) {
  const prices = usePrices(scene.asset);
  const { liquidation } = scene;
  const latest = prices?.at(-1);
  const near = (value?: number) =>
    !!value && !!latest && value > latest / 2 && value < latest * 2;
  const points =
    prices && prices.length > 1
      ? [...prices, ...(near(scene.now) ? [scene.now!] : [])]
      : undefined;
  const last = points?.at(-1);
  // A dollar figure far from the price is an amount, not a price to watch.
  const level =
    scene.asset && !near(scene.level?.value) ? undefined : scene.level;
  const values = [
    ...(points ?? []),
    ...(level ? [level.value] : []),
    ...(points && liquidation ? [liquidation] : []),
  ];
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  const top = (value: number) =>
    points ? 88 - (76 * (value - low)) / span : 50;
  // The line stops short of the edge so its last value has room.
  const end = 88;
  const line = points
    ?.map(
      (value, i) =>
        `${((end * i) / (points.length - 1)).toFixed(2)} ${top(value).toFixed(2)}`,
    )
    .join("L");
  return (
    <div className="aomi-scene-chart">
      {line && (
        <svg key={scene.asset} viewBox="0 0 100 100" preserveAspectRatio="none">
          <path className="aomi-scene-fill" d={`M${line}L${end} 100L0 100Z`} />
          <path className="aomi-scene-line" pathLength={1} d={`M${line}`} />
        </svg>
      )}
      {level && (
        <span
          className="aomi-scene-level"
          style={{ top: `${top(level.value)}%` }}
        >
          <span className="type-address">{level.label}</span>
        </span>
      )}
      {points && liquidation && (
        <span
          className="aomi-scene-level"
          data-risk
          style={{ top: `${top(liquidation)}%` }}
        >
          <span className="type-address">
            Liquidation · {formatUsd(liquidation)}
          </span>
        </span>
      )}
      {last !== undefined && (
        <span
          className="aomi-scene-end type-address"
          style={{ left: `${end}%`, top: `${top(last)}%` }}
        >
          {formatUsd(last)}
        </span>
      )}
    </div>
  );
}

function SceneChart({ scene }: { scene: Scene }) {
  return scene.route ? (
    <RouteChart {...scene.route} />
  ) : (
    <PriceChart scene={scene} />
  );
}

export function OnboardingAmbient({
  index,
  scene,
}: {
  index: number;
  scene?: Scene;
}) {
  return (
    <div
      aria-hidden="true"
      className="aomi-ambient"
      data-environment={
        index === 0 ? "market" : index % 2 ? "liquid" : "minimal"
      }
      data-volume={index === 0 ? "loud" : index === 1 ? "mid" : "quiet"}
    >
      <div className="aomi-dots" />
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
      </div>
      {scene && <SceneChart scene={scene} />}
    </div>
  );
}
