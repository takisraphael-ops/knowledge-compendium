// Preview page for the :::puzzle block (tools/puzzle-demo.html). Not shipped into data/.
import { renderNotes, escapeHtml } from "../js/notes.js";
import { initPuzzles } from "../js/puzzle.js";

const NETWORK_SVG = `<svg viewBox="0 0 800 440" xmlns="http://www.w3.org/2000/svg">
  <title>Network map with six empty positions</title>
  <defs><marker id="pz-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#4d7370"/></marker></defs>
  <path d="M40 112 C10 112 10 70 42 66 C40 34 86 24 104 44 C118 18 170 24 170 56 C200 54 206 108 172 112 Z" fill="#e9eef5" stroke="#8aa0b8" stroke-width="1.5"/>
  <rect x="465" y="18" width="322" height="200" rx="14" fill="#fbf6ea" stroke="#c9a85a" stroke-width="1.5" stroke-dasharray="7 5"/>
  <text x="626" y="42" text-anchor="middle" font-size="14" font-weight="700" fill="#7a5d00">DMZ (screened subnet)</text>
  <rect x="232" y="300" width="555" height="124" rx="14" fill="#eef6f3" stroke="#7fb5a2" stroke-width="1.5" stroke-dasharray="7 5"/>
  <text x="772" y="410" text-anchor="end" font-size="13" font-weight="700" fill="#1d6b52">Trusted zone</text>
  <path d="M180 82 L254 82" stroke="#4d7370" stroke-width="2.5" fill="none" marker-end="url(#pz-arrow)"/>
  <path d="M410 82 L474 82" stroke="#4d7370" stroke-width="2.5" fill="none" marker-end="url(#pz-arrow)"/>
  <path d="M615 82 L634 82" stroke="#4d7370" stroke-width="2.5" fill="none" marker-end="url(#pz-arrow)"/>
  <path d="M335 107 L335 324" stroke="#4d7370" stroke-width="2.5" fill="none" marker-end="url(#pz-arrow)"/>
  <circle cx="335" cy="215" r="7" fill="#0f6e6b"/>
  <path d="M328 215 L186 215" stroke="#0f6e6b" stroke-width="2" stroke-dasharray="5 4" fill="none" marker-end="url(#pz-arrow)"/>
  <text x="258" y="206" text-anchor="middle" font-size="12" fill="#0f6e6b" font-weight="600">copy of traffic</text>
  <text x="347" y="236" font-size="12" fill="#0f6e6b" font-weight="600">SPAN port / tap</text>
  <path d="M410 355 L470 355" stroke="#4d7370" stroke-width="2" fill="none"/>
  <g fill="#ffffff" stroke="#4d7370" stroke-width="1.5">
    <rect x="474" y="334" width="52" height="34" rx="4"/><rect x="544" y="334" width="52" height="34" rx="4"/><rect x="614" y="334" width="52" height="34" rx="4"/>
  </g>
  <g stroke="#4d7370" stroke-width="1.5"><path d="M500 368 L500 378 M488 380 L512 380 M570 368 L570 378 M558 380 L582 380 M640 368 L640 378 M628 380 L652 380"/></g>
  <path d="M526 351 L544 351 M596 351 L614 351" stroke="#4d7370" stroke-width="1.5"/>
  <g fill="none" stroke="#9fb3ae" stroke-width="1.2" stroke-dasharray="4 3">
    <rect x="30" y="57" width="150" height="50" rx="8"/><rect x="260" y="57" width="150" height="50" rx="8"/>
    <rect x="480" y="57" width="135" height="50" rx="8"/><rect x="640" y="57" width="135" height="50" rx="8"/>
    <rect x="30" y="190" width="150" height="50" rx="8"/><rect x="260" y="330" width="150" height="50" rx="8"/>
  </g>
</svg>`;

const NETWORK_NARROW_SVG = `<svg viewBox="0 0 300 540" xmlns="http://www.w3.org/2000/svg">
  <title>Network map with six empty positions, phone layout</title>
  <defs><marker id="pz-arrow-n" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#4d7370"/></marker></defs>
  <path d="M92 58 C68 58 64 28 90 24 C90 6 124 2 136 20 C148 4 188 10 186 32 C214 30 214 64 186 66 L92 66 Z" fill="#e9eef5" stroke="#8aa0b8" stroke-width="1.5"/>
  <rect x="20" y="208" width="260" height="156" rx="12" fill="#fbf6ea" stroke="#c9a85a" stroke-width="1.5" stroke-dasharray="7 5"/>
  <text x="150" y="226" text-anchor="middle" font-size="13" font-weight="700" fill="#7a5d00">DMZ (screened subnet)</text>
  <rect x="20" y="392" width="260" height="128" rx="12" fill="#eef6f3" stroke="#7fb5a2" stroke-width="1.5" stroke-dasharray="7 5"/>
  <text x="150" y="410" text-anchor="middle" font-size="13" font-weight="700" fill="#1d6b52">Trusted zone</text>
  <path d="M150 62 L150 86" stroke="#4d7370" stroke-width="2.5" fill="none" marker-end="url(#pz-arrow-n)"/>
  <path d="M150 134 L150 208" stroke="#4d7370" stroke-width="2.5" fill="none" marker-end="url(#pz-arrow-n)"/>
  <circle cx="150" cy="155" r="6" fill="#0f6e6b"/>
  <path d="M144 155 L132 170" stroke="#0f6e6b" stroke-width="2" stroke-dasharray="5 4" fill="none" marker-end="url(#pz-arrow-n)"/>
  <text x="162" y="152" font-size="12" fill="#0f6e6b" font-weight="600">SPAN / tap</text>
  <path d="M150 364 L150 392" stroke="#4d7370" stroke-width="2.5" fill="none" marker-end="url(#pz-arrow-n)"/>
  <g fill="none" stroke="#9fb3ae" stroke-width="1.2" stroke-dasharray="4 3">
    <rect x="75" y="18" width="150" height="44" rx="8"/>
    <rect x="75" y="90" width="150" height="44" rx="8"/>
    <rect x="16" y="148" width="128" height="44" rx="8"/>
    <rect x="75" y="236" width="150" height="44" rx="8"/>
    <rect x="75" y="298" width="150" height="44" rx="8"/>
    <rect x="75" y="430" width="150" height="44" rx="8"/>
  </g>
</svg>`;

const NETWORK = {
  title: "Place the devices on the network map",
  prompt: "A company hosts a public website behind a load balancer and wants to monitor traffic heading into its internal network without slowing it down. Drag each tile to the right position. One tile isn't used.",
  mode: "slots",
  tiles: [
    { id: "inet", text: "Internet" },
    { id: "fw", text: "Firewall" },
    { id: "lb", text: "Load balancer" },
    { id: "web", text: "Web server" },
    { id: "ids", text: "IDS" },
    { id: "lan", text: "Internal LAN" },
    { id: "siem", text: "SIEM" },
  ],
  slots: [
    { id: "s-inet", label: "Untrusted network", x: 30, y: 57, w: 150, h: 50 },
    { id: "s-fw", label: "Perimeter device", x: 260, y: 57, w: 150, h: 50 },
    { id: "s-lb", label: "DMZ, first hop", x: 480, y: 57, w: 135, h: 50 },
    { id: "s-web", label: "DMZ, behind the first hop", x: 640, y: 57, w: 135, h: 50 },
    { id: "s-ids", label: "Off the SPAN port", x: 30, y: 190, w: 150, h: 50 },
    { id: "s-lan", label: "Trusted zone", x: 260, y: 330, w: 150, h: 50 },
  ],
  narrow: {
    slots: [
      { id: "s-inet", x: 75, y: 18, w: 150, h: 44 },
      { id: "s-fw", x: 75, y: 90, w: 150, h: 44 },
      { id: "s-ids", x: 16, y: 148, w: 128, h: 44 },
      { id: "s-lb", x: 75, y: 236, w: 150, h: 44 },
      { id: "s-web", x: 75, y: 298, w: 150, h: 44 },
      { id: "s-lan", x: 75, y: 430, w: 150, h: 44 },
    ],
  },
  answer: { "s-inet": "inet", "s-fw": "fw", "s-lb": "lb", "s-web": "web", "s-ids": "ids", "s-lan": "lan" },
  explain: {
    "s-inet": "The untrusted side. Everything else is placed relative to the edge.",
    "s-fw": "The perimeter firewall sits between the internet and everything the company owns, filtering traffic into both the DMZ and the internal LAN (a three-legged design).",
    "s-lb": "Public requests reach the load balancer first. It spreads them across the web servers and can run health checks or TLS offload.",
    "s-web": "Public-facing servers live in the DMZ (screened subnet), so a compromised web server doesn't put the attacker inside the LAN.",
    "s-ids": "An IDS is passive. It watches a copy of the traffic from a SPAN port or tap, so it sits off to the side and adds no delay. An IPS would sit inline.",
    "s-lan": "Internal users sit behind the firewall in the trusted zone, with no direct inbound access from the internet.",
  },
  debrief: "The SIEM was the spare tile: it collects logs from these devices but doesn't sit on the traffic path.",
};

const ORDER = {
  title: "Incident response, in order",
  prompt: "Put the incident response phases in the order CompTIA lists them.",
  mode: "order",
  tiles: [
    { id: "prep", text: "Preparation" },
    { id: "detect", text: "Detection" },
    { id: "analysis", text: "Analysis" },
    { id: "contain", text: "Containment" },
    { id: "erad", text: "Eradication" },
    { id: "recover", text: "Recovery" },
    { id: "lessons", text: "Lessons learned" },
  ],
  answer: ["prep", "detect", "analysis", "contain", "erad", "recover", "lessons"],
  explain: {
    prep: "Plans, tools, contacts and training are in place before anything happens.",
    detect: "Something unusual is noticed: an alert, a log entry or a user report.",
    analysis: "Confirm it's a real incident and work out its scope and impact.",
    contain: "Stop it spreading (isolate hosts, block accounts) before cleaning up.",
    erad: "Remove the cause: malware, attacker accounts, the exploited weakness.",
    recover: "Restore systems to normal operation and watch for recurrence.",
    lessons: "Review what happened and feed improvements back into preparation.",
  },
};

const SORT = {
  title: "Sort the controls by category",
  prompt: "Drag each control into its category.",
  mode: "sort",
  buckets: [
    { id: "tech", label: "Technical" },
    { id: "mgr", label: "Managerial" },
    { id: "ops", label: "Operational" },
    { id: "phys", label: "Physical" },
  ],
  tiles: [
    { id: "fwrules", text: "Firewall rules" },
    { id: "mfa", text: "MFA on the VPN" },
    { id: "riskassess", text: "Risk assessment" },
    { id: "policy", text: "Acceptable use policy" },
    { id: "training", text: "Security awareness training" },
    { id: "logreview", text: "Staff review logs daily" },
    { id: "bollards", text: "Bollards" },
    { id: "locks", text: "Door locks" },
  ],
  answer: { tech: ["fwrules", "mfa"], mgr: ["riskassess", "policy"], ops: ["training", "logreview"], phys: ["bollards", "locks"] },
  explain: {
    tech: "Technical controls are enforced by systems: hardware, software and configuration.",
    mgr: "Managerial controls are about oversight: policies, planning and risk decisions.",
    ops: "Operational controls are carried out day to day by people.",
    phys: "Physical controls protect the premises and hardware.",
  },
};

const BROKEN = `{ "title": "Missing mode", "tiles": [ {"id": "a", "text": "A"} ] }`;

const FALLBACK_SVG = `<svg viewBox="0 0 400 180" xmlns="http://www.w3.org/2000/svg">
  <title>Two empty positions, untrusted and trusted</title>
  <rect x="16" y="30" width="160" height="120" rx="12" fill="#e9eef5" stroke="#8aa0b8" stroke-width="1.5"/>
  <text x="96" y="52" text-anchor="middle" font-size="13" font-weight="700" fill="#4d5b66">Untrusted</text>
  <rect x="224" y="30" width="160" height="120" rx="12" fill="#eef6f3" stroke="#7fb5a2" stroke-width="1.5"/>
  <text x="304" y="52" text-anchor="middle" font-size="13" font-weight="700" fill="#1d6b52">Trusted</text>
  <path d="M176 90 L224 90" stroke="#4d7370" stroke-width="2.5" fill="none"/>
  <g fill="none" stroke="#9fb3ae" stroke-width="1.2" stroke-dasharray="4 3">
    <rect x="31" y="68" width="130" height="50" rx="8"/>
    <rect x="239" y="68" width="130" height="50" rx="8"/>
  </g>
</svg>`;

const FALLBACK = {
  title: "A map without a phone drawing",
  prompt: "This puzzle has only one SVG, so on a narrow screen the tiles go into the numbered list under the map.",
  mode: "slots",
  tiles: [
    { id: "inet", text: "Internet" },
    { id: "lan", text: "Internal LAN" },
    { id: "siem", text: "SIEM" },
  ],
  slots: [
    { id: "s-inet", label: "Untrusted side", x: 31, y: 68, w: 130, h: 50 },
    { id: "s-lan", label: "Trusted side", x: 239, y: 68, w: 130, h: 50 },
  ],
  answer: { "s-inet": "inet", "s-lan": "lan" },
  explain: {
    "s-inet": "The untrusted side faces the internet.",
    "s-lan": "The trusted side is the internal network.",
  },
  debrief: "SIEM is the spare tile: it isn't on the traffic path.",
};

function fence(obj, svg = "", narrowSvg = "") {
  return `:::puzzle\n${JSON.stringify(obj, null, 2)}${svg ? `\n${svg}` : ""}${narrowSvg ? `\n${narrowSvg}` : ""}\n:::`;
}

const sections = [
  ["1. Place labels on a diagram (slots)", fence(NETWORK, NETWORK_SVG, NETWORK_NARROW_SVG)],
  ["2. Put items in order (order)", fence(ORDER)],
  ["3. Sort into groups (sort)", fence(SORT)],
  ["4. A malformed block shows an error box", `:::puzzle\n${BROKEN}\n:::`],
  ["5. Map without a phone SVG (numbered list on small screens)", fence(FALLBACK, FALLBACK_SVG)],
];

const root = document.getElementById("demo-root");
root.innerHTML = sections.map(([title, src], i) => `<section class="demo-section" id="demo-${i + 1}"><h2>${escapeHtml(title)}</h2>${renderNotes(src)}<details class="demo-src"><summary>Note source for this block</summary><pre>${escapeHtml(src)}</pre></details></section>`).join("");
initPuzzles(root);

document.getElementById("demo-theme")?.addEventListener("click", () => {
  const el = document.documentElement;
  if (el.dataset.theme === "dark") delete el.dataset.theme;
  else el.dataset.theme = "dark";
});
