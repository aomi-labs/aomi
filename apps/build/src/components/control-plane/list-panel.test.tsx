import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { filterItems, ListPanel, type ListFilter } from "./list-panel";

type Fruit = { name: string; ripe: boolean; link?: boolean };

const FRUITS: Fruit[] = [
  { name: "Apple", ripe: true, link: true },
  { name: "Banana", ripe: false, link: true },
  { name: "Cherry", ripe: true, link: true },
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
  it("puts the rows in a scroll area of fixed maximum height", () => {
    render(<Fruits />);
    const scroll = screen.getByRole("region", { name: "Fruits list" });
    expect(scroll).toHaveAttribute("data-list-scroll");
    expect(scroll.className).toMatch(/max-h-\[min\(27rem,60dvh\)\]/);
    expect(scroll.className).toMatch(/overflow-y-auto/);
    expect(names()).toEqual(["Apple", "Banana", "Cherry"]);
  });

  it("searches, says when nothing matches, and clears on Escape", () => {
    render(<Fruits />);
    const search = screen.getByRole("textbox", { name: "Search fruits" });
    expect(search).toHaveAttribute("placeholder", "Search 3 fruits");
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("3 fruits");

    fireEvent.change(search, { target: { value: "an" } });
    expect(names()).toEqual(["Banana"]);
    expect(status).toHaveTextContent("1 of 3 fruits");

    fireEvent.change(search, { target: { value: "kiwi" } });
    expect(screen.queryByRole("list", { name: "Fruits" })).toBeNull();
    expect(screen.getByText("No fruits match “kiwi”")).toBeInTheDocument();

    fireEvent.keyDown(search, { key: "Escape" });
    expect(search).toHaveValue("");
    expect(names()).toHaveLength(3);
  });

  it("filters with counts, and searches inside the filter", () => {
    render(<Fruits />);
    const filter = screen.getByRole("radiogroup", { name: "Show fruits" });
    expect(within(filter).getByRole("radio", { name: /All 3/ })).toBeChecked();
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

  it("keeps the search hidden on a short list until it reaches searchFrom rows", () => {
    render(<Fruits searchFrom={9} filters={undefined} />);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(names()).toHaveLength(3);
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

  it("spaces Library rows, or keeps hairlines between table rows", () => {
    const { unmount } = render(<Fruits layout="rows" />);
    expect(screen.getByRole("list", { name: "Fruits" }).className).toContain(
      "space-y-0.5",
    );
    unmount();
    render(<Fruits />);
    expect(screen.getByRole("list", { name: "Fruits" }).className).toContain(
      "divide-y",
    );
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
