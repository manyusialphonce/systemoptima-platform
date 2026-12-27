import { parse } from '@babel/parser';
import path from 'path';
import type {
  ArchitectureArtifact,
  ArchitectureEdge,
  ArchitectureNode,
  Finding,
  StoredFileSnapshot,
  VisualArtifact,
} from '../../src/shared/types.js';
import { generateId, redactSecrets } from '../security/crypto.js';

const JS_TS_REGEX = /\.(ts|tsx|js|jsx|mjs|cjs)$/i;
const SKIP_PARSE_REGEX = /\.d\.ts$/i;

interface AstNode {
  type?: string;
  loc?: { start?: { line?: number } };
  [key: string]: unknown;
}

function walkAst(node: unknown, visit: (n: AstNode) => void): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) walkAst(item, visit);
    return;
  }
  const n = node as AstNode;
  if (typeof n.type === 'string') {
    visit(n);
  }
  for (const [k, v] of Object.entries(n)) {
    if (k === 'loc' || k === 'start' || k === 'end' || k === 'leadingComments' || k === 'trailingComments' || k === 'innerComments') {
      continue;
    }
    if (v && typeof v === 'object') walkAst(v, visit);
  }
}

function normalizePosix(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\/+/, '');
}

function moduleGroupFor(filePath: string): string {
  const parts = normalizePosix(filePath).split('/');
  if (parts.length === 1) return '(root)';
  if (parts[0] === 'src' && parts.length >= 3) return `${parts[0]}/${parts[1]}`;
  if (parts[0] === 'server' && parts.length >= 3) return `${parts[0]}/${parts[1]}`;
  return parts[0];
}

function resolveRelativeImport(fromFile: string, specifier: string, fileSet: Set<string>): string | null {
  if (!specifier.startsWith('.')) return null;
  const dir = path.posix.dirname(normalizePosix(fromFile));
  const base = path.posix.normalize(path.posix.join(dir, specifier));
  const candidates = [
    base,
    base.replace(/\.js$/i, '.ts'),
    base.replace(/\.js$/i, '.tsx'),
    base.replace(/\.mjs$/i, '.ts'),
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.jsx`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
    `${base}/index.js`,
  ];
  for (const c of candidates) {
    if (fileSet.has(c)) return c;
  }
  return null;
}

function computeCyclomaticComplexity(fnNode: AstNode): number {
  let complexity = 1;
  walkAst(fnNode, (n) => {
    if (n !== fnNode && (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression')) {
      return;
    }
    switch (n.type) {
      case 'IfStatement':
      case 'ForStatement':
      case 'ForInStatement':
      case 'ForOfStatement':
      case 'WhileStatement':
      case 'DoWhileStatement':
      case 'CatchClause':
      case 'ConditionalExpression':
        complexity += 1;
        break;
      case 'SwitchCase':
        if (n.test) complexity += 1;
        break;
      case 'LogicalExpression':
        if (n.operator === '&&' || n.operator === '||' || n.operator === '??') complexity += 1;
        break;
    }
  });
  return complexity;
}

function findCycles(adj: Map<string, Set<string>>): string[][] {
  const cycles: string[][] = [];
  const seenKey = new Set<string>();
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];

  const dfs = (node: string) => {
    if (cycles.length >= 12) return;
    visiting.add(node);
    stack.push(node);
    for (const next of adj.get(node) || []) {
      if (visiting.has(next)) {
        const idx = stack.indexOf(next);
        if (idx >= 0) {
          const cycle = [...stack.slice(idx), next];
          const canonical = [...stack.slice(idx)].sort().join('->');
          if (!seenKey.has(canonical)) {
            seenKey.add(canonical);
            cycles.push(cycle);
          }
        }
      } else if (!visited.has(next)) {
        dfs(next);
      }
    }
    stack.pop();
    visiting.delete(node);
    visited.add(node);
  };

  for (const node of adj.keys()) {
    if (!visited.has(node)) dfs(node);
  }
  return cycles;
}

const LAYERING_RULES: { name: string; fromMatch: RegExp; toMatch: RegExp }[] = [
  { name: 'UI components must not import server/storage/db internals', fromMatch: /(^|\/)components(\/|$)/, toMatch: /(^|\/)(server|storage|db)(\/|$)/ },
  { name: 'Shared modules must not depend on server or UI components', fromMatch: /(^|\/)shared(\/|$)/, toMatch: /(^|\/)(server|components)(\/|$)/ },
  { name: 'Routes should not bypass repositories into raw schema seed scripts', fromMatch: /(^|\/)routes(\/|$)/, toMatch: /(^|\/)seed(\.|$|\/)/ },
];

export interface AstAnalysisOutput {
  architecture: ArchitectureArtifact;
  findings: Finding[];
  visualArtifacts: VisualArtifact[];
}

export function runAstAnalysis(
  workspaceId: string,
  projectId: string,
  assessmentId: string,
  files: StoredFileSnapshot[],
): AstAnalysisOutput {
  const now = new Date().toISOString();
  const normalizedFiles = files.map((f) => ({ ...f, path: normalizePosix(f.path) }));
  const fileSet = new Set(normalizedFiles.map((f) => f.path));

  const fileEdges = new Map<string, Set<string>>();
  const groupEdges = new Map<string, number>();
  const groupStats = new Map<string, { fileCount: number; lines: number; complexity: number }>();
  const layeringViolations: ArchitectureArtifact['layeringViolations'] = [];
  const findings: Finding[] = [];
  let maxFunctionComplexity: ArchitectureArtifact['maxFunctionComplexity'] = null;
  let totalComplexity = 0;
  let filesParsed = 0;
  let filesSkipped = 0;
  let codeCounter = 1;

  const pushFinding = (
    item: Omit<Finding, 'id' | 'code' | 'workspaceId' | 'projectId' | 'assessmentId' | 'createdAt' | 'updatedAt'>,
  ) => {
    findings.push({
      id: generateId('fnd'),
      code: `AST-${String(codeCounter++).padStart(3, '0')}`,
      workspaceId,
      projectId,
      assessmentId,
      createdAt: now,
      updatedAt: now,
      evidenceBasis: 'observed',
      ...item,
      evidence: redactSecrets(item.evidence).slice(0, 500),
    });
  };

  for (const file of normalizedFiles) {
    if (!JS_TS_REGEX.test(file.path) || SKIP_PARSE_REGEX.test(file.path)) continue;
    const grp = moduleGroupFor(file.path);
    const stat = groupStats.get(grp) || { fileCount: 0, lines: 0, complexity: 0 };
    stat.fileCount += 1;
    stat.lines += file.content.split(/\r?\n/).length;
    groupStats.set(grp, stat);

    if (file.content.length > 250_000) {
      filesSkipped += 1;
      continue;
    }

    let ast: AstNode;
    try {
      ast = parse(file.content, {
        sourceType: 'unambiguous',
        errorRecovery: true,
        plugins: [
          'typescript',
          'jsx',
          'decorators-legacy',
        ],
      }) as unknown as AstNode;
      filesParsed += 1;
    } catch {
      filesSkipped += 1;
      continue;
    }

    const outgoing = new Set<string>();
    const emitEdge = (spec: string, line: number) => {
      const target = resolveRelativeImport(file.path, spec, fileSet);
      if (!target || target === file.path) return;
      outgoing.add(target);
      const targetGrp = moduleGroupFor(target);
      if (targetGrp !== grp) {
        const key = `${grp}|||${targetGrp}`;
        groupEdges.set(key, (groupEdges.get(key) || 0) + 1);
      }
      for (const rule of LAYERING_RULES) {
        if (rule.fromMatch.test(grp) && rule.toMatch.test(targetGrp) && layeringViolations.length < 25) {
          layeringViolations.push({ from: grp, to: targetGrp, rule: rule.name, file: file.path, line });
        }
      }
    };

    const recordedSinkKeys = new Set<string>();
    const recordSink = (key: string, title: string, line: number, evidence: string, cwe: string, owasp: string, severity: Finding['severity'], remediation: string) => {
      if (recordedSinkKeys.has(key) || recordedSinkKeys.size >= 4) return;
      recordedSinkKeys.add(key);
      pushFinding({
        title,
        description: `AST parser verified ${title.toLowerCase()} in ${file.path}:${line}.`,
        severity,
        category: 'security',
        file: file.path,
        line,
        evidence,
        rootCause: 'Dynamic or unsafe sink verified in parsed syntax tree (comments and plain strings excluded).',
        remediation,
        confidence: 'high',
        verificationStatus: 'verified',
        engine: 'babel-ast-analyzer',
        estimatedEffort: 'medium',
        cwe,
        owasp,
        howDetected: 'Parsed module with @babel/parser and inspected AST call/member/JSX nodes.',
      });
    };

    walkAst(ast, (n) => {
      const line = n.loc?.start?.line ?? 1;

      if (n.type === 'ImportDeclaration' || n.type === 'ExportNamedDeclaration' || n.type === 'ExportAllDeclaration') {
        const src = n.source as { value?: unknown } | undefined;
        if (src && typeof src.value === 'string') emitEdge(src.value, line);
      }

      if (n.type === 'CallExpression') {
        const callee = n.callee as AstNode | undefined;
        const args = (n.arguments as AstNode[] | undefined) || [];
        if (callee?.type === 'Import' && args[0]?.type === 'StringLiteral' && typeof args[0].value === 'string') {
          emitEdge(args[0].value, line);
        }
        if (callee?.type === 'Identifier' && callee.name === 'require' && args[0]?.type === 'StringLiteral' && typeof args[0].value === 'string') {
          emitEdge(args[0].value, line);
        }
        if (callee?.type === 'Identifier' && callee.name === 'eval') {
          recordSink('eval', 'AST-verified eval() invocation', line, 'eval(...)', 'CWE-95', 'A03:2021 Injection', 'high', 'Remove eval() and use JSON.parse or explicit dispatch tables.');
        }
        if (callee?.type === 'MemberExpression') {
          const prop = callee.property as AstNode | undefined;
          const propName = prop?.type === 'Identifier' ? String(prop.name) : '';
          if (propName === 'execSync' || propName === 'exec') {
            const obj = callee.object as AstNode | undefined;
            const objName = obj?.type === 'Identifier' ? String(obj.name) : '';
            if (objName === 'child_process' || objName === 'cp' || propName === 'execSync') {
              recordSink('exec', `AST-verified shell execution (${propName})`, line, `${objName ? objName + '.' : ''}${propName}(...)`, 'CWE-78', 'A03:2021 Injection', 'high', 'Replace shell exec with execFile/spawn using argument arrays and shell: false.');
            }
          }
        }
      }

      if (n.type === 'NewExpression') {
        const callee = n.callee as AstNode | undefined;
        if (callee?.type === 'Identifier' && callee.name === 'Function') {
          recordSink('new_function', 'AST-verified new Function() invocation', line, 'new Function(...)', 'CWE-95', 'A03:2021 Injection', 'high', 'Eliminate dynamic code compilation from strings.');
        }
      }

      if (n.type === 'JSXAttribute') {
        const name = n.name as AstNode | undefined;
        if (name?.name === 'dangerouslySetInnerHTML') {
          recordSink('dangerous_html', 'AST-verified dangerouslySetInnerHTML usage', line, 'dangerouslySetInnerHTML={...}', 'CWE-79', 'A03:2021 Injection', 'high', 'Use standard React JSX escaping or sanitize untrusted HTML with DOMPurify.');
        }
      }

      if (n.type === 'AssignmentExpression') {
        const left = n.left as AstNode | undefined;
        if (left?.type === 'MemberExpression') {
          const prop = left.property as AstNode | undefined;
          if (prop?.type === 'Identifier' && (prop.name === 'innerHTML' || prop.name === 'outerHTML')) {
            recordSink('dom_html', `AST-verified ${prop.name} assignment`, line, `*.${prop.name} = ...`, 'CWE-79', 'A03:2021 Injection', 'high', 'Assign textContent or sanitize HTML strictly before rendering.');
          }
        }
      }

      if (n.type === 'CatchClause') {
        const body = n.body as { body?: unknown[] } | undefined;
        if (body && Array.isArray(body.body) && body.body.length === 0) {
          pushFinding({
            title: 'AST-verified empty catch block',
            description: `An empty catch handler in ${file.path}:${line} silently discards errors.`,
            severity: 'low',
            category: 'reliability',
            file: file.path,
            line,
            evidence: 'catch { } (0 statements)',
            rootCause: 'Exception swallowed without logging, recovery, or rethrow.',
            remediation: 'Log context, return a typed fallback error, or rethrow the exception.',
            confidence: 'high',
            verificationStatus: 'verified',
            engine: 'babel-ast-analyzer',
            estimatedEffort: 'small',
            cwe: 'CWE-390',
          });
        }
      }

      if (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression' || n.type === 'ClassMethod') {
        const c = computeCyclomaticComplexity(n);
        totalComplexity += c;
        stat.complexity += c;
        const idNode = n.id as { name?: string } | undefined;
        const keyNode = n.key as { name?: string } | undefined;
        const fnName = idNode?.name || keyNode?.name || '(anonymous)';
        if (!maxFunctionComplexity || c > maxFunctionComplexity.complexity) {
          maxFunctionComplexity = { file: file.path, name: fnName, line, complexity: c };
        }
        if (c >= 20) {
          pushFinding({
            title: `High cyclomatic complexity (${c}) in function "${fnName}"`,
            description: `${file.path}:${line} has elevated branch complexity (${c}).`,
            severity: c >= 30 ? 'medium' : 'low',
            category: 'architecture',
            file: file.path,
            line,
            evidence: `Cyclomatic complexity = ${c} (branches + logical operators + 1)`,
            rootCause: 'Nested conditionals or multi-responsibility handlers reduce maintainability and testability.',
            remediation: 'Decompose into cohesive helper functions and use early returns.',
            confidence: 'high',
            verificationStatus: 'verified',
            engine: 'babel-ast-analyzer',
            estimatedEffort: 'medium',
          });
        }
      }
    });

    fileEdges.set(file.path, outgoing);
  }

  // Group-level graph for coupling, instability, cycles, and visual rendering
  const groupAdj = new Map<string, Set<string>>();
  const fanInMap = new Map<string, number>();
  const fanOutMap = new Map<string, number>();
  for (const g of groupStats.keys()) {
    groupAdj.set(g, new Set());
    fanInMap.set(g, 0);
    fanOutMap.set(g, 0);
  }

  const edges: ArchitectureEdge[] = [];
  for (const [key, weight] of groupEdges.entries()) {
    const [from, to] = key.split('|||');
    edges.push({ from, to, weight });
    groupAdj.get(from)?.add(to);
    fanOutMap.set(from, (fanOutMap.get(from) || 0) + weight);
    fanInMap.set(to, (fanInMap.get(to) || 0) + weight);
  }

  const nodes: ArchitectureNode[] = [...groupStats.entries()]
    .map(([id, s]) => ({
      id,
      label: id,
      group: id.split('/')[0] || id,
      fileCount: s.fileCount,
      lines: s.lines,
      complexity: s.complexity,
    }))
    .sort((a, b) => b.lines - a.lines);

  const coupling = [...groupStats.keys()]
    .map((module) => {
      const fanIn = fanInMap.get(module) || 0;
      const fanOut = fanOutMap.get(module) || 0;
      const total = fanIn + fanOut;
      const instability = total > 0 ? Math.round((fanOut / total) * 100) / 100 : 0;
      return { module, fanIn, fanOut, instability };
    })
    .sort((a, b) => b.fanIn + b.fanOut - (a.fanIn + a.fanOut));

  // Detect file-level and module-level circular dependencies
  const fileCycles = findCycles(fileEdges);
  const groupCycles = findCycles(groupAdj);
  const circularDependencies = fileCycles.length > 0 ? fileCycles : groupCycles;

  for (const cycle of circularDependencies.slice(0, 5)) {
    pushFinding({
      title: 'Circular dependency cycle detected',
      description: `Import cycle spans ${cycle.length - 1} module(s): ${cycle.join(' → ')}.`,
      severity: 'medium',
      category: 'architecture',
      file: cycle[0] || null,
      line: null,
      evidence: cycle.join(' -> '),
      rootCause: 'Bidirectional imports create initialization order fragility and tightly couple modules.',
      remediation: 'Extract shared contracts/types into a lower-level module or invert the dependency.',
      confidence: 'high',
      verificationStatus: 'verified',
      engine: 'babel-ast-analyzer',
      estimatedEffort: 'medium',
    });
  }

  for (const violation of layeringViolations.slice(0, 6)) {
    pushFinding({
      title: `Architecture layering violation: ${violation.from} → ${violation.to}`,
      description: violation.rule,
      severity: 'medium',
      category: 'architecture',
      file: violation.file,
      line: violation.line,
      evidence: `${violation.file}:${violation.line} imports from "${violation.to}"`,
      rootCause: 'Direct cross-layer imports erode separation of concerns and bundle server internals with client modules.',
      remediation: 'Route communication through defined API boundaries or shared contract interfaces.',
      confidence: 'high',
      verificationStatus: 'verified',
      engine: 'babel-ast-analyzer',
      estimatedEffort: 'medium',
    });
  }

  const architecture: ArchitectureArtifact = {
    generatedAt: now,
    parser: '@babel/parser',
    filesParsed,
    filesSkipped,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    totalComplexity,
    maxFunctionComplexity,
    circularDependencies,
    layeringViolations,
    coupling,
    nodes,
    edges,
  };

  const visualArtifacts: VisualArtifact[] = [];
  if (nodes.length > 0) {
    visualArtifacts.push({
      id: generateId('art'),
      workspaceId,
      projectId,
      assessmentId,
      kind: 'architecture_graph',
      title: `Architecture Dependency Graph (${nodes.length} modules, ${edges.length} edges)`,
      mimeType: 'application/json',
      width: null,
      height: null,
      viewport: null,
      dataBase64: null,
      dataJson: architecture as unknown as Record<string, unknown>,
      caption: 'Module dependency graph, coupling metrics, cycles, and layering violations parsed with @babel/parser.',
      sourceEngine: 'babel-ast-analyzer',
      evidenceBasis: 'observed',
      createdAt: now,
    });
  }

  return { architecture, findings: findings.slice(0, 40), visualArtifacts };
}
