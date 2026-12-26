# Modified in the independent DSH Desktop edition (v1.2.0): review exact historical generated transitions.
"""Offline publication gate. Print locations only, never matched credentials."""
from collections import Counter
from hashlib import sha256
from math import log2
from pathlib import Path
import argparse
import json
import os
import re
import stat
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]


ports = r"4173|18\d{3}|8080|7890|1080|11434"
patterns = {
    "credential": (
        r"\b(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|AIza|AKIA|ASIA|glpat-)[\w-]{10,}"
        r"|-----BEGIN [A-Z ]*PRIVATE KEY-----|\bBearer\s+[\w./+=-]{8,}"
        r"""|\b(?:[\w-]*api[_-]?key|[\w-]*[_-]token|accessToken|password|[\w-]*secret|authorization|token)\b"""
        r"""["']?\s*[:=]\s*(?:["'][\w+./=-]{8,}|[\w+/-]{12,}\b)"""
        r"|\beyJ[\w-]+\.[\w-]+\.[\w-]+"
    ),
    "network": (
        r"\b(?:172\.(?:1[6-9]|2\d|3[01])|192\.168|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))"
        r"(?:\.\d{1,3}){2}\b|\b(?:10|127)(?:\.\d{1,3}){3}\b"
        r'|\blocalhost\b|\[?::[1]\]?\b'
        # A compact JSON number after a field name is not a port.
        rf'|(?<!\w"):(?:{ports})\b|\bport["\x27]?\s*[:=]\s*["\x27]?(?:{ports})\b'
    ),
    "identity": r"/(?:Users|home)/|[A-Z]:[\\/]Users[\\/]",
}
checks = {key: re.compile(value, re.I) for key, value in patterns.items()}
email = re.compile(r"[\w.+-]+@([\w.-]+\.[a-z]{2,})\b", re.I)
public_domains = {"users.noreply.github.com", "example.com", "example.org", "example.net"}
bad_path = re.compile(
    r"(?:^|/)(?:\.DS_Store|__pycache__|\.penro|node_modules|\.env|\.cache|coverage)(?:[./_-]|$)"
    r"|\.(?:log|pyc|bak|pem|key|tgz|swp|tmp)$", re.I)
random_text = re.compile(r"[A-Za-z0-9+/_=-]{32,}")
hits = set()
extra_terms = []


def load_terms(filename):
    path = Path(filename).resolve(strict=True)
    if path.is_relative_to(ROOT) or not path.is_file():
        raise ValueError
    terms = []
    for line in path.read_text(encoding="utf-8").splitlines():
        term = line.strip()
        if not term:
            continue
        if term.startswith("literal:"):
            term = re.escape(term.removeprefix("literal:"))
        else:
            term = term.removeprefix("regex:")
        if not term:
            raise ValueError
        terms.append(re.compile(term, re.I))
    return terms


def scan(line, location, check_email=True):
    for category, pattern in checks.items():
        if pattern.search(line):
            hits.add((category, location))
    if check_email and any(domain.lower() not in public_domains for domain in email.findall(line)):
        hits.add(("identity", location))
    if any(pattern.search(line) for pattern in extra_terms):
        hits.add(("extra term", location))
    for value in random_text.findall(line):
        if re.fullmatch(r"sha512-[A-Za-z0-9+/]{86}==", value) and '"integrity"' in line:
            continue
        entropy = -sum((n / len(value)) * log2(n / len(value)) for n in Counter(value).values())
        if entropy > 4.45 or (len(value) >= 40 and entropy > 3.55 and re.fullmatch("[a-fA-F0-9]+", value)):
            hits.add(("credential", location))


def check_path(name, location):
    scan(name, location)
    if bad_path.search(name):
        hits.add(("artifact", location))


def git(*args):
    return subprocess.check_output(["git", "--no-replace-objects", *args], cwd=ROOT).decode(errors="replace")



# Historical compiled output is normally an artifact finding. The only exception
# is an individually reviewed Git object transition. Content/path/secret checks
# still run over every history line, including those generated files.
generated_manifest = "scripts/approved_generated_history.json"
# Changes to this reviewed list require a separate policy review.
reviewed_manifest_sha256 = "".join(("c8d2b08d", "d0e906a7", "1b511329", "d078a119", "08b52346", "d7bfb299", "c663da6b", "ab700eb9"))
generated_path = re.compile(r"dist/(?:src|integrations)/(?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_-]+(?:\.js|\.d\.ts)")
oid_pattern = re.compile(r"[0-9a-f]{40}")
zero_oid = "0" * 40


def git_raw(*args):
    return subprocess.check_output(["git", "--no-replace-objects", *args], cwd=ROOT)


def exact_hash(parts, size):
    # Public, reviewed object identifiers use canonical short chunks so the
    # ordinary leak scanner need not exempt any line or metadata file.
    if (not isinstance(parts, list) or len(parts) != size // 8
            or not all(isinstance(x, str) and re.fullmatch(r"[0-9a-f]{8}", x) for x in parts)):
        raise ValueError("invalid object identifier")
    return "".join(parts)


def strict_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate key")
        result[key] = value
    return result


def raw_edge(commit, parent):
    # NUL-delimited raw plumbing, no quoting ambiguity/rename heuristics.
    args = ["diff-tree", "--no-commit-id", "-r", "--no-renames", "--no-abbrev", "--raw", "-z"]
    args += [parent, commit] if parent else ["--root", commit]
    data = git_raw(*args)
    if not data:
        return {}
    parts = data.split(b"\0")
    if parts[-1] or len(parts) % 2 != 1:
        raise ValueError("invalid raw diff")
    rows = {}
    for head, path_bytes in zip(parts[:-1:2], parts[1:-1:2]):
        fields = head.decode("ascii").split()
        if (len(fields) != 5 or not re.fullmatch(r":[0-7]{6}", fields[0])
                or not re.fullmatch(r"[0-7]{6}", fields[1])
                or not oid_pattern.fullmatch(fields[2]) or not oid_pattern.fullmatch(fields[3])
                or not re.fullmatch(r"[A-Z]", fields[4])):
            raise ValueError("invalid raw entry")
        path = path_bytes.decode("utf-8", errors="surrogateescape")
        if not path or path in rows:
            raise ValueError("invalid raw path")
        rows[path] = (fields[0][1:], fields[1], fields[2], fields[3], fields[4])
    return rows


def load_generated_reviews(graph):
    file = ROOT / generated_manifest
    if not file.exists() and not file.is_symlink():
        # A standalone fixture or older repository has no exceptions.
        return {}, []
    if is_alias(file) or not file.is_file():
        raise ValueError("invalid manifest file")
    data = file.read_bytes()
    if sha256(data).hexdigest() != reviewed_manifest_sha256:
        raise ValueError("unreviewed manifest bytes")
    doc = json.loads(data.decode("utf-8"), object_pairs_hook=strict_object)
    if (not isinstance(doc, dict) or set(doc) != {"schema", "reviewed"}
            or type(doc["schema"]) is not int or doc["schema"] != 1
            or not isinstance(doc["reviewed"], list) or not doc["reviewed"]):
        raise ValueError("invalid manifest schema")
    approved = {}
    replay = []
    verified_blobs = {}
    for group in doc["reviewed"]:
        if (not isinstance(group, dict)
                or set(group) != {"commit", "parent", "distTree", "permitExactMergeReplay", "paths"}
                or type(group["permitExactMergeReplay"]) is not bool
                or not isinstance(group["paths"], list) or not group["paths"]):
            raise ValueError("invalid review group")
        commit = exact_hash(group["commit"], 40)
        parent = exact_hash(group["parent"], 40)
        dist_tree = exact_hash(group["distTree"], 40)
        if (commit not in graph or parent not in graph[commit] or (commit, parent) in approved
                or git("rev-parse", "--verify", f"{commit}:dist").strip() != dist_tree
                or git("cat-file", "-t", dist_tree).strip() != "tree"):
            raise ValueError("unverified commit/parent/tree")
        actual = {path: record for path, record in raw_edge(commit, parent).items()
                  if path.startswith("dist/")}
        expected = {}
        for entry in group["paths"]:
            if not isinstance(entry, list) or len(entry) != 6:
                raise ValueError("invalid review entry")
            path, old_mode, old_parts, old_digest, new_parts, new_digest = entry
            if (not isinstance(path, str) or not generated_path.fullmatch(path) or path in expected
                    or old_mode not in ("000000", "100644")):
                raise ValueError("invalid generated path/mode")
            old = exact_hash(old_parts, 40)
            new = exact_hash(new_parts, 40)
            if new == zero_oid or (old_mode == "000000") != (old == zero_oid):
                raise ValueError("invalid generated transition")
            status = "A" if old_mode == "000000" else "M"
            expected[path] = (old_mode, "100644", old, new, status)
            if expected[path] != actual.get(path):
                raise ValueError("unverified raw transition")
            if old == zero_oid and old_digest is not None:
                raise ValueError("unexpected old blob")
            for oid, parts in [(new, new_digest)] + ([(old, old_digest)] if old != zero_oid else []):
                digest = exact_hash(parts, 64)
                if oid not in verified_blobs:
                    verified_blobs[oid] = sha256(git_raw("cat-file", "blob", oid)).hexdigest()
                if verified_blobs[oid] != digest:
                    raise ValueError("unverified generated bytes")
            # Do not bless arbitrary content merely by giving it a compiler-like
            # name: require the exact pinned release tree and source module.
            source = path[5:].removesuffix(".d.ts") if path.endswith(".d.ts") else path[5:].removesuffix(".js")
            if git("cat-file", "-t", f"{commit}:{source}.ts").strip() != "blob":
                raise ValueError("missing corresponding source")
        if expected != actual:
            raise ValueError("review group differs from generated transition")
        approved[(commit, parent)] = expected
        if group["permitExactMergeReplay"]:
            if graph[commit] != [parent]:
                raise ValueError("expected direct reviewed source commit")
            replay.append((parent, commit, dist_tree, expected))
    return approved, replay


def ancestor(graph, target, tip):
    seen = set()
    stack = [tip]
    while stack:
        item = stack.pop()
        if item == target:
            return True
        if item not in seen:
            seen.add(item)
            stack.extend(graph[item])
    return False


def replayed_merge(graph, commit, parent, replay):
    # A normal PR merge may repeat the already-reviewed dist diff on the edge
    # from the pinned main parent. Only allow a two-parent merge whose other
    # parent descends from the reviewed direct commit and both its entire dist
    # tree and the merge's dist tree are that exact reviewed object. This cannot
    # authorize a cherry-pick, squash, novel conflict resolution or other blob.
    if len(graph[commit]) != 2:
        return {}
    other = next((x for x in graph[commit] if x != parent), None)
    for base, source, tree, paths in replay:
        if parent != base or other is None or not ancestor(graph, source, other):
            continue
        try:
            if all(git("rev-parse", "--verify", f"{rev}:dist").strip() == tree
                   for rev in (commit, other)):
                return paths
        except subprocess.CalledProcessError:
            # Missing required tree means no exemption.
            continue
    return {}


def check_generated_history():
    try:
        if git("rev-parse", "--is-shallow-repository").strip() != "false":
            raise ValueError("incomplete git history")
        graph = {}
        for line in git("rev-list", "--all", "--parents", "HEAD").splitlines():
            row = line.split()
            if not row or not all(oid_pattern.fullmatch(oid) for oid in row) or row[0] in graph:
                raise ValueError("invalid git graph")
            graph[row[0]] = row[1:]
        if any(parent not in graph for parents in graph.values() for parent in parents):
            raise ValueError("incomplete git parent")
        approved, replay = load_generated_reviews(graph)
        for commit, parents in graph.items():
            for parent in parents or [None]:
                expected = approved.get((commit, parent))
                if expected is None:
                    expected = replayed_merge(graph, commit, parent, replay)
                for index, (path, record) in enumerate(raw_edge(commit, parent).items(), 1):
                    # Do not reveal potentially identifying names in findings.
                    location = f"history-generated:{commit[:8]}:{parent[:8] if parent else 'root'}:{index}"
                    check_path(path, location)
                    if path.startswith("dist/") and record != expected.get(path):
                        hits.add(("artifact", location))
    except (OSError, ValueError, TypeError, UnicodeError, subprocess.CalledProcessError):
        # An invalid/missing object or malformed policy must fail closed; no
        # generated-history exceptions are claimed in an incomplete traversal.
        hits.add(("artifact", "history-generated verification failed"))


def targets(value):
    if isinstance(value, dict) and value:
        for child in value.values():
            yield from targets(child)
    elif isinstance(value, list) and value:
        for child in value:
            yield from targets(child)
    else:
        yield value


def is_alias(path):
    if path.is_symlink():
        return True
    if os.name == "nt":
        try:
            return getattr(path.lstat(), "st_reparse_tag", 0) == stat.IO_REPARSE_TAG_MOUNT_POINT
        except FileNotFoundError:
            pass
    return False


def valid_target(name):
    if not isinstance(name, str) or not name or Path(name).is_absolute():
        return False
    parts = Path(name).parts
    if not parts or ".." in parts or Path(name).anchor:
        return False
    path = ROOT
    for part in parts:
        path = path / part
        if is_alias(path):
            return False
    return path.exists()


def check_dependencies(package, location):
    deps = package.get("dependencies", {})
    if not isinstance(deps, dict) or any(
        name.split("/")[-1] in {"pi-coding-agent", "pi-agent-core", "pi-ai", "pi-tui"}
        or re.match(r"npm:(?:@[^/]+/)?pi-(?:coding-agent|agent-core|ai|tui)(?:@|$)", str(spec))
        for name, spec in deps.items()
    ):
        hits.add(("host dependency", location))


def check_registry(value):
    if isinstance(value, list):
        for child in value:
            check_registry(child)
    elif isinstance(value, dict):
        for key, child in value.items():
            if key == "resolved" and not (
                isinstance(child, str) and child.startswith("https://registry.npmjs.org/")
            ):
                hits.add(("registry", "package-lock.json"))
            check_registry(child)


def working_paths(tracked):
    # rglob's junction traversal varies by platform/Python. Decide before descent.
    stack = [ROOT]
    while stack:
        for path in stack.pop().iterdir():
            if path.parent == ROOT and path.name == ".git":
                continue
            alias = is_alias(path)
            yield path, alias
            if not alias and path.is_dir():
                if path.parent == ROOT and path.name == "node_modules" and not any(
                        name.startswith("node_modules/") for name in tracked):
                    continue
                stack.append(path)


def check_package():
    for name in ("package.json", "package-lock.json"):
        path = ROOT / name
        if is_alias(path):
            hits.add(("symlink", name))
            continue
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            if not isinstance(data, dict):
                raise ValueError
            if name == "package-lock.json":
                check_registry(data)
                data = data["packages"][""]
                if not isinstance(data, dict):
                    raise ValueError
                check_dependencies(data, name)
                continue
            check_dependencies(data, name)
            pi = data.get("pi")
            if not isinstance(pi, dict) or any(
                not isinstance(pi.get(key), list) or not pi[key]
                or not all(valid_target(item) for item in pi[key])
                for key in ("extensions", "skills")
            ):
                hits.add(("pi manifest", name))
            files = data.get("files")
            if not isinstance(files, list) or not files or not all(map(valid_target, files)):
                hits.add(("files", name))
            for item in targets(data.get("exports")):
                if not valid_target(item) or not item.startswith("./") or not (ROOT / item).is_file():
                    hits.add(("exports", name))
        except (OSError, ValueError, KeyError, TypeError, RuntimeError):
            hits.add(("invalid manifest", name))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--extra-terms", default=os.getenv("PENRO_AUDIT_DENYLIST_FILE"),
                        help="External file, one case-insensitive regex per line. Prefix literal text with literal:")
    args = parser.parse_args(argv)
    hits.clear()
    extra_terms.clear()
    if args.extra_terms:
        try:
            extra_terms.extend(load_terms(args.extra_terms))
        except (OSError, ValueError, RuntimeError, re.error):
            parser.error("Expected readable terms outside the repository with valid expressions")
    check_package()
    tracked = set(git("ls-files", "-z").split("\0"))
    for index, (path, alias) in enumerate(working_paths(tracked), 1):
        name = path.relative_to(ROOT).as_posix()
        top = name.split("/")[0]
        if name not in tracked and top == "node_modules" and name != top:
            continue
        if name in ("node_modules", "dist") and not alias and path.is_dir():
            continue
        # Avoid printing sensitive names even when the filename itself is a hit.
        location = f"working file #{index}"
        previous = len(hits)
        check_path(name, location)
        if len(hits) == previous:
            location = name
        if alias:
            hits.add(("symlink", location))
        elif path.is_file():
            for number, line in enumerate(path.read_bytes().decode(errors="replace").splitlines(), 1):
                scan(line, f"{location}:{number}")
    check_generated_history()
    history = git("log", "--all", "HEAD", "-p", "--full-history", "-m", "--no-ext-diff",
                  "--no-textconv", "--no-color", "--format=%x00commit %h %an %ae %cn %ce%n%B")
    in_diff = False
    for number, line in enumerate(history.splitlines(), 1):
        location = f"history:{number}"
        if line.startswith("\x00commit "):
            in_diff = False
            # Git attribution headers carry contributors' public emails; still check denylist, paths, and secrets.
            scan(line[1:], location, check_email=False)
            continue
        if line.startswith("diff --git "):
            in_diff = True
            for name in line.split()[2:]:
                check_path(name[2:], location)
        elif not in_diff and re.match(r"^(?:Co-authored-by|Signed-off-by):\s+", line, re.I):
            scan(line, location, check_email=False)
            continue
        if re.match(r"^(?:(?:new|old|deleted) (?:file )?mode 120000$|index .* 120000$)", line):
            hits.add(("symlink", location))
        if line.startswith("Binary files "):
            hits.add(("unreadable historical binary", location))
        scan(line, location)
    for category, location in sorted(hits):
        print(f"{location} [{category}]", file=sys.stderr)
    print(f"Working tree and git log --all -p: {len(hits)} hits")
    return int(bool(hits))


if __name__ == "__main__":
    sys.exit(main())
