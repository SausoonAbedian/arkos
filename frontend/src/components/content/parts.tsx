"use client";

import { useText } from "@/components/language/text-provider";
import { formatDates, readableAddress, splitText, textOf, type Block, type Contact } from "@/lib/content";

export function Prose({ text, className = "" }: { text: string | null | undefined; className?: string }) {
  const parts = splitText(text);
  if (parts.length === 0) return null;
  return (
    <div className={`space-y-3 leading-relaxed ${className}`}>
      {parts.map((part, i) =>
        part.kind === "paragraph" ? (
          <p key={i}>{part.text}</p>
        ) : (
          <ul key={i} className="space-y-1.5">
            {part.items.map((item, j) => (
              <li key={j} className="relative pl-5 before:absolute before:top-[0.6em] before:left-0.5 before:size-1.5 before:rotate-45 before:bg-gold">
                {item}
              </li>
            ))}
          </ul>
        ),
      )}
    </div>
  );
}

export function BlockDetails({ block, className = "" }: { block: Block; className?: string }) {
  const { t, locale, language } = useText();
  const parts = [formatDates(block, t("resume.present"), locale), textOf(block, language).location].filter(Boolean);
  return parts.length > 0 ? <p className={className}>{parts.join(" · ")}</p> : null;
}

export function BlockLink({ block }: { block: Block }) {
  if (!block.link) return null;
  return (
    <a href={block.link} rel="noopener" className="inline-block break-all text-amber underline decoration-gold/50 underline-offset-4 hover:decoration-amber">
      {readableAddress(block.link)}
    </a>
  );
}

export function Tags({ tags }: { tags: string[] }) {
  if (tags.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-ash">
      {tags.map((tag) => (
        <li key={tag}>{tag}</li>
      ))}
    </ul>
  );
}

export function ContactLinks({ contact, className = "" }: { contact: Contact; className?: string }) {
  const links = [
    contact.email && { href: `mailto:${contact.email}`, label: contact.email },
    contact.linkedIn && { href: contact.linkedIn, label: "LinkedIn" },
    contact.gitHub && { href: contact.gitHub, label: "GitHub" },
  ].filter((link) => !!link);
  if (links.length === 0) return null;
  return (
    <ul className={`flex flex-wrap gap-x-7 gap-y-3 ${className}`}>
      {links.map(({ href, label }) => (
        <li key={href}>
          <a href={href} rel="me noopener" className="underline decoration-gold/50 underline-offset-4 transition-colors hover:text-amber">
            {label}
          </a>
        </li>
      ))}
    </ul>
  );
}
