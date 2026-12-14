import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ReplyChart } from "./index";

const HOUR = 3_600_000;
const START = Date.UTC(2026, 10, 7);

const SAVED: Record<string, unknown> = {
  "out:r1/aave": {
    value: "5.12",
    unit: "apy_pct",
    entity: "package:aomi/aave",
  },
  "out:r1/morpho": {
    value: "0.0468",
    unit: "apy_fraction",
    entity: "package:aomi/morpho",
  },
  // Thirty days of hourly closes, rising a dollar an hour from $2,000.
  "out:h1/price": {
    unit: "series",
    entity: "asset:eth",
    points: Array.from({ length: 721 }, (_, i) => ({
      t: START + i * HOUR,
      c: 2000 + i,
    })),
  },
  "out:h2/ohlc": {
    unit: "series",
    entity: "asset:btc",
    points: Array.from({ length: 6 }, (_, i) => ({
      t: START + i * HOUR,
      o: 94000 + i * 100,
      c: 94100 + i * 100,
      high: 94200 + i * 100,
      low: 93900 + i * 100,
      vol: 300 + i,
    })),
  },
};
const resolve = (id: string) => SAVED[id];
const NAMES: Record<string, string> = {
  "package:aomi/aave": "Aave",
  "package:aomi/morpho": "Morpho",
  "asset:eth": "ETH",
  "asset:usdc": "USDC",
  "asset:btc": "BTC",
};
const label = (id: string) => <span data-ref={id}>{NAMES[id] ?? id}</span>;

const draw = (language: string, ...rows: string[]) =>
  render(
    <ReplyChart
      language={language}
      body={rows.join("\n")}
      label={label}
      resolve={resolve}
    />,
  );

describe("ReplyChart", () => {
  it("renders nothing for another fence and one plain line for a bad chart", () => {
    expect(draw("mermaid", "flowchart LR").container.innerHTML).toBe("");
    draw("chart bar apy", "Aave | out:gone", "Target | 4");
    expect(screen.getByText("Chart unavailable")).toBeTruthy();
    expect(document.querySelector("figure")).toBeNull();
  });

  it("compares APYs and adds the yearly estimate only with a principal", () => {
    const rows = [
      "package:aomi/aave | out:r1/aave",
      "package:aomi/morpho | out:r1/morpho",
      "My target | 4",
    ];
    const plain = draw("chart bar apy", ...rows);
    expect(screen.queryByRole("radiogroup")).toBeNull();
    plain.unmount();

    draw("chart bar apy principal_usd=5000", ...rows);
    const items = screen.getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "Aave5.12%",
      "Morpho4.68%",
      "My target4.00%",
    ]);
    expect(
      items[0]!.querySelector("[data-ref='package:aomi/aave']"),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: "Yearly USD" }));
    expect(screen.getByText("One year on $5,000")).toBeTruthy();
    expect(
      screen.getAllByRole("listitem").map((item) => item.textContent),
    ).toEqual(["Aave$256", "Morpho$234", "My target$200"]);
    expect(screen.getByText(/constant APY/)).toBeTruthy();
  });

  it("shows each part of a pie as text and reads the pointed slice", () => {
    draw("chart pie usd", "asset:eth | 7500", "asset:usdc | 2500");
    const [eth, usdc] = screen.getAllByRole("listitem");
    expect(eth!.textContent).toBe("ETH75%$7,500");
    expect(usdc!.textContent).toBe("USDC25%$2,500");
    const middle = document.querySelector("[inert]")!;
    expect(middle.textContent).toBe("Total$10,000");

    fireEvent.pointerEnter(usdc!);
    expect(middle.textContent).toBe("USDC25%");
    fireEvent.pointerLeave(usdc!);
    expect(middle.textContent).toBe("Total$10,000");

    // A tap keeps the slice after the pointer is gone.
    fireEvent.click(eth!);
    expect(middle.textContent).toBe("ETH75%");
    expect(eth!.getAttribute("data-active")).toBe("true");
  });

  it("offers only the periods a series covers and reads points by keyboard", () => {
    draw("chart line", "out:h1/price");
    const period = screen.getByRole("radiogroup", { name: "Period" });
    expect(
      within(period)
        .getAllByRole("radio")
        .map((radio) => radio.textContent),
    ).toEqual(["1D", "7D", "30D"]);
    expect(screen.getByText("$2,720")).toBeTruthy();
    expect(screen.getByText("+36.00%")).toBeTruthy();

    const slider = screen.getByRole("slider");
    expect(slider.getAttribute("aria-valuenow")).toBe("720");
    fireEvent.keyDown(slider, { key: "Home" });
    expect(slider.getAttribute("aria-valuetext")).toBe("Nov 7, 00:00, $2,000");
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(slider.getAttribute("aria-valuetext")).toBe("Nov 7, 01:00, $2,001");
    fireEvent.blur(slider);
    expect(slider.getAttribute("aria-valuenow")).toBe("720");

    fireEvent.click(within(period).getByRole("radio", { name: "1D" }));
    expect(slider.getAttribute("aria-valuemax")).toBe("24");
    expect(screen.getByText("+0.89%")).toBeTruthy();
  });

  it("draws entered dates without period controls", () => {
    draw("chart line usd asset:eth", "2026-12-01 | 2810", "2026-12-02 | 2940");
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.getByText("Values entered in the reply")).toBeTruthy();
    expect(screen.getByRole("slider").getAttribute("aria-valuetext")).toBe(
      "Dec 2, $2,940",
    );
  });

  it("reads a candle's open, high, low, close and volume", () => {
    draw("chart candles", "out:h2/ohlc");
    const slider = screen.getByRole("slider");
    expect(slider.getAttribute("aria-valuetext")).toBe(
      "Nov 7, 05:00, O $94,500, H $94,700, L $94,400, C $94,600, Vol 305",
    );
    expect(slider.querySelectorAll("rect")).toHaveLength(12);

    fireEvent.click(screen.getByRole("radio", { name: "Line" }));
    expect(slider.querySelectorAll("rect")).toHaveLength(0);
    expect(slider.getAttribute("aria-valuetext")).toBe("Nov 7, 05:00, $94,600");
  });
});
