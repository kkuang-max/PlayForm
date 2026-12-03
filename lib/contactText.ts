// The wording of the kiosk's Contact form ("Give us your contact"), which the business can change in the editor.
// Anything left out uses Playform's wording.

export type ContactText = {
  title: string;
  intro: string;
  heading: string;
  name: string;
  contact: string;
  company: string;
  questions: string;
};

export const DEFAULT_CONTACT_TEXT: ContactText = {
  title: "CONNECT WITH OUR TEAM",
  intro: "Share your contact information, and a team member will follow up with you.",
  heading: "OR TYPE IT HERE",
  name: "TYPE YOUR NAME",
  contact: "MODE OF CONTACT",
  company: "COMPANY (OPTIONAL)",
  questions: "LET US KNOW IF YOU HAVE ANY SPECIFIC QUESTIONS",
};

/** The wording to show: the business's own where it set it, else Playform's. */
export const contactText = (own?: Partial<ContactText>): ContactText => {
  const out = { ...DEFAULT_CONTACT_TEXT };
  for (const k of Object.keys(out) as (keyof ContactText)[]) if (own?.[k]?.trim()) out[k] = own[k]!;
  return out;
};
