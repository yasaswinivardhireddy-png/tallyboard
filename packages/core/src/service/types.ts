import type { Dashboard, Filter } from '../spec.ts';

/** `scope` limits what a person can see. It is applied to every query on the server, whatever the client sends. */
export type User = { id: string; name: string; role: string; scope: Filter[] };
export type Session = { user: User; users: Omit<User, 'scope'>[]; csrfToken: string };
export type DataInfo = { firstDate: string; lastDate: string; rows: number; askSource: 'rules' | 'model' };

/** Plain data only, so that requests can cross to a Web Worker as well as over HTTP. */
export type ServiceRequest = {
  method: string;
  path: string;
  search: string;
  body?: unknown;
  ifMatch?: string | undefined;
  ifNoneMatch?: string | undefined;
};
export type ServiceResponse = { status: number; body: unknown; etag?: string };

export type DashboardStore = {
  list(owner: string): Dashboard[];
  put(owner: string, dashboard: Dashboard): void;
  delete(owner: string, id: string): void;
  /** True the first time that it is called for a person. New people get a few dashboards to start with. */
  isNewOwner(owner: string): boolean;
};

export const VITALS = ['LCP', 'INP', 'CLS', 'FCP', 'TTFB', 'ERROR'] as const;
export type VitalName = (typeof VITALS)[number];
export type Vital = { name: VitalName; value: number; page: string };
export type Rating = 'good' | 'needs improvement' | 'poor';
export type VitalSummary = { name: VitalName; p75: number; samples: number; rating: Rating };
