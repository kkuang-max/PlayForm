# Playform, touch-free booth kiosk. P3.4: Prototype v2 & Ethical Audit

Playform is a touch-free expo booth kiosk. It answers the general questions about a product so the booth's
salespeople can spend their time on the in-depth ones, lets visitors ask for a team member, and collects leads.

- **Business side (the portal):** the exhibiting business uploads its product doc and 3D model. AI writes the kiosk's
  pages, the model is split into its parts, the business edits the pages, sets its look and gestures, and publishes.
- **Customer side (the kiosk):** what expo visitors use, with a hand in front of the camera (or touch, or a mouse). It
  shows exactly what the business published. Visitors can take a digital brochure home on their phone.

Until a business publishes something, the kiosk shows a built-in sample product, the **Radial Pneumatic Engine**. Once
you upload your own product doc and 3D model on the business side and open the kiosk from there (**Preview**, or
**Publish to kiosk** then **Open kiosk**), the kiosk shows your product instead, with your own text, model and look.

## Open the prototype

Nothing to install: it runs in the browser.

| Side | Link | Device |
| --- | --- | --- |
| Customer (kiosk) | https://playform.space/ | A laptop, or a large landscape screen at the booth, with a webcam, in **Chrome**. Allow camera access. |
| Business (portal) | https://playform.space/business | A laptop or desktop browser (Chrome, Safari or Edge). Not built for phones. |
| Digital brochure (what visitors take home) | https://playform.space/brochure | A **phone** (scan the QR code on the kiosk's Digital brochure screen), or a laptop. |
| Phone form (type on your phone) | Opened by scanning the QR code on the kiosk's contact screens | A phone. |

(The same app is also at https://aixdp3iteration3-qgbq.vercel.app/. Vercel preview links sit behind Vercel's login, so
phones need one of these production addresses.)

- The kiosk is meant for a large landscape screen with a webcam above or below it, with the visitor standing about an
  arm's length or two away. Every screen is drawn on a 1280×720 artboard and scaled to fit, so it also works on a
  laptop. On a trackpad or touch screen, tapping or clicking works as well as a hand.
- Hand tracking runs in the browser ([Google MediaPipe Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker)),
  so it needs camera access (HTTPS or `localhost`). The camera can be switched off.

## Test login (business portal)

The portal asks you to sign in first. Either:

- **Create your own account** (any email and a password). You start with an empty portal and set up a demo from
  scratch. Supabase sends a confirmation link to that email; open it before signing in.
- **Or sign in to the test account**, which already has a product doc, a 3D model and a finished demo uploaded:

  | Email | Password |
  | --- | --- |
  | `katherinekuang8@gmail.com` | `123456` |

  Please don't press **Restart** on the test account: it clears the uploaded content for everyone using it.

The kiosk, the digital brochure and the phone form need no login.

**To try the core use case end to end:**

1. Open the business portal and sign in. On **Upload**, add a product doc (PDF up to 4 MB, `.txt` or `.md`) and a 3D
   model (`.glb`, `.gltf`, `.obj`, `.fbx` or `.stl`), then press **Build my demo** (or **Continue without a doc** to
   write everything yourself). The test account already has both.
2. **Edit your demo:** click any text in the kiosk preview to change it. Anything marked **Needs attention** or
   **Insufficient** (the pill under the preview) still needs filling in. Under **Visitor follow-up**, check the
   **Digital brochure** on a phone or a laptop, and link your own brochure to the kiosk's QR code if you have one.
3. **Design system:** optionally upload your brand's design system (tokens, CSS, a PDF brand guide or a screenshot);
   the AI picks the kiosk's colours, font and corners. **Reset to default** goes back to Playform's look.
4. **Gestures:** scroll through the model's parts and set what each gesture says. **Preview** opens the kiosk on the
   draft (nothing is published yet). **Publish to kiosk** sends it to the kiosk.
5. Open the kiosk. Hold a hand over a button to press it (or tap / click), point at the model's parts, pinch to zoom
   in, and try **Contact our team** and **Digital brochure** (scan its QR code with your phone).
6. Back in the portal, **Kiosk insights** (top right) shows what visitors did: time on each page, the most explored
   parts, and each lead tagged with what they were interested in.

## What's real and what's still faked

**Real:**

- Hand tracking from the webcam: raise a hand to start, pointing, hold-to-press and pinch to zoom.
- Reading the uploaded 3D model in the browser and splitting it into its own parts.
- The AI (Claude): it reads the product doc and writes the kiosk's pages, with "Needs attention" wherever the doc is
  missing facts, and it reads an uploaded design system. The deployment has its API key set up.
- Business accounts (Supabase): the draft, uploads, booths and leads are saved to the account.
- Publishing: the kiosk shows exactly what was published, on any device (the published demo and model are stored
  online, in Vercel Blob).
- Leads and visits: a kiosk opened with a booth link sends each lead (name, email or phone, company, questions, and
  what the visitor explored) and each visit (pages, time on each, parts zoomed in on; no names) to the business's
  account. Leads are deleted after the account's retention period, every night. The kiosk at the plain address (no
  booth link) keeps them in that browser, for trying it out.
- Kiosk insights: built from those real visits and leads, and updated live for a kiosk open in the same browser.
  Before a kiosk has had any visitors it shows a clearly labelled sample, so the page isn't empty.
- The QR codes: the phone form and the digital brochure really open on the visitor's phone, and details typed on the
  phone are sent to the kiosk.

**Still faked:**

- **Nothing is emailed or pushed to staff.** "Ask our team" tells the visitor they've been emailed a ticket number and
  wait time, but no email is sent; staff see the request as a lead in the portal rather than getting a notification.
  The brochure's "Email it to me" saves the email address as a lead; it doesn't send the brochure.
- **The built-in sample product** (the **Radial Pneumatic Engine**) is test material, not a real exhibitor's. It only
  shows until a business uploads its own product and opens the kiosk from the business side (Preview, or Publish then
  Open kiosk); from then on the kiosk shows that business's real content.

## Change log: v1 → v2

Everything below changed after November 11 (v1), in the code and in the ASK Figma file.

**What we found in the class team-to-team critique, and how it shaped v2.** The comments we got pointed at four
things: the flow of the business side, not being able to tell which sections were done, long text getting cut off in
the input boxes, and how the "talk to someone" intake asks for information. Each one became a change (marked
*from the critique* below).

**Business side**

- **Changed the flow of the business side** *(from the critique)*. Auto setup now goes from Build my demo straight to
  reviewing and editing one section at a time (the grid of section cards and its "… More" pop-up are gone). Save
  section moves on to the next section, and Check gestures is right next to it.
- **Added statuses to the editing screens** *(from the critique)*. Each section shows **Good**, **Needs attention** or
  **Insufficient**, on the section itself and in the section list, so the business can see what's left to do. ("Needs a
  look" became "Needs attention" everywhere.)
- **Gave the input boxes the ability to expand** when typing in or reading them *(from the critique)*. A box shows one
  line ending in "…" with an expand icon, and opens over the boxes around it, tall enough for the whole text, like a
  spreadsheet cell. Enter or clicking away keeps it, Escape undoes it, Tab moves to the next one.
- **Edited the visual balance of the input/upload box vs the AI preview** in manual input. One "Type, paste, or upload
  here" box (with the attached file shown as a tag, and Attach PDF) sits next to a wider AI preview, instead of a
  separate upload strip, an "OR" and a paste box. The uploaded-file list is gone and the progress bar spans the
  preview.
- **Manual input uses AI too.** A **Submit** button sends what was typed, pasted or attached to the AI, which formats
  it into that section's preview, as an alternative to auto mode where only a PRD is uploaded. Regenerate asks the AI
  again (from the PRD in auto, from the notes in manual). Attached files stay after a refresh.
- **Cleaned up the business UI.** The AI preview scrolls when there's too much to show, "Show all" opens the full text
  (without repeating the PRD quote), highlighted rows on Interactions are no longer cut off, and every section is a
  headline plus at most 5 rows.
- **Empty states.** Nothing is filled in until the business uploads, types or asks the AI: no sample content to
  mistake for theirs.
  - In the auto and manual edits, empty boxes say what goes in them ("Write a headline", "No rows yet. Add up to 5.",
    "Nothing to preview yet…"), and the parts views say "No model yet" until a 3D model is uploaded.
  - **Preview mode (Try it)** opens the kiosk on the draft, marked "Preview · not published", showing only what's
    filled in: "Not filled in yet" for a section without content and "No 3D model uploaded yet" without a model. An ×
    closes it and goes back to the portal.
- **Error states.** Build my demo stays off until there's a PRD; wrong file types, files over 4 MB and AI failures
  each say what to do next; Publish says which sections still need filling in, or that an interaction is needed.
- **Updated the design system to better match the needs of the UX/UI** (ASK Figma, DESIGN SYSTEM section): colour,
  spacing and radius variables, Playform text styles, and business components (Button, with a new Submit style,
  Badge, Step, Mode switch, Text field, Select, Chip, Nav item, Status, Status icon, the input card and the AI preview
  card), used across every Business View frame. The Business View also shows the new empty, AI-at-work, editing and
  Try it states.

**Customer side**

- **Changed the contact information to comply with the ethical audit (dysaffordance).**
  *What changed:* the separate email field became one "Mode of contact" field that takes an email or a phone number,
  the corporate "you@company.com" placeholders were replaced with neutral ones ("first name, last name",
  "name@example.com or (XXX-XXX-XXXX)"), Company is optional, badge scanning is its own button, and the heading changed
  from "Let us contact you" to "Connect with our team".
  *How it fixed it:* the original screen assumed every visitor was a corporate attendee with a badge and a work email,
  so anyone without one had to give a fake or unwanted one to continue. Now people outside that norm can take part
  without misrepresenting themselves.
- **Added a confirmation screen with information on data use, collection and retention (ethical audit: data, consent
  and surveillance).**
  *What changed:* after submitting, visitors see who their details were sent to ("Your details have been sent to the
  Orbit Earbuds team. They'll be in touch about your inquiry.") and when they're deleted ("Your contact information
  will be deleted after [X days]."). The screen stays simple so it doesn't slow the kiosk down.
  *How it fixed it:* visitors now know who receives their information, how it will be used and how long it's kept.
- **Edited the talk to someone information intake** *(from the critique)*: the same neutral contact fields and badge
  scan as above.
- **Wording for ticketing and queue time:** "Your spot is saved. Feel free to keep looking around. You have been
  emailed a ticket number and wait time to return."
- **Wording change on the side view navigation bar.**

**Both sides: accessibility (ethical audit, WCAG 2.2 AA)**

*What changed:* field and control outlines are brighter (at least 3:1 against the cards), section statuses use icons
with their own shapes (✓ Good, ! Needs attention, empty ring Insufficient) instead of coloured dots alone, the current
progress step is a ring with a centre dot instead of a lighter dot, and kiosk placeholder text and input outlines have
more contrast. *How it fixed it:* it's easier to read and navigate for people with low vision or colour vision
deficiencies, and nothing relies on colour alone.

**Still open from the ethical audit (planned before final):** a disclosure before the business uploads files (what we
collect, why, who sees it, how long we keep it), other ways in for businesses without a PRD or 3D model, and a short web
address under the brochure QR code.

## Screens

**Three pages, picked from the tabs at the bottom** (in any order, rather than everyone sitting through the same
sequence). The product's live 3D model sits in the middle of each:

| Page | Shows | The 3D model |
| --- | --- | --- |
| Overview | The headline, a sentence about the product and up to 3 points on each side | turns slowly; holding a hand over it stops it |
| Parts | Each part and what it does | pointing at a part lights it up and pulls it out; pinching zooms in on it |
| Key specs | The product's key specifications | the same as Parts |

**Explore the parts** (bottom right of the Overview) and **Key specs** move forward; **Back** goes back.

**Parts and Key specs work both ways.** Pointing at a row (a hand, the mouse, or a tap) lights its part on the model;
pointing at a part of the model shows just that part's details on the right. With an uploaded model, each row is
matched to the model part with the closest name.

**Follow-up buttons** (top right):

- **Contact our team** asks **Talk to someone now** (join the queue; "Your spot is saved. Feel free to keep looking
  around.") or **Contact me later** (name, one email-or-phone field, optional company and questions). The confirmation
  says who the details went to and that they're deleted after [X days].
- **Digital brochure:** two QR codes, **Open it on your phone** (the brochure page: the live 3D model, then
  everything the kiosk says, to keep) and **Email it to me** (type an email on the phone). A business can link its own
  brochure to this QR code instead.

Each form has a QR code on the left to fill it in on the visitor's own phone. Confirmation screens go back to the
pages after 10 s (or straight away with **Back to Home**).

**Nobody around:** the kiosk plays its idle show, walking through its own pages scene by scene like a short product
video. A visitor takes over by raising a hand (or touching or clicking). After 45 s with nobody around (3 min after
asking for a team member), the visitor's session is cleared and the kiosk starts over. Staff can press `r` to start
fresh straight away.

**Typing without a keyboard.** Picking a form field opens the on-screen keyboard (keys pressed by holding a hand
over them), with email shortcuts, suggestions and a number pad for phone numbers. Or scan the QR code to type on your
own phone; the kiosk picks the details up within a couple of seconds.

## Hand interaction

A webcam follows the visitor's hand ([Google MediaPipe Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker),
in the browser). Touch and a mouse or trackpad do everything a hand does.

- **Raise a hand to start.** While the idle show plays, a hand only takes over when it's deliberately raised: upright,
  in the top part of the camera's view, close enough to be someone at the kiosk (not someone walking past), and held
  up for about 0.9 s. After that, any hand works.
- **Point.** A pointer follows the index fingertip. Its reach follows how far away the visitor stands (judged by the
  hand's size in the camera), so the same arm movement crosses the screen at a laptop or a few metres back from a big
  screen, without big, tiring arm movements.
- **Hold to press.** Hold the pointer over a button to press it: 0.6 s for the page tabs and Back / Next, 0.8 s for
  other buttons, 0.65 s for on-screen keyboard keys (a ring fills while you hold). Tap or click works too.
- **Hold over the model** to stop it turning. On Parts and Key specs, the part under the pointer lights up.
- **Pinch to zoom** (Parts and Key specs): spread the thumb and index finger apart, on either hand, to zoom in on the
  part nearest the pointer; it comes to the middle and the panel on the right shows just that part's details. It stays
  zoomed in, even if the hand drops, until the visitor pinches the thumb and finger back together and **holds them
  together** for a moment (0.6 s), so a hand relaxing or being lowered doesn't zoom out by accident. On a touchscreen,
  spread / pinch two fingers; on a trackpad, pinch out / in or scroll up / down; on a keyboard, Escape zooms out.
- **One thing at a time.** After any hand action (a press or a zoom), the kiosk waits 1 s before taking the next one,
  so opening or closing the hand as it settles doesn't set off another (keyboard keys are exempt so typing stays
  quick). A pinch only counts from a hand held fairly still and facing the camera.
- **Instructions in the camera view.** The small camera view at the bottom carries one short instruction for the
  page ("Hold a hand over a button", "Spread fingers on a piece to zoom", "Pinch and hold to zoom out"). If the hand
  stays near an edge of the view, where the camera loses hands, it says so instead ("Raise your hand a little",
  "Lower your hand a little", "Move your hand to the middle").

What each part says on a hover and a pinch is written on the business side's **Gestures** step (Gesture → Does → What
it says), where each gesture can also be turned off for a part.

**Staff shortcuts** (hover the keyboard icon at the top right of the kiosk for a reminder). Camera shortcuts hold `C`
so visitors can't trigger them by accident:

| Keys | Does |
| --- | --- |
| `C` + `Space` | Camera on / off (off releases the webcam; touch and mouse keep working) |
| `C` + `Option`/`Alt` + `Space` | Show / hide the camera view (a small preview with the tracked hand drawn on it) |
| `C` + `N` | Next camera, like switching cameras in a video call (its name shows for a moment; remembered on this machine) |
| `Space` twice | Start over, back to the idle show |
| `Escape` | Zoom back out of a part |
| `d` | Tracking FPS and how often the hand is found |
| `r` | Start fresh for the next visitor |
| `f` | Fullscreen |

## Run locally

```sh
npm install
npm run dev
```

Open http://localhost:3000 (kiosk) or http://localhost:3000/business (portal) and allow camera access. Needs Node 20+.

Without keys, the kiosk and hand tracking work and the portal keeps everything in the browser (no sign in). For the
rest, put these in `.env.local` (never commit it):

- `ANTHROPIC_API_KEY`: the AI (building the demo, regenerating, reading a design system).
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY`: business accounts,
  booths, leads and Kiosk insights. Run `supabase/schema.sql` in the Supabase project once.
- `BLOB_READ_WRITE_TOKEN`: publishing to other devices and uploading brochures.
