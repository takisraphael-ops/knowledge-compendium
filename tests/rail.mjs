import { check } from "./harness.mjs";
import { RAIL_COLLAPSED_KEY, applyRailToggle, railToggleState, readRailCollapsed, relatedPages, renderPageRail, writeRailCollapsed } from "../js/rail.js";

export async function runRail() {

  {
    const kids = {
      root: ["p", "other"],
      p: ["a", "b", "c", "d", "e"],
      a: ["a1", "a2", "a3"],
    };
    const titles = {
      root: "Subject", p: "Parent", other: "Other branch",
      a: "Alpha", b: "Beta", c: "Gamma", d: "Delta", e: "Epsilon",
      a1: "A1", a2: "A2", a3: "A3",
    };
    const related = (id, parentId) => relatedPages({
      id, parentId,
      childrenOf: (nid) => kids[nid] || [],
      titleOf: (nid) => titles[nid],
      cap: 6,
    });
    const onA = related("a", "p");
    check(
      "rail prefers parent and children, then siblings, and caps at 6",
      onA.map((x) => x.id).join() === "p,a1,a2,a3,b,c" &&
      onA.map((x) => x.rel).join() === "parent,child,child,child,sibling,sibling" &&
      !onA.some((x) => x.id === "a")
    );
    const onLeaf = related("e", "p");
    check(
      "rail lists parent then siblings when a page has no children",
      onLeaf.map((x) => x.id).join() === "p,a,b,c,d" &&
      onLeaf[0].rel === "parent" &&
      onLeaf.slice(1).every((x) => x.rel === "sibling")
    );
    const noGuess = relatedPages({
      id: "a",
      parentId: "p",
      childrenOf: (nid) => kids[nid] || [],
      titleOf: (nid) => titles[nid],
      cap: 6,
    });
    check("rail related pages never invent ids outside the tree", noGuess.every((x) => x.id in titles));

    const html = renderPageRail({
      jumpItems: [
        { id: "panel-explanation", label: "Explanation" },
        { id: "panel-practice", label: "Practice" },
      ],
      keyTerms: [{ term: "MFA", def: "Multi-factor <auth>" }, { term: "TLS", link: "c258" }],
      related: [{ id: "p", title: "Parent <root>", rel: "parent" }],
    });
    check(
      "rail renders on-this-page, key terms and tree-only related links, and escapes text",
      html.includes('aria-label="On this page"') &&
      html.includes("Practice") &&
      !html.includes("Practice puzzle(s)") &&
      html.includes('data-target="panel-explanation"') &&
      html.includes("MFA") &&
      html.includes("Multi-factor &lt;auth&gt;") &&
      html.includes('data-act="open"') &&
      html.includes('data-id="c258"') &&
      html.includes("Parent &lt;root&gt;") &&
      html.includes("Parent") &&
      !html.includes("Multi-factor <auth>") &&
      !html.includes("Parent <root>")
    );
    check("rail is empty when the page has no sections, terms or neighbours", renderPageRail({}) === "");

    check(
      "expanded rail has an accessible collapse toggle that controls the rail",
      /<button type="button" class="rail-toggle" data-act="rail-toggle" aria-controls="page-rail" aria-expanded="true" aria-label="Hide page guide"/.test(html) &&
      html.includes('<aside class="page-rail" id="page-rail" aria-label="Page guide">') &&
      html.indexOf("rail-toggle") < html.indexOf('id="page-rail"')
    );
    const collapsedHtml = renderPageRail({
      jumpItems: [{ id: "panel-explanation", label: "Explanation" }],
      collapsed: true,
    });
    check(
      "collapsed rail keeps only the reopen tab visible and hides the guide",
      collapsedHtml.includes('aria-expanded="false"') &&
      collapsedHtml.includes('aria-label="Show page guide"') &&
      collapsedHtml.includes('id="page-rail" aria-label="Page guide" hidden>') &&
      !html.includes(" hidden>")
    );
    check("no toggle is rendered when there is no rail", renderPageRail({ collapsed: true }) === "");

    const store = new Map();
    const fakeStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    };
    check("rail starts expanded when nothing is saved", readRailCollapsed(fakeStorage) === false);
    writeRailCollapsed(fakeStorage, true);
    check("collapsing the rail is remembered in localStorage", store.get(RAIL_COLLAPSED_KEY) === "1" && readRailCollapsed(fakeStorage) === true);
    writeRailCollapsed(fakeStorage, false);
    check("expanding the rail clears the saved choice", !store.has(RAIL_COLLAPSED_KEY) && readRailCollapsed(fakeStorage) === false);
    const throwing = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } };
    check("rail storage errors fall back to expanded without throwing", readRailCollapsed(throwing) === false && (writeRailCollapsed(throwing, true), true));

    const attrs = {};
    const glyph = { textContent: "" };
    const text = { textContent: "" };
    const button = {
      title: "",
      setAttribute: (k, v) => { attrs[k] = v; },
      querySelector: (sel) => (sel === ".rail-toggle-glyph" ? glyph : sel === ".rail-toggle-text" ? text : null),
    };
    const rail = { hidden: false };
    applyRailToggle(button, rail, true);
    check(
      "toggling to collapsed flips aria-expanded, the label and hides the rail",
      attrs["aria-expanded"] === "false" && attrs["aria-label"] === "Show page guide" && button.title === "Show page guide" &&
      rail.hidden === true && text.textContent === railToggleState(true).text
    );
    applyRailToggle(button, rail, false);
    check(
      "toggling back to expanded restores aria-expanded and shows the rail",
      attrs["aria-expanded"] === "true" && attrs["aria-label"] === "Hide page guide" && rail.hidden === false
    );
  }

}
