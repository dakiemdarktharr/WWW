import { DatabaseSync } from 'node:sqlite';
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import type {
  Activity,
  Member,
  Project,
  RoomMessage,
  Task,
  Workflow,
  CodexSession,
} from '../shared/types.ts';
import { normalizeScope, scopesOverlap } from './security.ts';

const messageSequence = "json_extract(data,'$.sequence')";
const eventSession = "json_extract(data,'$.sessionId')";
const sessionEvents = `FROM records WHERE kind='sessionEvent' AND ${eventSession}=? ORDER BY rowid DESC`;
const projectMessages = "FROM records WHERE kind='message' AND json_extract(data,'$.projectId')=?";
const clientRequest = "json_extract(data,'$.clientRequestId')";
const humanRequests = `${projectMessages} AND json_extract(data,'$.authorId') IS NULL AND json_extract(data,'$.kind')='message'`;

export class DomainError extends Error {
  constructor(
    message: string,
    public status = 409,
  ) {
    super(message);
  }
}
export interface Lease {
  taskId: string;
  memberId: string;
  projectId: string;
  token: string;
  scopes: string[];
  heartbeat: number;
  orphaned: number;
  sessionId?: string;
}
export class Store extends EventEmitter {
  db: DatabaseSync;
  private transactionDepth = 0;
  private savepoint = 0;
  constructor(filename: string) {
    super();
    this.db = new DatabaseSync(filename);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS records (kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(kind,id));
      CREATE INDEX IF NOT EXISTS room_message_sequence ON records(kind,${messageSequence}) WHERE kind='message';
      CREATE INDEX IF NOT EXISTS room_message_project_sequence ON records(json_extract(data,'$.projectId'),${messageSequence}) WHERE kind='message';
      CREATE INDEX IF NOT EXISTS room_message_request ON records(json_extract(data,'$.projectId'),${clientRequest},${messageSequence}) WHERE kind='message' AND ${clientRequest} IS NOT NULL;
      CREATE INDEX IF NOT EXISTS session_event ON records(${eventSession}) WHERE kind='sessionEvent';
      CREATE TABLE IF NOT EXISTS leases (taskId TEXT PRIMARY KEY, memberId TEXT UNIQUE NOT NULL, projectId TEXT NOT NULL, token TEXT NOT NULL, scopes TEXT NOT NULL, heartbeat INTEGER NOT NULL, orphaned INTEGER NOT NULL DEFAULT 0);`);
    const columns = this.db.prepare('PRAGMA table_info(leases)').all() as { name: string }[];
    if (!columns.some((column) => column.name === 'sessionId'))
      this.transaction(() => {
        this.db.exec(`ALTER TABLE leases RENAME TO leases_v1;
        CREATE TABLE leases (taskId TEXT PRIMARY KEY, memberId TEXT NOT NULL, sessionId TEXT UNIQUE NOT NULL, projectId TEXT NOT NULL, token TEXT NOT NULL, scopes TEXT NOT NULL, heartbeat INTEGER NOT NULL, orphaned INTEGER NOT NULL DEFAULT 0);
        INSERT INTO leases(taskId,memberId,sessionId,projectId,token,scopes,heartbeat,orphaned) SELECT taskId,memberId,memberId,projectId,token,scopes,heartbeat,orphaned FROM leases_v1;
        DROP TABLE leases_v1;`);
      });
    // The oldest databases assigned no sequence. Keep their original global row order.
    const first = this.db
      .prepare(
        `SELECT ${messageSequence} AS sequence FROM records WHERE kind='message' ORDER BY ${messageSequence} LIMIT 1`,
      )
      .get();
    if (first && (first.sequence === null || Number(first.sequence) <= 0))
      this.transaction(() => {
        const messages = this.all<RoomMessage>('message');
        const assigned = new Set(messages.map((message) => message.sequence));
        let sequence = 0;
        for (const message of messages) {
          if (Number.isSafeInteger(message.sequence) && message.sequence! > 0) {
            sequence = Math.max(sequence, message.sequence!);
            continue;
          }
          // A partially upgraded database may already have issued this number to a later row.
          do {
            sequence++;
          } while (assigned.has(sequence));
          this.put('message', { ...message, sequence });
        }
      });
    for (const member of this.members())
      if (!member.provider) this.put('member', { ...member, provider: 'codex' });
    // A Claude teammate now connects from the user's own MCP client. Keep its roster and history.
    for (const member of this.members()) {
      if (
        member.provider === 'claude' &&
        (member.managedRuntime || member.integration === 'native')
      )
        this.updateMember(member.id, {
          managedRuntime: false,
          integration: 'external',
          account: null,
          rateLimits: null,
          signIn: undefined,
          connectedAt: undefined,
          externalLastSeen: undefined,
          status: 'offline',
          error: null,
        });
    }
    this.retireGeminiProfiles();
    for (const session of this.sessions())
      if (!session.provider)
        this.put('session', {
          ...session,
          provider: this.get<Member>('member', session.memberId).provider || 'codex',
        });
  }
  private retireGeminiProfiles() {
    const retired = this.members().filter((member) => member.provider === 'gemini');
    if (!retired.length) return;
    const ids = new Set(retired.map((member) => member.id));
    const retiredAt = new Date().toISOString();
    this.transaction(() => {
      for (const member of retired)
        this.updateMember(member.id, {
          removedAt: retiredAt,
          status: 'offline',
          account: null,
          rateLimits: null,
        });
      for (const grant of this.all<{ id: string; teammateId: string; expiresAt: number }>(
        'sharedSadeLocalGrant',
      ))
        if (ids.has(grant.teammateId) && grant.expiresAt > Date.now())
          this.put('sharedSadeLocalGrant', { ...grant, expiresAt: Date.parse(retiredAt) });
      for (const grant of this.all<{ id: string; memberId: string; revokedAt?: string }>(
        'providerTurnGrant',
      ))
        if (ids.has(grant.memberId) && !grant.revokedAt)
          this.put('providerTurnGrant', { ...grant, revokedAt: retiredAt });
      for (const project of this.projects())
        if (project.memberIds?.some((id) => ids.has(id)) || ids.has(project.ownerMemberId || ''))
          this.put('project', {
            ...project,
            memberIds: project.memberIds?.filter((id) => !ids.has(id)),
            ownerMemberId: ids.has(project.ownerMemberId || '') ? undefined : project.ownerMemberId,
          });
    });
  }
  all<T>(kind: string): T[] {
    return (
      this.db.prepare('SELECT data FROM records WHERE kind=? ORDER BY rowid').all(kind) as {
        data: string;
      }[]
    ).map((r) => JSON.parse(r.data));
  }
  recent<T>(kind: string, limit: number): T[] {
    return (
      this.db
        .prepare('SELECT data FROM records WHERE kind=? ORDER BY rowid DESC LIMIT ?')
        .all(kind, Math.max(1, Math.min(1000, limit))) as { data: string }[]
    )
      .reverse()
      .map((row) => JSON.parse(row.data));
  }
  /** The newest events of one session, oldest first. */
  sessionEvents<T>(sessionId: string, limit = 500): T[] {
    return (
      this.db.prepare(`SELECT data ${sessionEvents} LIMIT ?`).all(sessionId, limit) as {
        data: string;
      }[]
    )
      .reverse()
      .map((row) => JSON.parse(row.data));
  }
  trimSessionEvents(sessionId: string, keep = 500) {
    this.db
      .prepare(
        `DELETE FROM records WHERE rowid IN (SELECT rowid ${sessionEvents} LIMIT -1 OFFSET ?)`,
      )
      .run(sessionId, keep);
  }
  lookup<T>(kind: string, id: string): T | undefined {
    const row = this.db.prepare('SELECT data FROM records WHERE kind=? AND id=?').get(kind, id) as
      { data: string } | undefined;
    return row ? JSON.parse(row.data) : undefined;
  }
  get<T>(kind: string, id: string): T {
    const value = this.lookup<T>(kind, id);
    if (value === undefined) throw new DomainError(`${kind} not found.`, 404);
    return value;
  }
  put<T extends { id: string }>(kind: string, data: T): T {
    this.db
      .prepare(
        'INSERT INTO records(kind,id,data) VALUES(?,?,?) ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data',
      )
      .run(kind, data.id, JSON.stringify(data));
    this.emit('change');
    return data;
  }
  remove(kind: string, id: string) {
    this.db.prepare('DELETE FROM records WHERE kind=? AND id=?').run(kind, id);
    this.emit('change');
  }
  transaction<T>(fn: () => T): T {
    const nested = this.transactionDepth > 0;
    const point = `relay_${++this.savepoint}`;
    this.db.exec(nested ? `SAVEPOINT ${point}` : 'BEGIN IMMEDIATE');
    this.transactionDepth++;
    try {
      const value = fn();
      this.db.exec(nested ? `RELEASE SAVEPOINT ${point}` : 'COMMIT');
      return value;
    } catch (error) {
      this.db.exec(
        nested ? `ROLLBACK TO SAVEPOINT ${point}; RELEASE SAVEPOINT ${point}` : 'ROLLBACK',
      );
      throw error;
    } finally {
      this.transactionDepth--;
    }
  }
  members() {
    return this.all<Member>('member').filter((member) => !member.removedAt);
  }
  tasks() {
    return this.all<Task>('task');
  }
  projects() {
    return this.all<Project>('project');
  }
  sessions() {
    return this.all<CodexSession>('session');
  }
  updateSession(id: string, patch: Partial<CodexSession>) {
    return this.put('session', {
      ...this.get<CodexSession>('session', id),
      ...patch,
      id,
      updatedAt: new Date().toISOString(),
    });
  }
  workflows() {
    return this.all<Workflow>('workflow');
  }
  updateWorkflow(id: string, patch: Partial<Workflow>): Workflow {
    return this.put('workflow', {
      ...this.get<Workflow>('workflow', id),
      ...patch,
      id,
      updatedAt: new Date().toISOString(),
    });
  }
  leases(): Lease[] {
    return (
      this.db.prepare('SELECT * FROM leases').all() as unknown as (Omit<Lease, 'scopes'> & {
        scopes: string;
      })[]
    ).map((l) => ({ ...l, scopes: JSON.parse(l.scopes) }));
  }
  lease(taskId: string) {
    return this.leases().find((l) => l.taskId === taskId);
  }
  addMember(input: {
    id?: string;
    name: string;
    role: Member['role'];
    color?: string;
    provider?: Member['provider'];
    integration?: Member['integration'];
  }): Member {
    if (input.id && this.all<Member>('member').some((member) => member.id === input.id))
      throw new DomainError('This profile ID already exists.', 409);
    return this.put('member', {
      id: input.id || randomUUID(),
      provider: input.provider || 'codex',
      integration: input.integration || 'native',
      name: input.name,
      role: input.role,
      color: input.color || ['#b8f682', '#a8bbff', '#e9a8ee', '#f6c47e'][this.members().length % 4],
      status: 'offline',
      account: null,
      skills: [],
      plugins: [],
      rateLimits: null,
      createdAt: new Date().toISOString(),
    } satisfies Member);
  }
  updateMember(id: string, patch: Partial<Member>): Member {
    return this.put('member', { ...this.get<Member>('member', id), ...patch, id });
  }
  updateTask(id: string, patch: Partial<Task>): Task {
    return this.put('task', {
      ...this.get<Task>('task', id),
      ...patch,
      id,
      updatedAt: new Date().toISOString(),
    });
  }
  addTask(
    input: Pick<
      Task,
      | 'projectId'
      | 'title'
      | 'description'
      | 'kind'
      | 'priority'
      | 'scope'
      | 'dependsOn'
      | 'acceptance'
    > & {
      assignedTo?: string | null;
      status?: 'ready' | 'backlog';
    } & Partial<
        Pick<Task, 'workflowId' | 'phase' | 'parentTaskId' | 'stage' | 'effort' | 'planKey'>
      >,
  ): Task {
    this.get<Project>('project', input.projectId);
    if (
      input.workflowId &&
      this.get<Workflow>('workflow', input.workflowId).projectId !== input.projectId
    )
      throw new DomainError('The workflow belongs to another project.');
    if (input.assignedTo) {
      this.get<Member>('member', input.assignedTo);
      const project = this.get<Project>('project', input.projectId);
      if (project.memberIds && !project.memberIds.includes(input.assignedTo))
        throw new DomainError('Add this teammate to the project group first.', 403);
    }
    const normalized = input.title.toLowerCase().replace(/\s+/g, ' ').trim();
    if (
      this.tasks().some(
        (t) =>
          t.projectId === input.projectId &&
          t.status !== 'done' &&
          (!t.workflowId || this.get<Workflow>('workflow', t.workflowId).status !== 'cancelled') &&
          t.title.toLowerCase().replace(/\s+/g, ' ').trim() === normalized,
      )
    )
      throw new DomainError(
        'An unfinished task with this title already exists. Add detail or use the existing task.',
      );
    for (const id of input.dependsOn)
      if (this.get<Task>('task', id).projectId !== input.projectId)
        throw new DomainError('Dependencies must belong to this project.');
    const now = new Date().toISOString();
    return this.put('task', {
      ...input,
      id: randomUUID(),
      scope:
        input.workflowId && (input.phase === 'proposal' || input.phase === 'plan')
          ? []
          : input.scope.length
            ? input.scope.map(normalizeScope)
            : ['.'],
      assignedTo: input.assignedTo || null,
      status: input.status || 'ready',
      branch: null,
      worktree: null,
      baseCommit: null,
      threadId: null,
      turnId: null,
      summary: null,
      error: null,
      createdAt: now,
      updatedAt: now,
    } satisfies Task);
  }
  validateDependencies(taskId: string, deps: string[]) {
    const task = this.get<Task>('task', taskId);
    const visit = (id: string, seen: Set<string>) => {
      if (id === taskId) throw new DomainError('Dependencies cannot form a cycle.');
      if (seen.has(id)) return;
      seen.add(id);
      const dep = this.get<Task>('task', id);
      if (dep.projectId !== task.projectId)
        throw new DomainError('Dependency belongs to a different project.');
      dep.dependsOn.forEach((x) => visit(x, seen));
    };
    deps.forEach((id) => visit(id, new Set()));
  }
  claim(taskId: string, memberId: string, sessionId?: string): { task: Task; lease: Lease } {
    return this.transaction(() => {
      const task = this.get<Task>('task', taskId),
        member = this.get<Member>('member', memberId);
      if (member.removedAt) throw new DomainError('This teammate was removed.', 410);
      if (member.entitlementLocked)
        throw new DomainError('This profile is locked by the current Kivuno plan.', 403);
      const session = sessionId ? this.get<CodexSession>('session', sessionId) : null;
      const project = this.get<Project>('project', task.projectId);
      if (task.reviewOfTaskId) {
        const source = this.get<Task>('task', task.reviewOfTaskId);
        if (
          source.status !== 'review' ||
          !source.workflowId ||
          !['running', 'review'].includes(this.get<Workflow>('workflow', source.workflowId).status)
        )
          throw new DomainError(
            'Resume the source workflow before starting its independent review.',
          );
      }
      if (project.memberIds && !project.memberIds.includes(memberId))
        throw new DomainError('Add this teammate to the project group first.', 403);
      const scopes = session?.readOnly ? [] : task.scope;
      if (task.status !== 'ready') throw new DomainError('Only a ready task can be claimed.');
      if (
        this.all<{ taskId: string; status: string }>('handoff').some(
          (handoff) =>
            handoff.taskId === taskId && !['accepted', 'cancelled'].includes(handoff.status),
        )
      )
        throw new DomainError('This task is reserved by a pending handoff.');
      if (task.workflowId) {
        const workflow = this.get<Workflow>('workflow', task.workflowId);
        if (!['planning', 'running', 'review'].includes(workflow.status))
          throw new DomainError('Resume this workflow before starting a task.');
      }
      if (
        !member.account ||
        (member.status !== 'ready' && !(sessionId && member.status === 'working'))
      )
        throw new DomainError('This Codex profile must be signed in and ready.');
      if (task.assignedTo && task.assignedTo !== memberId)
        throw new DomainError('This task is assigned to another teammate.');
      if (task.dependsOn.some((id) => this.get<Task>('task', id).status !== 'done'))
        throw new DomainError('Dependencies must be integrated before this task can start.');
      for (const lease of this.leases()) {
        if (lease.memberId === memberId && (!sessionId || lease.sessionId === sessionId))
          throw new DomainError('This teammate already owns another task.');
        if (lease.projectId === task.projectId && scopesOverlap(scopes, lease.scopes))
          throw new DomainError(
            'Scope overlaps another claimed task. Wait for its handoff or narrow the scope.',
          );
      }
      if (sessionId) {
        if (
          session!.memberId !== memberId ||
          session!.projectId !== task.projectId ||
          session!.taskId !== taskId
        )
          throw new DomainError('Session does not own this task or account.');
        if (
          this.leases().filter((lease) => lease.memberId === memberId).length >=
          (member.maxSessions || 2)
        )
          throw new DomainError('This account has reached its session concurrency limit.');
      }
      const lease: Lease = {
        taskId,
        memberId,
        projectId: task.projectId,
        token: randomUUID(),
        scopes,
        heartbeat: Date.now(),
        orphaned: 0,
        sessionId: sessionId || memberId,
      };
      this.db
        .prepare(
          'INSERT INTO leases(taskId,memberId,sessionId,projectId,token,scopes,heartbeat,orphaned) VALUES(?,?,?,?,?,?,?,0)',
        )
        .run(
          taskId,
          memberId,
          lease.sessionId!,
          task.projectId,
          lease.token,
          JSON.stringify(lease.scopes),
          lease.heartbeat,
        );
      this.updateMember(memberId, { status: 'working', error: null });
      return {
        task: this.updateTask(taskId, {
          status: 'running',
          assignedTo: memberId,
          error: null,
          ...(sessionId ? { sessionId } : {}),
        }),
        lease,
      };
    });
  }
  heartbeat(taskId: string, token: string) {
    this.db
      .prepare('UPDATE leases SET heartbeat=? WHERE taskId=? AND token=? AND orphaned=0')
      .run(Date.now(), taskId, token);
  }
  owns(taskId: string, token: string) {
    return this.lease(taskId)?.token === token && this.lease(taskId)?.orphaned === 0;
  }
  release(taskId: string, token: string) {
    this.db.prepare('DELETE FROM leases WHERE taskId=? AND token=?').run(taskId, token);
    this.emit('change');
  }
  orphanAll() {
    const leases = this.leases().filter(
      (l) => this.get<Task>('task', l.taskId).status !== 'review',
    );
    for (const l of leases)
      this.db.prepare('UPDATE leases SET orphaned=1 WHERE taskId=?').run(l.taskId);
    for (const l of leases) {
      this.updateTask(l.taskId, {
        status: 'blocked',
        error:
          'The coordinator stopped during this run. Confirm its old Codex processes have stopped before recovering.',
      });
      this.updateMember(l.memberId, { status: 'offline' });
    }
    for (const m of this.members())
      this.updateMember(m.id, { status: 'offline', account: null, rateLimits: null });
    const restartError =
      'Coordinator restarted. Confirm the last observed session PID stopped before recovery.';
    for (const session of this.sessions()) {
      // A clean exit already stopped the worker of a completed read-only chat.
      // Older coordinators marked those same chats interrupted on the next launch.
      if (
        session.readOnly &&
        !session.external &&
        session.pid == null &&
        (session.status === 'idle' ||
          (session.status === 'interrupted' && session.error === restartError)) &&
        this.lookup<Task>('task', session.taskId)?.status === 'done' &&
        !this.lease(session.taskId)
      ) {
        if (session.status !== 'idle')
          this.updateSession(session.id, { status: 'idle', error: null });
        continue;
      }
      if (['running', 'starting', 'idle'].includes(session.status))
        this.updateSession(session.id, {
          status: 'interrupted',
          error: restartError,
        });
    }
    return leases.length;
  }
  recoverOrphans() {
    for (const l of this.leases().filter((x) => x.orphaned)) {
      this.release(l.taskId, l.token);
      this.updateTask(l.taskId, { status: 'ready', error: null, threadId: null, turnId: null });
    }
  }
  message(input: Omit<RoomMessage, 'id' | 'createdAt'>) {
    const message = { ...input, id: randomUUID(), createdAt: new Date().toISOString() };
    const row = this.db
      .prepare(
        "INSERT INTO records(kind,id,data) SELECT 'message',?,json_set(?,'$.sequence',(SELECT COALESCE(MAX(json_extract(data,'$.sequence')),0)+1 FROM records WHERE kind='message')) RETURNING data",
      )
      .get(message.id, JSON.stringify(message)) as { data: string };
    this.emit('change');
    return JSON.parse(row.data) as RoomMessage;
  }
  roomPage(projectId: string, after: number, limit: number): RoomMessage[] {
    return this.db
      .prepare(
        `SELECT data ${projectMessages} AND ${messageSequence}>? ORDER BY ${messageSequence}, rowid LIMIT ?`,
      )
      .all(projectId, after, limit)
      .map((row) => JSON.parse(String(row.data)) as RoomMessage);
  }
  unreadMessages(projectId: string, readThrough: number) {
    return Number(
      this.db
        .prepare(`SELECT COUNT(*) AS n ${projectMessages} AND ${messageSequence}>?`)
        .get(projectId, readThrough)!.n,
    );
  }
  latestRoomSequence(projectId: string) {
    return Number(
      this.db
        .prepare(`SELECT MAX(${messageSequence}) AS sequence ${projectMessages}`)
        .get(projectId)!.sequence ?? 0,
    );
  }
  roomHasSequence(projectId: string, sequence: number) {
    return !!this.db
      .prepare(`SELECT 1 ${projectMessages} AND ${messageSequence}=? LIMIT 1`)
      .get(projectId, sequence);
  }
  humanMessageByRequest(projectId: string, requestId: string): RoomMessage | undefined {
    const row = this.db
      .prepare(
        `SELECT data ${projectMessages} AND ${clientRequest}=? AND json_extract(data,'$.authorId') IS NULL ORDER BY ${messageSequence}, rowid LIMIT 1`,
      )
      .get(projectId, requestId);
    return row ? JSON.parse(String(row.data)) : undefined;
  }
  recentAddressedRequest(projectId: string, since: number): RoomMessage | undefined {
    const row = this.db
      .prepare(
        `SELECT data ${humanRequests} AND json_array_length(data,'$.mentions')>0
        AND unixepoch(json_extract(data,'$.createdAt'),'subsec')*1000>?
        ORDER BY ${messageSequence} DESC, rowid DESC LIMIT 1`,
      )
      .get(projectId, since);
    return row ? JSON.parse(String(row.data)) : undefined;
  }
  firstOpenRequest(projectId: string, memberId: string, before: number): RoomMessage | undefined {
    const row = this.db
      .prepare(
        `SELECT data ${humanRequests} AND ${messageSequence}<? AND json_extract(data,'$.requestStatus')='open'
        AND (COALESCE(json_array_length(data,'$.mentions'),0)=0 OR EXISTS (SELECT 1 FROM json_each(records.data,'$.mentions') WHERE value=?))
        ORDER BY ${messageSequence}, rowid LIMIT 1`,
      )
      .get(projectId, before, memberId);
    return row ? JSON.parse(String(row.data)) : undefined;
  }
  activity(input: Omit<Activity, 'id' | 'createdAt'>) {
    const result = this.put('activity', {
      ...input,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
    });
    this.db
      .prepare(
        "DELETE FROM records WHERE kind='activity' AND rowid NOT IN (SELECT rowid FROM records WHERE kind='activity' ORDER BY rowid DESC LIMIT 5000)",
      )
      .run();
    return result;
  }
  close() {
    this.db.close();
  }
}
