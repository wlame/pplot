import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "bun:test";
import { checkArgs } from "../src/commands";

// The Claude Code plugin in plugins/panora and the marketplace that lists it. These tests keep
// the plugin's instructions in step with the command they run and the image that is published.
const repo = resolve(import.meta.dir, "../../..");
const plugin = join(repo, "plugins/panora");
const read = (path: string) => readFileSync(join(repo, path), "utf8");

/** The YAML front matter of a Markdown file, as a map of its top-level fields. */
function frontMatter(text: string): Record<string, unknown> {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
  return match ? (Bun.YAML.parse(match[1]!) as Record<string, unknown>) : {};
}

/** Every Markdown file of the plugin. */
function pluginMarkdown(): string[] {
  return readdirSync(plugin, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => join(entry.parentPath, entry.name));
}

test("the marketplace lists the plugin, and the plugin's manifest is where it says", () => {
  const marketplace = JSON.parse(read(".claude-plugin/marketplace.json"));
  expect(marketplace.name).toBe("panora");
  const [entry] = marketplace.plugins;
  expect(entry.name).toBe("panora");
  const manifest = JSON.parse(read(join(entry.source, ".claude-plugin/plugin.json")));
  expect(manifest.name).toBe(entry.name);
  expect(manifest.description).toBe(entry.description);
});

test("the skill and every command have the front matter Claude Code needs", () => {
  const skill = frontMatter(read("plugins/panora/skills/panora/SKILL.md"));
  expect(skill.name).toBe("panora");
  expect(String(skill.description)).toContain("This skill should be used when");
  const commands = readdirSync(join(plugin, "commands"));
  expect(commands.sort()).toEqual([
    "panora-map.md",
    "panora-review.md",
    "panora-scenario.md",
    "panora-update.md",
  ]);
  for (const name of commands) {
    const fields = frontMatter(readFileSync(join(plugin, "commands", name), "utf8"));
    expect(typeof fields.description).toBe("string");
    expect(typeof fields["argument-hint"]).toBe("string");
  }
});

test("every panora command line in the plugin is one the command accepts", () => {
  let lines = 0;
  for (const file of pluginMarkdown()) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(/scripts\/panora"\s+([^`\n]+)/g)) {
      const words = match[1]!.trim().split(/\s+/);
      lines++;
      if (words[0] === "--llm-help") continue;
      const result = checkArgs(words);
      expect({ file, words, problem: "error" in result ? result.error : null }).toEqual({
        file,
        words,
        problem: null,
      });
    }
  }
  expect(lines).toBeGreaterThan(5);
});

test("the wrapper is executable and runs the image that the release workflow publishes", () => {
  const wrapper = join(plugin, "scripts/panora");
  expect(statSync(wrapper).mode & 0o111).not.toBe(0);
  const image = /PANORA_IMAGE:-([^}]+)\}/.exec(readFileSync(wrapper, "utf8"))![1]!;
  expect(image).toBe("ghcr.io/wlame/panora:1");
  // The workflow publishes ghcr.io/<repository> with a major-version tag.
  const workflow = read(".github/workflows/release.yml");
  expect(workflow).toMatch(/images: ghcr\.io\/\$\{\{ github\.repository \}\}/);
  expect(workflow).toContain("type=semver,pattern={{major}}");
  expect(read("Dockerfile")).toContain(
    'org.opencontainers.image.source="https://github.com/wlame/panora"',
  );
});
