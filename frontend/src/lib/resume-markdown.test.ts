import { expect, test } from "vitest";
import type { Block } from "./content";
import { decodeText, readResume } from "./resume-markdown";

/** A block as one line and its children, so the tests read like the resume. */
type Outline = [string, ...Outline[]];
const outline = (block: Block): Outline => {
  const { title, subtitle, location, body } = block.text.en;
  const dates = block.start || block.end || block.ongoing ? `${block.start ?? ""}>${block.ongoing ? "now" : (block.end ?? "")}` : undefined;
  const line = [title, subtitle, location && `@${location}`, dates, body && JSON.stringify(body), block.link && `<${block.link}>`, block.tags.length > 0 && `#${block.tags.join("#")}`];
  return [line.filter(Boolean).join(" / "), ...block.blocks.map(outline)];
};
const read = (text: string) => {
  const { body, notes } = readResume(text);
  return { header: body.header.en, blocks: body.blocks.map(outline), notes };
};

test("a resume with headings for everything", () => {
  expect(
    read(`# Ani Petrosyan
**Backend engineer**

Yerevan, Armenia | +374 55 123456 | [ani@example.com](mailto:ani@example.com) | [LinkedIn](https://linkedin.com/in/ani)

## Summary
I build systems that *stay up*.

## Experience

### Senior Engineer | Example Works
*Mar 2021 – Present | Yerevan, Armenia*

Led payments.

- Cut costs by **40%**
- Moved \`List<string>\` to a longer
  line

Technologies: C#, PostgreSQL, AWS (S3, Lambda)

#### Warehouse system
Tracks stock. See [the case](https://example.com/case).

### Junior Engineer at Sample LLC (06/2018 - 02/2021)
- Fixed bugs

## Education
### Yerevan State University, BSc Computer Science
2014 – 2018

## Skills
- **Languages:** C#, Go
- **Databases:** PostgreSQL
`),
  ).toEqual({
    header: { title: "Ani Petrosyan", subtitle: "Backend engineer", summary: "I build systems that stay up." },
    blocks: [
      [
        "Experience",
        [
          'Senior Engineer / Example Works / @Yerevan, Armenia / 2021-03>now / "Led payments.\\n\\n- Cut costs by 40%\\n- Moved List<string> to a longer line" / #C##PostgreSQL#AWS (S3, Lambda)',
          ['Warehouse system / "Tracks stock. See the case." / <https://example.com/case>'],
        ],
        ['Junior Engineer / Sample LLC / 2018-06>2021-02 / "- Fixed bugs"'],
      ],
      ["Education", ["Yerevan State University / BSc Computer Science / 2014>2018"]],
      ["Skills", ["Languages / #C##Go"], ["Databases / #PostgreSQL"]],
    ],
    notes: ["Not copied: “Yerevan, Armenia | +374 55 123456 | ani@example.com | LinkedIn”. Contact details are icons in the footer, set under Contact."],
  });
});

test("bold lines instead of headings for the entries", () => {
  expect(
    read(`# Ani Petrosyan - Backend Engineer

## Work Experience

**Senior Engineer**, Example Works — *January 2020 to present*
- Led payments
**Engineer** | Sample | 2017-2019
- Fixed bugs

**Another Company**
*Intern, Summer 2016*

Made coffee.

## Education

BSc Computer Science, YSU, 2012 – 2016
`).blocks,
  ).toEqual([
    [
      "Work Experience",
      ['Senior Engineer / Example Works / 2020-01>now / "- Led payments"'],
      ['Engineer / Sample / 2017>2019 / "- Fixed bugs"'],
      ['Another Company / Intern, Summer 2016 / "Made coffee."'],
    ],
    ["Education", ["BSc Computer Science / YSU / 2012>2016"]],
  ]);
});

test("every section at the top level, several roles at one company, and underlined headings", () => {
  expect(
    read(`Ani Petrosyan
=============

# Experience
## Example Works
**Lead** (2021 - Present)
- Led
**Engineer** (2019 - 2021)
- Built

# Certifications
- AWS Architect, 2023
- ICPC 2019 finalist
`),
  ).toMatchObject({
    header: { title: "Ani Petrosyan" },
    blocks: [
      ["Experience", ["Example Works", ['Lead / 2021>now / "- Led"'], ['Engineer / 2019>2021 / "- Built"']]],
      ['Certifications / "- AWS Architect, 2023\\n- ICPC 2019 finalist"'],
    ],
  });
});

test("no headings at all", () => {
  expect(
    read(`**Ani Petrosyan**
Backend engineer
ani@example.com

EXPERIENCE

**Example Works** 2019 - 2021
Built things.

**Skills:**
C#, Go, Docker
`),
  ).toMatchObject({
    header: { title: "Ani Petrosyan", subtitle: "Backend engineer" },
    blocks: [["EXPERIENCE", ['Example Works / 2019>2021 / "Built things."']], ["Skills / #C##Go#Docker"]],
  });
});

test("HTML, tables, front matter, emoji and pictures", () => {
  expect(
    read(`---
title: cv
---
<h1 align="center">Ani Petrosyan</h1>
<p align="center">Backend engineer<br><a href="mailto:ani@example.com">Email</a></p>

![me](me.png)

## 🛠️ Skills

| Area | Tools |
| --- | --- |
| Languages | C#, Go |
| Cloud | Azure |

## 🚀 Projects
### [Ledger](https://github.com/ani/ledger) · 2024
Double-entry books & more.
`),
  ).toEqual({
    header: { title: "Ani Petrosyan", subtitle: "Backend engineer" },
    blocks: [
      ["Skills", ["Languages / #C##Go"], ["Cloud / #Azure"]],
      ["Projects", ['Ledger / 2024> / "Double-entry books & more." / <https://github.com/ani/ledger>']],
    ],
    notes: [
      "Pictures were left out. You can add a photo to any block.",
      "Emoji were left out.",
      "Not copied: “Email”. Contact details are icons in the footer, set under Contact.",
    ],
  });
});

test("nothing unusual is lost or becomes a dangerous link", () => {
  const { blocks, header } = read(`# Ani

## Notes
Text with [one](https://a.example), [two](https://b.example) and [three](javascript:alert(1)).

### Ran backwards (2022 - 2020)
A \\*star\\* and snake_case_name.

### Acme, Inc.
${"Long ".repeat(60)}
`);
  expect(header).toEqual({ title: "Ani" });
  expect(blocks[0][0]).toBe('Notes / "Text with one (https://a.example), two (https://b.example) and three."');
  expect(blocks[0][1]).toEqual(['Ran backwards (2022 - 2020) / "A *star* and snake_case_name."']);
  expect((blocks[0][2] as Outline)[0]).toMatch(/^Acme, Inc\. \/ "Long Long/);
});

test("what someone does with the contacts below it, a date as a heading, and lists of links", () => {
  expect(
    read(`# John Smith
## Full Stack Developer
📧 john@example.com · 📞 (555) 123-4567 · 📍 Boston, MA

I care about fast pages and
happy teams.

## Experience
### Beta LLC, Remote
#### May 2015 - May 2017
* Wrote code

## Education
**Boston University** | Boston, MA
*BSc* | *Sept 2011 – May 2015* | GPA: 3.8/4.0

## Projects
- [Pipey](https://a.example/pipey) - a small tool
- **[Dashy](https://dashy.example)**
`),
  ).toEqual({
    header: { title: "John Smith", subtitle: "Full Stack Developer", summary: "I care about fast pages and happy teams." },
    blocks: [
      ["Experience", ['Beta LLC / @Remote / 2015-05>2017-05 / "- Wrote code"']],
      ["Education", ['Boston University / BSc / @Boston, MA / 2011-09>2015-05 / "GPA: 3.8/4.0"']],
      ["Projects", ['Pipey / "a small tool" / <https://a.example/pipey>'], ["Dashy / <https://dashy.example>"]],
    ],
    notes: ["Emoji were left out.", "Not copied: “john@example.com · (555) 123-4567 · Boston, MA”. Contact details are icons in the footer, set under Contact."],
  });
});

test("a line with the place under the title, companies with a comma, and entries on one line with bars", () => {
  expect(
    read(`# Ani Petrosyan

## Experience

### Engineer | Example Tools, LLC | Mar 2018 - Jun 2022

Data platform, weather | Austin, TX, USA (on-site) | Lisbon, Portugal (remote May - Jun 2022)

- Built it

### Engineer | Sample Shop | Jan 2016 - Feb 2018

Yerevan, Armenia | Online shop

- Ran it

## Education

- MSc | Computer Science | Example University | Gyumri, Armenia | 2014
`).blocks,
  ).toEqual([
    [
      "Experience",
      ['Engineer / Example Tools, LLC / @Austin, TX, USA (on-site) · Lisbon, Portugal (remote May - Jun 2022) / 2018-03>2022-06 / "Data platform, weather\\n\\n- Built it"'],
      ['Engineer / Sample Shop / @Yerevan, Armenia / 2016-01>2018-02 / "Online shop\\n\\n- Ran it"'],
    ],
    ["Education", ["MSc, Computer Science / Example University / @Gyumri, Armenia / 2014>"]],
  ]);
});

test("comments are left out, also inside each other, and special spaces are ordinary ones", () => {
  expect(read("# Ani\u00A0P\n\n## Skills\n<!-- old <!-- older --> -->C#,\u00A0Go <!<!-- x -->-- y -->\n").header).toEqual({ title: "Ani P" });
  expect(read("# Ani\n\n## Notes\nKeep <!<!-- x -->-- y -->this.\n").blocks).toEqual([['Notes / "Keep this."']]);
});

test("blocks never go deeper than the editor allows, and every id is different", () => {
  const { body } = readResume("# A\n## B\n### C\n#### D\n##### E\n###### F\n###### G\n");
  const depth = (blocks: Block[]): number => (blocks.length === 0 ? 0 : 1 + Math.max(...blocks.map((block) => depth(block.blocks))));
  expect(depth(body.blocks)).toBeLessThanOrEqual(5);
  const ids = (blocks: Block[]): string[] => blocks.flatMap((block) => [block.id, ...ids(block.blocks)]);
  expect(new Set(ids(body.blocks)).size).toBe(6);
});

test("files are read whatever their encoding, unless they aren't text", () => {
  const text = "# Անի";
  expect(decodeText(new TextEncoder().encode(text))).toBe(text);
  expect(decodeText(new Uint8Array([0xff, 0xfe, 0x23, 0x00]))).toBe("#");
  expect(decodeText(new Uint8Array([0x52, 0xe9, 0x73]))).toBe("Rés");
  expect(decodeText(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00]))).toBeUndefined();
});
