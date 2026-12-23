type ParsedAbsolutePath = {
  root: string;
  segments: string[];
  caseInsensitive: boolean;
};

function parseAbsolutePath(value: string): ParsedAbsolutePath | null {
  const normalized = value.trim().replace(/\\/g, "/");
  let root = "";
  let remainder = "";
  let caseInsensitive = false;

  const drive = /^([A-Za-z]:)\//.exec(normalized);
  if (drive) {
    root = drive[1].toUpperCase() + "/";
    remainder = normalized.slice(drive[0].length);
    caseInsensitive = true;
  } else if (normalized.startsWith("//")) {
    const parts = normalized.slice(2).split("/");
    if (parts.length < 2 || !parts[0] || !parts[1]) return null;
    root = `//${parts[0]}/${parts[1]}/`;
    remainder = parts.slice(2).join("/");
    caseInsensitive = true;
  } else if (normalized.startsWith("/")) {
    root = "/";
    remainder = normalized.slice(1);
  } else {
    return null;
  }

  const segments: string[] = [];
  for (const part of remainder.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (segments.length) segments.pop();
      continue;
    }
    segments.push(part);
  }
  return { root, segments, caseInsensitive };
}

function formatAbsolutePath(path: ParsedAbsolutePath): string {
  return path.root + path.segments.join("/");
}

export function getPathFileName(path: string): string {
  const normalized = path.replace(/\\/g, "/").replace(/\/+$/, "");
  const separator = normalized.lastIndexOf("/");
  return normalized.slice(separator + 1);
}

export function getPathDirectory(path: string): string {
  const normalized = path.replace(/\\/g, "/").replace(/\/+$/, "");
  const separator = normalized.lastIndexOf("/");
  if (separator < 0) return "";
  if (separator === 0) return "/";
  if (separator === 2 && /^[A-Za-z]:$/.test(normalized.slice(0, 2))) return normalized.slice(0, 3);
  return normalized.slice(0, separator);
}

/** Store a media path relative to the .evc file so a moved project folder can travel with its media. */
export function getRelativeMediaPath(projectFilePath: string, mediaFilePath: string): string | undefined {
  const projectDirectory = parseAbsolutePath(getPathDirectory(projectFilePath));
  const mediaPath = parseAbsolutePath(mediaFilePath);
  if (!projectDirectory || !mediaPath) return undefined;

  const sameRoot = projectDirectory.caseInsensitive || mediaPath.caseInsensitive
    ? projectDirectory.root.toLowerCase() === mediaPath.root.toLowerCase()
    : projectDirectory.root === mediaPath.root;
  if (!sameRoot) return undefined;

  let common = 0;
  while (common < projectDirectory.segments.length && common < mediaPath.segments.length) {
    const left = projectDirectory.segments[common];
    const right = mediaPath.segments[common];
    const equal = projectDirectory.caseInsensitive || mediaPath.caseInsensitive
      ? left.toLowerCase() === right.toLowerCase()
      : left === right;
    if (!equal) break;
    common += 1;
  }

  const relative = [
    ...projectDirectory.segments.slice(common).map(() => ".."),
    ...mediaPath.segments.slice(common),
  ].join("/");
  return relative || getPathFileName(mediaFilePath);
}

/** Resolve the saved project-relative fallback without relying on the process working directory. */
export function resolveRelativeMediaPath(projectFilePath: string, relativePath: string): string | null {
  const raw = relativePath.trim().replace(/\\/g, "/");
  if (!raw) return null;
  const absolute = parseAbsolutePath(raw);
  if (absolute) return formatAbsolutePath(absolute);

  const base = parseAbsolutePath(getPathDirectory(projectFilePath));
  if (!base) return null;
  const segments = [...base.segments];
  for (const part of raw.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (segments.length) segments.pop();
    } else {
      segments.push(part);
    }
  }
  return formatAbsolutePath({ ...base, segments });
}
