import type { PlanTask, ProviderId, Role } from './types';
import type { SadeProjectTask, SadeProjectView } from './sade-project';

export const sharedTeammatesPerOwnerLimit = 32;
export const sharedSadePollGrantLimit = 32;

export interface GroupPerson {
  id: string;
  name: string;
  state: 'invited' | 'active';
  /**
   * The invitation named an account ID or a verified email. A pending invitation
   * without it predates that rule and cannot be accepted directly.
   */
  confirmed?: boolean;
  /** True when the owner has not assigned this person an active group seat. */
  quotaLocked?: boolean;
}
export interface SharedTeammate {
  localId: string;
  name: string;
  provider: ProviderId;
  ownerId: string;
  /** Identifies this publication of the profile in this group. */
  sharingId?: string;
}
export interface SharedGroup {
  updatedAt?: string;
  lastMessageAt?: string;
  lastMessagePreview?: string;
  id: string;
  name: string;
  ownerId: string;
  people: GroupPerson[];
  /** Current owner plan cap, attached to API responses and never stored. Null means unlimited. */
  seatLimit?: number | null;
  teammates: SharedTeammate[];
  createdAt: string;
}
export interface SharedMessage {
  id: string;
  groupId: string;
  ownerId: string;
  author: string;
  content: string;
  createdAt: string;
  sequence: number;
  sade?: { projectKey: string; readOnly?: true; replyTo?: string; catalogue?: true };
}
export type SharedPlatform = 'win32' | 'darwin' | 'linux';
export interface SharedHarnessGrant {
  id: string;
  groupId: string;
  ownerId: string;
  teammateId: string;
  label: string;
  projectKey: string;
  projectName: string;
  role: Role;
  platform: SharedPlatform;
  pairedPlatform?: SharedPlatform;
  pairedMachineName?: string;
  patchHandoff?: true;
  projectOrchestration?: true;
  allowWrites: boolean;
  expiresAt: number;
  turns: number;
  used: number;
}

export interface SharedSadeJob {
  id: string;
  runId: string;
  grantId: string;
  phase: 'plan' | 'task' | 'review';
  task?: PlanTask;
  state: 'queued' | 'running' | 'waiting' | 'reviewing' | 'done' | 'blocked' | 'cancelled';
  summary?: string;
  canUpdate?: boolean;
  updateCount?: number;
  updatesRead?: number;
  project?: SadeProjectTask;
}

export interface SharedSadeRun {
  id: string;
  groupId: string;
  projectKey: string;
  state: 'planning' | 'running' | 'done' | 'blocked' | 'cancelled';
  jobs: SharedSadeJob[];
  error?: string;
  canAnswer?: boolean;
  project?: SadeProjectView;
}
export interface GroupListing {
  groups: SharedGroup[];
  invitations: { id: string; name: string }[];
  lockedGroups: { id: string; name: string }[];
  owner: { id: string; name: string };
}
export type GroupCommand =
  | { action: 'list' }
  | { action: 'create'; id: string; name: string }
  | { action: 'read'; groupId: string; after?: number }
  | { action: 'invite'; groupId: string; account: string }
  | { action: 'room-id' | 'revoke-room-id'; groupId: string }
  | { action: 'join'; roomId: string }
  | { action: 'accept' | 'decline' | 'leave'; groupId: string }
  | { action: 'remove'; groupId: string; userId: string }
  | { action: 'seats'; groupId: string; userIds: string[] }
  | {
      action: 'teammates';
      groupId: string;
      teammates: Omit<SharedTeammate, 'ownerId' | 'sharingId'>[];
    }
  | {
      action: 'message';
      groupId: string;
      id: string;
      content: string;
      sade?: SharedMessage['sade'];
    }
  | {
      action: 'sade-connect';
      groupId: string;
      projectId: string;
      teammateId: string;
      allowWrites: boolean;
      projectOrchestration?: true;
      machineId?: string;
      turns: number;
    }
  | { action: 'sade-revoke'; groupId: string; grantId: string }
  | { action: 'sade-cancel'; groupId: string; runId: string }
  | { action: 'sade-answer'; groupId: string; runId: string; jobId: string; answer: string }
  | { action: 'sade-project-status'; groupId: string; runId: string }
  | {
      action: 'sade-update-task';
      groupId: string;
      runId: string;
      jobId: string;
      id: string;
      text: string;
    };
