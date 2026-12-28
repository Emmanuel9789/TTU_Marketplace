
from pathlib import Path
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "dist"

PUBLIC_DIRECTORIES = {
    "css",
    "js",
    "images",
    "assets",
    "fonts"
}

PUBLIC_EXTENSIONS = {
    ".html",
    ".css",
    ".js",
    ".mjs",
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
    ".avif",
    ".gif",
    ".svg",
    ".ico",
    ".woff",
    ".woff2",
    ".ttf",
    ".otf"
}

PUBLIC_ROOT_FILES = {
    "favicon.ico",
    "robots.txt",
    "sitemap.xml",
    "manifest.webmanifest",
    "service-worker.js"
}


def is_public_file(relative_path):
    parts = relative_path.parts

    if any(part.startswith(".") for part in parts):
        return False

    if len(parts) == 1:
        return (
            relative_path.suffix.lower() == ".html"
            or relative_path.name in PUBLIC_ROOT_FILES
        )

    return (
        parts[0] in PUBLIC_DIRECTORIES
        and relative_path.suffix.lower()
        in PUBLIC_EXTENSIONS
    )


def build():
    if OUTPUT.is_symlink():
        raise RuntimeError("Unsafe output directory")

    if OUTPUT.exists():
        shutil.rmtree(OUTPUT)

    OUTPUT.mkdir()

    tracked_files = subprocess.check_output(
        ["git", "ls-files", "-z"],
        cwd=ROOT
    ).decode("utf-8").split("\0")

    copied = 0

    for filename in tracked_files:
        if not filename:
            continue

        relative_path = Path(filename)

        if not is_public_file(relative_path):
            continue

        source = ROOT / relative_path

        if not source.is_file():
            raise RuntimeError(
                f"Missing tracked file: {relative_path}"
            )

        if source.is_symlink():
            raise RuntimeError(
                f"Unexpected symbolic link: {relative_path}"
            )

        destination = OUTPUT / relative_path
        destination.parent.mkdir(
            parents=True,
            exist_ok=True
        )

        shutil.copy2(source, destination)

        copied += 1
        print(f"Included: {relative_path}")

    if not (OUTPUT / "index.html").is_file():
        raise RuntimeError(
            "Website entry point index.html is missing"
        )

    print(f"\nWebsite build complete: {copied} files")


if __name__ == "__main__":
    build()
