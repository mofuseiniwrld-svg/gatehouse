/* Gatehouse engine: one sentence -> company plan, risk-gated tasks, budget ledger, hash-chained audit log.
   Pure JS, no network, no LLM. Runs in browser and node. */
(function (root) {
  const KINDS = {
    saas: /\b(app|software|saas|tool|platform|dashboard|api|automation|plugin|extension|bot)\b/i,
    ecom: /\b(sell|shop|store|ecommerce|e-commerce|products?|clothing|candles?|coffee|jewelry|skincare|merch|handmade|furniture)\b/i,
    content: /\b(newsletter|course|podcast|youtube|community|creator|blog|cohort|membership)\b/i,
    local: /\b(restaurant|cafe|salon|gym|clinic|bakery|barber|studio|laundry|repair shop)\b/i,
    service: /\b(agency|consult\w*|service|freelanc\w*|cleaning|coaching|design|marketing|bookkeeping|accounting|audit|setup)\b/i
  };
  const LABEL = { saas: "Software product", ecom: "Online store", content: "Content business", local: "Local business", service: "Service business" };

  function detectKind(s) {
    for (const k of ["local", "content", "saas", "ecom", "service"]) if (KINDS[k].test(s)) return k;
    return "service";
  }
  function title(w) { return w.replace(/\b([a-z])/g, (m) => m.toUpperCase()); }
  function parseBrief(raw) {
    const s = String(raw || "").trim().replace(/\s+/g, " ");
    const kind = detectKind(s);
    let m = s.match(/(?:called|named)\s+["']?([A-Z0-9][\w&'-]*(?:\s[A-Z0-9][\w&'-]*)?)/);
    const name = m ? m[1] : null;
    m = s.match(/\bfor\s+((?:(?!\b(?:that|who|which|so|to|in|with|at)\b)[^,.;]){3,60})/i);
    const audience = m ? m[1].trim() : "early customers in your network";
    m = s.match(/\$\s?(\d{1,6})(?:\s?(?:\/|per|a)\s?(mo|month|hour|hr|week|year|yr|project))?/i);
    const price = m ? Number(m[1]) : null;
    const per = m && m[2] ? ({ mo: "month", month: "month", hour: "hour", hr: "hour", week: "week", year: "year", yr: "year", project: "project" })[m[2].toLowerCase()] : null;
    m = s.match(/\bin\s+([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)/);
    const region = m ? m[1] : null;
    let offer = s.replace(/^(i|we)\s+(want to|will|am going to|are going to|plan to)?\s*/i, "").replace(/^(start|launch|build|run|create|open)\s+(a|an|the)?\s*/i, "").replace(/[.!]$/, "");
    if (offer.length > 90) offer = offer.slice(0, 90).replace(/\s\S*$/, "") + "…";
    const company = name || title((offer.split(/\s+/).filter((w) => w.length > 3).slice(0, 2).join(" ")) || "Your Company");
    return { raw: s, kind, label: LABEL[kind], name: company, audience, price, per, region, offer };
  }

  // risk classes -> gate policy
  const RISK = {
    draft:   { label: "Draft",   gate: false, note: "Internal draft. Nothing leaves the building." },
    account: { label: "Account", gate: true,  note: "Creates an account or credential." },
    publish: { label: "Publish", gate: true,  note: "Goes public under your name." },
    external:{ label: "Send",    gate: true,  note: "Messages a real person." },
    spend:   { label: "Spend",   gate: true,  note: "Moves money." }
  };

  function T(day, lane, risk, title, detail, cost, agent) { return { day, lane, risk, title, detail, cost: cost || 0, agent: agent || lane }; }

  function generatePlan(brief, opts) {
    opts = opts || {};
    const t0 = (typeof performance !== "undefined" ? performance.now() : Date.now());
    const k = brief.kind, n = brief.name, a = brief.audience;
    const price = brief.price != null ? "$" + brief.price + (brief.per ? "/" + brief.per : "") : "to be set on Day 2";
    const verbs = { saas: "ship a narrow first version", ecom: "list the first 5 products", content: "publish the first issue", local: "open bookings", service: "package one fixed-scope offer" };
    const tasks = [
      T(1, "Strategy", "draft", "Positioning one-pager", "Who " + n + " is for (" + a + "), the problem, why now, what it is not.", 0, "Strategist"),
      T(1, "Strategy", "draft", "Ideal customer profile and 20-prospect spec", "Who to find first, where they gather, 5 qualifying questions.", 0, "Researcher"),
      T(1, "Brand", "spend", "Register the domain", "One domain for " + n + ", first year, no add-ons.", 12, "Operator"),
      T(2, "Offer", "draft", "Offer and pricing sheet", "Price at " + price + ". Three tiers or one fixed scope, with the refund line written out.", 0, "Strategist"),
      T(2, "Site", "draft", "Landing page copy and layout", "Headline, proof slots, FAQ, one call to action. Built as a static page.", 0, "Builder"),
      T(2, "Site", "publish", "Publish the landing page", "Puts the page live at a public address.", 0, "Operator"),
      T(3, "Ops", "account", "Create the business inbox and payment link", "Shared mailbox and a hosted payment link. No card stored by Gatehouse.", 0, "Operator"),
      T(3, "Outreach", "draft", "Three outreach messages", "Short, specific, one ask. Written for " + a + ".", 0, "Writer"),
      T(3, "Outreach", "external", "Send first 10 outreach messages", "Ten named people from the prospect spec. You see every message first.", 0, "Operator"),
      T(4, "Content", "draft", "Launch post and two follow-ups", "One story-first post, two shorter reuse versions.", 0, "Writer"),
      T(4, "Content", "publish", "Publish the launch post", "Posts to your account.", 0, "Operator"),
      T(5, "Growth", "spend", "Run a 3-day paid test", "A small ad budget to learn which headline pulls. Hard stop at the amount.", 30, "Growth"),
      T(6, "Outreach", "external", "Send follow-ups to non-replies", "One follow-up, only to people who did not answer.", 0, "Operator"),
      T(7, "Review", "draft", "Week-one review", "Replies, visits, money in, money out, the one thing to change.", 0, "Analyst")
    ];
    const extra = {
      saas: [T(2, "Product", "draft", "Scope the first version", "One job done well, a cut list of what is out, a 5-day build plan.", 0, "Builder"), T(5, "Product", "spend", "Hosting and database above free tier", "Only if free tiers are exhausted.", 10, "Operator")],
      ecom: [T(2, "Product", "draft", "Product listings and photo shot list", "Titles, descriptions, sizes, shipping line, five photos each.", 0, "Writer"), T(4, "Ops", "spend", "Order samples to test quality", "One of each hero product.", 40, "Operator")],
      content: [T(2, "Content", "draft", "Editorial calendar for 4 weeks", "Topics, formats, one repeatable structure.", 0, "Writer"), T(3, "Content", "draft", "Welcome sequence", "Three emails a new subscriber gets in week one.", 0, "Writer")],
      local: [T(2, "Ops", "draft", "Booking and opening-hours setup", "Hours, services, a booking rule that blocks double bookings.", 0, "Operator"), T(4, "Content", "external", "Ask 10 past customers for a review", "Plain text, one link, no incentive offered.", 0, "Operator")],
      service: [T(2, "Offer", "draft", "Scope and deliverables template", "What is in, what is out, how a project closes.", 0, "Strategist"), T(4, "Outreach", "external", "Request two introductions", "Two warm intros from people who know your work.", 0, "Operator")]
    }[k];
    tasks.push.apply(tasks, extra);
    tasks.sort((x, y) => x.day - y.day);
    tasks.forEach((x, i) => { x.id = "T" + String(i + 1).padStart(2, "0"); x.status = RISK[x.risk].gate ? "pending" : "ready"; x.reserved = 0; x.spent = 0; });
    const plan = {
      brief,
      positioning: n + " helps " + a + " " + ({ saas: "get a recurring job done without the busywork", ecom: "buy something they cannot easily find elsewhere", content: "learn one thing a week they can use the same day", local: "book in under a minute and show up to a place they trust", service: "get a defined result for a fixed price, without a retainer" })[k] + ".",
      firstMove: "In 7 days: " + verbs[k] + ", put it in front of 10 people, and learn what they say.",
      price, tasks,
      estSpend: tasks.reduce((s, x) => s + x.cost, 0),
      gated: tasks.filter((x) => RISK[x.risk].gate).length,
      builtAt: new Date().toISOString(),
      ms: Math.max(1, Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0))
    };
    return plan;
  }

  function artifact(plan, t) {
    const b = plan.brief, n = b.name, a = b.audience, p = plan.price;
    const by = {
      "Positioning one-pager": "POSITIONING: " + n + "\n\nFor: " + a + "\nProblem: they lose time or money on the thing " + b.offer + " fixes.\nPromise: " + plan.positioning + "\nProof we need before we claim anything: two customers who will say it in their own words.\nWhat " + n + " is not: a platform, a retainer, or a promise of results we cannot show.",
      "Ideal customer profile and 20-prospect spec": "ICP: " + a + (b.region ? " in " + b.region : "") + "\nWhere they are: communities, local groups, a reply thread under a post they wrote.\nQualify with five questions:\n1. How do you handle this today?\n2. What does it cost you per month?\n3. Who decides?\n4. What did you already try?\n5. What would make you switch this week?\nList build: 20 named people, source link for each, nothing scraped from private data.",
      "Offer and pricing sheet": "OFFER: " + n + "\nPrice: " + p + "\nIncluded: one defined result for " + a + ".\nNot included: anything not written here.\nRefund line: if we cannot deliver the stated result, you pay nothing more.\nSet the final number yourself. This sheet only holds the draft.",
      "Landing page copy and layout": "HEADLINE: " + n + ": " + b.offer + ".\nSUBHEAD: Built for " + a + ". " + p + ".\nSECTIONS: problem (3 lines), how it works (3 steps), who it is for, FAQ (4), one button.\nPROOF SLOTS: leave empty until real. No invented testimonials.\nCTA: Start with a 15-minute call.",
      "Three outreach messages": "A) Hi [first name], saw [specific thing they posted]. I am starting " + n + ", " + b.offer + ". Could I ask you two questions about how you handle this now?\n\nB) [first name], quick one. Three " + a.split(" ").slice(-1)[0] + " I spoke with lose hours on this each week. Is that true for you?\n\nC) Hi [first name], I will not pitch. I am testing an idea, " + n + ". If it sounds useful I can show you a rough version this week.",
      "Launch post and two follow-ups": "POST: Why I am starting " + n + ". Open with the real moment that led to it, one number you can source, one ask: reply if this is your problem.\nFOLLOW-UP 1 (day 2): what people replied.\nFOLLOW-UP 2 (day 4): one thing I changed because of it.",
      "Week-one review": "REVIEW TEMPLATE\nReplies: __ of 10   Calls booked: __   Visits: __\nMoney in: $__   Money out: $__ (ledger tab)\nWhat people said, in their words: ...\nChange one thing: ...",
      "Scope the first version": "V1 SCOPE: one job for " + a + ". Cut list: accounts, teams, settings, integrations. Build plan: day 1 data model, day 2 the one screen, day 3 payment link, day 4 test with 3 people, day 5 fix.",
      "Product listings and photo shot list": "For each product: title, 3-line description, size or variant table, shipping line, 5 photos (front, detail, scale, in use, packaging).",
      "Editorial calendar for 4 weeks": "Week 1 to 4: one repeatable structure (hook, one idea, one action). Topics drawn from the questions " + a + " ask.",
      "Welcome sequence": "Email 1: what to expect. Email 2: the best thing you have made. Email 3: one question, reply to me.",
      "Booking and opening-hours setup": "Hours, services with durations, buffer between bookings, cancellation rule in one sentence.",
      "Scope and deliverables template": "In scope / out of scope / timeline / what we need from you / how it closes.",
      "Strategic review": ""
    };
    if (t.risk === "draft") return by[t.title] || (t.title + "\n\n" + t.detail);
    // gated tasks: the packet that is released once approved
    return "RELEASE PACKET: " + t.title + "\nPrepared for: " + n + "\nAction: " + t.detail + "\nCost cap: $" + t.cost + "\nGatehouse does not act on outside systems. This packet is what you (or your operator) carry out, then mark released.";
  }

  // --- budget
  function ledger(co) {
    const cap = co.budget.cap;
    let reserved = 0, spent = 0;
    const lanes = {};
    co.plan.tasks.forEach((t) => {
      reserved += t.reserved || 0; spent += t.spent || 0;
      lanes[t.lane] = (lanes[t.lane] || 0) + (t.reserved || 0) + (t.spent || 0);
    });
    return { cap, reserved, spent, remaining: cap - reserved - spent, lanes };
  }
  function canApprove(co, t) {
    if (t.status !== "pending") return { ok: false, why: "Not waiting for approval." };
    const l = ledger(co);
    if (t.cost > l.remaining) return { ok: false, why: "Over budget by $" + (t.cost - l.remaining) + ". Raise the cap first (logged)." };
    return { ok: true };
  }

  // --- audit log: append-only, hash chained
  async function sha256(str) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  async function appendLog(co, actor, action, target, detail) {
    const prev = co.log.length ? co.log[co.log.length - 1].hash : "GENESIS";
    const e = { seq: co.log.length + 1, ts: new Date().toISOString(), actor, action, target: target || "", detail: detail || "", prev };
    e.hash = await sha256(prev + "|" + e.seq + "|" + e.ts + "|" + actor + "|" + action + "|" + e.target + "|" + e.detail);
    co.log.push(e);
    return e;
  }
  async function verifyLog(log) {
    let prev = "GENESIS";
    for (let i = 0; i < log.length; i++) {
      const e = log[i];
      const h = await sha256(prev + "|" + e.seq + "|" + e.ts + "|" + e.actor + "|" + e.action + "|" + e.target + "|" + e.detail);
      if (e.prev !== prev || e.hash !== h || e.seq !== i + 1) return { ok: false, brokenAt: e.seq };
      prev = e.hash;
    }
    return { ok: true, length: log.length };
  }

  // --- state transitions (each one logs)
  async function newCompany(raw, cap) {
    const brief = parseBrief(raw);
    const plan = generatePlan(brief);
    const co = { id: "co_" + Math.random().toString(36).slice(2, 8), created: Date.now(), plan, budget: { cap: cap || 0 }, log: [], artifacts: {} };
    await appendLog(co, "system", "plan.generated", "", plan.tasks.length + " tasks, " + plan.gated + " gated, est $" + plan.estSpend + ", " + plan.ms + "ms");
    for (const t of plan.tasks) if (t.risk === "draft") { co.artifacts[t.id] = artifact(plan, t); await appendLog(co, "engine", "draft.ready", t.id, t.title); }
    await appendLog(co, "owner", "budget.set", "", "cap $" + co.budget.cap);
    return co;
  }
  async function approve(co, id, note) {
    const t = co.plan.tasks.find((x) => x.id === id), c = canApprove(co, t);
    if (!c.ok) { await appendLog(co, "engine", "approve.blocked", id, c.why); return c; }
    t.status = "approved"; t.reserved = t.cost; t.note = note || "";
    await appendLog(co, "owner", "approved", id, t.title + (t.cost ? " (reserve $" + t.cost + ")" : "") + (note ? " note: " + note : ""));
    return { ok: true };
  }
  async function reject(co, id, note) {
    const t = co.plan.tasks.find((x) => x.id === id);
    if (t.status !== "pending" && t.status !== "approved") return { ok: false };
    t.status = "rejected"; t.reserved = 0; t.note = note || "";
    await appendLog(co, "owner", "rejected", id, t.title + (note ? " note: " + note : ""));
    return { ok: true };
  }
  async function release(co, id, actualCost) {
    const t = co.plan.tasks.find((x) => x.id === id);
    if (t.status !== "approved") { await appendLog(co, "engine", "release.blocked", id, "Not approved. Refused."); return { ok: false, why: "Not approved." }; }
    const actual = actualCost == null ? t.cost : Number(actualCost);
    if (actual > t.reserved) { await appendLog(co, "engine", "release.blocked", id, "Actual $" + actual + " exceeds approved $" + t.reserved); return { ok: false, why: "Actual cost $" + actual + " is above the approved $" + t.reserved + ". Approve again with a higher limit." }; }
    t.status = "released"; t.spent = actual; t.reserved = 0;
    co.artifacts[id] = artifact(co.plan, t);
    await appendLog(co, "owner", "released", id, t.title + " spent $" + actual);
    return { ok: true };
  }
  async function setCap(co, cap) {
    const old = co.budget.cap, l = ledger(co);
    if (cap < l.reserved + l.spent) { await appendLog(co, "engine", "cap.blocked", "", "Cap $" + cap + " is below committed $" + (l.reserved + l.spent)); return { ok: false, why: "Cap is below what is already committed ($" + (l.reserved + l.spent) + ")." }; }
    co.budget.cap = cap;
    await appendLog(co, "owner", "budget.set", "", "cap $" + old + " -> $" + cap);
    return { ok: true };
  }
  async function edit(co, id, field, val) {
    const t = co.plan.tasks.find((x) => x.id === id);
    if (t.status !== "pending") return { ok: false };
    const old = t[field]; t[field] = field === "cost" ? Math.max(0, Number(val) || 0) : val;
    await appendLog(co, "owner", "edited", id, field + ": " + old + " -> " + t[field]);
    return { ok: true };
  }

  const api = { parseBrief, generatePlan, artifact, ledger, canApprove, appendLog, verifyLog, newCompany, approve, reject, release, setCap, edit, RISK, LABEL };
  if (typeof module !== "undefined") module.exports = api; else root.Gatehouse = api;
})(typeof window !== "undefined" ? window : globalThis);
