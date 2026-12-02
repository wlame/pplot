/**
 * The documents for map authors, built into the program. `panora docs <name>` prints them,
 * so that an agent that only has the program (for example its Docker image) reads the
 * documents of exactly that version.
 */
import guide from "../../../docs/guide.md" with { type: "text" };
import method from "../../../docs/describing-systems.md" with { type: "text" };
import recipes from "../../../docs/recipes.md" with { type: "text" };
import index from "../../../llms.txt" with { type: "text" };

/** One document: its text, its path in the repository, and what it is for. */
export interface Document {
  text: string;
  path: string;
  what: string;
}

/** The documents by the name `panora docs` takes, in reading order. */
export const DOCUMENTS: Readonly<Record<string, Document>> = {
  index: { text: index, path: "llms.txt", what: "the list of these documents, in reading order" },
  guide: {
    text: guide,
    path: "docs/guide.md",
    what: "the full reference of the format, with rules, problem codes and a checklist",
  },
  recipes: {
    text: recipes,
    path: "docs/recipes.md",
    what: "one recipe per kind of diagram, each with a complete map",
  },
  method: {
    text: method,
    path: "docs/describing-systems.md",
    what: "the method for mapping a real system: plan, evidence, workflow, proposals",
  },
};
