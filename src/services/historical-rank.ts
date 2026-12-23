import { createHash } from "node:crypto";

export const fingerprint = (values: string[]) =>
  createHash("sha256").update([...values].sort().join("|")).digest("hex");

// Reviewed 2020 E1 import IDs and content hashes. All 180 answers were checked
// against https://nta.ac.in/Download/Notice/Notice_20201016104324.pdf (page 1).
export const e1ContentHash = "a7713ff6faa6cf26fe81e32e72c53c4a3d6a92bd823be612db73d14a3b25b2ad";
export const e1FinalKey = "411213132244433232311441342331443431111232133332321241122421331211422442233112331244232122114134142331213142434431114213344134432123331423232224132333212324413342343341321121424321";

export const e1PaperHash = "31ff7e7d0fd12436768420b056ce3f1ddc2c3866723334a4445a9b8a2d0cf6ed";
const e1DiagramHash = "c6f0e918bd91f27364f533598d3ddfeb332b2d606550e2968725769e8814dadd";
interface BenchmarkItem {
  importId?: string; normalization?: { contentHash?: string }; sourceQuestionNumber?: string;
  isVerified?: boolean; pyqYear?: number; text?: string; passageText?: string; matchLists?: unknown;
  options: { label: string; text: string; isCorrect: boolean }[];
  diagramRef?: string; diagrams?: { ref: string }[];
}

// scraper.py digest uses Python json.dumps(sort_keys=True, ensure_ascii=False),
// including spaces after separators. E1 fields contain strings, lists and objects.
function normalizationJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(normalizationJson).join(", ")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}: ${normalizationJson(value[key])}`).join(", ")}}`;
  }
  return JSON.stringify(value);
}

function normalizationDigest(value: unknown) {
  return createHash("sha256").update(normalizationJson(value)).digest("hex");
}

export function matchesE1(items: BenchmarkItem[]) {
  if (items.length !== 180 || new Set(items.map(q => Number(q.sourceQuestionNumber))).size !== 180) return false;
  return items.every(q => {
    const number = Number(q.sourceQuestionNumber);
    const index = Number(e1FinalKey[number - 1]) - 1;
    if (q.isVerified !== true || q.pyqYear !== 2020 || typeof q.text !== "string" || q.passageText
      || !Array.isArray(q.options) || q.options.length !== 4
      || !q.options.every((o, i) => o?.label === "ABCD"[i] && typeof o.text === "string" && typeof o.isCorrect === "boolean")
      || q.options.filter(o => o.isCorrect).length !== 1 || !q.options[index]?.isCorrect
      || q.importId !== normalizationDigest(["NEET", e1PaperHash, "E1", String(number), ""])) return false;

    // The reviewed E1 has no passages; its four options always have numeric
    // source labels 1–4. The database import strips sourceLabel and adds isCorrect.
    const options = q.options.map(({ label, text }, i) => ({ label, text, sourceLabel: String(i + 1) }));
    const contentHash = normalizationDigest([q.text, options, "", q.matchLists ?? null]);
    return contentHash === q.normalization?.contentHash;
  }) && fingerprint(items.map(q => q.importId + ":" + q.normalization?.contentHash)) === e1ContentHash
    && fingerprint(items.map(q => {
      const refs = [...new Set([...(q.diagrams ?? []).map(d => d.ref), ...(q.diagramRef ? [q.diagramRef] : [])])];
      return q.importId + ":" + refs.sort().join(",");
    })) === e1DiagramHash;
}

// NTA press release 2, 17 October 2020, tables 10(a), 10(e), 10(f).
// A single observed rank at a score is only an anchor; ties may extend either side.
const source = "https://nta.ac.in/Download/Notice/Notice_20201017063259.pdf";
const checkpoints = [
  [496, 90305, 93.3930676], [518, 72117, 94.6984622], [562, 40533, 96.9907304],
  [570, 35673, 97.3417326], [580, 29973, 97.765891], [583, 28717, 97.888793],
  [605, 17666, 98.6918986], [613, 14365, 98.9418725], [623, 10547, 99.2091111],
  [630, 8599, 99.3584956], [660, 2306, 99.823621], [661, 2068, 99.8400811],
  [675, 922, 99.9269172], [685, 400, 99.9649583], [690, 238, 99.9766633],
  [692, 204, 99.985003], [695, 139, 99.9857346], [696, 126, 99.990636],
  [700, 94, 99.9918797], [705, 25, 99.9960496], [706, 22, 99.9982443],
  [707, 21, 99.9984637], [710, 8, 99.9985369], [711, 7, 99.9994879],
  [715, 3, 99.9995611], [720, 1, 99.9998537],
];
const completeTieGroups = new Map([[706, 24], [707, 21], [710, 20], [711, 7], [715, 6], [720, 2]]);

export function compareE1(marks: number) {
  const meta = { year: 2020, booklet: "E1", appeared: 1366945, source, revision: "2020-10-17" };
  const exact = checkpoints.find(([score]) => score === marks);
  const lower = checkpoints.filter(([score]) => score < marks).at(-1);
  const higher = checkpoints.find(([score]) => score > marks);
  if (exact && completeTieGroups.has(marks)) {
    return { ...meta, rank: [exact[1], completeTieGroups.get(marks)], percentile: [exact[2], exact[2]] };
  }
  // Bound ties by strictly different scores. Never interpolate a precise AIR.
  const rank = lower && higher ? [(completeTieGroups.get(higher[0]) ?? higher[1]) + 1, lower[1]] : null;
  const percentile = exact ? [exact[2], exact[2]] : lower && higher ? [lower[2], higher[2]] : null;
  return { ...meta, rank, percentile };
}
