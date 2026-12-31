import { config, type TextConfig } from "./config";

/** Typed text as the service keeps a line of it. */
export const oneLine = (value: string): string => value.replace(/\s+/g, " ").trim();

/** A text from configs/content/text.json by its dotted key, with {name} values filled in. */
export function text(
  key: string,
  values: Record<string, string | number> = {},
  tree: TextConfig = config["content/text.json"],
): string {
  let node: TextConfig | string | undefined = tree;
  for (const part of key.split(".")) node = typeof node === "object" ? node[part] : undefined;
  if (typeof node !== "string") throw new Error(`No text ${key} in configs/content/text.json`);
  return node.replace(/\{(\w+)\}/g, (match, name: string) => (name in values ? String(values[name]) : match));
}
