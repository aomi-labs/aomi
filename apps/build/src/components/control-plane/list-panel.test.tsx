import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { filterItems, ListPanel, type ListFilter } from "./list-panel";

type Fruit = { name: string; ripe: boolean; link?: boolean };

const FRUITS: Fruit[] = [
  { name: "Apple", ripe: true, link: true },
  { name: "Banana", ripe: false, link: true },
  { name: "Cherry", ripe: true, link: true },
];

/** Long enough for a search. */
const ORCHARD: Fruit[] = [
  ...FRUITS,
  ...["Damson", "Elder", "Fig", "Grape", "Hazel"].map((name) => ({
    name,
    ripe: false,
  })),
];

const FILTERS: ListFilter<Fruit>[] = [
  { value: "all", label: "All", match: () => true },
  { value: "ripe", label: "Ripe", match: (fruit) => fruit.ripe },
  { value: "green", label: "Green", match: (fruit) => !fruit.ripe },
];

function Fruits(props: Partial<Parameters<typeof ListPanel<Fruit>>[0]>) {
  return (
    <ListPanel<Fruit>
      items={FRUITS}
      itemKey={(fruit) => fruit.name}
      noun="fruit"
      label="Fruits"
      searchText={(fruit) => [fruit.name]}
      filters={FILTERS}
      empty={<p>No fruit yet</p>}
      renderItem={(fruit) =>
        fruit.link ? (
          <a href={`#${fruit.name}`} data-list-row>
            {fruit.name}
          </a>
        ) : (
          <span>{fruit.name}</span>
        )
      }
      {...props}
    />
  );
}

const names = () =>
  within(screen.getByRole("list", { name: "Fruits" }))
    .getAllByRole("listitem")
    .map((item) => item.textContent);

describe("ListPanel", () => {
  it("searches, says when nothing matches, and clears on Escape", () => {
    render(<Fruits items={ORCHARD} />);
    const search = screen.getByRole("textbox", { name: "Search fruits" });
    expect(search).toHaveAttribute("placeholder", "Search 8 fruits");
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("8 fruits");

    fireEvent.change(search, { target: { value: "an" } });
    expect(names()).toEqual(["Banana"]);
    expect(status).toHaveTextContent("1 of 8 fruits");

    fireEvent.change(search, { target: { value: "kiwi" } });
    expect(screen.queryByRole("list", { name: "Fruits" })).toBeNull();
    expect(screen.getByText("No fruits match “kiwi”")).toBeInTheDocument();

    fireEvent.keyDown(search, { key: "Escape" });
    expect(search).toHaveValue("");
    expect(names()).toHaveLength(8);
  });

  it("filters with counts, and searches inside the filter", () => {
    render(<Fruits items={ORCHARD} />);
    const filter = screen.getByRole("radiogroup", { name: "Show fruits" });
    expect(within(filter).getByRole("radio", { name: /All 8/ })).toBeChecked();
    fireEvent.click(within(filter).getByRole("radio", { name: /Ripe 2/ }));
    expect(names()).toEqual(["Apple", "Cherry"]);
    fireEvent.change(screen.getByRole("textbox", { name: "Search fruits" }), {
      target: { value: "banana" },
    });
    expect(screen.getByText("No fruits match “banana”")).toBeInTheDocument();
  });

  it("hides a filter that does not split the list", () => {
    render(<Fruits items={FRUITS.filter((fruit) => fruit.ripe)} />);
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });

  it("leaves the search out of a list under eight rows", () => {
    render(<Fruits items={ORCHARD.slice(1)} filters={undefined} />);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(names()).toHaveLength(7);
  });

  it("shows the quiet empty state in place of the list", () => {
    render(<Fruits items={[]} />);
    expect(screen.getByText("No fruit yet")).toBeInTheDocument();
    expect(screen.queryByRole("region")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("moves between focusable rows with Up and Down", () => {
    render(<Fruits />);
    const [apple, banana] = screen.getAllByRole("link");
    apple.focus();
    fireEvent.keyDown(apple, { key: "ArrowDown" });
    expect(banana).toHaveFocus();
    fireEvent.keyDown(banana, { key: "ArrowUp" });
    expect(apple).toHaveFocus();
  });
});

describe("filterItems", () => {
  it("matches any search text, ignoring case and missing fields", () => {
    expect(
      filterItems(FRUITS, " CHER ", (fruit) => [fruit.name, null]).map(
        (fruit) => fruit.name,
      ),
    ).toEqual(["Cherry"]);
    expect(filterItems(FRUITS, "", undefined, FILTERS[2])).toEqual([
      FRUITS[1],
    ]);
  });
});
