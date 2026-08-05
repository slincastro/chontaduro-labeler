import * as assert from 'assert';
import * as vscode from 'vscode';
import {
  WebviewSurfaceRegistry,
  WebviewSurface,
  deriveSidebarMode
} from '../../webview/WebviewSurfaceRegistry';

function createOutput(): vscode.OutputChannel {
  const lines: string[] = [];
  return {
    name: 'test',
    append: (value: string) => { lines.push(value); },
    appendLine: (value: string) => { lines.push(value); },
    replace: () => {},
    clear: () => {},
    show: () => {},
    hide: () => {},
    dispose: () => {}
  } as unknown as vscode.OutputChannel;
}

interface FakeWebview {
  webview: vscode.Webview;
  posted: any[];
}

function createFakeWebview(): FakeWebview {
  const posted: any[] = [];
  const state = { html: '' };
  const webview = {
    postMessage: (message: any) => { posted.push(message); return Promise.resolve(true); },
    get html() { return state.html; },
    set html(value: string) { state.html = value; }
  } as unknown as vscode.Webview;

  return { webview, posted };
}

/**
 * A webview that behaves like one VS Code has already disposed: every access throws.
 */
function createDisposedWebview(): vscode.Webview {
  return {
    postMessage: () => { throw new Error('Webview is disposed'); },
    get html(): string { throw new Error('Webview is disposed'); },
    set html(_value: string) { throw new Error('Webview is disposed'); }
  } as unknown as vscode.Webview;
}

suite('WebviewSurfaceRegistry Test Suite', () => {
  test('Should not expose a surface whose owner reports it as dead', () => {
    const registry = new WebviewSurfaceRegistry(createOutput());
    const fake = createFakeWebview();
    let alive = true;

    registry.register('sidebar', fake.webview, () => alive);
    assert.strictEqual(registry.has('sidebar'), true);
    assert.strictEqual(registry.size, 1);

    alive = false;
    assert.strictEqual(registry.has('sidebar'), false);
    assert.strictEqual(registry.size, 0);
    assert.strictEqual(registry.get('sidebar'), undefined);
  });

  test('Should swallow a disposed target on setHtml and drop the surface', () => {
    // Regression for SPEC-003 §3.3: an editor event can reach the render path before
    // onDidDispose is delivered, so the owner still reports the surface as alive.
    const registry = new WebviewSurfaceRegistry(createOutput());
    registry.register('dashboard', createDisposedWebview(), () => true);

    assert.strictEqual(registry.setHtml('dashboard', '<html></html>'), false);
    assert.strictEqual(registry.has('dashboard'), false);
  });

  test('Should swallow a disposed target on post and drop the surface', () => {
    const registry = new WebviewSurfaceRegistry(createOutput());
    registry.register('dashboard', createDisposedWebview(), () => true);

    assert.strictEqual(registry.post('dashboard', { command: 'ping' }), false);
    assert.strictEqual(registry.has('dashboard'), false);
  });

  test('Should keep broadcasting to healthy surfaces when one is disposed', () => {
    const registry = new WebviewSurfaceRegistry(createOutput());
    const sidebar = createFakeWebview();

    registry.register('sidebar', sidebar.webview, () => true);
    registry.register('dashboard', createDisposedWebview(), () => true);

    registry.postAll({ command: 'dashboardVisibilityChanged', isOpen: false });

    assert.strictEqual(sidebar.posted.length, 1);
    assert.strictEqual(registry.has('sidebar'), true);
    assert.strictEqual(registry.has('dashboard'), false);
  });

  test('Should exclude the origin surface from postToOthers', () => {
    const registry = new WebviewSurfaceRegistry(createOutput());
    const sidebar = createFakeWebview();
    const dashboard = createFakeWebview();

    registry.register('sidebar', sidebar.webview, () => true);
    registry.register('dashboard', dashboard.webview, () => true);

    registry.postToOthers('sidebar', { command: 'graphViewStateSynced', state: {} });

    assert.strictEqual(sidebar.posted.length, 0, 'origin surface must not receive an echo');
    assert.strictEqual(dashboard.posted.length, 1);
  });

  test('Should broadcast to every surface when no origin is given', () => {
    const registry = new WebviewSurfaceRegistry(createOutput());
    const sidebar = createFakeWebview();
    const dashboard = createFakeWebview();

    registry.register('sidebar', sidebar.webview, () => true);
    registry.register('dashboard', dashboard.webview, () => true);

    registry.postToOthers(undefined, { command: 'graphViewStateSynced', state: {} });

    assert.strictEqual(sidebar.posted.length, 1);
    assert.strictEqual(dashboard.posted.length, 1);
  });

  test('Should resolve the surface that owns a webview', () => {
    const registry = new WebviewSurfaceRegistry(createOutput());
    const sidebar = createFakeWebview();
    const dashboard = createFakeWebview();

    registry.register('sidebar', sidebar.webview, () => true);
    registry.register('dashboard', dashboard.webview, () => true);

    assert.strictEqual(registry.surfaceOf(sidebar.webview), 'sidebar');
    assert.strictEqual(registry.surfaceOf(dashboard.webview), 'dashboard');
    assert.strictEqual(registry.surfaceOf(undefined), undefined);
    assert.strictEqual(registry.surfaceOf(createFakeWebview().webview), undefined);
  });

  test('Should write html through the registry for a live surface', () => {
    const registry = new WebviewSurfaceRegistry(createOutput());
    const sidebar = createFakeWebview();

    registry.register('sidebar', sidebar.webview, () => true);

    assert.strictEqual(registry.setHtml('sidebar', '<html>ok</html>'), true);
    assert.strictEqual(sidebar.webview.html, '<html>ok</html>');
  });

  test('Should report no live surfaces after unregister', () => {
    const registry = new WebviewSurfaceRegistry(createOutput());
    const sidebar = createFakeWebview();

    registry.register('sidebar', sidebar.webview, () => true);
    registry.unregister('sidebar');

    assert.deepStrictEqual(registry.liveSurfaces(), [] as WebviewSurface[]);
    assert.strictEqual(registry.post('sidebar', { command: 'ping' }), false);
  });
});

suite('Sidebar mode derivation Test Suite', () => {
  test('Should switch to filters mode while the dashboard is open', () => {
    assert.strictEqual(deriveSidebarMode(true), 'filters');
  });

  test('Should fall back to file mode when the dashboard is closed', () => {
    assert.strictEqual(deriveSidebarMode(false), 'file');
  });
});
