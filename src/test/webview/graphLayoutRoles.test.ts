import * as assert from 'assert';

// Plain JS module shared with the webview; required rather than imported because it is not
// part of the TypeScript program.
const graphLayout = require('../../../media/graph-layout') as {
  classifyNodeRoles(node: { id: string, filePath?: string }): string[];
  summarizeRoles(nodes: Array<{ id: string, filePath?: string }>): {
    byNode: Map<string, string[]>;
    anchorCounts: Record<string, number>;
    unclassifiedCount: number;
    hasAnchors: boolean;
  };
  ROLES: string[];
};

const { classifyNodeRoles, summarizeRoles } = graphLayout;

function rolesOf(filePath: string): string[] {
  return classifyNodeRoles({ id: filePath, filePath });
}

suite('Graph role classification Test Suite', () => {
  test('Should anchor the acceptance cases from the spec', () => {
    assert.deepStrictEqual(rolesOf('app/api/users.py'), ['entrypoint']);
    assert.deepStrictEqual(rolesOf('app/infra/user_repository.py'), ['persistence']);
    assert.deepStrictEqual(rolesOf('latest_client.py'), ['external']);
    assert.deepStrictEqual(rolesOf('app/services/order_service.py'), []);
  });

  test('Should anchor entrypoints by directory', () => {
    assert.deepStrictEqual(rolesOf('src/endpoints/orders.py'), ['entrypoint']);
    assert.deepStrictEqual(rolesOf('src/routes/orders.py'), ['entrypoint']);
    assert.deepStrictEqual(rolesOf('src/controllers/orders.py'), ['entrypoint']);
    assert.deepStrictEqual(rolesOf('src/handlers/orders.py'), ['entrypoint']);
  });

  test('Should anchor persistence by directory and by file name', () => {
    assert.deepStrictEqual(rolesOf('src/repositories/orders.py'), ['persistence']);
    assert.deepStrictEqual(rolesOf('src/dao/orders.py'), ['persistence']);
    assert.deepStrictEqual(rolesOf('src/cache/redis.py'), ['persistence']);
    assert.deepStrictEqual(rolesOf('src/util/database_utils.py'), ['persistence']);
    assert.deepStrictEqual(rolesOf('src/order_store.py'), ['persistence']);
  });

  test('Should anchor messaging', () => {
    assert.deepStrictEqual(rolesOf('src/messaging/bus.py'), ['messaging']);
    assert.deepStrictEqual(rolesOf('src/queues/orders.py'), ['messaging']);
    assert.deepStrictEqual(rolesOf('src/kafka/consumer.py'), ['messaging']);
    assert.deepStrictEqual(rolesOf('src/infra/order_producer.py'), ['messaging']);
    assert.deepStrictEqual(rolesOf('src/sqs.py'), ['messaging']);
  });

  test('Should anchor external services', () => {
    assert.deepStrictEqual(rolesOf('src/external/mail.py'), ['external']);
    assert.deepStrictEqual(rolesOf('src/bedrock/invoke.py'), ['external']);
    assert.deepStrictEqual(rolesOf('src/integrations/stripe.py'), ['external']);
    assert.deepStrictEqual(rolesOf('src/gateways/payments.py'), ['external']);
    assert.deepStrictEqual(rolesOf('src/sdk/wrapper.py'), ['external']);
  });

  test('Should match multi-word vocabulary entries as a whole segment', () => {
    assert.deepStrictEqual(rolesOf('src/third_party/analytics.py'), ['external']);
    assert.deepStrictEqual(rolesOf('src/thirdparty/analytics.py'), ['external']);
  });

  test('Should anchor more than one role without picking a winner', () => {
    // A repository that publishes events belongs on both axes. The position comes out of the
    // balance, so the classifier must not force a choice (SPEC-006 §6.1).
    assert.deepStrictEqual(
      rolesOf('src/repositories/order_event_repository.py'),
      ['persistence', 'messaging']
    );
    assert.deepStrictEqual(rolesOf('src/api/cache/warmup.py'), ['entrypoint', 'persistence']);
  });

  test('Should return roles in a stable order regardless of where they matched', () => {
    // Same two roles, matched in the opposite order along the path.
    assert.deepStrictEqual(rolesOf('src/cache/api/warmup.py'), ['entrypoint', 'persistence']);
  });

  test('Should not match on a substring', () => {
    // The whole-word rule is what protects these.
    assert.deepStrictEqual(rolesOf('src/clientele.py'), []);
    assert.deepStrictEqual(rolesOf('src/apiclient.py'), []);
    assert.deepStrictEqual(rolesOf('src/dbase.py'), []);
    assert.deepStrictEqual(rolesOf('src/storefront.py'), []);
    assert.deepStrictEqual(rolesOf('src/reviewer.py'), []);
    assert.deepStrictEqual(rolesOf('src/eventual.py'), []);
    assert.deepStrictEqual(rolesOf('src/prototype.py'), []);
  });

  test('Should not anchor the service layer', () => {
    // Deliberate omission: the middle of the system must stay in the middle of the canvas.
    assert.deepStrictEqual(rolesOf('src/services/orders.py'), []);
    assert.deepStrictEqual(rolesOf('src/order_service.py'), []);
  });

  test('Should leave ordinary application code unclassified', () => {
    assert.deepStrictEqual(rolesOf('src/domain/order.py'), []);
    assert.deepStrictEqual(rolesOf('src/utils/dates.py'), []);
    assert.deepStrictEqual(rolesOf('main.py'), []);
  });

  test('Should treat nodes outside the workspace as external anchors', () => {
    assert.deepStrictEqual(classifyNodeRoles({ id: 'external:requests' }), ['external']);
    assert.deepStrictEqual(classifyNodeRoles({ id: 'unresolved:mystery' }), ['external']);
    // The prefix wins over whatever the rest of the id looks like.
    assert.deepStrictEqual(classifyNodeRoles({ id: 'external:some/api/thing' }), ['external']);
  });

  test('Should normalize case and Windows separators', () => {
    assert.deepStrictEqual(rolesOf('App\\API\\Users.py'), ['entrypoint']);
    assert.deepStrictEqual(rolesOf('C:\\repo\\Repositories\\Order.py'), ['persistence']);
  });

  test('Should fall back to the id when there is no file path', () => {
    assert.deepStrictEqual(classifyNodeRoles({ id: 'app/api/users.py' }), ['entrypoint']);
  });

  test('Should tolerate empty and malformed input', () => {
    assert.deepStrictEqual(classifyNodeRoles({ id: '' }), []);
    assert.deepStrictEqual(classifyNodeRoles({ id: '/' }), []);
    assert.deepStrictEqual(classifyNodeRoles({} as { id: string }), []);
  });

  test('Should classify a bare file name with no directory', () => {
    assert.deepStrictEqual(rolesOf('repository.py'), ['persistence']);
  });
});

suite('Graph role summary Test Suite', () => {
  const nodes = [
    { id: 'app/api/users.py', filePath: 'app/api/users.py' },
    { id: 'app/api/orders.py', filePath: 'app/api/orders.py' },
    { id: 'app/repositories/order_repository.py', filePath: 'app/repositories/order_repository.py' },
    { id: 'app/services/order_service.py', filePath: 'app/services/order_service.py' },
    { id: 'app/domain/order.py', filePath: 'app/domain/order.py' },
    { id: 'external:requests' }
  ];

  test('Should count anchors per role', () => {
    const summary = summarizeRoles(nodes);

    assert.strictEqual(summary.anchorCounts.entrypoint, 2);
    assert.strictEqual(summary.anchorCounts.persistence, 1);
    assert.strictEqual(summary.anchorCounts.messaging, 0);
    assert.strictEqual(summary.anchorCounts.external, 1);
  });

  test('Should count the unclassified majority', () => {
    const summary = summarizeRoles(nodes);
    assert.strictEqual(summary.unclassifiedCount, 2);
  });

  test('Should count a multi-role node once per role', () => {
    const summary = summarizeRoles([
      { id: 'a', filePath: 'src/repositories/order_event_repository.py' }
    ]);

    assert.strictEqual(summary.anchorCounts.persistence, 1);
    assert.strictEqual(summary.anchorCounts.messaging, 1);
    assert.strictEqual(summary.unclassifiedCount, 0);
  });

  test('Should expose the classification per node', () => {
    const summary = summarizeRoles(nodes);

    assert.deepStrictEqual(summary.byNode.get('app/api/users.py'), ['entrypoint']);
    assert.deepStrictEqual(summary.byNode.get('app/domain/order.py'), []);
  });

  test('Should report that anchors exist', () => {
    assert.strictEqual(summarizeRoles(nodes).hasAnchors, true);
  });

  test('Should report the no-anchor case that FR-6 has to warn about', () => {
    const summary = summarizeRoles([
      { id: 'a', filePath: 'src/domain/order.py' },
      { id: 'b', filePath: 'src/utils/dates.py' },
      { id: 'c', filePath: 'main.py' }
    ]);

    assert.strictEqual(summary.hasAnchors, false);
    assert.strictEqual(summary.unclassifiedCount, 3);
  });

  test('Should report no anchors for an empty graph', () => {
    const summary = summarizeRoles([]);

    assert.strictEqual(summary.hasAnchors, false);
    assert.strictEqual(summary.unclassifiedCount, 0);
    assert.strictEqual(summary.byNode.size, 0);
  });
});
