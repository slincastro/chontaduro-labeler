import { execFileSync } from 'child_process';

export interface PythonAstImportSpec {
  kind: 'import' | 'from';
  module: string;
  importedName?: string;
  alias?: string;
  level: number;
  isStar: boolean;
}

export interface PythonAstClassSpec {
  name: string;
  bases: string[];
}

export interface PythonAstParseResult {
  imports: PythonAstImportSpec[];
  classes: PythonAstClassSpec[];
}

export class PythonAstParser {
  public parse(fileContent: string): PythonAstParseResult | null {
    const script = String.raw`
import ast
import json
import sys


def render_expr(node):
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        parent = render_expr(node.value)
        return f"{parent}.{node.attr}" if parent else node.attr
    if isinstance(node, ast.Subscript):
        return render_expr(node.value)
    if isinstance(node, ast.Call):
        return render_expr(node.func)
    if isinstance(node, ast.Tuple):
        parts = [render_expr(item) for item in node.elts]
        return ", ".join(part for part in parts if part)
    if isinstance(node, ast.List):
        parts = [render_expr(item) for item in node.elts]
        return ", ".join(part for part in parts if part)
    if isinstance(node, ast.Starred):
        return render_expr(node.value)
    if hasattr(ast, 'unparse'):
        try:
            return ast.unparse(node)
        except Exception:
            return ''
    return ''


def main():
    source = sys.stdin.read()
    try:
        tree = ast.parse(source)
    except Exception as exc:
        print(json.dumps({"ok": False, "error": f"{type(exc).__name__}: {exc}"}))
        return

    imports = []
    classes = []

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                imports.append({
                    "kind": "import",
                    "module": alias.name,
                    "alias": alias.asname,
                    "importedName": None,
                    "level": 0,
                    "isStar": False,
                })
        elif isinstance(node, ast.ImportFrom):
            for alias in node.names:
                imports.append({
                    "kind": "from",
                    "module": node.module or '',
                    "alias": alias.asname,
                    "importedName": alias.name,
                    "level": int(node.level or 0),
                    "isStar": alias.name == '*',
                })
        elif isinstance(node, ast.ClassDef):
            classes.append({
                "name": node.name,
                "bases": [render_expr(base) for base in node.bases if render_expr(base)],
            })

    print(json.dumps({"ok": True, "imports": imports, "classes": classes}))


if __name__ == '__main__':
    main()
`;

    for (const candidate of this.getInterpreterCandidates()) {
      try {
        const output = execFileSync(candidate.command, [...candidate.args, '-c', script], {
          input: fileContent,
          encoding: 'utf8',
          maxBuffer: 10 * 1024 * 1024
        }).trim();

        if (!output) {
          continue;
        }

        const parsed = JSON.parse(output) as { ok?: boolean; imports?: PythonAstImportSpec[]; classes?: PythonAstClassSpec[] };
        if (!parsed.ok) {
          return null;
        }

        return {
          imports: Array.isArray(parsed.imports) ? parsed.imports : [],
          classes: Array.isArray(parsed.classes) ? parsed.classes : []
        };
      } catch {
        continue;
      }
    }

    return null;
  }

  private getInterpreterCandidates(): Array<{ command: string; args: string[] }> {
    return [
      { command: 'python3', args: [] },
      { command: 'python', args: [] },
      { command: 'py', args: ['-3'] }
    ];
  }
}