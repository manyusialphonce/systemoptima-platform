import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';
import { db, isPostgresConfigured } from '../src/db/index.ts';
import {
  assessments,
  auditEvents,
  copilotMessages,
  engineeringStandards,
  findings,
  notifications,
  optimizations,
  projects,
  reports,
  users,
  workspaceMembers,
  workspaces,
} from '../src/db/schema.ts';
import type { DatabaseSchema } from '../src/shared/types.ts';

async function main() {
  if (!isPostgresConfigured()) {
    throw new Error('SQL_HOST, SQL_USER, SQL_PASSWORD, and SQL_DB_NAME must be configured.');
  }

  const sourcePath = path.resolve(
    process.cwd(),
    process.env.DATA_FILE_PATH || 'data/systemoptima.db.json',
  );
  const raw = await fs.readFile(sourcePath, 'utf8');
  const data = JSON.parse(raw) as Partial<DatabaseSchema>;

  const summary: Record<string, number> = {};

  if (data.users?.length) {
    const res = await db
      .insert(users)
      .values(
        data.users.map((u) => ({
          ...u,
          email: u.email.toLowerCase(),
          tokenVersion: u.tokenVersion ?? 0,
        })),
      )
      .onConflictDoNothing()
      .returning({ id: users.id });
    summary.usersInserted = res.length;
  }

  if (data.workspaces?.length) {
    const res = await db
      .insert(workspaces)
      .values(data.workspaces)
      .onConflictDoNothing()
      .returning({ id: workspaces.id });
    summary.workspacesInserted = res.length;
  }

  if (data.workspaceMembers?.length) {
    const res = await db
      .insert(workspaceMembers)
      .values(data.workspaceMembers)
      .onConflictDoNothing()
      .returning({ id: workspaceMembers.id });
    summary.workspaceMembersInserted = res.length;
  }

  if (data.projects?.length) {
    const res = await db
      .insert(projects)
      .values(data.projects)
      .onConflictDoNothing()
      .returning({ id: projects.id });
    summary.projectsInserted = res.length;
  }

  if (data.assessments?.length) {
    const res = await db
      .insert(assessments)
      .values(data.assessments)
      .onConflictDoNothing()
      .returning({ id: assessments.id });
    summary.assessmentsInserted = res.length;
  }

  if (data.findings?.length) {
    const res = await db
      .insert(findings)
      .values(data.findings)
      .onConflictDoNothing()
      .returning({ id: findings.id });
    summary.findingsInserted = res.length;
  }

  if (data.optimizations?.length) {
    const res = await db
      .insert(optimizations)
      .values(data.optimizations)
      .onConflictDoNothing()
      .returning({ id: optimizations.id });
    summary.optimizationsInserted = res.length;
  }

  if (data.copilotMessages?.length) {
    const res = await db
      .insert(copilotMessages)
      .values(data.copilotMessages)
      .onConflictDoNothing()
      .returning({ id: copilotMessages.id });
    summary.copilotMessagesInserted = res.length;
  }

  if (data.auditEvents?.length) {
    const res = await db
      .insert(auditEvents)
      .values(data.auditEvents)
      .onConflictDoNothing()
      .returning({ id: auditEvents.id });
    summary.auditEventsInserted = res.length;
  }

  if (data.notifications?.length) {
    const res = await db
      .insert(notifications)
      .values(data.notifications)
      .onConflictDoNothing()
      .returning({ id: notifications.id });
    summary.notificationsInserted = res.length;
  }

  if (data.standards?.length) {
    const res = await db
      .insert(engineeringStandards)
      .values(data.standards)
      .onConflictDoNothing()
      .returning({ id: engineeringStandards.id });
    summary.standardsInserted = res.length;
  }

  if (data.reports?.length) {
    const res = await db
      .insert(reports)
      .values(data.reports)
      .onConflictDoNothing()
      .returning({ id: reports.id });
    summary.reportsInserted = res.length;
  }

  console.log('Migration complete (source file preserved intact):', {
    sourceFile: path.basename(sourcePath),
    sourceCounts: {
      users: data.users?.length ?? 0,
      workspaces: data.workspaces?.length ?? 0,
      workspaceMembers: data.workspaceMembers?.length ?? 0,
      projects: data.projects?.length ?? 0,
      assessments: data.assessments?.length ?? 0,
      findings: data.findings?.length ?? 0,
      optimizations: data.optimizations?.length ?? 0,
      copilotMessages: data.copilotMessages?.length ?? 0,
      auditEvents: data.auditEvents?.length ?? 0,
      notifications: data.notifications?.length ?? 0,
      standards: data.standards?.length ?? 0,
      reports: data.reports?.length ?? 0,
    },
    inserted: summary,
  });
  process.exit(0);
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
