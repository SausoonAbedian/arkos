import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { TickList } from "./visits-filters";

afterEach(cleanup);

const COUNTRIES = Array.from({ length: 12 }, (_, i) => ({ name: `Country ${String.fromCharCode(65 + i)}`, count: 100 - i }));

function show() {
  const onPoint = vi.fn();
  const list = (counts: typeof COUNTRIES) => (
    <TickList title="Countries" counts={counts} ticked={new Set()} name={(name) => name} empty="None" onToggle={() => {}} onPoint={onPoint} find="Find a country" />
  );
  const { rerender } = render(list(COUNTRIES));
  return { onPoint, update: (counts: typeof COUNTRIES) => rerender(list(counts)) };
}
const line = (letter: string) => screen.getByRole("checkbox", { name: (text) => text.startsWith(`Country ${letter}`) });
const search = (text: string) => fireEvent.change(screen.getByRole("searchbox"), { target: { value: text } });

test("pointing at a line tells its name, and leaving it tells that none is pointed at", () => {
  const { onPoint } = show();
  fireEvent.pointerEnter(line("A"));
  expect(onPoint).toHaveBeenLastCalledWith("Country A");
  fireEvent.pointerLeave(line("A"));
  expect(onPoint).toHaveBeenLastCalledWith(undefined);
});

test("a search that takes the line away ends the pointing, and one that keeps it doesn't", () => {
  const { onPoint } = show();
  fireEvent.pointerEnter(line("A"));
  search("country a");
  expect(onPoint).toHaveBeenLastCalledWith("Country A");
  search("zzz");
  expect(onPoint).toHaveBeenLastCalledWith(undefined);
  search("");
  expect(onPoint).toHaveBeenLastCalledWith(undefined);
});

test("so does Show fewer", () => {
  const { onPoint } = show();
  fireEvent.click(screen.getByRole("button", { name: "Show all 12" }));
  fireEvent.pointerEnter(line("J"));
  fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
  expect(onPoint).toHaveBeenLastCalledWith(undefined);
});

test("so do other counts without the line, as after another period or the switch to downloads", () => {
  const { onPoint, update } = show();
  fireEvent.pointerEnter(line("A"));
  update(COUNTRIES.toReversed());
  expect(onPoint).toHaveBeenLastCalledWith("Country A");
  update(COUNTRIES.slice(1));
  expect(onPoint).toHaveBeenLastCalledWith(undefined);
});
