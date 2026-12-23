export type OpportunityType = 'internship' | 'new-grad' | 'co-op' | 'fellowship' | 'part-time';
export type WorkMode = 'remote' | 'hybrid' | 'onsite' | 'unspecified';
export type SourceMethod = 'search' | 'crawl' | 'browser' | 'sample';
export type SavedStatus = 'saved' | 'applied' | 'interview' | 'offer' | 'archived';
export type DiscoveryChannel = 'search' | 'crawl' | 'browser';
export type AppSection = 'feed' | 'saved' | 'requirements' | 'crawler' | 'reminders' | 'chat';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
}

export const LIMITS = {
  roles: 20,
  skills: 30,
  excludedKeywords: 20,
  locations: 15,
  watchUrls: 15,
  oppSkills: 20,
  matchReasons: 10,
  title: 200,
  company: 160,
  location: 160,
  stipend: 120,
  deadline: 40,
  summary: 1200,
  eligibility: 400,
  sourceUrl: 1000,
  sourceName: 120,
  notes: 2000,
  runSummary: 800,
  major: 120,
  graduationYear: 20,
  minStipend: 60,
  timezone: 80,
} as const;

export interface Opportunity {
  id: string;
  title: string;
  company: string;
  type: OpportunityType;
  location: string;
  workMode: WorkMode;
  stipend: string;
  deadline: string;
  summary: string;
  eligibility: string;
  skills: string[];
  sourceUrl: string;
  sourceName: string;
  sourceMethod: SourceMethod;
  matchScore: number;
  matchReasons: string[];
  discoveredAt: string;
  isNew?: boolean;
}

export interface SavedOpportunity extends Opportunity {
  status: SavedStatus;
  notes: string;
  reminderDate: string;
}

export interface UserRequirements {
  roles: string[];
  skills: string[];
  excludedKeywords: string[];
  opportunityTypes: OpportunityType[];
  workModes: WorkMode[];
  locations: string[];
  graduationYear: string;
  major: string;
  minStipend: string;
  watchUrls: string[];
  reminderEnabled: boolean;
  reminderTime: string; // HH:MM (24-hour)
  reminderTimezone: string;
  activeChannels: DiscoveryChannel[];
  browserNotifications: boolean;
  lastCheckedAt: string;
}

export interface WorkflowRun {
  runId: string;
  trigger: 'daily' | 'manual' | 'crawl' | 'browser';
  status: 'completed' | 'partial' | 'failed';
  channelsUsed: DiscoveryChannel[];
  queriesRun: number;
  urlsCrawled: number;
  totalFound: number;
  newMatched: number;
  summary: string;
  startedAt: string;
  completedAt: string;
}

export interface GroundingSource {
  url: string;
  title?: string;
}

export interface CrawlResult {
  url: string;
  pageTitle: string;
  description: string;
  jsonLdJobsCount: number;
  discoveredLinks: Array<{ text: string; url: string }>;
  opportunities: Opportunity[];
  fetchedAt: string;
  engine: 'cheerio' | 'playwright';
  warnings?: string[];
}

export interface SearchResponse {
  opportunities: Opportunity[];
  sources: GroundingSource[];
  queriesExecuted: string[];
  searchedAt: string;
  summary: string;
  provider?: 'gemini-search' | 'public-apis' | 'cache';
  notice?: string;
}

export interface PipelineStepState {
  id: 'search' | 'crawl' | 'browser' | 'match' | 'persist';
  label: string;
  status: 'idle' | 'running' | 'done' | 'skipped' | 'error';
  detail?: string;
}
