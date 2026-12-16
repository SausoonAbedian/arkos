"use client";

import { useState, type DragEvent } from "react";
import { textOf, type Block } from "@/lib/content";
import type { Place } from "./block-tree";
import type { Problem } from "./use-draft";

/** What a block is called in the list: its title, or the start of its text. */
export function nameOf(block: Block): string {
  const { title, subtitle, body } = textOf(block, "en");
  return title?.trim() || subtitle?.trim() || body?.trim().slice(0, 60) || "Untitled block";
}

type Props = {
  blocks: Block[];
  /** null: the top of the page */
  selected: string | null;
  problems: Problem[];
  onSelect: (id: string | null) => void;
  onMove: (id: string, place: Place, targetId: string) => void;
};

/** The page's blocks as a nested list. Blocks can be dragged; the buttons beside the form do the same without a mouse. */
export function Outline({ blocks, selected, problems, onSelect, onMove }: Props) {
  const [dragged, setDragged] = useState<string>();
  const [drop, setDrop] = useState<{ id: string; place: Place }>();
  const row = "block w-full truncate px-2 py-2 text-left text-sm transition-colors hover:text-amber";
  const broken = new Set(problems.map((problem) => problem.blockId));

  function placeFor(event: DragEvent<HTMLElement>): Place {
    const box = event.currentTarget.getBoundingClientRect();
    const at = (event.clientY - box.top) / box.height;
    return at < 0.28 ? "before" : at > 0.72 ? "after" : "inside";
  }

  const list = (items: Block[], depth: number) => (
    <ul className={depth > 0 ? "ml-3 border-l border-gold/20 pl-2" : ""}>
      {items.map((block) => {
        const place = drop?.id === block.id ? drop.place : undefined;
        const edge = { before: "shadow-[0_-2px_0_var(--color-amber)]", after: "shadow-[0_2px_0_var(--color-amber)]", inside: "bg-amber/20" };
        return (
          <li key={block.id}>
            <button
              type="button"
              draggable
              aria-current={selected === block.id}
              onClick={() => onSelect(block.id)}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", block.id);
                setDragged(block.id);
              }}
              onDragEnd={() => {
                setDragged(undefined);
                setDrop(undefined);
              }}
              onDragOver={(event) => {
                if (!dragged || dragged === block.id) return;
                event.preventDefault();
                const next = placeFor(event);
                if (drop?.id !== block.id || drop.place !== next) setDrop({ id: block.id, place: next });
              }}
              onDrop={(event) => {
                event.preventDefault();
                if (dragged) onMove(dragged, placeFor(event), block.id);
                setDrop(undefined);
              }}
              className={`${row} cursor-grab ${selected === block.id ? "bg-gold/15 text-amber" : ""} ${dragged === block.id ? "opacity-40" : ""} ${place ? edge[place] : ""}`}
            >
              {broken.has(block.id) && <span className="mr-1.5 text-red-300">Fix:</span>}
              {nameOf(block)}
            </button>
            {block.blocks.length > 0 && list(block.blocks, depth + 1)}
          </li>
        );
      })}
    </ul>
  );

  return (
    <nav aria-label="Blocks">
      <button type="button" aria-current={selected === null} onClick={() => onSelect(null)} className={`${row} ${selected === null ? "bg-gold/15 text-amber" : ""}`}>
        {broken.has(null) && <span className="mr-1.5 text-red-300">Fix:</span>}
        Top of the page
      </button>
      {list(blocks, 0)}
    </nav>
  );
}
