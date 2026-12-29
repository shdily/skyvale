import ts from 'typescript';

// Drop only unused, path-only evidence. A pixel consumer, CDP recording or
// unrecognised call shape must be scheduled separately, never fed dummy pixels.
function ignored(call) {
  const p = call.parent;
  if (ts.isPropertyAccessExpression(p) && p.name.text === 'catch' && ts.isCallExpression(p.parent)) {
    const fn = p.parent.arguments[0];
    return !!fn && ts.isArrowFunction(fn) && ts.isBlock(fn.body) && !fn.body.statements.length && ignored(p.parent);
  }
  if (ts.isAwaitExpression(p)) return ts.isExpressionStatement(p.parent);
  if (ts.isArrowFunction(p)) {
    const declaration = p.parent;
    if (!ts.isVariableDeclaration(declaration) || !ts.isIdentifier(declaration.name)) return false;
    const name = declaration.name.text;
    let safe = true;
    function visit(n) {
      if (ts.isIdentifier(n) && n.text === name && n !== declaration.name) {
        if (ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) return;
        if (!ts.isCallExpression(n.parent) || n.parent.expression !== n || !ignored(n.parent)) safe = false;
      }
      if (safe) ts.forEachChild(n, visit);
    }
    visit(declaration.parent.parent.parent);
    return safe;
  }
  if (ts.isArrayLiteralExpression(p) && ts.isCallExpression(p.parent)
    && p.parent.expression.getText() === 'Promise.all') return ignored(p.parent);
  if (ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && p.right === call) {
    return ignored(p);
  }
  return ts.isExpressionStatement(p);
}

const media = new Set([
  'screenshot','captureScreenshot','startScreencast','Page.captureScreenshot','Page.startScreencast',
  'recordVideo','toDataURL','toBlob','convertToBlob','captureStream','getDisplayMedia','MediaRecorder',
]);
function constantText(n) {
  if (ts.isStringLiteralLike(n)) return n.text;
  if (ts.isParenthesizedExpression(n)) return constantText(n.expression);
  if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const a = constantText(n.left), b = constantText(n.right);
    if (a !== undefined && b !== undefined) return a+b;
  }
}

// A method passed by reference, destructured, or selected with brackets must
// not escape the path-only call transform. Reject unclassified capture APIs.
function assertNoMedia(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  if (source.parseDiagnostics.length) throw Error('Invalid transformed JS in ' + file);
  function visit(node) {
    let key;
    if (ts.isPropertyAccessExpression(node)) key = node.name.text;
    else if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
      key = (node.propertyName ?? node.name).text;
    } else if (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) {
      // Only recordVideo enables recording via a context option.
      if (node.name.text === 'recordVideo') key = node.name.text;
    }
    else if (ts.isNewExpression(node)) key = node.expression.getText(source);
    else if (ts.isStringLiteralLike(node) || ts.isBinaryExpression(node)) key = constantText(node);
    if (media.has(key) || (key === 'start' && node.expression?.name?.text === 'tracing')) {
      throw Error('Unclassified media operation in ' + file + ' at ' + node.getStart(source));
    }
    ts.forEachChild(node,visit);
  }
  visit(source);
}

export function prepareSource(file, original) {
  const source = ts.createSourceFile(file, original, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  if (source.parseDiagnostics.length) throw Error('Invalid JS in ' + file);
  const edits = [];
  let captureSites = 0;
  function replace(node, value) { edits.push([node.getStart(source), node.end, value]); }
  function visit(n) {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const action = n.expression.name.text;
      if (action === 'launch' && n.expression.expression.getText() === 'webkit' && !n.arguments.length
          && process.env.PLAYWRIGHT_WEBKIT_EXECUTABLE_PATH) {
        replace(n, 'webkit.launch({executablePath:process.env.PLAYWRIGHT_WEBKIT_EXECUTABLE_PATH})');
        return;
      }
      if (action === 'screenshot') {
        const options = n.arguments[0];
        let site = n;
        // On a failing assertion some fixtures take an optional diagnostic
        // screenshot with an empty catch. Preserve the original failure.
        if (ts.isPropertyAccessExpression(n.parent) && n.parent.name.text === 'catch' && ts.isCallExpression(n.parent.parent)) {
          site = n.parent.parent;
          const fn = site.arguments[0];
          if (!ts.isArrowFunction(fn) || !ts.isBlock(fn.body) || fn.body.statements.length) throw Error('Capture catch has side effects');
        }
        if (!options || !ts.isObjectLiteralExpression(options)
          || !options.properties.some(p => p.name?.getText() === 'path') || !ignored(site)) {
          throw Error('Capture result may be consumed: ' + file + ' at ' + n.getStart());
        }
        const line = source.getLineAndCharacterOfPosition(n.getStart()).line + 1;
        replace(site, 'void console.info("[no-capture] omitted image output at line ' + line + '")');
        captureSites++;
        return;
      }
    }
    ts.forEachChild(n, visit);
  }
  visit(source);
  let text = original;
  for (const [from, to, value] of edits.sort((a, b) => b[0] - a[0])) text = text.slice(0, from) + value + text.slice(to);
  if (/\bscreenshot\s*(?:\(|['"]\])|\b(?:toDataURL|convertToBlob|toBlob|captureStream)\s*\(|Page\.(?:captureScreenshot|startScreencast)|\brecordVideo\s*:|\.tracing\.start\s*\(|\brecordTurns\b|ffmpeg/i.test(text)) {
    throw Error('Unclassified media operation in ' + file);
  }
  assertNoMedia(file,text);
  return { text, captureSites };
}
