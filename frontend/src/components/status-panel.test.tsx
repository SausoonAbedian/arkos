import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { StatusPanel } from "./status-panel";

afterEach(cleanup);

test("shows everything running, with the version", () => {
  render(<StatusPanel status={{ version: "3d3c42e", databaseReady: true }} />);
  expect(screen.getAllByText("Running")).toHaveLength(3);
  expect(screen.getByText("3d3c42e")).toBeTruthy();
});

test("flags only the database when it is down", () => {
  render(<StatusPanel status={{ version: "3d3c42e", databaseReady: false }} />);
  expect(screen.getAllByText("Not responding")).toHaveLength(1);
});

test("flags backend and database when the backend can't be reached", () => {
  render(<StatusPanel status={null} />);
  expect(screen.getAllByText("Not responding")).toHaveLength(2);
  expect(screen.getByText("unknown")).toBeTruthy();
});
