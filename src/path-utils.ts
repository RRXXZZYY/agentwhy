import path from "node:path";

export function normalizeRelative(root: string, candidate: string): string {
  const rel = path.relative(root, candidate) || ".";
  return rel.split(path.sep).join("/");
}

export function isInside(root: string, candidate: string): boolean {
  const rel = path.relative(root, candidate);
  return rel === "" || (!rel.startsWith(`..${path.sep}`) && rel !== "..");
}

export function resolveTarget(rootInput: string, targetInput: string): {
  root: string;
  target: string;
  targetDirectory: string;
} {
  const root = path.resolve(rootInput);
  const target = path.resolve(root, targetInput);
  if (!isInside(root, target)) {
    throw new Error("Target must be inside the selected root.");
  }
  const targetDirectory = path.extname(target) ? path.dirname(target) : target;
  return { root, target, targetDirectory };
}

export function ancestorDirectories(root: string, targetDirectory: string): string[] {
  if (!isInside(root, targetDirectory)) {
    throw new Error("Target directory must be inside the selected root.");
  }
  const rel = path.relative(root, targetDirectory);
  const parts = rel === "" ? [] : rel.split(path.sep);
  const directories = [root];
  let current = root;
  for (const part of parts) {
    current = path.join(current, part);
    directories.push(current);
  }
  return directories;
}
