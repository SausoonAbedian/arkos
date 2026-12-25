/**
 * What the site says about Arkos and its owner. The resume is in the API, backend/src/Arkos.Api/Resume/resume.json,
 * because its PDFs are made there. Small labels, such as the names of buttons, are in en.ts.
 */
export const site = {
  /** Also the homepage's name in the browser: "Arkos: Good is not enough". */
  headline: "Good is not enough",
  subheadline: "Good gets forgotten. Arkos builds what people stay loyal to.",
  /** The four plates around the crest on the homepage: two large ones, and two short ones. */
  about: {
    arkos: {
      title: "Arkos",
      role: "Artificial Intelligence",
      text: "Every operation has one mind at its center. Here, that mind is Arkos. It teaches what others keep vague, designs what others only imagine and manages what others let slip. You set the goal. Arkos takes command of the rest, and it does not stop until the work is done.",
    },
    person: {
      title: "Sausoon Abedian",
      role: "Founder",
      text: "I'm a backend engineer with more than 11 years of experience building systems that people rely on every day. I work mainly with C#, .NET and SQL Server, and I've built real-time data platforms for the energy sector and large gaming platforms. I enjoy making complex systems faster, clearer and easier to look after.",
    },
    left: {
      title: "Quality",
      text: "Quality is decided long before release. Each system is designed to perform under pressure, documented so it can be understood, and reviewed for security at every step.",
    },
    right: {
      title: "Speed",
      text: "Work moves as quickly as quality allows, and no quicker. Clear planning and steady progress save more time than rushing, because work done properly only has to be done once.",
    },
  },
  /** An icon each in the footer of every page. The privacy page sends questions to the email address. */
  contact: {
    email: "sausoon.abedian@arkos.am",
    linkedIn: "https://www.linkedin.com/in/sausoonabedian/",
    gitHub: "https://github.com/SausoonAbedian",
  },
} as const;
