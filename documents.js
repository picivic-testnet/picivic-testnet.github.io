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
    id: "executive-dossier",
    category: "Executive Dossier & Economic Whitepaper",
    title: "Civic Legacy — Citizen Inclusion to Finance",
    subtitle: "Transforming Pi Coin from Transactional Currency into Sovereign, Income-Generating Civic Equity",
    author: "Ismaël Dusengimana (@duseismael)",
    date: "Pi Next Hackathon 2026",
    summary: "Vision, problem statement, economic thesis, how the platform strengthens Pi utility, the 6-stage civic lifecycle, stakeholder impact and the honest build status.",
    text: String.raw`
| Founder & Architect | Ismaël Dusengimana (Pi Pioneer: @duseismael) |
| Live Production URL | https://appciviclegacy0989.pinet.com (Developer Portal Mainnet app) • https://apppiciviclegacy0618.pinet.com (App Studio app) |
| Testnet application | https://appciviclegacy1588.pinet.com (Pi Browser) • https://picivic-testnet.github.io (test-Pi, no real value) |
| Mainnet listing status | Under review by the Pi team (stage 3 of 4 in the Developer Portal) |
| Backends | https://dusengimana-github-io.onrender.com (Mainnet) • https://picivic-testnet-backend.onrender.com (Testnet) — Node.js / Express on Render |
| Target Ecosystem | Pi Network Mainnet & PiNet Web Ecosystem |
| Submission Milestone | Midpoint & Final Award Evaluation (Dec 2026 – Jan 2027) |

# 1. Executive Vision: Why Civic Legacy Exists

Across developing economies and emerging municipalities worldwide, a silent economic trap holds back millions of hardworking families. When governments need to build vital public infrastructure—such as hydropower dams, clean water networks, mineral refining plants, agro-processing hubs, or cross-border railways—they routinely turn to high-interest foreign loans and external aid. While roads and power plants are built, the crushing burden of repaying that external debt falls directly onto ordinary citizens through decades of rising taxes, inflation, and lost economic sovereignty.

At the same time, tens of millions of Pioneers on Pi Network hold digital currency with few productive uses beyond spending. Civic Legacy (Citizen Inclusion to Finance) bridges these two realities with an intended economic model: instead of spending Pi once on consumable goods or land speculation, Pioneers contribute Pi to revenue-generating public infrastructure projects that are designed to produce recurring income from real project revenue and that can be passed on to registered heirs as a family Legacy. Yields are projections, not promises.

> **Core Economic Thesis: Turning Pi Coin into Productive Capital**
> When a Pioneer spends Pi on a one-time purchase, the asset is consumed and the Pi leaves their wallet. When a Pioneer stakes Pi through Civic Legacy into a solar mini-grid, mineral processing facility, or railway corridor, their Pi becomes productive civic capital. The intended model is that the infrastructure generates real-world revenue—electricity tariffs, freight fees, processing fees—and that a share of the net revenue is paid to contributors as recurring income, which could help households with education, healthcare and daily living. Principal is permanently committed to the project (it is not withdrawable), and returns are not guaranteed: they depend on real revenue, a legal structure reviewed per country, and a funded payout process (the App-to-User payout module is implemented and is being tested on the Testnet application).

# 2. How Civic Legacy Strengthens Pi Network Utility & Pi Coin Value

For Pi Network to achieve enduring global adoption and intrinsic value stability, Pi Coin must serve as the settlement rail for high-trust, high-retention, real-world economic production. Civic Legacy is engineered specifically to elevate Pi Network across four foundational dimensions:

- **Deep, Long-Term Utility Sink for Pi Coin:** Rather than speculative trading, Civic Legacy locks Pi into tangible, wealth-creating public infrastructure projects. Every project pooled on the platform creates sustained demand for Pi among citizens, municipalities, and regional cooperatives.
- **Intrinsic Value Appreciation Through Real Cash-Flow Backing:** By linking Pi micro-investments to revenue-generating physical assets (energy, transport, agro-industry, clean water), Pi Coin functions as an engine of real economic output. As infrastructure generates monthly revenue, Pi circulates continuously between citizens, local project operators, and household wallets.
- **Unmatched Daily Active Engagement & Viral PiNet Growth:** Through our Citizen-Powered Daily Ad Check-In Engine, active project investors return to the app every single day to broadcast official project campaigns across social media and PiNet links, driving organic user acquisition and daily retention across Pi's 60+ million user base.
- **One Pioneer, One Vote & Fair Cap Enforcement:** Votes and caps are bound to the Pi user ID (uid) confirmed by the Pi Platform. Pi authentication alone does not prove legal KYC status, and a person with several Pi accounts could try to bypass caps (a "Sybil" risk). Mitigations planned: server-side votes bound to uid, rate limits, anomaly monitoring and, where available, Pi KYC signals.

# 3. End-to-End System Architecture: The 6-Stage Civic Lifecycle

Every module demonstrated in our live application (https://appciviclegacy0989.pinet.com) follows a transparent lifecycle designed to reduce hidden budgets and corruption risk and to widen inclusion. The lifecycle is a design; what is already live and what is still simulated is stated in Section 5 and in the Project Blueprint document.

## Stage 1: Annual Public Budget Transparency & Citizen Ballot (Tab 1 — Budget Vote)

Participating governments (demonstrated across Rwanda, Tanzania, and Kenya) publish their entire annual infrastructure and expenditure pipeline openly inside the app—leaving zero room for hidden deals. Pioneers vote on every line item (default voting window in the blueprint: 3 days; majority decides, a tie returns the line to the State): non-commercial recurrent expenses (such as teacher and healthcare staff payrolls or tax administration) are assigned to the State Tax Budget for public accountability, while revenue-generating infrastructure projects are approved by citizen vote and move directly into the Citizen Pi Investment Marketplace.

## Stage 2: Capped Digital Civic Asset Marketplace & 100% Hard Lock (Tab 2 — Civic Assets)

Citizen-approved projects launch as fractionalized Digital Civic Assets with transparent target valuations, annual percentage yields (APY), a low Minimum Stake (accessible to everyday citizens), and a strict Anti-Monopoly Maximum Cap per Pioneer. No wealthy individual or institution can buy out an entire public asset. The maximum cap per Pioneer can never exceed 25% of the project target, so at least four co-owners are needed for every project. The moment community contributions reach 100% of the target capital, the project locks automatically and no further contributions are accepted. Contributions settle to the app wallet registered in the Pi Developer Portal; the Pi SDK does not route user payments directly to a ministry or treasury address, so release of funds to a project recipient must go through a documented, auditable disbursement process with milestone approvals.

## Stage 3: 5-Second Daily Civic Ad Check-In & Dynamic Redistribution (Tab 3 — Daily Ad Check-In)

While an approved project is raising capital (<100% funded), governments and project sponsors attach official promotional broadcasts and a fixed daily Pi ad reward pool. Active project investors perform one 5-second sponsored ad check-in per day to broadcast the project via PiNet. Investors who miss a day's check-in forfeit their share for that day, and those forfeited shares are designed to be redistributed among active promoters who checked in. Rewards are only real when a sponsor has actually funded the pool; until then, check-in rewards are estimates shown as pending (or simulated in Web Demo) and are not paid automatically. The ad campaign terminates automatically when the project hits 100% funding. This is an in-app engagement feature and is not the Pi Ad Network.

## Stage 4: Priority Citizen Employment & Beneficiary Substitution (Tab 4 — Legacy & Jobs)

When construction and operations begin, project investors and registered heirs are shortlisted first for roles that match their declared skills, subject to checking of qualification evidence by the implementing agency. Employment is not guaranteed. If a Pioneer investor lacks a specific technical qualification (such as Civil Engineering or Electrical Grid Operations), they can nominate a qualified registered family beneficiary from their Household Legacy Vault. The blueprint also plans a public payroll roster tied to verified identity to reduce "ghost worker" risk; software alone cannot prove physical attendance, so it must be paired with attendance records and spot audits.

## Stage 5: Generational Household Legacy Vault & Lifetime Monthly Yield (Tab 4 & Tab 5)

Once commissioned, the intended model is that infrastructure revenue funds monthly dividends to contributors. Yield is estimated daily (principal × declared APY ÷ 365) and would be paid monthly from actual net project revenue, never guaranteed. Every Pioneer can register a spouse, children or next of kin in the Household Legacy Vault (shares total at most 100%). These records are informational: whether an inheritance wish is legally enforceable depends on national succession law, and the blueprint plans document references and notary partnership in a pilot. Because principal is not withdrawable, contributors must see this disclosure before paying, and a legal review per pilot country is required because a non-redeemable, income-bearing contribution may be treated as an investment contract in some places.

## Stage 6: Real-Time Wallet Manager, Audit Ledger & Mainnet Compliance (Tab 5 & Tab 6)

Pioneers monitor their available Pi balance, staked civic equity, daily ad bonus deposits, and projected monthly yields in real time, backed by a privacy policy and terms of service and an effort to align with the Pi Network Mainnet Listing Guidelines. An operator-controlled outgoing wallet (Pi App-to-User) is implemented in code for bonuses and for an optional pilot-phase return of contributions; it needs a funded app wallet and a first verified Mainnet test. Automatic yield withdrawals still need a real revenue source.

# 4. Stakeholder Impact & Long-Term Economic Durability

| Stakeholder Group | Immediate Value Delivered | Long-Term Durability & Multi-Year Impact |
|---|---|---|
| Citizens & Households (Pioneers) | Accessible micro-contributions (3–10 Pi entry), estimated daily check-in rewards, and priority shortlisting for project jobs for self or qualified registered heirs. | Intended recurring income in Pi from real project revenue (not guaranteed), and a heritage record for family beneficiaries. |
| Governments & Municipalities | A complementary, debt-free funding channel for revenue-generating projects, backed by transparent citizen budget voting. | Possible lower reliance on external borrowing for such projects, citizen oversight of milestones, and better community buy-in. It is small relative to national infrastructure needs and cannot replace public finance. |
| Pi Network Ecosystem | Daily active use, one-Pioneer-one-vote governance utility, and PiNet sharing. | A pilot of Pi as productive capital for real-world assets, measured against published KPIs including negative findings. |

# 5. Honesty, Integrity & Engineering Roadmap to Mainnet Production

> **Transparent Statement of Current Build Status & Production Readiness**
> In keeping with the ethical standards of the Pi Next Hackathon 2026, this is what is true today. Statements and certificates produced by the application are demonstration records of this competition project, not legal documents. VERIFIED on a live network: Pi sign-in with server identity check on both applications; on the Pi Testnet application a 5 Test-Pi contribution approved and completed through the server, and an outgoing App-to-User payout of Test-Pi from the app wallet to a Pioneer (operator-confirmed). A real Mainnet payment of 5 Pi was reported by the founder earlier and is to be repeated and re-checked on the final Mainnet application. IMPLEMENTED on the server: payment approve / complete / incomplete-recovery with per-payment locking, a static project catalog, per-citizen minimum and maximum caps and the 100% lock; an outgoing App-to-User (A2U) wallet module (operator-triggered payouts with safety limits, and an optional pilot-phase automatic return of each contribution that is not counted as real funding), which has completed a payout on the Testnet application with test-Pi; it still needs more Testnet payouts to different Pioneers, and an approved outgoing wallet and a first verified payout on Mainnet; optional PostgreSQL storage of Pioneer records, payments, payouts and a sign-in / contribution / payout activity log, so records can survive server restarts. IMPLEMENTED AS SIMULATION (stored only in the user's own browser, so not yet enforceable across users): budget votes, daily check-ins and ad pools, heirs, the recruitment shortlist and the country registry. Registry entries, ministry names, vote tallies, investor counts, APY figures and ad pools are illustrative demonstration data, not verified governments, offers or promises. PLANNED: server-side votes, check-ins and heirs in the database; an operator-managed list of verified authorities (KYB); revenue-based monthly dividend settlement; automated tests; a legally reviewed pilot with a real partner. Final submission deadline: 5 January 2027, 11:59 PM PT.

---

**Submitted with Integrity & Commitment to the Pi Ecosystem:** Ismaël Dusengimana — Founder & Lead Architect, Civic Legacy (Pi Username: @duseismael)
`
  },

  {
    id: "system-blueprint",
    category: "Project Blueprint & System Architecture",
    title: "Civic Legacy: Citizen Inclusion to Finance & Generational Wealth",
    subtitle: "Complete Humanized Project Blueprint & System Architecture (Pi Next Hackathon 2026)",
    author: "Ismaël Dusengimana (@duseismael)",
    date: "Pi Next Hackathon 2026",
    summary: "Executive summary and core vision, multi-country budget transparency, the capped civic asset marketplace, the daily ad check-in engine, the Legacy vault and the wallet manager.",
    text: String.raw`
**Live Production Prototype:** https://appciviclegacy0989.pinet.com

# 1. Executive Summary & Core Vision

Civic Legacy is a civic co-investment and participatory-budgeting application built for Pi Network. Across developing and emerging economies, governments frequently rely on high-interest foreign loans and external aid to fund essential infrastructure—leaving citizens to repay through taxes without owning a share of the resulting assets. Civic Legacy explores a different model in which citizens can take part in funding suitable, revenue-generating public projects and, in time, share in their revenue and pass that participation to heirs. This is an intended model, not a legal guarantee, and it complements rather than replaces public finance.

The platform uses Pi Authentication and Pi Payments, with every payment re-verified by our server against the Pi Platform, to support one-Pioneer-one-vote governance and enforce anti-monopoly investment caps. The app has two wallet directions: incoming (Pioneer to app wallet) and outgoing (app wallet to Pioneer, Pi App-to-User). Outgoing payouts are implemented in code with limits and an audit trail, but revenue-based monthly dividends are PLANNED: they need a funded app wallet and a real project revenue source. This project is built for the Pi Next Hackathon 2026 and is not endorsed by Pi Network or any government unless documented evidence is published.

# 2. Multi-Country Onboarding & Full Budget Transparency (Tab 1: Budget Vote)

Any participating nation or municipality (demonstrated across Rwanda, Tanzania, and Kenya) publishes its complete annual infrastructure and public expenditure pipeline openly on Civic Legacy—preventing hidden deals or diverted public funds.

- **Citizen Ballot Classification:** Pioneers review every proposed budget item and cast one vote per budget line assigning it to one of two tracks (votes are currently stored in the user's browser; server-side votes are planned):
- **Track A — Citizen Pi Micro-Investment (Revenue-Generating Infrastructure):** Commercial public assets such as hydropower dams, solar mini-grids, mineral refining plants, agro-processing hubs, and railways are approved by citizen vote to become Digital Civic Assets.
- **Track B — State Tax Budget (Recurrent Public Administration):** Non-commercial public duties such as teacher and healthcare worker salaries, judicial reforms, and tax administration remain under the State Tax Budget, funded by tax revenue with full public accountability.

# 3. Capped Digital Civic Asset Marketplace (Tab 2: Civic Assets)

Once citizens approve a revenue-generating project, it moves immediately into the Civic Assets Marketplace as a tokenized infrastructure pool with a transparent valuation in Pi.

- **Anti-Monopoly Minimum & Maximum Caps:** Every Pioneer contributes between a defined Minimum Stake (e.g., 5 Pi) and a strict Maximum Cap per Citizen. The cap can never exceed 25% of the project target (for example, at most 125 Pi on a 500 Pi project), so at least four co-owners are needed. This limits capture by wealthy individuals, although several Pi accounts held by one person could still bypass it, which is why identity assurance matters.
- **Automatic Lock at 100% Funding:** As soon as contributions reach 100% of the target capital, the project locks automatically and no further contributions are accepted. The server re-checks every payment against its own project catalog (project, target, minimum, cap, the Pioneer's running total and remaining capacity); the browser is never trusted for amounts.
- **Where the Pi goes:** a Pi user-to-app payment settles to the app wallet registered in the Pi Developer Portal. It cannot be routed directly to a ministry or treasury address. Release of funds to a project recipient is therefore a separate, documented disbursement with milestone approvals.
- **Principal is not withdrawable:** contributed Pi is committed to the project. Contributors are shown this, and that returns are not guaranteed, before they pay.

# 4. Citizen-Powered Daily Ad Check-In & Dynamic Bonus Engine (Tab 3: Daily Ad Check-In)

While an approved project is actively raising capital (below 100% funded), the sponsoring authority provides a promotional broadcast and is meant to pre-fund a Daily Ad Reward Pool in Pi. A pool is shown as paid only if a sponsor has actually funded it; otherwise it is labelled as simulated or estimated.

- **5-Second Sponsored Civic Broadcast:** Active investors perform one daily check-in per invested project by watching a 5-second civic sponsor broadcast that shares a verified PiNet promotional link across social channels.
- **Dynamic Bonus Redistribution Formula:** Daily Bonus = (Project Daily Ad Pool + Forfeited Missed Shares) / Active Check-In Investors Today. Investors who skip their daily check-in forfeit that day's reward share, which is redistributed to active promoters. On Mainnet these amounts are recorded as pending estimates and are not paid automatically; in Web Demo they are simulated.
- **Automatic Termination at 100% Funding:** The moment a project hits 100% funding, the promotional ad campaign and daily check-in rewards terminate automatically.

# 5. Household Legacy Vault & Priority Citizen Recruitment (Tab 4: Legacy & Jobs)

Civic Legacy links infrastructure ownership directly to household prosperity and job creation.

- **Generational Household Legacy Vault:** Pioneers register their spouse, children, or next of kin along with their professional qualifications. Heir shares total at most 100% and the owner keeps the rest. These records are informational; legal effect depends on national succession law and may need a will or notary. Because heirs may include minors, heir data is kept minimal, is never shown publicly, and full national ID numbers are not collected.
- **Priority Citizen Employment & Beneficiary Substitution:** Investors and registered heirs are shortlisted first for project roles that match their declared skills (employment is not guaranteed; qualification evidence is checked by the implementing agency). If an investor lacks the required technical qualification for a specific role, they can assign the priority job offer directly to a qualified registered beneficiary on the Official Recruitment Notice Board.

# 6. Live Pi Wallet Manager & Lifetime Monthly Yield (Tab 5: Wallet & Ledger)

Integrated directly with Pi Browser via Connect Pi Wallet and secure Logout controls, the Wallet Manager gives every citizen real-time financial visibility.

- **Real-Time Balance & Ledger:** Displays available Pi balance, total active civic equity staked, estimated daily ad bonuses, and projected (estimated, not guaranteed) monthly yield once infrastructure projects begin generating commercial returns. Pending yield is shown separately from the available balance.
`
  },

  {
    id: "project-blueprint",
    category: "Project Blueprint & Research Foundation",
    title: "Civic Legacy — Project Blueprint & Research Foundation",
    subtitle: "Problem statement, mission and vision, baseline and targets, hypotheses, risks, honest build status and roadmap",
    author: "Ismaël Dusengimana (@duseismael)",
    date: "19 December 2026 • Version 1.0 • Pi Next Hackathon 2026",
    summary: "Problem statement, mission and vision, baseline and targets (KPIs), literature themes, hypotheses, risk register, anti-corruption design, honest build status and roadmap to 5 January 2027.",
    text: String.raw`
> **Honesty statement.** All yield figures (APY), ad-pool sizes, vote tallies, investor counts and workforce pay rates in the application are illustrative demonstration data, not offers or promises. Registry names, credential IDs and treasury addresses shown in the demo are placeholders and do not represent verified governments. Nothing here claims endorsement by Pi Network or any government.

# 1. Problem Statement

Citizens of low- and middle-income countries are financially excluded from the infrastructure they pay for. Three linked failures follow:

- **Debt without ownership.** Infrastructure is financed through external borrowing. Debt service is socialised through taxation and inflation, while revenue and equity accrue to lenders, contractors or the State. Citizens are payers, never owners.
- **Opacity and leakage.** Budgets, procurement and payrolls are hard for citizens to audit. Ghost workers, inflated costs and favouritism divert funds and erode trust.
- **Idle digital wealth and weak household resilience.** Pioneers hold Pi but have few verifiable, productive, long-horizon uses. Households lack recurring income and a clear way to pass assets to the next generation, and educated youth remain unemployed while projects are staffed through informal networks.

| Group | Pain point |
|---|---|
| Households / Pioneers | No access to small-ticket, transparent, revenue-backed assets; no recurring income; unclear inheritance of digital wealth. |
| Youth and graduates | High qualified unemployment; opaque hiring for public projects. |
| Governments / municipalities | Constrained fiscal space; reliance on conditional foreign loans; low citizen buy-in. |
| Pi ecosystem | Need for real-world utility, daily engagement and retention beyond speculation. |

# 2. Mission, Vision and Values

- **Vision:** a world where every citizen co-owns the public infrastructure they depend on, and that ownership becomes a family legacy rather than a debt.
- **Mission:** give Pioneers a transparent, capped and auditable way to vote on, fund, monitor and benefit from public infrastructure using Pi, with fair access to jobs and a clear path of inheritance.
- **Core values:** transparency, one person one vote, anti-monopoly participation, honesty about risk, privacy by design.

# 3. Baseline and Pilot Targets

Baselines are 0 for platform metrics (new product). Targets are proposals for a six-month pilot and will be revised after the first measurement cycle.

| KPI | Target (pilot, 6 months) | Measured by |
|---|---|---|
| Verified Pioneers with at least 1 vote | 1,000 or more | Server vote table, unique Pi uid |
| Median contribution as % of project cap | 30% or less | Payment ledger |
| Share of capital from the top 10% of contributors | 40% or less | Payment ledger (concentration index) |
| 7-day check-in retention of contributors | 35% or more | Check-in log |
| Payroll roles tied to verified identity | 100% per funded project | Roster vs partner payroll audit |
| Contributors who registered heirs with a document reference | 40% or more | Vault records (privacy-preserving counts) |
| Unreconciled payments | 0 | Server vs Pi Platform reconciliation |

# 4. Literature Themes and Research Gap

| Theme | Idea | Design implication | Limit |
|---|---|---|---|
| Participatory budgeting | Residents deliberate and vote on municipal investment (Porto Alegre, from 1989) | Budget ballot with one vote per Pioneer | Effect depends on government follow-through; votes are advisory unless a government commits |
| Commons governance | Ostrom (1990): clear boundaries, graduated rules, monitoring | Caps, minimum stakes, public rosters | Infrastructure is not always a classic commons; legal ownership must still be defined |
| Development as freedom | Sen (1999): economic opportunity and transparency | Link ownership, jobs and transparency | A smartphone and Pi access are themselves barriers |
| Property and capital | de Soto (2000): unrecorded assets cannot be leveraged | Auditable records of stakes and heirs | App or on-chain records are not automatically legal title |
| Public investment | Mazzucato (2013): citizens bear risk but rarely share upside | Citizen share of project revenue | Revenue-sharing needs a legal vehicle |
| Inequality | Piketty (2014): returns on capital can concentrate wealth | Small tickets and anti-monopoly caps | Caps can be bypassed by multiple identities |
| Civic crowdfunding | Davies (2014) on crowdfunding public goods | Open pool with a hard stop at 100% | Favours well-organised neighbourhoods; legal classification issues |
| Mobile retail bonds | Kenya M-Akiba (2017) | Shows mobile micro-investment in public debt is feasible | A regulated State instrument; Civic Legacy is not one and must not be presented as one |
| Blockchain and public goods | Tamper-evident ledgers (Nakamoto, 2008) | On-chain settlement and public roster | Immutable records do not make off-chain data truthful |
| Debt sustainability | IMF / World Bank frameworks | A complementary, debt-free channel | Small relative to national needs |

**Research gap.** Prior work covers participatory budgeting, civic crowdfunding and retail public bonds separately. We found no widely documented system that combines citizen routing votes between tax-funded and citizen-funded tracks, capped identity-bound micro-contributions in a native digital currency, verified heir registration with job priority, and a public verified payroll roster. This claim should be re-checked with a systematic literature search, and every citation verified against its original source before final submission.

# 5. Hypotheses

| ID | Hypothesis | Falsified if |
|---|---|---|
| H1 | One-person-one-vote plus per-citizen caps gives a broader contributor base than uncapped funding | Concentration is not lower than an uncapped baseline |
| H2 | A daily check-in raises 7-day and 30-day retention of contributors | No meaningful retention difference in an A/B test |
| H3 | A verified payroll roster reduces unmatched or duplicate payroll entries | Unmatched entries do not fall |
| H4 | Citizens route revenue-generating projects to citizen funding and recurrent costs to the tax budget | No systematic pattern by project type |
| H5 | Heir registration with document references increases trust and long-horizon participation | No difference in trust or contribution behaviour |

The pilot should use informed consent, anonymised analysis and pre-registered metrics, and should report negative results.

# 6. Core Rules and Formulas

- Per-citizen cap: maximum cap is at most 0.25 × target, guaranteeing at least 4 co-owners.
- Allowed contribution: the minimum (relaxed only when less can still be accepted) up to the maximum allowed, where maximum allowed = the smaller of the remaining target and the cap minus what the Pioneer already contributed.
- Daily yield estimate: principal × APY ÷ 365. Monthly estimate: principal × APY ÷ 12.
- Ad share: daily pool ÷ active check-ins that day; missed shares are redistributed to active participants.
- Heir split: owner share = 100% minus the total of heir shares; each distribution = project distribution × share.

## The "irrevocable legacy" principle

Contributed principal is committed to the physical asset and is not withdrawn; the holder receives income and may pass the position to heirs. This needs two things before launch: a clear disclosure before payment that principal cannot be withdrawn and returns are not guaranteed, and a legal vehicle, because a non-redeemable but income-bearing contribution may be treated as an investment contract or security in some jurisdictions. A legal review per pilot country is required.

# 7. System Architecture

| Layer | Technology | Responsibility |
|---|---|---|
| Frontend | index.html, documents.js, privacy.html (GitHub Pages and PiNet host) | UI, Pi SDK calls, environment detection, local state, document reader |
| Backend | Node.js / Express on Render, two separate services (Mainnet and Testnet, each with its own key) | Verify the access token via the Pi Platform identity endpoint; approve, complete and recover payments; validate against the server catalog; per-payment locking; operator-only outgoing payouts |
| Pi Platform | Pi SDK v2.0, Platform API v2 | Authentication (username, payments), payment lifecycle, blockchain settlement |
| Data today | Browser localStorage; server in-memory maps | Prototype only, not sufficient for production |
| Data target | PostgreSQL | Votes, check-ins, payments ledger, heirs (encrypted fields), rosters, audit log |

**Environments.** Pi Mainnet (real Pi, on the pinet.com hosts and the official origins), Pi Testnet (a separate Developer Portal app with its own Pi Browser link, its own backend service, its own API key and app wallet; it uses test-Pi, which has no real value) and Web Demo (clearly badged simulation for evaluators outside Pi Browser). The network is chosen by the page host, and each backend accepts only its own origins and never trusts a client-supplied network flag.

## Payment flow (user to app)

1. The client calls Pi authentication with the username scope and sends the access token to the server, which confirms the identity with the Pi Platform.
2. On contribution, the client requests the payments scope and creates the payment with the project ID in its metadata.
3. The server re-reads the payment from the Pi Platform, checks the uid, project, status, amount range and caps, reserves the amount, then approves.
4. The Pioneer signs in Pi Wallet and the blockchain transaction is created.
5. On completion, the server checks the txid and transaction verification, completes the payment and updates project totals (idempotent, per-payment lock).
6. Interrupted payments are recovered after sign-in.

**Treasury correction.** A user-to-app payment settles to the app wallet registered in the Pi Developer Portal. The SDK does not let an app route a user payment directly to a third-party ministry address, so any statement that funds settle directly to a country treasury is not accurate. Contributions go to the app wallet and are released to the project recipient through a documented, auditable disbursement with milestone approvals.

# 8. Risk Register

| Risk | Severity | Mitigation |
|---|---|---|
| Contributions with promised yield may be classed as securities or unlicensed fundraising | High | Legal opinion per pilot country; avoid yield promises; use a regulated partner entity if required |
| Government identity spoofing (fake verification) | High | Verification only server-side by the operator or Pi Core Team, never by a client-side credential string |
| Multiple Pi accounts to bypass votes and caps | High | Bind votes to Pi uid; use Pi KYC signals where available; rate limits; anomaly flags |
| Misleading claims (yield, endorsement, direct treasury settlement) | High | State only verified facts; keep disclaimers |
| Loss of state (in-memory server, browser storage) | High | PostgreSQL, backups, reconciliation against the Pi Platform |
| Heir data privacy (national IDs, minors) | High | Minimal data, encryption, no public display, consent rules, deletion process |
| Inheritance conflicts with national succession law | Medium | Records are informational; document references; notary partners in a pilot |
| Ad escrow not backed by real sponsor funds | Medium | Show a pool as paid only when funded; otherwise label as simulated |
| Payment edge cases (cancelled, expired, duplicate) | Medium | Idempotent completion, incomplete-payment recovery, reconciliation |
| Cold start of the free hosting tier causing expired payments | Medium | Wake-up pings; consider a paid instance |

# 9. Anti-Corruption and Workforce Transparency

- **Roster publication:** each role (engineer, supervisor, technician, mason, daily labourer) lists tier, pay rate and verified identity once the worker consents.
- **Priority hiring:** holders and registered heirs are shortlisted first; qualification evidence is checked by the implementing agency before a role is confirmed.
- **Milestone disclosure:** the agency posts project updates and expenditure summaries with document references, and the community can flag discrepancies.
- **Limits:** software cannot prove a worker attended site, so it must be paired with attendance records and spot audits. Ghost-worker risk is reduced, not eliminated.

# 10. Current Build Status (honest assessment)

| Capability | Status | Notes |
|---|---|---|
| Pi sign-in (username scope) with server verification | VERIFIED | Successful Mainnet authentication confirmed by the server (@duseismael) |
| Testnet application (separate app, backend and app wallet) | IMPLEMENTED (testing) | Developer Portal Testnet app with verified public URL; payment and payout tests in progress |
| Mainnet listing | UNDER REVIEW | Submitted in the Developer Portal; awaiting the Pi team |
| Mainnet payment approve and complete | FOUNDER-REPORTED (1 payment) | One real 5 Pi stake reported; keep the full txid and screenshots as evidence and repeat it on the final Mainnet app before submission |
| Per-citizen minimum and maximum caps, 100% lock | IMPLEMENTED | Server catalog and client; the catalog is static and must stay in sync with approved projects |
| Budget votes, check-ins, heirs, roster | IMPLEMENTED (SIMULATION) | Stored in the user's browser, so one-person-one-vote and ad pools are not yet enforceable |
| Country registry and verification | IMPLEMENTED (SIMULATION) | Must move server-side with an operator-managed allow-list |
| Ad rewards and escrow | IMPLEMENTED (SIMULATION) | No real pool or payout |
| Outgoing wallet (App-to-User): operator payouts and optional pilot-phase return | VERIFIED on Testnet (first payout); Mainnet pending | Server module with serial queue, limits and audit log; operator console with a confirmation dialog; the Pioneer must first allow payouts to the wallet; Mainnet needs an approved outgoing wallet and its own first payout |
| Account statements, Certificates of Investment, heir certificates and stamp | IMPLEMENTED (DEMONSTRATION RECORDS) | Built on the device from recorded activity; Testnet documents are marked not official; they are part of the Pi Next Hackathon 2026 competition project and are not legal documents to be relied on or kept as true records |
| Project durability declaration (perpetual, or fixed term with refund of all Pi plus yield at the end) | IMPLEMENTED (DECLARATION ONLY) | Declared at project registration and shown on project cards and certificates; automatic refund, dissolution or hand-over at the end of a term is NOT implemented and would need escrow and a legal structure |
| Heir receiving account and per-beneficiary Claim buttons (balance split by registered shares) | IMPLEMENTED (SIMULATION) | Works in Web Demo only. Real payouts to heirs are NOT supported yet: the Pi Platform pays Pi only to the Pi wallet of a Pioneer who signed in to the app; card, bank and currency conversion are not available through Pi Network and would need a licensed payment partner |
| Revenue-based monthly dividends | PLANNED | Needs a real project revenue source and a legal structure |
| Direct settlement to ministry wallets | NOT SUPPORTED | See the treasury correction above |
| Database storage of Pioneers, payments, payouts and activity log | IMPLEMENTED (optional PostgreSQL) | Records survive restarts when a database is connected; votes, check-ins and heirs are not yet in the database |
| Automated tests, monitoring | PLANNED | Engineering item |

**Priority engineering tasks, in order:** run more Testnet payouts to different Pioneers; move votes, check-ins and heirs to PostgreSQL behind uid-authenticated endpoints; replace client-side verification of authorities with an operator-managed allow-list; make the project catalog dynamic from the database; handle network modes safely; add automated tests for caps, locking, duplicates and recovery; keep the privacy policy current; keep all copy free of guaranteed-return language, direct-treasury claims and implied government endorsement.

# 11. Pi Next Hackathon Compliance

Requirements are taken from the public Pi Next overview; re-check the official page and the Developer Web Console before submitting. Each team member registers individually. Needed for submission: a public demo video of three minutes or less, an English app name, logo, description and preview images, PiNet integration with the app URL matching the Developer Portal exactly, a privacy policy, and alignment with the Mainnet Listing Guidelines. The Pi Ad Network is described in public information as Testnet-only for now, so the check-in is presented as an in-app engagement feature, not Pi Ad Network monetisation.

# 12. Roadmap to the Final Submission

| Dates | Deliverable |
|---|---|
| 19–21 Dec | Publish updated files; set the API key and allowed origins on the host; test end to end |
| 22–26 Dec | PostgreSQL schema and endpoints for votes, check-ins and heirs; server-side authority allow-list; unit tests |
| 27–30 Dec | Pilot partner outreach (cooperative or district); legal review notes; final disclosures; accessibility and mobile pass |
| 31 Dec – 2 Jan | Record the demo video; prepare logo, English description and previews; collect Mainnet evidence |
| 3–4 Jan | Final regression; freeze code; submit in the Developer Web Console |
| 5 Jan 2027 | Deadline 11:59 PM PT (6 Jan 07:59 UTC). Submit at least a day early |
| Q1–Q2 2027 | Pilot, A2U dividend engine, KPI measurement and publication of results |

# 13. Ethics and Evaluation

- Collect the minimum data; separate identity from analytics; honour deletion requests; never display heirs publicly.
- Pilot participants give informed consent, including that principal is not withdrawable and returns are not guaranteed.
- Prevent minors from contributing, show contribution limits and discourage borrowing to invest.
- Publish KPI results, incidents and corrective actions.

# 14. Outgoing Wallet (App-to-User) and the Pilot Phase

The application now has both wallet directions. **Incoming:** a Pioneer pays the app wallet registered in the Pi Developer Portal. **Outgoing:** the server sends Pi from that app wallet to a Pioneer's Pi wallet using the Pi App-to-User flow.

- **Flow:** the server creates the payment with the Pi Platform API, builds and signs the blockchain transaction with the app wallet key (held only in a server secret, never in code or in the browser), submits it, and then completes the payment with the transaction ID.
- **Uses:** operator-triggered bonuses and grants to Pioneers, and an optional pilot-phase return of contributions.
- **Safety controls:** only operators verified by the Pi Platform can send; a maximum per payout and a daily limit; one payout at a time in a serial queue; unfinished Pi payments are settled before a new one; a rejected transaction is cancelled and can be retried; a transaction with an unknown outcome is held for manual review so it is never sent twice; every step is written to an audit log.
- **Pilot phase (optional, off by default):** while the project is waiting for the hackathon results, each verified contribution can be returned in full and automatically to the contributor. The contributor is told before paying, the return is shown in their ledger with its transaction ID, and the contribution is recorded as a pilot participation that is **not** counted as real project funding and carries no yield right. New contributions pause if the return wallet is not ready.
- **After the pilot:** contributions become real commitments; principal cannot be withdrawn, and only yield may be paid out, funded from real project revenue.
- **Limits and open items:** payout and audit records are in server memory until the database exists; the app wallet must hold enough Pi (each transaction also pays a small network fee); the first live payout on each network must be tested and recorded as evidence (Testnet first, with test-Pi). Check the official Pi Next rules for how pilot-phase returns are treated before relying on them.
`
  }


];
