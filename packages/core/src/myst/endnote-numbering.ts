import { isMap } from "yaml";
import { isEndnoteNumbering, type EndnoteNumbering } from "../numbering.ts";
import { DocumentDiagnosticError } from "../write-error.ts";
import { FRONT_MATTER_FIELD } from "./constants.ts";
import { metadata, writeMetadata } from "./metadata.ts";
import { serializeFor } from "./serialize.ts";
import { cloneDocument, type MystDocument } from "./tree.ts";

const key = ["numbering", "endnotes"];

export function getEndnoteNumbering(document: MystDocument): EndnoteNumbering {
  if (document.children[0]?.[FRONT_MATTER_FIELD] !== true) return "automatic";
  return metadata(document).yaml.getIn(key) === "label" ? "label" : "automatic";
}

export function updateEndnoteNumbering(document: MystDocument, mode: EndnoteNumbering): MystDocument {
  if (!isEndnoteNumbering(mode)) throw new DocumentDiagnosticError("native-metadata", "endnote numbering must be automatic or label");
  const next = cloneDocument(document);
  const { node, yaml } = metadata(next);
  if (mode === "label") {
    if (yaml.getIn(key) === "label") return document;
    yaml.setIn(key, "label");
  } else {
    if (!yaml.deleteIn(key)) return document;
    const numbering = yaml.get("numbering", true);
    if (isMap(numbering) && !numbering.items.length) yaml.delete("numbering");
  }
  writeMetadata(node, yaml, "numbering");
  serializeFor(next, "endnote numbering cannot be preserved through canonical round-trip");
  return next;
}
