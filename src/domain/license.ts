import parse from "spdx-expression-parse";
type Tone = "green" | "teal" | "yellow" | "orange" | "red" | "gray";
type Terms = { tone: Tone; summary: string };
function grant(id: string): Terms {
  if (
    [
      "MIT",
      "ISC",
      "BSD-2-Clause",
      "BSD-3-Clause",
      "Apache-2.0",
      "0BSD",
    ].includes(id)
  )
    return {
      tone: "green",
      summary:
        id === "0BSD"
          ? "Commercial use, modification and distribution permitted."
          : id === "Apache-2.0"
            ? "Commercial use and modification permitted. Preserve required notices and identify modifications."
            : "Commercial use and modification permitted. Preserve required copyright and license notices.",
    };
  if (id === "Unlicense" || id === "CC0-1.0")
    return {
      tone: "green",
      summary:
        "Commercial use, modification and distribution permitted under a public-domain dedication.",
    };
  if (id === "Zlib")
    return {
      tone: "green",
      summary:
        "Commercial use and distribution permitted. Mark altered source and preserve notices.",
    };
  if (id === "BSL-1.0")
    return {
      tone: "green",
      summary:
        "Commercial use and distribution permitted. Preserve notices when distributing source.",
    };
  if (id === "CC-BY-4.0")
    return {
      tone: "green",
      summary:
        "Commercial sharing and adaptation permitted with attribution and identification of changes.",
    };
  if (
    /^(A?GPL|LGPL)-(2\.0|2\.1|3\.0)(-only|-or-later)?$/.test(id) ||
    id === "MPL-2.0"
  )
    return {
      tone: "teal",
      summary:
        id === "MPL-2.0"
          ? "Commercial distribution permitted. Share source for covered files under the license."
          : id.startsWith("LGPL")
            ? "Commercial distribution permitted. Library source and relinking conditions apply."
            : id.startsWith("AGPL")
              ? "Commercial use permitted. Source-sharing conditions cover distribution and certain network use."
              : "Commercial distribution permitted under reciprocal licensing and source-sharing conditions.",
    };
  if (/^CC-BY-NC(?:-ND|-SA)?-4\.0$/.test(id))
    return {
      tone: "yellow",
      summary:
        "Non-commercial grant. Commercial distribution requires separate permission." +
        (id.includes("-ND")
          ? " Attribution is required and sharing adaptations is restricted."
          : " Attribution and any share-alike conditions apply."),
    };
  if (id === "CC-BY-ND-4.0")
    return {
      tone: "orange",
      summary:
        "Commercial sharing with attribution is permitted. Distributing adapted material requires separate permission.",
    };
  return {
    tone: "gray",
    summary:
      "Review the specific terms for use and distribution in your project.",
  };
}
function explain(node: parse.Info): Terms {
  if ("conjunction" in node) {
    const left = explain(node.left),
      right = explain(node.right);
    return {
      tone: "gray",
      summary:
        (node.conjunction === "or"
          ? "Choose a license option. "
          : "Both sets of terms apply. ") +
        left.summary +
        " " +
        right.summary,
    };
  }
  const id = node.license + (node.plus ? "+" : "");
  const terms = grant(node.license);
  return node.exception
    ? {
        tone: "gray",
        summary:
          id +
          " with " +
          node.exception +
          ". Review the license and its exception together.",
      }
    : { ...terms, summary: id + " · " + terms.summary };
}
export function licenseBadge(
  raw: unknown,
): Terms & { label: string; declaration?: string } {
  const value =
    typeof raw === "string"
      ? raw.trim()
      : raw &&
          typeof raw === "object" &&
          "type" in raw &&
          typeof raw.type === "string"
        ? raw.type.trim()
        : "";
  if (!value)
    return {
      label: "Unspecified",
      tone: "gray",
      summary: "No recognized license declaration was provided.",
    };
  if (value.length > 512)
    return {
      label: "License terms",
      tone: "gray",
      summary: "Review the license declaration in the published package.",
    };
  if (value === "UNLICENSED" || /^all rights reserved\.?$/i.test(value))
    return {
      label: value,
      tone: "red",
      summary: "No public license grant is declared.",
    };
  let terms: Terms;
  try {
    terms = explain(parse(value));
  } catch {
    terms = {
      tone: "gray",
      summary: "Review the publisher’s terms or the referenced license file.",
    };
  }
  return {
    label: value.length > 35 ? "License terms" : value,
    ...terms,
    declaration: value,
  };
}
