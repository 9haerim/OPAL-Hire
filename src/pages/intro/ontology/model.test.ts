import { describe, it, expect } from "vitest";
import {
  buildGraph,
  search,
  descendantCount,
  defaultCenter,
  pathTo,
  radialLayout,
  ego,
  forceLayout,
  relationText,
  type Ontology,
} from "./model";

const mini: Ontology = {
  status: "draft",
  node_types: [
    { id: "unit", label: "능력단위", color: "#E0A458" },
    { id: "element", label: "요소", color: "#5DADE2" },
    { id: "skill", label: "기술", color: "#F28C8C" },
  ],
  relation_types: [
    { id: "element_of", label: "구성 요소", tree: "down" },
    { id: "needs_skill", label: "필요 기술", tree: "down" },
    { id: "related", label: "관련", tree: null },
  ],
  nodes: [
    { id: "U1", label: "문서 작성", type: "unit", code: "0202" },
    { id: "E1", label: "문서 작성 계획하기", type: "element" },
    {
      id: "E2",
      label: "초안 작성하기",
      type: "element",
      aliases: ["보고서 정리"],
    },
    { id: "S1", label: "요구사항 분석 능력", type: "skill" },
    { id: "S2", label: "외톨이", type: "skill" },
  ],
  edges: [
    { source: "U1", target: "E1", type: "element_of" },
    { source: "U1", target: "E2", type: "element_of" },
    { source: "E1", target: "S1", type: "needs_skill" },
    { source: "E2", target: "S1", type: "needs_skill" },
    { source: "S1", target: "S2", type: "related" },
    { source: "E1", target: "NOPE", type: "element_of" },
  ],
};

describe("ontology model", () => {
  const g = buildGraph(mini);
  it("builds tree and ignores broken edges", () => {
    expect(g.roots).toEqual(["U1"]);
    expect(g.children.get("U1")).toEqual(["E1", "E2"]);
    expect(g.parents.get("S1")).toEqual(["E1", "E2"]);
    expect(g.children.has("S2")).toBe(false);
    expect(descendantCount(g, "U1")).toBe(3);
    expect(defaultCenter(g)).toBe("U1");
    expect(pathTo(g, "S1")).toEqual(["U1", "E1", "S1"]);
  });
  it("searches label, code and aliases", () => {
    expect(search(g, "작성").map((n) => n.id)).toEqual(["U1", "E1", "E2"]);
    expect(search(g, "0202")[0].id).toBe("U1");
    expect(search(g, "보고서")[0].id).toBe("E2");
    expect(search(g, "", "skill").length).toBe(2);
  });
  it("lays out radial rings without duplicates", () => {
    const { placed } = radialLayout(g, "U1");
    expect(placed.map((p) => p.ring)).toEqual([0, 1, 2, 1]);
    expect(new Set(placed.map((p) => p.id)).size).toBe(placed.length - 0);
  });
  it("ego graph is unique and relation text shows direction", () => {
    const { links } = ego(g, "S1");
    expect(links.map((l) => l.other.id).sort()).toEqual(["E1", "E2", "S2"]);
    const back = links.find((l) => l.other.id === "E1")!;
    expect(relationText(g, back)).toBe("← 필요 기술");
    const pos = forceLayout(["S1", "E1", "E2", "S2"]);
    expect(pos[0]).toEqual({ id: "S1", x: 0, y: 0 });
    expect(pos.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(
      true,
    );
  });
  it("handles the team draft example", async () => {
    // @types/node가 없어 동적 import(테스트는 Node에서만 실행)
    const fs: { readFileSync: (u: URL, e: string) => string } = await import(
      "node:" + "fs"
    );
    const data = JSON.parse(
      fs.readFileSync(
        new URL(
          "../../../../backend/ontology_data/example_ncs_draft.json",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    const big = buildGraph(data);
    expect(big.data.nodes.length).toBe(596);
    expect(big.roots.length).toBeGreaterThan(0);
    const c = defaultCenter(big)!;
    expect(radialLayout(big, c).placed.length).toBeGreaterThan(5);
  });
});
