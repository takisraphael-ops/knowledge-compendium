import { check } from "./harness.mjs";
import { performance } from "node:perf_hooks";
import { assignSides, assignSidesRight, boxesOverlap, layoutMap } from "../js/layout.js";
import { buildIndex } from "../js/model.js";

export async function runLayout() {
  function chain(n, prefix) {
    const nodes = [{ id: "root", title: "Root", parentId: null }];
    const children = new Map([["root", []]]);
    for (let i = 0; i < 40; i++) {
      const id = `${prefix}${i}`;
      nodes.push({ id, title: `Branch ${i} with a reasonably long label`, parentId: "root" });
      children.get("root").push(id);
      children.set(id, []);
      for (let d = 0; d < 30; d++) {
        const cid = `${id}-${d}`;
        nodes.push({ id: cid, title: `Child ${d} of branch ${i}`, parentId: id });
        children.get(id).push(cid);
      }
    }
    return { nodes, children };
  }
  const big = chain();
  const bigIndex = buildIndex(big.nodes);
  const sides = assignSides(bigIndex.rootId, bigIndex.children);
  const rightKids = bigIndex.children.get(bigIndex.rootId) || [];
  const rightSides = assignSidesRight(bigIndex.rootId, bigIndex.children);
  check(
    "assignSidesRight",
    rightKids.length > 0 && rightSides.size === rightKids.length && rightKids.every((id) => rightSides.get(id) === 1)
  );
  const colors = new Map();
  const t0 = performance.now();
  const positions = layoutMap({
    rootId: "root",
    children: bigIndex.children,
    measure: (id) => ({ w: Math.min(240, 80 + (bigIndex.byId.get(id).title.length % 40) * 3), h: id === "root" ? 54 : 40 }),
    isOpen: () => true,
    kidsOf: (id) => bigIndex.children.get(id) || [],
    sides,
    colors,
  });
  const ms = performance.now() - t0;
  check(`layout ${positions.size} nodes in ${ms.toFixed(0)}ms`, positions.size === big.nodes.length && ms < 250);
  let overlaps = 0;
  const list = [...positions.values()];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) if (boxesOverlap(list[i], list[j])) overlaps += 1;
  }
  check("no overlaps", overlaps === 0);

}
