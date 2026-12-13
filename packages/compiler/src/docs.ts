// `anankec docs`: the manual for coding agents and the recipes.
import { readdirSync, readFileSync } from "node:fs";
import { UsageError } from "./arguments.ts";
import { DOCUMENTS } from "./assets.ts";

const RECIPES = new URL("docs/recipes/", DOCUMENTS);

export function readManual(): string {
  return readFileSync(new URL("ANANKE.md", DOCUMENTS), "utf8");
}

export function recipeNames(): string[] {
  return readdirSync(RECIPES)
    .filter((file) => file.endsWith(".md"))
    .map((file) => file.replace(/\.md$/, ""))
    .sort();
}

/** One recipe, or the list of all of them. */
export function readRecipe(name: string | undefined): string {
  const names = recipeNames();
  if (name === undefined) {
    const lines = names.map((recipe) => {
      const [title = ""] = read(recipe).split("\n");
      return `  ${recipe.padEnd(22)}${title.replace(/^# /, "")}\n`;
    });
    return `Recipes, for \`anankec docs <recipe>\`:\n${lines.join("")}\nThe manual: \`anankec docs --agent\`\n`;
  }
  if (!names.includes(name)) {
    throw new UsageError(`there is no recipe \`${name}\`. The recipes are ${names.join(", ")}`);
  }
  return read(name);
}

function read(recipe: string): string {
  return readFileSync(new URL(`${recipe}.md`, RECIPES), "utf8");
}
