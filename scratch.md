I want to create a work request for rehauling the current onboarding experience and adding the Meraki and Mist API integration. 
The directions for creating the WR are in the uploaded file. These are additional instructions i was given.
1. What’s the problem and its impact?
2. Why is it important to solve it now?
3. Who’ll be our point of contact and relevant stakeholders?
4. When is the work needed?
5. How does this contribute to our OKRs?
6. Are there any dependencies or constraints present?
7. Is this work technically and logistically feasible within the given constraints?
8. What we'll we deliver (along with its definition of done) and what impact or results we expect from our work?
9. Can we break the request in various pieces to tackle them separately?

This is what i put in as a starting point: The LP for API token based onboarding for Juniper Mist released this June. We are currently in the in development creating the integration for Cisco Meraki. As the product evolves we will continue onboarding more and more vendors. We need a cohesive experience to manage the same along with the preexiting integrations. Link for mocks:https://main.d1uw0o7ugafoic.amplifyapp.com/integrations

Help me answer all of the requirements needed for the WR, so i can create a Jira item. Use brainstorming if needed. This just needs to be text to accompany the mocks we are building.

---

## WR draft

**Summary:** Redesign the integrations catalog to scale across network vendors (Mist, Meraki, and beyond)

**Why is this important? What's the problem, its impact, and relation to OKRs?**

Today's "Add an integration" experience was built for a small, fixed set of connectors. Juniper Mist (LP shipped this June) and Cisco Meraki (in development) are the first of many vendor integrations on our roadmap — but the current flat picker has no way to distinguish a vendor with a full setup wizard from one that's coming soon, or a direct vendor API from an agent-based protocol (SNMP, NetFlow, Syslog) or a CloudFlow log source (AWS/GCP/Azure). Every new vendor we add makes the picker more cluttered and inconsistent, and customers can't tell what's actually usable today versus planned.

Impact: unclear onboarding increases support questions ("is X supported yet?"), risks customers abandoning setup mid-flow, and forces the team to make ad hoc UI calls for every new vendor instead of dropping into a defined pattern.

Relation to OKRs: [fill in exact OKR wording] — directionally this supports (a) growing the number of supported network vendors and (b) improving onboarding activation / time-to-first-value by making setup status unambiguous.

**Why now?**

Mist already shipped and Meraki is actively in development — if we don't define the scalable pattern now, Meraki launches into the same ad hoc structure Mist did, and we redo this work again for the next vendor (Fortinet, Arista, Aruba, and Palo Alto are already slotted in as "coming soon" in the design). Solving it now means Meraki ships into the right pattern from day one instead of requiring rework later.

**What are the desired outputs/outcomes? (deliverables, DoD, impact)**

Deliverable: a redesigned "Add an integration" modal with 3 labeled panels — Direct Vendor Integrations, Agent Based Integrations, CloudFlow Logs — covering 11 tiles total: 2 live vendor integrations (Mist, Meraki) with real setup wizards, 4 coming-soon vendors (Fortinet, Arista, Aruba, Palo Alto), 3 agent-based protocols (SNMP Metrics, NetFlow Logs, Syslogs), and 3 CloudFlow log sources (AWS, GCP, Azure) — each with a real vendor/cloud logo where one exists.

Definition of done: matches the mocks (linked below); Mist and Meraki continue routing into their existing multi-step setup wizard unchanged; every other tile routes to a lightweight "coming soon" placeholder instead of a broken/empty wizard; panel grouping and logos verified against the mocks; passes design review.

Expected impact: customers get a clear, scalable view of what's available vs. coming soon, which should reduce "is X supported" support volume and onboarding drop-off. For the team, it sets a reusable pattern so each future vendor (Fortinet, Arista, Aruba, Palo Alto, and beyond) slots into an existing structure instead of triggering another UX redesign.

**Where should we track this? (linked initiative)**

[Link to the parent initiative/epic for the integrations catalog, if one exists — otherwise this WR can be the initiating ticket for one.]

**When is this needed?**

FY26Q3. Label: `FY26Q3`. Due date: [fill in specific date — factor in time for design review].

**Who's requesting and who are the stakeholders/point of contact?**

Reporter: [you, as PM]. Point of contact: [fill in]. Relevant stakeholders: [fill in — likely the eng lead building Meraki, support/CS if they field onboarding questions, and any PM(s) planning the next vendor integrations after Meraki].

**Dependencies / constraints**

- Depends on the existing `SetupWizard` framework — only Mist and Meraki have a real multi-step wizard today; every other tile needs a "coming soon" placeholder until its wizard is built.
- No new backend/API dependencies for this redesign itself — it's a frontend restructuring of the existing catalog data model and modal UI. Mist's and Meraki's underlying integration logic is unaffected.
- Constraint: real vendor/cloud logos need to be sourced from license-clean sources (e.g., Simple Icons, Wikimedia Commons, or official brand assets) for the 9 tiles that show a logo.

**Feasibility**

Yes — technically and logistically feasible within current constraints. No new dependencies, no backend changes, and no changes to Mist/Meraki's existing wizards are required; this is scoped as a frontend restructuring (data model + modal layout) that reuses existing components.

**Breaking into pieces**

Kept as one combined WR: the catalog/panel redesign (including the "coming soon" placeholder pattern) is one cohesive piece of design work, and Mist/Meraki's actual wizards ship on separate engineering tracks unaffected by this change. If scope grows, the coming-soon vendor wizards (Fortinet, Arista, Aruba, Palo Alto) are natural candidates for their own follow-up WRs later, linked back to this one as "is a follow up action."

**Mocks:** https://main.d1uw0o7ugafoic.amplifyapp.com/integrations
