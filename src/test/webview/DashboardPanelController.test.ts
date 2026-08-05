import * as assert from 'assert';
import * as vscode from 'vscode';
import { DashboardPanelController } from '../../webview/DashboardPanelController';
import { WebviewSurfaceRegistry } from '../../webview/WebviewSurfaceRegistry';

function createOutput(): vscode.OutputChannel {
  return {
    name: 'test',
    append: () => {},
    appendLine: () => {},
    replace: () => {},
    clear: () => {},
    show: () => {},
    hide: () => {},
    dispose: () => {}
  } as unknown as vscode.OutputChannel;
}

function createController(): { controller: DashboardPanelController, registry: WebviewSurfaceRegistry } {
  const output = createOutput();
  const registry = new WebviewSurfaceRegistry(output);
  const controller = new DashboardPanelController(vscode.Uri.file(__dirname), output, registry);
  return { controller, registry };
}

suite('DashboardPanelController Test Suite', () => {
  test('Should register the dashboard surface when opened and drop it when closed', () => {
    const { controller, registry } = createController();

    try {
      const panel = controller.openOrReveal(() => {});

      assert.ok(panel, 'expected a freshly created panel');
      assert.strictEqual(controller.isOpen, true);
      assert.strictEqual(registry.has('dashboard'), true);

      controller.close();

      assert.strictEqual(controller.isOpen, false);
      assert.strictEqual(registry.has('dashboard'), false);
    } finally {
      controller.dispose();
    }
  });

  test('Should reveal instead of recreating when already open', () => {
    const { controller } = createController();

    try {
      const first = controller.openOrReveal(() => {});
      const second = controller.openOrReveal(() => {});

      assert.ok(first, 'first call must create the panel');
      assert.strictEqual(second, undefined, 'second call must reveal, not create');
      assert.strictEqual(controller.isOpen, true);
    } finally {
      controller.dispose();
    }
  });

  test('Should survive ten open/close cycles without throwing', () => {
    // Direct regression for SPEC-003 §3.3 / acceptance criterion 5.
    const { controller, registry } = createController();

    try {
      for (let cycle = 0; cycle < 10; cycle++) {
        const panel = controller.openOrReveal(() => {});

        assert.ok(panel, `cycle ${cycle} must create a fresh panel`);
        assert.strictEqual(controller.isOpen, true, `cycle ${cycle} must report the panel as open`);
        assert.strictEqual(registry.has('dashboard'), true, `cycle ${cycle} must register the surface`);

        controller.close();

        assert.strictEqual(controller.isOpen, false, `cycle ${cycle} must report the panel as closed`);
        assert.strictEqual(registry.has('dashboard'), false, `cycle ${cycle} must unregister the surface`);
      }
    } finally {
      controller.dispose();
    }
  });

  test('Should report a closed dashboard as a no-op target instead of throwing', () => {
    const { controller, registry } = createController();

    try {
      controller.openOrReveal(() => {});
      controller.close();

      assert.strictEqual(registry.setHtml('dashboard', '<html></html>'), false);
      assert.strictEqual(registry.post('dashboard', { command: 'setLanguageInfo' }), false);
    } finally {
      controller.dispose();
    }
  });

  test('Should emit visibility transitions in order', () => {
    const { controller } = createController();
    const transitions: boolean[] = [];
    const subscription = controller.onDidChangeVisibility((isOpen) => transitions.push(isOpen));

    try {
      controller.openOrReveal(() => {});
      controller.close();
      controller.openOrReveal(() => {});
      controller.close();

      assert.deepStrictEqual(transitions, [true, false, true, false]);
    } finally {
      subscription.dispose();
      controller.dispose();
    }
  });

  test('Should report a freshly opened dashboard as visible', () => {
    const { controller } = createController();

    try {
      controller.openOrReveal(() => {});

      assert.strictEqual(controller.isOpen, true);
      assert.strictEqual(controller.isVisible, true);
    } finally {
      controller.dispose();
    }
  });

  test('Should report a closed dashboard as neither open nor visible', () => {
    const { controller } = createController();

    try {
      controller.openOrReveal(() => {});
      controller.close();

      assert.strictEqual(controller.isOpen, false);
      assert.strictEqual(controller.isVisible, false);
    } finally {
      controller.dispose();
    }
  });

  test('Should drop visibility when the panel is hidden behind an editor', async () => {
    // The sidebar mode follows this, not `isOpen`: a dashboard sitting behind a code file
    // must let the sidebar go back to showing that file's metrics.
    const { controller } = createController();

    try {
      const panel = controller.openOrReveal(() => {});
      assert.ok(panel);
      assert.strictEqual(controller.isVisible, true);

      const document = await vscode.workspace.openTextDocument({
        content: 'print("hola")',
        language: 'python'
      });
      await vscode.window.showTextDocument(document, { viewColumn: panel.viewColumn, preview: false });

      assert.strictEqual(panel.visible, false, 'the panel should be behind the editor now');
      assert.strictEqual(controller.isOpen, true, 'the panel is still open');
      assert.strictEqual(controller.isVisible, false, 'but it is no longer on screen');
    } finally {
      controller.dispose();
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    }
  });

  test('Should tolerate close when nothing is open', () => {
    const { controller } = createController();

    try {
      controller.close();
      controller.close();
      assert.strictEqual(controller.isOpen, false);
    } finally {
      controller.dispose();
    }
  });

  test('Should reopen after an external panel disposal', () => {
    const { controller, registry } = createController();

    try {
      const panel = controller.openOrReveal(() => {});
      assert.ok(panel);

      // Simulates the user closing the tab: VS Code disposes the panel directly.
      panel.dispose();

      assert.strictEqual(controller.isOpen, false);
      assert.strictEqual(registry.has('dashboard'), false);

      const reopened = controller.openOrReveal(() => {});
      assert.ok(reopened, 'a new panel must be created after external disposal');
      assert.notStrictEqual(reopened, panel);
      assert.strictEqual(controller.isOpen, true);
    } finally {
      controller.dispose();
    }
  });
});
