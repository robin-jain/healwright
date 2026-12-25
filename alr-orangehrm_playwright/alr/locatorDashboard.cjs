const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const ts = require('typescript');

const projectRoot = path.resolve(__dirname, '..');
const pagesDirectory = path.join(projectRoot, 'src', 'pages');
const eventsDirectory = path.join(__dirname, 'locator-dashboard-data');
const dashboardHtml = path.join(__dirname, 'locator-dashboard.html');
const allowedLocatorMethods = new Set([
  'getByRole',
  'getByLabel',
  'getByPlaceholder',
  'getByTestId',
  'getByText',
  'locator',
]);

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function sendJson(response, statusCode, value) {
  response.writeHead(statusCode, {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(JSON.stringify(value));
}

function assertLocalRequest(request, port) {
  const host = request.headers.host;
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) {
    throw httpError(403, 'The locator dashboard only accepts local requests');
  }

  const origin = request.headers.origin;
  if (origin && origin !== `http://127.0.0.1:${port}` && origin !== `http://localhost:${port}`) {
    throw httpError(403, 'Cross-origin requests are not allowed');
  }
}

async function readJsonBody(request) {
  if (!request.headers['content-type']?.startsWith('application/json')) {
    throw httpError(415, 'Expected application/json');
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 8192) {
      throw httpError(413, 'Request body is too large');
    }
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw httpError(400, 'Request body must be valid JSON');
  }
}

function isDashboardEvent(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof value.id === 'string' &&
    typeof value.key === 'string' &&
    typeof value.mode === 'string' &&
    typeof value.occurredAt === 'string' &&
    typeof value.selectedCandidate === 'string'
  );
}

function readEventFile(filePath) {
  const event = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!isDashboardEvent(event)) {
    throw new Error(`Invalid locator dashboard event: ${path.basename(filePath)}`);
  }
  return event;
}

function getEvent(eventId) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(eventId)) {
    throw httpError(400, 'Invalid event ID');
  }

  const filePath = path.join(eventsDirectory, `${eventId}.json`);
  if (!fs.existsSync(filePath)) {
    throw httpError(404, 'This healing event is no longer available');
  }
  return readEventFile(filePath);
}

function listLatestEvents() {
  if (!fs.existsSync(eventsDirectory)) {
    return [];
  }

  const latestByKey = new Map();
  for (const fileName of fs.readdirSync(eventsDirectory)) {
    if (!fileName.endsWith('.json')) {
      continue;
    }
    const event = readEventFile(path.join(eventsDirectory, fileName));
    const current = latestByKey.get(event.key);
    if (!current || Date.parse(event.occurredAt) > Date.parse(current.occurredAt)) {
      latestByKey.set(event.key, event);
    }
  }

  return [...latestByKey.values()]
    .sort((left, right) => Date.parse(right.occurredAt) - Date.parse(left.occurredAt))
    .map((event) => {
      let updateUnavailableReason;
      if (event.sensitive) {
        updateUnavailableReason = 'Sensitive locator updates are disabled';
      } else if (typeof event.locatorExpression !== 'string') {
        updateUnavailableReason = 'No editable locator expression was recorded';
      } else {
        try {
          getPageProperty(event);
        } catch (error) {
          if ([400, 404, 409].includes(error.statusCode)) {
            updateUnavailableReason = error.message;
          } else {
            throw error;
          }
        }
      }

      return {
        id: event.id,
        key: event.key,
        mode: event.mode,
        occurredAt: event.occurredAt,
        testTitle: event.testTitle ?? '',
        selectedCandidate: event.sensitive ? '[redacted]' : event.selectedCandidate,
        locatorExpression: event.sensitive ? null : event.locatorExpression ?? null,
        sensitive: event.sensitive === true,
        updateUnavailableReason,
      };
    });
}

function parseLocatorExpression(expression) {
  if (typeof expression !== 'string' || expression.length > 4000) {
    throw httpError(400, 'The proposed locator expression is invalid');
  }

  const source = ts.createSourceFile(
    'locator-expression.ts',
    `const __locator = ${expression};`,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const statement = source.statements[0];
  const initializer =
    statement && ts.isVariableStatement(statement)
      ? statement.declarationList.declarations[0]?.initializer
      : undefined;
  if (
    source.parseDiagnostics.length > 0 ||
    source.statements.length !== 1 ||
    !initializer ||
    !ts.isCallExpression(initializer) ||
    !ts.isPropertyAccessExpression(initializer.expression) ||
    !allowedLocatorMethods.has(initializer.expression.name.text)
  ) {
    throw httpError(400, 'The proposed locator must be a supported Playwright locator call');
  }

  const pageExpression = initializer.expression.expression;
  if (
    !ts.isPropertyAccessExpression(pageExpression) ||
    pageExpression.name.text !== 'page' ||
    pageExpression.expression.kind !== ts.SyntaxKind.ThisKeyword
  ) {
    throw httpError(400, 'The proposed locator must be rooted at this.page');
  }

  return initializer.getText(source);
}

function getPageProperty(event) {
  const match = /^([A-Za-z_$][A-Za-z0-9_$]*)\.([A-Za-z_$][A-Za-z0-9_$]*)$/.exec(event.key);
  if (!match) {
    throw httpError(400, `Unsupported locator key: ${event.key}`);
  }

  const [, pageName, locatorName] = match;
  const filePath = path.resolve(pagesDirectory, `${pageName}.ts`);
  if (path.dirname(filePath) !== pagesDirectory || !fs.existsSync(filePath)) {
    throw httpError(404, `Page object not found for locator key "${event.key}"`);
  }

  const realPagesDirectory = fs.realpathSync(pagesDirectory);
  const realFilePath = fs.realpathSync(filePath);
  const relativeFilePath = path.relative(realPagesDirectory, realFilePath);
  if (relativeFilePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativeFilePath)) {
    throw httpError(400, 'Page object path is outside src/pages');
  }

  const contents = fs.readFileSync(realFilePath, 'utf8');
  const source = ts.createSourceFile(
    realFilePath,
    contents,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  if (source.parseDiagnostics.length > 0) {
    throw httpError(409, `Could not parse ${path.basename(realFilePath)} as TypeScript`);
  }

  const pageClass = source.statements.find(
    (statement) => ts.isClassDeclaration(statement) && statement.name?.text === pageName,
  );
  if (!pageClass || !ts.isClassDeclaration(pageClass)) {
    throw httpError(404, `Class "${pageName}" was not found in its page object file`);
  }

  const properties = pageClass.members.filter(
    (member) =>
      ts.isPropertyDeclaration(member) &&
      ts.isIdentifier(member.name) &&
      member.name.text === locatorName,
  );
  if (properties.length !== 1 || !ts.isPropertyDeclaration(properties[0])) {
    throw httpError(404, `Primary locator property "${locatorName}" was not found uniquely`);
  }
  if (!properties[0].initializer) {
    throw httpError(409, `Primary locator "${event.key}" has no initializer to update`);
  }

  return {
    filePath: realFilePath,
    source,
    contents,
    property: properties[0],
  };
}

function createPreview(event) {
  if (event.sensitive || typeof event.locatorExpression !== 'string') {
    throw httpError(403, 'Sensitive locators cannot be previewed or written');
  }

  const expression = parseLocatorExpression(event.locatorExpression);
  const pageProperty = getPageProperty(event);
  const initializer = pageProperty.property.initializer;
  const currentExpression = initializer.getText(pageProperty.source);
  const updatedContents =
    pageProperty.contents.slice(0, initializer.getStart(pageProperty.source)) +
    expression +
    pageProperty.contents.slice(initializer.end);

  return {
    eventId: event.id,
    key: event.key,
    file: path.relative(projectRoot, pageProperty.filePath).split(path.sep).join('/'),
    currentExpression,
    proposedExpression: expression,
    hasChanges: currentExpression !== expression,
    expectedHash: crypto.createHash('sha256').update(pageProperty.contents).digest('hex'),
    updatedContents,
    filePath: pageProperty.filePath,
  };
}

function atomicWrite(filePath, contents) {
  const temporaryPath = `${filePath}.${crypto.randomUUID()}.tmp`;
  const mode = fs.statSync(filePath).mode;
  try {
    fs.writeFileSync(temporaryPath, contents, { encoding: 'utf8', flag: 'wx', mode });
    fs.renameSync(temporaryPath, filePath);
  } catch (error) {
    if (fs.existsSync(temporaryPath)) {
      fs.unlinkSync(temporaryPath);
    }
    throw error;
  }
}

async function handleRequest(request, response, port) {
  assertLocalRequest(request, port);
  const requestUrl = new URL(request.url, `http://127.0.0.1:${port}`);

  if (request.method === 'GET' && requestUrl.pathname === '/') {
    response.writeHead(200, {
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'",
      'Content-Type': 'text/html; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    });
    response.end(fs.readFileSync(dashboardHtml));
    return;
  }

  if (request.method === 'GET' && requestUrl.pathname === '/api/events') {
    sendJson(response, 200, { events: listLatestEvents() });
    return;
  }

  if (request.method === 'POST' && requestUrl.pathname === '/api/preview') {
    const body = await readJsonBody(request);
    if (typeof body.eventId !== 'string') {
      throw httpError(400, 'eventId is required');
    }
    const preview = createPreview(getEvent(body.eventId));
    sendJson(response, 200, {
      eventId: preview.eventId,
      key: preview.key,
      file: preview.file,
      currentExpression: preview.currentExpression,
      proposedExpression: preview.proposedExpression,
      hasChanges: preview.hasChanges,
      expectedHash: preview.expectedHash,
    });
    return;
  }

  if (request.method === 'POST' && requestUrl.pathname === '/api/apply') {
    const body = await readJsonBody(request);
    if (typeof body.eventId !== 'string' || typeof body.expectedHash !== 'string') {
      throw httpError(400, 'eventId and expectedHash are required');
    }
    const preview = createPreview(getEvent(body.eventId));
    if (preview.expectedHash !== body.expectedHash) {
      throw httpError(409, 'The page object changed after preview; review a fresh diff');
    }
    if (!preview.hasChanges) {
      sendJson(response, 200, { updated: false, message: 'The primary locator already matches' });
      return;
    }

    atomicWrite(preview.filePath, preview.updatedContents);
    sendJson(response, 200, { updated: true, file: preview.file });
    return;
  }

  sendJson(response, 404, { error: 'Not found' });
}

const configuredPort = Number(process.env.LOCATOR_DASHBOARD_PORT ?? 4173);
if (!Number.isInteger(configuredPort) || configuredPort < 1 || configuredPort > 65535) {
  throw new Error('LOCATOR_DASHBOARD_PORT must be an integer from 1 to 65535');
}

const server = http.createServer((request, response) => {
  handleRequest(request, response, configuredPort).catch((error) => {
    const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500;
    if (statusCode >= 500) {
      console.error(error);
    }
    if (!response.headersSent) {
      sendJson(response, statusCode, { error: error.message });
    } else {
      response.destroy(error);
    }
  });
});

server.listen(configuredPort, '127.0.0.1', () => {
  console.log(`Locator dashboard ready at http://127.0.0.1:${configuredPort}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close((error) => {
      if (error) {
        console.error(error);
        process.exitCode = 1;
      }
    });
  });
}
