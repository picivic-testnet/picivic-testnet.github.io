/* ==========================================================================
   Civic Legacy — DOCUMENTS LIBRARY  (documents.js)
   --------------------------------------------------------------------------
   Documents written here appear automatically in:
   Tab 7 "Whitepaper & Rules"  ->  "Project Documents Library".

   HOW TO ADD A NEW DOCUMENT (from Notepad):
   1. Copy one whole block  { id: ..., text: String.raw`...` },  below.
   2. Paste it before the closing  ];  at the bottom. Change id/title/etc.
   3. Paste your Notepad text between the two backticks of  text: String.raw`   `
   4. Save the file, upload it to GitHub (replace documents.js). Done.

   WRITING RULES INSIDE THE TEXT (very simple):
     # Heading            big section heading
     ## Sub heading       smaller heading
     ### Small heading
     blank line           starts a new paragraph (normal lines are joined)
     - item               bullet list          1. item   numbered list
     > text               highlighted box / callout
     | a | b |            table (first row = header if next line is |---|---|)
     ---                  horizontal line
     **bold text**        bold            https://...  becomes a clickable link

   IMPORTANT: do NOT type the backtick character ( ` ) or the characters ${
   inside the text, because they would break the template.
   ========================================================================== */

window.PICIVIC_DOCS = [

  {
    id: "project-blueprint",
    title: "Civic Legacy — Project Blueprint",
    subtitle: "Vision, pilot, phases, honest build status, risks and roadmap",
    author: "Ismaël Dusengimana (@duseismael)",
    date: "23 December 2026 • Version 2.0 • Pi Next Hackathon 2026",
    summary: "What Civic Legacy is, how the clean water pilot works, what is built today and what is only proposed.",
    text: String.raw`
> Status date: 23 December 2026. This blueprint separates what works, what runs only as a test, and what is a proposal. Nothing here claims endorsement by Pi Network or any government.

# 1. The Problem
Governments often borrow abroad to build infrastructure. Citizens help repay those loans through taxes and fees, yet own no share of the assets and have little say in which projects come first.

# 2. The Idea
Civic Legacy is a platform where a government registers an infrastructure project with its cost in national currency and an **expected, not guaranteed,** return. Verified Pioneers vote on it and contribute Pi within a per-person cap. After operating costs and maintenance, real returns are shared according to each stake, including with named heirs.

- **Vote:** citizens help set priorities.
- **Contribute:** small, capped stakes so that no one person dominates.
- **Follow:** project progress and reports are visible.
- **Share:** returns only when the project truly earns.
- **Legacy:** a stake can name heirs.

# 3. Why It Matters for Pi
- Gives Pi a real-world use tied to local needs.
- Gives Pioneers reasons to return: new votes, funding progress and project reports.
- Over time, can reduce part of a government's need to borrow abroad. It does not replace public finance, and imported materials still need foreign currency.

# 4. First Pilot: Clean Water
A village water point is the first example: users pay for water, so the source of income is clear. The pilot uses **sample data and Test-Pi only**.

Illustration: target 1,000 Test-Pi, at most 250 per person. Distributable amount = income - repairs - wages, never below zero. A person with 10% of the stakes receives 10% of the distributable amount. A month can pay nothing.

# 5. Recording Value
Each stake is recorded in national currency at Pi's value on the day of payment, using a rate set by the operator, shown with its date and marked **indicative, not official**. Civic Legacy assumes no fixed Pi price. Price changes remain a risk for both the project and contributors, and this needs a clear conversion policy before real use.

# 6. Phases
| Phase | What happens | Condition to start |
|---|---|---|
| 1. Mainnet | Pi sign-in, voting, project status. No contributions, no returns. | Now |
| 2. Testnet | Water pilot: contribution, report, simulated returns, heirs | Test-Pi only |
| 3. Real investment | Real contributions and returns | Legal licence, government partner, approved outgoing wallet, audit |

# 7. Two Portals
- **Pioneer portal:** see projects, vote, contribute when allowed, follow reports.
- **Government portal:** register projects and publish reports. In this competition it uses a clearly labelled sample government. Verification of real governments, for example through Pi KYB, is a proposal and not an existing arrangement.

# 8. Jobs and Fairness
Jobs are filled by qualification and assessment first. Having contributed counts only between equally qualified candidates, so that jobs are never sold. Recruitment is a later phase.

# 9. Honest Build Status
| Item | Status |
|---|---|
| Pi sign-in with server verification | Working, founder-confirmed |
| Pi payments (user to app) | Working on Mainnet and Testnet; Mainnet to be paused until Phase 3 conditions are met |
| Outgoing payments (app to user) | Built in code; Mainnet wallet not yet applied for |
| Shared, one-vote-per-person voting on the server | Planned; votes may still be stored on the device |
| Heirs | Prototype; Testnet and demonstration only |
| Water pilot reports and return sharing | Planned |
| Government portal | Demonstration only |
| Legal licence and government partner | Not yet obtained |

# 10. Risks and Safeguards
| Risk | Safeguard |
|---|---|
| Contributions with returns may be regulated as securities | No real investment before legal review and licence |
| Loss of records or duplicate refunds | Database storage, repeat-payment checks, tests |
| Multiple accounts | One vote per Pi account; stronger identity checks before real money |
| Pi price volatility | No fixed price; show rate, date and risk |
| Project fails or earns nothing | Say so before payment; publish reports |
| Heir privacy | Store only name, relationship and share |

Principal is committed to the project and is not withdrawable. This must be shown and accepted before any real contribution.

# 11. Roadmap
- **To 5 January 2027:** fix payment reliability, simplify the mobile flow, show the water pilot on Testnet, record a video of at most three minutes and submit.
- **After the hackathon:** community feedback, legal review, a first cooperative or public partner, then a small real pilot.

# 12. Our Request to the Pi Core Team
We invite the Pi Core Team to give feedback on this model, advise on compliance, and consider working with us to test it and present it to interested public institutions.

Founder: Ismaël Dusengimana (@duseismael), Rwanda.
`
  }

];
