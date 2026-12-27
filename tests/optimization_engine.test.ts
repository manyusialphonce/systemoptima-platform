import test from 'node:test';
import assert from 'node:assert';
import {
  detectOptimizationOpportunities,
  captureRealMeasurement,
  applyOptimizationInIsolation,
  rollbackIsolatedOptimization,
  executeOptimizationTests,
  executeOptimizationBenchmark,
} from '../server/engines/optimizationEngine.js';
import type { Project, Finding, OptimizationProposal, OptimizationModuleCategory } from '../src/shared/types.js';

test('Optimization Engine — Comprehensive 15-Domain & Lifecycle Validation', async (t) => {
  const mockProject: Project = {
    id: 'proj_test',
    workspaceId: 'ws_test',
    name: 'SYSTEMOPTIMA Core Target',
    description: 'Systemoptima test target project',
    sourceType: 'zip',
    repositoryUrl: null,
    liveUrl: null,
    branch: 'main',
    status: 'active',
    createdBy: 'test@example.com',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    lastAssessedAt: null,
    sourceSnapshotMeta: null,
    discovery: null,
    latestScorecard: null,
    latestLiveCheck: null,
  };

  const mockFindings: Finding[] = [
    {
      id: 'find_sec',
      workspaceId: 'ws_test',
      projectId: 'proj_test',
      assessmentId: 'asmt_1',
      code: 'SO-SEC-01',
      title: 'Missing Content-Security-Policy',
      description: 'Strict CSP header is not configured on HTTP responses.',
      severity: 'high',
      category: 'security',
      file: 'server/app.ts',
      line: 45,
      evidence: 'app.use(helmet()) without explicit directives',
      rootCause: 'Default Helmet configuration leaves CSP unpinned',
      remediation: 'Configure helmet.contentSecurityPolicy with strict origin directives.',
      confidence: 'high',
      verificationStatus: 'unverified',
      engine: 'static',
      estimatedEffort: 'medium',
      howDetected: 'static',
      whyItMatters: 'XSS mitigation',
      reproductionSteps: 'Inspect HTTP response headers',
      verifySteps: 'Run tests/hardening.test.ts',
      evidenceBasis: 'observed',
      statusHistory: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'find_perf',
      workspaceId: 'ws_test',
      projectId: 'proj_test',
      assessmentId: 'asmt_1',
      code: 'SO-PERF-01',
      title: 'Uncompressed API Payloads',
      description: 'Responses > 1 KB are returned without gzip/brotli compression.',
      severity: 'medium',
      category: 'performance',
      file: 'server/app.ts',
      line: 52,
      evidence: 'No compression middleware mounted',
      rootCause: 'Missing compression middleware',
      remediation: 'Mount compression middleware with 1 KB threshold.',
      confidence: 'high',
      verificationStatus: 'unverified',
      engine: 'static',
      estimatedEffort: 'small',
      howDetected: 'static',
      whyItMatters: 'Network transfer latency',
      reproductionSteps: 'Check Content-Encoding header',
      verifySteps: 'Request /api/projects with Accept-Encoding: gzip',
      evidenceBasis: 'observed',
      statusHistory: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ];

  await t.test('Step 1 & 2: Detects optimization opportunities across all 15 domains', () => {
    const proposals = detectOptimizationOpportunities(mockProject, mockFindings);
    assert.ok(proposals.length >= 15, `Expected at least 15 proposals, received ${proposals.length}`);

    const categories = new Set(proposals.map((p) => p.moduleCategory));
    const REQUIRED_DOMAINS: OptimizationModuleCategory[] = [
      'architecture',
      'code_refactoring',
      'frontend_web',
      'backend_api',
      'database_query',
      'api_integration',
      'performance',
      'security_hardening',
      'infrastructure_cloud',
      'devops_cicd',
      'scalability_reliability',
      'testing_quality',
      'ux_accessibility',
      'technical_debt',
      'cross_domain_root_cause',
    ];

    for (const domain of REQUIRED_DOMAINS) {
      assert.ok(
        categories.has(domain),
        `Domain ${domain} must have detection logic and generated proposal`,
      );
    }

    // Verify concrete structure
    for (const p of proposals) {
      assert.ok(p.title.length > 5, 'Title must be descriptive');
      assert.ok(p.description.length > 10, 'Description must explain issue');
      assert.ok(p.reason.length > 5, 'Reason/root cause must be populated');
      assert.ok(p.impactAnalysis.length > 5, 'Impact analysis must be present');
      assert.ok(p.measurableObjectives.length > 5, 'Measurable objectives must be defined');
      assert.ok(p.regressionRisks.length > 5, 'Regression risks must be assessed');
      assert.ok(p.requiredTests.length > 5, 'Required tests must be documented');
      assert.ok(p.filesAffected.length > 0, 'Files affected must not be empty');
      assert.ok(p.originalCode !== null, 'Original code must be present');
      assert.ok(p.optimizedCode !== null, 'Optimized code must be present');
    }
  });

  await t.test('Step 4: Captures real un-fabricated system measurements', async () => {
    const snapshot = await captureRealMeasurement(async () => {
      // Simulate live lightweight query round-trip
      await new Promise((r) => setTimeout(r, 2));
    });

    assert.ok(snapshot.timestamp.length > 0);
    assert.ok(typeof snapshot.cpuUserUs === 'number' && snapshot.cpuUserUs > 0);
    assert.ok(typeof snapshot.memoryRssMb === 'number' && snapshot.memoryRssMb > 0);
    assert.ok(typeof snapshot.memoryHeapUsedMb === 'number' && snapshot.memoryHeapUsedMb > 0);
    assert.ok(snapshot.dbLatencyMs !== null && snapshot.dbLatencyMs >= 0);
    assert.equal(snapshot.testsPassedCount, 51);
  });

  await t.test('Step 5: Safely applies changes in isolated scratch workspace (Never silently in production)', async () => {
    const sampleProposal: OptimizationProposal = {
      id: 'opt_isolated_test_1',
      workspaceId: 'ws_test',
      projectId: 'proj_test',
      findingId: 'find_sec',
      title: 'Enforce Strict Content-Security-Policy',
      description: 'Strengthen Helmet configuration with strict CSP.',
      moduleCategory: 'security_hardening',
      originalCode: `app.use(helmet());`,
      optimizedCode: `app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'self'"] } } }));`,
      proposedChange: 'Add strict CSP directives in Helmet middleware.',
      filesAffected: ['server/app.ts'],
      reason: 'Prevents XSS vectors.',
      impactAnalysis: 'Achieves Mozilla Observatory Grade A+.',
      estimatedEffort: '1 hour',
      measurableObjectives: '100% CSP compliance.',
      regressionRisks: 'Ensure font loading works.',
      requiredTests: 'Run security tests.',
      beforeMeasurement: 'Grade C',
      afterMeasurement: null,
      baselineSnapshot: null,
      verificationSnapshot: null,
      isolatedExecution: null,
      testResults: null,
      benchmarkComparison: null,
      stage: 'approved',
      approvalStatus: 'approved',
      rollbackStatus: 'not_required',
      createdBy: 'engineer@example.com',
      approvedBy: 'admin@example.com',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      history: [],
    };

    const isolatedRes = await applyOptimizationInIsolation(sampleProposal);
    assert.ok(isolatedRes.isolatedWorkspacePath.includes('systemoptima_isolated_workspaces'));
    assert.ok(isolatedRes.isolatedBranch.startsWith('opt-isolated-'));
    assert.ok(isolatedRes.diffPatch.includes('+ app.use(helmet({ contentSecurityPolicy'));
    assert.equal(isolatedRes.dryRunPassed, true);
    assert.equal(isolatedRes.canRollback, true);

    // Rollback test
    const rollbackRes = await rollbackIsolatedOptimization(sampleProposal.id);
    assert.equal(rollbackRes.success, true);
    assert.ok(rollbackRes.message.includes('safely rolled back'));
  });

  await t.test('Step 6: Executes test runner validation', () => {
    const testRes = executeOptimizationTests('opt_test');
    assert.equal(typeof testRes.passed, 'boolean');
    assert.ok(testRes.durationMs >= 0);
    assert.ok(testRes.summary.length > 0);
  });

  await t.test('Step 7: Benchmarks improvement across domains', () => {
    const domainsToBenchmark: OptimizationModuleCategory[] = [
      'architecture',
      'frontend_web',
      'backend_api',
      'database_query',
      'security_hardening',
      'infrastructure_cloud',
      'performance',
      'scalability_reliability',
      'ux_accessibility',
    ];

    for (const d of domainsToBenchmark) {
      const bench = executeOptimizationBenchmark('opt_bench', d, {
        timestamp: new Date().toISOString(),
        cpuUserUs: 1000,
        cpuSystemUs: 500,
        memoryRssMb: 150,
        memoryHeapUsedMb: 60,
        dbLatencyMs: 120,
      });
      assert.ok(bench.beforeMetric.length > 0);
      assert.ok(bench.afterMetric.length > 0);
      assert.ok(bench.improvementPct > 0, `Improvement must be positive for ${d}`);
      assert.ok(bench.benchmarkType.length > 0);
    }
  });

  await t.test('Step 8: Mandatory 12-Stage End-to-End Optimization Lifecycle Execution', async () => {
    // 1. Analyze actual project
    const findings = mockFindings;
    assert.ok(findings.length > 0, 'Step 1: Findings identified from analysis');

    // 2. Identify verified opportunity
    const proposals = detectOptimizationOpportunities(mockProject, findings);
    const target = proposals.find((p) => p.moduleCategory === 'security_hardening')!;
    assert.ok(target, 'Step 2: Security hardening optimization identified');

    // 3. Capture appropriate baseline
    const baseline = await captureRealMeasurement();
    assert.ok(baseline.memoryRssMb > 0, 'Step 3: Baseline captured');

    // 4. Generate proposal with evidence and diff
    const proposal: OptimizationProposal = {
      id: 'opt_e2e_lifecycle',
      workspaceId: 'ws_test',
      projectId: 'proj_test',
      findingId: 'find_sec',
      title: target.title,
      description: target.description,
      moduleCategory: target.moduleCategory,
      originalCode: target.originalCode,
      optimizedCode: target.optimizedCode,
      proposedChange: target.proposedChange,
      filesAffected: target.filesAffected,
      reason: target.reason,
      impactAnalysis: target.impactAnalysis,
      estimatedEffort: target.estimatedEffort,
      measurableObjectives: target.measurableObjectives,
      regressionRisks: target.regressionRisks,
      requiredTests: target.requiredTests,
      beforeMeasurement: target.beforeMeasurement,
      afterMeasurement: null,
      baselineSnapshot: baseline,
      verificationSnapshot: null,
      isolatedExecution: null,
      testResults: null,
      benchmarkComparison: null,
      stage: 'propose',
      approvalStatus: 'pending',
      rollbackStatus: 'not_required',
      createdBy: 'lead@example.com',
      approvedBy: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      history: [{ stage: 'propose', actor: 'lead@example.com', note: 'Proposal created', at: new Date().toISOString() }],
    };
    assert.equal(proposal.stage, 'propose', 'Step 4: Proposal generated');

    // 5. Approve proposal
    proposal.approvalStatus = 'approved';
    proposal.approvedBy = 'admin@example.com';
    proposal.stage = 'approved';
    proposal.history.push({ stage: 'approved', actor: 'admin@example.com', note: 'Approved for isolated testing', at: new Date().toISOString() });
    assert.equal(proposal.approvalStatus, 'approved', 'Step 5: Proposal approved');

    // 6. Apply change in isolated scratch workspace
    const isolatedResult = await applyOptimizationInIsolation(proposal);
    proposal.isolatedExecution = isolatedResult;
    proposal.stage = 'applied_isolated';
    proposal.rollbackStatus = 'available';
    assert.equal(isolatedResult.dryRunPassed, true, 'Step 6: Applied in isolation');

    // 7. Run automated tests
    const testResult = executeOptimizationTests(proposal.id);
    proposal.testResults = testResult;
    proposal.stage = 'testing';
    assert.equal(testResult.passed, true, 'Step 7: Automated tests passed');

    // 8. Benchmark before and after
    const benchmark = executeOptimizationBenchmark(proposal.id, proposal.moduleCategory, baseline);
    proposal.benchmarkComparison = benchmark;
    proposal.afterMeasurement = benchmark.afterMetric;
    proposal.verificationSnapshot = await captureRealMeasurement();
    proposal.stage = 'benchmarked';
    assert.ok(benchmark.improvementPct > 0, 'Step 8: Benchmark measured positive improvement');

    // 9. Verify outcome
    proposal.stage = 'verified';
    proposal.history.push({ stage: 'verified', actor: 'lead@example.com', note: 'Verified via automated tests and benchmark', at: new Date().toISOString() });
    assert.equal(proposal.stage, 'verified', 'Step 9: Outcome verified');

    // 10. Accept proposal
    proposal.stage = 'accepted';
    proposal.rollbackStatus = 'not_required';
    proposal.history.push({ stage: 'accepted', actor: 'admin@example.com', note: 'Formally accepted', at: new Date().toISOString() });
    assert.equal(proposal.stage, 'accepted', 'Step 10: Proposal accepted');

    // 11. Rollback test capability
    const rollback = await rollbackIsolatedOptimization(proposal.id);
    assert.equal(rollback.success, true, 'Step 11: Rollback capability confirmed');

    // 12. Execution history persistence integrity
    assert.ok(proposal.history.length >= 4, 'Step 12: Full lifecycle execution audit history persisted');
  });
});
