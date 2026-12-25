import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import ts from 'typescript';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const EXPECTED_DOCS = [
  'docs/00_Eisenhower_antigravity_master_brief.md',
  'docs/01_core_rules.md',
  'docs/02_map_and_units.md',
  'docs/03_dispatches_and_hq_systems.md',
  'docs/04_unit_insignias.md',
  'docs/05_ui_and_tech_spec.md',
  'docs/reference/ob_west_and_corps_command_ai.md',
  'docs/reference/shaef_game_design_document.md',
];

const EXPECTED_IMAGES = [
  { file: 'Graphics&Assets/allied_commanders_sheet1.jpg', width: 1248, height: 832 },
  { file: 'Graphics&Assets/allied_commanders_sheet2.jpg', width: 1248, height: 832 },
  { file: 'Graphics&Assets/allied_commanders_sheet3.jpg', width: 1248, height: 832 },
  { file: 'Graphics&Assets/allied_commanders_sheet4.jpg', width: 1248, height: 832 },
  { file: 'Graphics&Assets/allied_commanders_sheet5.jpg', width: 1248, height: 832 },
  { file: 'Graphics&Assets/axis_commanders_silhouettes.jpg', width: 1344, height: 756 },
  { file: 'Graphics&Assets/ui_mockup_option_c_divisions.jpg', width: 756, height: 1344 },
];

const FORBIDDEN_PACKAGES = ['react', 'react-dom', 'jsdom', 'happy-dom'];

const FORBIDDEN_BROWSER_GLOBALS = new Set([
  'window',
  'document',
  'localStorage',
  'sessionStorage',
  'HTMLElement',
  'HTMLCanvasElement',
  'SVGElement',
  'DOMParser',
  'navigator',
  'location',
]);

async function collectFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await collectFiles(fullPath)));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

async function verifyDocs(failures) {
  console.log('1. Checking imported handoff documentation (8 files)...');
  for (const relPath of EXPECTED_DOCS) {
    const absPath = path.join(REPO_ROOT, relPath);
    try {
      const info = await stat(absPath);
      if (!info.isFile() || info.size === 0) {
        failures.push(`Doc empty or not a regular file: ${relPath}`);
        continue;
      }
      const content = await readFile(absPath, 'utf8');
      if (content.trim().length < 200 || !content.includes('#')) {
        failures.push(`Doc appears truncated or malformed Markdown: ${relPath} (${info.size} B)`);
        continue;
      }
      console.log(`   [OK] ${relPath} (${info.size.toLocaleString()} bytes)`);
    } catch (err) {
      failures.push(`Missing doc ${relPath}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

async function verifyImages(failures) {
  console.log('2. Checking Graphics&Assets JPEGs via sharp (7 files)...');
  for (const spec of EXPECTED_IMAGES) {
    const absPath = path.join(REPO_ROOT, spec.file);
    try {
      const info = await stat(absPath);
      if (!info.isFile() || info.size === 0) {
        failures.push(`Image empty or not a regular file: ${spec.file}`);
        continue;
      }
      const img = sharp(absPath);
      const metadata = await img.metadata();
      const stats = await img.stats();

      if (metadata.format !== 'jpeg') {
        failures.push(`Unexpected format for ${spec.file}: expected jpeg, got ${metadata.format}`);
        continue;
      }
      if (metadata.width !== spec.width || metadata.height !== spec.height) {
        failures.push(
          `Dimension mismatch for ${spec.file}: expected ${spec.width}x${spec.height}, got ${metadata.width}x${metadata.height}`,
        );
        continue;
      }
      if (!stats.channels || stats.channels.length < 3) {
        failures.push(`Unexpected channel count decoding ${spec.file}`);
        continue;
      }
      if (!stats.channels.some((ch) => ch.stdev > 1)) {
        failures.push(`Image appears blank or solid-color (channel stdev <= 1): ${spec.file}`);
        continue;
      }
      console.log(
        `   [OK] ${spec.file} (${metadata.width}x${metadata.height}, ${metadata.format}, ${info.size.toLocaleString()} bytes)`,
      );
    } catch (err) {
      failures.push(
        `Failed to decode ${spec.file}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}

function isInsideDir(targetPath, allowedDir) {
  const rel = path.relative(allowedDir, targetPath);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function unwrapExpr(node) {
  let cur = node;
  while (
    cur &&
    (ts.isParenthesizedExpression(cur) ||
      ts.isAsExpression(cur) ||
      ts.isTypeAssertionExpression(cur) ||
      ts.isSatisfiesExpression(cur) ||
      ts.isNonNullExpression(cur))
  ) {
    cur = cur.expression;
  }
  return cur;
}

function unwrapParentParens(node) {
  let cur = node.parent;
  while (cur && ts.isParenthesizedExpression(cur)) {
    cur = cur.parent;
  }
  return cur;
}

function extractStaticString(node) {
  const expr = unwrapExpr(node);
  if (!expr) return null;
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
    return expr.text;
  }
  if (ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = extractStaticString(expr.left);
    const right = extractStaticString(expr.right);
    if (left !== null && right !== null) {
      return left + right;
    }
  }
  return null;
}

function getPropertyNameText(nameNode) {
  if (!nameNode) return null;
  if (
    ts.isIdentifier(nameNode) ||
    ts.isStringLiteral(nameNode) ||
    ts.isNoSubstitutionTemplateLiteral(nameNode)
  ) {
    return nameNode.text;
  }
  if (ts.isComputedPropertyName(nameNode)) {
    return extractStaticString(nameNode.expression);
  }
  return null;
}

function isShadowed(name, scopeStack) {
  for (let i = scopeStack.length - 1; i >= 0; i -= 1) {
    if (scopeStack[i].has(name)) {
      return true;
    }
  }
  return false;
}

function isGlobalThisRef(expr, scopeStack) {
  const inner = unwrapExpr(expr);
  return Boolean(
    inner &&
      ts.isIdentifier(inner) &&
      inner.text === 'globalThis' &&
      !isShadowed('globalThis', scopeStack),
  );
}

function isMathRef(expr, scopeStack) {
  const inner = unwrapExpr(expr);
  if (!inner) return false;
  if (ts.isIdentifier(inner) && inner.text === 'Math' && !isShadowed('Math', scopeStack)) {
    return true;
  }
  if (
    ts.isPropertyAccessExpression(inner) &&
    isGlobalThisRef(inner.expression, scopeStack) &&
    inner.name.text === 'Math'
  ) {
    return true;
  }
  if (
    ts.isElementAccessExpression(inner) &&
    isGlobalThisRef(inner.expression, scopeStack) &&
    extractStaticString(inner.argumentExpression) === 'Math'
  ) {
    return true;
  }
  return false;
}

function isReflectGet(callNode, scopeStack) {
  const callee = unwrapExpr(callNode.expression);
  if (!callee) return false;
  const isReflectObj = (obj) => {
    const inner = unwrapExpr(obj);
    if (!inner) return false;
    if (ts.isIdentifier(inner) && inner.text === 'Reflect' && !isShadowed('Reflect', scopeStack)) {
      return true;
    }
    if (
      ts.isPropertyAccessExpression(inner) &&
      isGlobalThisRef(inner.expression, scopeStack) &&
      inner.name.text === 'Reflect'
    ) {
      return true;
    }
    if (
      ts.isElementAccessExpression(inner) &&
      isGlobalThisRef(inner.expression, scopeStack) &&
      extractStaticString(inner.argumentExpression) === 'Reflect'
    ) {
      return true;
    }
    return false;
  };
  if (
    ts.isPropertyAccessExpression(callee) &&
    callee.name.text === 'get' &&
    isReflectObj(callee.expression)
  ) {
    return true;
  }
  if (
    ts.isElementAccessExpression(callee) &&
    extractStaticString(callee.argumentExpression) === 'get' &&
    isReflectObj(callee.expression)
  ) {
    return true;
  }
  return false;
}

function addBindingName(bindingName, targetSet) {
  if (!bindingName) return;
  if (ts.isIdentifier(bindingName)) {
    targetSet.add(bindingName.text);
  } else if (ts.isObjectBindingPattern(bindingName) || ts.isArrayBindingPattern(bindingName)) {
    for (const elem of bindingName.elements) {
      if (ts.isBindingElement(elem)) {
        addBindingName(elem.name, targetSet);
      }
    }
  }
}

function collectHoistedVars(node, targetSet) {
  const walk = (cur) => {
    if (ts.isVariableDeclarationList(cur)) {
      const isBlockScoped =
        (cur.flags & ts.NodeFlags.Let) !== 0 || (cur.flags & ts.NodeFlags.Const) !== 0;
      if (!isBlockScoped) {
        for (const decl of cur.declarations) {
          addBindingName(decl.name, targetSet);
        }
      }
    }
    if (
      cur !== node &&
      (ts.isFunctionLike(cur) || ts.isClassLike(cur) || ts.isModuleBlock(cur))
    ) {
      return;
    }
    ts.forEachChild(cur, walk);
  };
  ts.forEachChild(node, walk);
}

function collectStatementsScope(statements, targetSet) {
  for (const stmt of statements) {
    if (ts.isVariableStatement(stmt)) {
      const flags = stmt.declarationList.flags;
      const isBlockScoped =
        (flags & ts.NodeFlags.Let) !== 0 || (flags & ts.NodeFlags.Const) !== 0;
      if (isBlockScoped) {
        for (const decl of stmt.declarationList.declarations) {
          addBindingName(decl.name, targetSet);
        }
      }
    } else if (
      (ts.isFunctionDeclaration(stmt) ||
        ts.isClassDeclaration(stmt) ||
        ts.isInterfaceDeclaration(stmt) ||
        ts.isTypeAliasDeclaration(stmt) ||
        ts.isEnumDeclaration(stmt) ||
        ts.isModuleDeclaration(stmt)) &&
      stmt.name &&
      ts.isIdentifier(stmt.name)
    ) {
      targetSet.add(stmt.name.text);
    } else if (ts.isImportDeclaration(stmt) && stmt.importClause) {
      const clause = stmt.importClause;
      if (clause.name) {
        targetSet.add(clause.name.text);
      }
      if (clause.namedBindings) {
        if (ts.isNamespaceImport(clause.namedBindings)) {
          targetSet.add(clause.namedBindings.name.text);
        } else if (ts.isNamedImports(clause.namedBindings)) {
          for (const spec of clause.namedBindings.elements) {
            targetSet.add(spec.name.text);
          }
        }
      }
    } else if (ts.isImportEqualsDeclaration(stmt)) {
      targetSet.add(stmt.name.text);
    }
  }
}

function createChildScope(node) {
  if (ts.isSourceFile(node)) {
    const scope = new Set();
    collectStatementsScope(node.statements, scope);
    collectHoistedVars(node, scope);
    return scope;
  }
  if (ts.isBlock(node) || ts.isModuleBlock(node)) {
    const scope = new Set();
    collectStatementsScope(node.statements, scope);
    return scope;
  }
  if (ts.isCaseBlock(node)) {
    const scope = new Set();
    for (const clause of node.clauses) {
      collectStatementsScope(clause.statements, scope);
    }
    return scope;
  }
  if (ts.isForStatement(node) || ts.isForInStatement(node) || ts.isForOfStatement(node)) {
    if (node.initializer && ts.isVariableDeclarationList(node.initializer)) {
      const flags = node.initializer.flags;
      if ((flags & ts.NodeFlags.Let) !== 0 || (flags & ts.NodeFlags.Const) !== 0) {
        const scope = new Set();
        for (const decl of node.initializer.declarations) {
          addBindingName(decl.name, scope);
        }
        return scope;
      }
    }
    return null;
  }
  if (ts.isCatchClause(node)) {
    if (node.variableDeclaration) {
      const scope = new Set();
      addBindingName(node.variableDeclaration.name, scope);
      return scope;
    }
    return null;
  }
  if (ts.isFunctionLike(node)) {
    const scope = new Set();
    if (node.typeParameters) {
      for (const tp of node.typeParameters) {
        scope.add(tp.name.text);
      }
    }
    for (const param of node.parameters) {
      addBindingName(param.name, scope);
    }
    if (ts.isFunctionExpression(node) && node.name) {
      scope.add(node.name.text);
    }
    if ('body' in node && node.body && ts.isBlock(node.body)) {
      collectHoistedVars(node.body, scope);
    }
    return scope;
  }
  if (
    ts.isClassLike(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node)
  ) {
    const scope = new Set();
    if (node.typeParameters) {
      for (const tp of node.typeParameters) {
        scope.add(tp.name.text);
      }
    }
    if (ts.isClassExpression(node) && node.name) {
      scope.add(node.name.text);
    }
    return scope.size > 0 ? scope : null;
  }
  if (ts.isMappedTypeNode(node)) {
    return new Set([node.typeParameter.name.text]);
  }
  return null;
}

function isNonReferenceIdentifier(node) {
  const parent = node.parent;
  if (!parent) return false;

  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return true;
  if (ts.isQualifiedName(parent) && parent.right === node) return true;
  if (ts.isPropertyAssignment(parent) && parent.name === node) return true;
  if (ts.isPropertyDeclaration(parent) && parent.name === node) return true;
  if (ts.isPropertySignature(parent) && parent.name === node) return true;
  if (ts.isMethodDeclaration(parent) && parent.name === node) return true;
  if (ts.isMethodSignature(parent) && parent.name === node) return true;
  if (ts.isGetAccessorDeclaration(parent) && parent.name === node) return true;
  if (ts.isSetAccessorDeclaration(parent) && parent.name === node) return true;
  if (ts.isParameter(parent) && parent.name === node) return true;
  if (ts.isVariableDeclaration(parent) && parent.name === node) return true;
  if (ts.isFunctionDeclaration(parent) && parent.name === node) return true;
  if (ts.isFunctionExpression(parent) && parent.name === node) return true;
  if (ts.isClassDeclaration(parent) && parent.name === node) return true;
  if (ts.isClassExpression(parent) && parent.name === node) return true;
  if (ts.isInterfaceDeclaration(parent) && parent.name === node) return true;
  if (ts.isTypeAliasDeclaration(parent) && parent.name === node) return true;
  if (ts.isTypeParameterDeclaration(parent) && parent.name === node) return true;
  if (ts.isEnumDeclaration(parent) && parent.name === node) return true;
  if (ts.isEnumMember(parent) && parent.name === node) return true;
  if (ts.isModuleDeclaration(parent) && parent.name === node) return true;
  if (ts.isBindingElement(parent) && (parent.propertyName === node || parent.name === node)) {
    return true;
  }
  if (ts.isImportClause(parent) && parent.name === node) return true;
  if (ts.isNamespaceImport(parent) && parent.name === node) return true;
  if (ts.isImportSpecifier(parent) && (parent.propertyName === node || parent.name === node)) {
    return true;
  }
  if (ts.isImportEqualsDeclaration(parent) && parent.name === node) return true;
  if (ts.isNamespaceExport(parent) && parent.name === node) return true;
  if (ts.isExportSpecifier(parent)) {
    const exportDecl = parent.parent?.parent;
    if (exportDecl && ts.isExportDeclaration(exportDecl) && exportDecl.moduleSpecifier) {
      return true;
    }
    if (parent.propertyName && parent.name === node) {
      return true;
    }
  }
  if (ts.isLabeledStatement(parent) && parent.label === node) return true;
  if (ts.isBreakStatement(parent) && parent.label === node) return true;
  if (ts.isContinueStatement(parent) && parent.label === node) return true;
  if (ts.isMetaProperty(parent)) return true;
  if (ts.isNamedTupleMember(parent) && parent.name === node) return true;
  if (ts.isJsxAttribute(parent) && parent.name === node) return true;

  return false;
}

function analyzeEngineFile(absPath, relPath, content, engineDir, dataDir, isTestFile) {
  const violations = new Set();

  if (/\.(?:tsx|jsx)$/.test(absPath)) {
    violations.add(`JSX/React file extension forbidden in src/engine/ (${path.extname(absPath)})`);
  }

  const sourceFile = ts.createSourceFile(relPath, content, ts.ScriptTarget.Latest, true);

  const record = (node, message) => {
    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    violations.add(`line ${line + 1}: ${message}`);
  };

  const checkModuleSpecifier = (node, specifier, kindLabel) => {
    if (!specifier) return;
    for (const pkg of FORBIDDEN_PACKAGES) {
      if (specifier === pkg || specifier.startsWith(`${pkg}/`)) {
        record(node, `forbidden ${kindLabel} '${specifier}'`);
        return;
      }
    }
    if (specifier.startsWith('.')) {
      const resolved = path.resolve(path.dirname(absPath), specifier);
      if (!isInsideDir(resolved, engineDir) && !isInsideDir(resolved, dataDir)) {
        record(
          node,
          `forbidden relative ${kindLabel} outside src/engine/ and src/data/ ('${specifier}')`,
        );
      }
    } else if (specifier.startsWith('/')) {
      const resolved = path.resolve(REPO_ROOT, specifier.slice(1));
      if (!isInsideDir(resolved, engineDir) && !isInsideDir(resolved, dataDir)) {
        record(
          node,
          `forbidden root-relative ${kindLabel} outside src/engine/ and src/data/ ('${specifier}')`,
        );
      }
    }
  };

  const scopeStack = [];

  const visit = (node) => {
    const pushedScope = createChildScope(node);
    if (pushedScope) {
      scopeStack.push(pushedScope);
    }

    // 1. Forbidden static imports / re-exports / TS import=require / import() types
    if (ts.isImportDeclaration(node)) {
      checkModuleSpecifier(node, extractStaticString(node.moduleSpecifier), 'import');
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      checkModuleSpecifier(node, extractStaticString(node.moduleSpecifier), 're-export');
    } else if (ts.isExternalModuleReference(node)) {
      checkModuleSpecifier(node, extractStaticString(node.expression), 'require');
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      checkModuleSpecifier(node, extractStaticString(node.argument.literal), 'import type');
    }

    // 2. Dynamic import(...), require(...), and Reflect.get(...)
    if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments.length >= 1) {
        checkModuleSpecifier(node, extractStaticString(node.arguments[0]), 'dynamic import');
      } else if (
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'require' &&
        !isShadowed('require', scopeStack) &&
        node.arguments.length >= 1
      ) {
        checkModuleSpecifier(node, extractStaticString(node.arguments[0]), 'require');
      } else if (isReflectGet(node, scopeStack) && node.arguments.length >= 2) {
        const target = node.arguments[0];
        const key = extractStaticString(node.arguments[1]);
        if (key === 'random' && isMathRef(target, scopeStack)) {
          record(node, 'forbidden Math.random access via Reflect.get');
        } else if (
          key &&
          FORBIDDEN_BROWSER_GLOBALS.has(key) &&
          isGlobalThisRef(target, scopeStack)
        ) {
          const isAllowedTypeofProbe =
            isTestFile && ts.isTypeOfExpression(unwrapParentParens(node));
          if (!isAllowedTypeofProbe) {
            record(node, `forbidden globalThis.${key} access via Reflect.get`);
          }
        }
      }
    }

    // 3. Property access: Math.random & globalThis.<browserGlobal>
    if (ts.isPropertyAccessExpression(node)) {
      if (node.name.text === 'random' && isMathRef(node.expression, scopeStack)) {
        record(node, 'forbidden Math.random reference');
      } else if (
        FORBIDDEN_BROWSER_GLOBALS.has(node.name.text) &&
        isGlobalThisRef(node.expression, scopeStack)
      ) {
        record(node, `forbidden globalThis.${node.name.text} access`);
      }
    }

    // 4. Element access: Math['random'] & globalThis['window' | 'document' | ...]
    if (ts.isElementAccessExpression(node)) {
      const key = extractStaticString(node.argumentExpression);
      if (key === 'random' && isMathRef(node.expression, scopeStack)) {
        record(node, "forbidden Math['random'] access");
      } else if (
        key &&
        FORBIDDEN_BROWSER_GLOBALS.has(key) &&
        isGlobalThisRef(node.expression, scopeStack)
      ) {
        record(node, `forbidden globalThis['${key}'] access`);
      }
    }

    // 5. Object destructuring from Math or globalThis (VariableDeclaration)
    if (
      ts.isVariableDeclaration(node) &&
      node.initializer &&
      ts.isObjectBindingPattern(node.name)
    ) {
      const fromMath = isMathRef(node.initializer, scopeStack);
      const fromGlobalThis = isGlobalThisRef(node.initializer, scopeStack);
      if (fromMath || fromGlobalThis) {
        for (const elem of node.name.elements) {
          const propName = elem.propertyName
            ? getPropertyNameText(elem.propertyName)
            : ts.isIdentifier(elem.name)
              ? elem.name.text
              : null;
          if (fromMath && propName === 'random') {
            record(elem, 'forbidden destructuring of Math.random');
          }
          if (fromGlobalThis && propName && FORBIDDEN_BROWSER_GLOBALS.has(propName)) {
            record(elem, `forbidden destructuring of globalThis.${propName}`);
          }
        }
      }
    }

    // 6. Object assignment destructuring from Math or globalThis: ({ random } = Math)
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isObjectLiteralExpression(node.left)
    ) {
      const fromMath = isMathRef(node.right, scopeStack);
      const fromGlobalThis = isGlobalThisRef(node.right, scopeStack);
      if (fromMath || fromGlobalThis) {
        for (const prop of node.left.properties) {
          let propName = null;
          if (ts.isShorthandPropertyAssignment(prop)) {
            propName = prop.name.text;
          } else if (ts.isPropertyAssignment(prop)) {
            propName = getPropertyNameText(prop.name);
          }
          if (fromMath && propName === 'random') {
            record(prop, 'forbidden destructuring assignment of Math.random');
          }
          if (fromGlobalThis && propName && FORBIDDEN_BROWSER_GLOBALS.has(propName)) {
            record(prop, `forbidden destructuring assignment of globalThis.${propName}`);
          }
        }
      }
    }

    // 7. Unshadowed browser/DOM global identifier references
    if (
      ts.isIdentifier(node) &&
      FORBIDDEN_BROWSER_GLOBALS.has(node.text) &&
      !isNonReferenceIdentifier(node) &&
      !isShadowed(node.text, scopeStack)
    ) {
      record(node, `forbidden browser/DOM global '${node.text}'`);
    }

    ts.forEachChild(node, visit);

    if (pushedScope) {
      scopeStack.pop();
    }
  };

  visit(sourceFile);
  return [...violations];
}

async function verifyEngineIsolation(failures) {
  console.log('3. Checking src/engine/ DOM-free & deterministic isolation (TypeScript AST)...');
  const engineDir = path.join(REPO_ROOT, 'src', 'engine');
  const dataDir = path.join(REPO_ROOT, 'src', 'data');
  let files;
  try {
    files = (await collectFiles(engineDir)).filter((f) => /\.(?:[cm]?ts|tsx|[cm]?js|jsx)$/.test(f));
  } catch (err) {
    failures.push(`Cannot read src/engine/: ${err instanceof Error ? err.message : String(err)}`);
    return;
  }

  if (files.length === 0) {
    failures.push('No source or test files found under src/engine/');
    return;
  }

  for (const absPath of files) {
    const relPath = path.relative(REPO_ROOT, absPath);
    const isTestFile = /\.test\.(?:[cm]?ts|[cm]?js)$/.test(relPath);
    const content = await readFile(absPath, 'utf8');
    const fileViolations = analyzeEngineFile(
      absPath,
      relPath,
      content,
      engineDir,
      dataDir,
      isTestFile,
    );

    if (fileViolations.length > 0) {
      failures.push(`Engine isolation violation in ${relPath}: ${fileViolations.join('; ')}`);
    } else {
      console.log(`   [OK] ${relPath} (${isTestFile ? 'test' : 'engine'} — clean)`);
    }
  }
}

async function main() {
  const failures = [];
  await verifyDocs(failures);
  await verifyImages(failures);
  await verifyEngineIsolation(failures);

  if (failures.length > 0) {
    console.error('\nEnvironment verification FAILED:');
    for (const msg of failures) {
      console.error(`  - ${msg}`);
    }
    process.exit(1);
  }

  console.log('\nAll M0-A environment, documentation, image, and engine isolation checks PASSED.');
}

await main();
