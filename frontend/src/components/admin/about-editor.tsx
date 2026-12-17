"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AboutView } from "@/components/content/about-view";
import { withAboutPart } from "@/lib/about";
import { adminFetch, showChanges } from "@/lib/admin-api";
import { textOf, type BlockText, type Contact } from "@/lib/content";
import { newBlock } from "./block-tree";
import { LoadingDraft, SaveBar } from "./save-bar";
import { Field, QuietButton, TextArea } from "./ui";
import { useDraft } from "./use-draft";

/** What each part is called here, in the order they are stored. The boxes also have a role. */
const PARTS = [
  { name: "Arkos box", starter: "Arkos", isBox: true },
  { name: "Your box", starter: "", isBox: true },
  { name: "Left section", starter: "Quality", isBox: false },
  { name: "Right section", starter: "Speed", isBox: false },
];

/** A few fields, placed like the parts of the card, and a preview of the card as visitors will see it. */
export function AboutEditor() {
  const { draft, state, problems, change, publish, load } = useDraft("about");
  const [fresh] = useState(() => PARTS.map(({ starter }) => newBlock(starter)));
  const [contact, setContact] = useState<Contact>({});
  const [notice, setNotice] = useState<string>();
  const [publishing, setPublishing] = useState(false);
  const [preview, setPreview] = useState(false);

  useEffect(() => {
    // Without them the card only misses its links.
    adminFetch<Contact>("/contact").then(setContact, () => {});
  }, []);

  if (!draft) return <LoadingDraft state={state} onLoad={load} />;

  async function makePublic() {
    setPublishing(true);
    setNotice(undefined);
    if (await publish()) setNotice(`Published. ${await showChanges()}`);
    // What to fix is shown at the fields.
    else setPreview(false);
    setPublishing(false);
  }

  const { body, photos } = draft;
  const blocks = PARTS.map((_, i) => body.blocks[i] ?? fresh[i]);
  const ofPage = problems.filter(({ blockId }) => !blocks.some(({ id }) => id === blockId));
  return (
    <div>
      <SaveBar draft={draft} state={state} publishing={publishing} onLoad={load} onPublish={makePublic}>
        <QuietButton
          onClick={() => {
            setPreview(!preview);
            scrollTo({ top: 0 });
          }}
        >
          {preview ? "Back to editing" : "Preview"}
        </QuietButton>
      </SaveBar>
      <div aria-live="polite" className="text-sm">
        {notice && <p className="pt-4 text-amber">{notice}</p>}
        {ofPage.map(({ message }) => (
          <p key={message} className="pt-4 text-red-300">
            {message}
          </p>
        ))}
      </div>
      {preview ? (
        <Miniature>
          <AboutView page={{ body: { header: {}, blocks }, photos, contact }} />
        </Miniature>
      ) : (
        <div className="grid gap-x-12 gap-y-12 pt-6 pb-24 sm:grid-cols-2">
          {PARTS.map(({ name, isBox }, i) => {
            const text = textOf(blocks[i]);
            const error = (field: string) => problems.find((problem) => problem.blockId === blocks[i].id && problem.field === field)?.message;
            const field = (key: keyof BlockText) => ({
              value: text[key] ?? "",
              error: error(key),
              onChange: (event: { target: { value: string } }) => {
                const { value } = event.target;
                setNotice(undefined);
                change((current) => withAboutPart(current, fresh, i, { [key]: value }));
              },
            });
            return (
              <fieldset key={name} className="space-y-4">
                <legend className="mb-3 font-display text-xl font-medium">{name}</legend>
                <Field label={isBox ? "Name" : "Title"} {...field("title")} />
                {isBox && <Field label="Role" {...field("subtitle")} />}
                <TextArea label="Text" rows={4} {...field("body")} />
              </fieldset>
            );
          })}
          <p className="text-sm text-ash sm:col-span-2">
            An empty line starts a new paragraph. A part you leave empty isn&apos;t shown. Your email and links come from{" "}
            <a href="#contact" className="underline decoration-gold/50 underline-offset-4 hover:text-amber">
              Contact
            </a>
            .
          </p>
        </div>
      )}
    </div>
  );
}

/** As wide as the plates are on the homepage in this window: about-card.tsx */
const cardWidth = () => (innerWidth < 1280 ? innerWidth - 64 : Math.min(1280, innerWidth - 288));

/** The card as on a computer, fitted to the width here. Only to look at: nothing in it can be clicked. */
function Miniature({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, zoom: 0 });

  useEffect(() => {
    const sizes = new ResizeObserver(([entry]) => {
      const width = cardWidth();
      setSize({ width, zoom: entry.contentRect.width / width });
    });
    sizes.observe(ref.current!);
    return () => sizes.disconnect();
  }, []);

  return (
    <div className="mt-6 mb-24 overflow-hidden border border-gold/20 p-5 sm:p-7">
      <div ref={ref}>
        {/* On phones the card isn't a small copy: its parts stand below each other there. */}
        <div inert className="[&_.rise-on-scroll]:animate-none" style={matchMedia("(min-width: 64rem)").matches ? size : undefined}>
          {children}
        </div>
      </div>
    </div>
  );
}
