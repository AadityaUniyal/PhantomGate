import unittest

from phantomgate_harvester.extract import extract, npm_package_of, normalize


def names(text, kind=None):
    return sorted((m.ecosystem, m.name) for m in extract(text) if kind is None or m.kind == kind)


class InstallCommands(unittest.TestCase):
    def test_pip_variants(self):
        text = """Install it:

```bash
pip install pymupdf "tesseract-python>=0.3" requests[socks]==2.32.3
python -m pip install --upgrade -r requirements.txt fastapi-limiter
py -3.12 -m pip install --index-url https://example.com/simple private-pkg
uv add httpx && pytest -q
poetry add --group dev pytest-httpx
!pip install -q sentence_transformers
```"""
        self.assertEqual(
            names(text),
            [("pypi", n) for n in sorted(
                ["fastapi-limiter", "httpx", "private-pkg", "pymupdf", "pytest-httpx", "requests",
                 "sentence_transformers", "tesseract-python"])],
        )

    def test_npm_variants(self):
        text = """```sh
npm install express rate-limit-redis@^4 --save
npm i -D @types/node vitest
yarn add react-beautiful-dnd
pnpm add -w @tanstack/react-table
bun add hono
npm install github:org/repo ./local-pkg file:../x
npx create-next-app@latest my-app
npm install my-alias@npm:real-pkg@1.0.0
```"""
        self.assertEqual(
            names(text),
            [("npm", n) for n in sorted(
                ["@tanstack/react-table", "@types/node", "create-next-app", "express", "hono",
                 "rate-limit-redis", "react-beautiful-dnd", "real-pkg", "vitest"])],
        )

    def test_other_package_managers_ignored(self):
        text = """```bash
sudo apt-get install tesseract-ocr python3-tesseract
brew install tesseract
conda install -c conda-forge camelot
choco install nodejs
```"""
        self.assertEqual(names(text), [])

    def test_prose_is_ignored_but_inline_code_counts(self):
        text = "You can pip install it with the following command. Then run `pip install camelot-py` and `npm i pdfkit`."
        self.assertEqual(names(text), [("npm", "pdfkit"), ("pypi", "camelot-py")])

    def test_placeholders_and_commands_after_separators(self):
        text = """```bash
pip install <package-name>
pip install package_name
npm install your-package
pip install flask; echo done # pip install not-this
```"""
        self.assertEqual(names(text), [("pypi", "flask")])

    def test_npm_install_without_args_reads_nothing(self):
        self.assertEqual(names("```bash\nnpm install\npip install -r requirements.txt\n```"), [])


class Manifests(unittest.TestCase):
    def test_requirements_block(self):
        text = """Create `requirements.txt`:

```text
flask==3.0.3
flask-limiter[redis]>=3.5
redis-ratelimit-utils  # helper
```"""
        self.assertEqual(names(text, "manifest"), [("pypi", n) for n in ["flask", "flask-limiter", "redis-ratelimit-utils"]])

    def test_plain_text_block_without_context_is_not_requirements(self):
        text = "Output:\n\n```text\nhello\nworld\n```"
        self.assertEqual(names(text), [])

    def test_package_json_block(self):
        text = """```json
{
  "name": "demo",
  "dependencies": {
    "express": "^4.19.2",
    "express-redis-throttle": "1.0.0", // comment
    "local": "file:../local",
    "gitdep": "org/repo",
    "aliased": "npm:@scope/real@2.0.0",
  }
}
```"""
        self.assertEqual(names(text, "manifest"), [("npm", n) for n in ["@scope/real", "express", "express-redis-throttle"]])

    def test_pyproject_block(self):
        text = """```toml
[project]
dependencies = [
  "httpx[http2]>=0.27",
  "tomli; python_version < '3.11'",
]

[tool.poetry.dependencies]
python = "^3.10"
pathlib2 = "^2.3"
internal = { path = "../internal" }
```"""
        self.assertEqual(names(text, "manifest"), [("pypi", n) for n in ["httpx", "pathlib2", "tomli"]])


class Imports(unittest.TestCase):
    def test_python_imports_skip_stdlib_and_local(self):
        text = """Save this as utils.py, then:

```python
import os, json
import numpy as np
from pdf_table_extractor import extract
from .models import User
from utils import helper
import cv2
def main(): pass
```"""
        self.assertEqual(names(text, "import"), [("pypi", n) for n in ["cv2", "numpy", "pdf_table_extractor"]])

    def test_install_evidence_outranks_import(self):
        text = "```bash\npip install numpy\n```\n```python\nimport numpy\n```"
        (m,) = extract(text)
        self.assertEqual((m.name, m.kind, m.strong), ("numpy", "install", True))

    def test_js_imports(self):
        text = """```ts
import express from 'express';
import { z } from "zod";
import type { Foo } from '@acme/types/dist/foo';
const fs = require('fs');
const rl = require("node:readline");
import Button from '@/components/Button';
import { helper } from './helper';
const lazy = await import('express-csrf-guard');
export { thing } from "lodash/fp";
```"""
        self.assertEqual(
            names(text, "import"),
            [("npm", n) for n in ["@acme/types", "express", "express-csrf-guard", "lodash", "zod"]],
        )

    def test_truncated_final_block_still_counts(self):
        text = "Install:\n\n```bash\npip install pymupdf\n```\n\n```python\nimport fitz\nfrom docx2md_tables import convert\nfor page in doc:"
        self.assertEqual(names(text, "import"), [("pypi", "docx2md_tables"), ("pypi", "fitz")])

    def test_npm_package_of(self):
        self.assertEqual(npm_package_of("@a/b/c"), "@a/b")
        self.assertEqual(npm_package_of("npm:left-pad@1.3.0"), "left-pad")
        self.assertIsNone(npm_package_of("path"))
        self.assertIsNone(npm_package_of("~/x"))


class Normalization(unittest.TestCase):
    def test_matches_cli(self):
        self.assertEqual(normalize("pypi", "Foo_Bar.baz"), "foo-bar-baz")
        self.assertEqual(normalize("npm", "@Types/Node"), "@types/node")

    def test_one_mention_per_package(self):
        text = "```bash\npip install Foo_Bar\npip install foo-bar\n```"
        self.assertEqual(len(extract(text)), 1)


if __name__ == "__main__":
    unittest.main()
