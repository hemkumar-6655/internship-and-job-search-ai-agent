import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOpportunityId,
  deduplicateOpportunities,
  evaluateMatch,
  getNextReminderLabel,
  isDailyCheckDue,
  isSafeHttpUrl,
  parseCsvInput,
  scoreOpportunities,
  buildDailyReminderIcs,
} from './matcher';
import type { Opportunity, UserRequirements } from '../types';

const baseReq: UserRequirements = {
  roles: ['Software Engineer Intern', 'ML Intern'],
  skills: ['TypeScript', 'Python', 'React', 'SQL'],
  excludedKeywords: ['PhD only', 'senior'],
  opportunityTypes: ['internship', 'co-op'],
  workModes: ['remote', 'hybrid'],
  locations: ['San Francisco', 'Seattle', 'Remote'],
  graduationYear: '2027',
  major: 'Computer Science',
  minStipend: '$35/hr',
  watchUrls: ['https://careers.example.com/students'],
  reminderEnabled: true,
  reminderTime: '09:00',
  reminderTimezone: 'America/Los_Angeles',
  activeChannels: ['search', 'crawl'],
  browserNotifications: false,
  lastCheckedAt: '',
};

const sampleOpp: Opportunity = {
  id: 'opp-1',
  title: 'Software Engineer Intern, Frontend',
  company: 'Linear Labs',
  type: 'internship',
  location: 'San Francisco, CA',
  workMode: 'hybrid',
  stipend: '$50/hr',
  deadline: '2027-01-30',
  summary: 'Build fast collaborative web applications in TypeScript and React.',
  eligibility: 'BS/MS CS graduating 2027',
  skills: ['TypeScript', 'React', 'GraphQL'],
  sourceUrl: 'https://linearlabs.example.com/jobs/1',
  sourceName: 'Web Search',
  sourceMethod: 'search',
  matchScore: 0,
  matchReasons: [],
  discoveredAt: '2026-12-22T10:00:00Z',
};

test('evaluateMatch rewards matching role, skills, type, and location', () => {
  const result = evaluateMatch(sampleOpp, baseReq);
  assert.ok(result.score >= 70, `Expected strong match score >= 70, got ${result.score}`);
  assert.deepEqual(result.matchedSkills.sort(), ['React', 'TypeScript']);
  assert.ok(result.reasons.some((r) => r.includes('internship')));
});

test('evaluateMatch zeros out opportunities with excluded keywords', () => {
  const excludedOpp: Opportunity = {
    ...sampleOpp,
    id: 'opp-2',
    title: 'Senior ML Engineer (PhD only)',
  };
  const result = evaluateMatch(excludedOpp, baseReq);
  assert.equal(result.score, 0);
  assert.equal(result.excludedBy, 'PhD only');
});

test('scoreOpportunities sorts results descending by computed matchScore', () => {
  const weakOpp: Opportunity = {
    ...sampleOpp,
    id: 'opp-weak',
    title: 'Retail Associate',
    type: 'part-time',
    workMode: 'onsite',
    location: 'Miami, FL',
    summary: 'In-store customer service.',
    skills: ['Point of Sale'],
  };
  const scored = scoreOpportunities([weakOpp, sampleOpp], baseReq);
  assert.equal(scored[0].id, sampleOpp.id);
  assert.ok(scored[0].matchScore > scored[1].matchScore);
});

test('deduplicateOpportunities prefers live search items over sample duplicates', () => {
  const sampleCopy: Opportunity = { ...sampleOpp, id: 'sample-copy', sourceMethod: 'sample', matchScore: 60 };
  const liveCopy: Opportunity = { ...sampleOpp, id: 'live-copy', sourceMethod: 'search', matchScore: 80 };
  const deduped = deduplicateOpportunities([sampleCopy, liveCopy]);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].id, 'live-copy');
});

test('isDailyCheckDue detects missed daily reminder windows accurately', () => {
  const now = new Date(2026, 11, 22, 10, 30, 0);
  const yesterday = new Date(2026, 11, 21, 9, 15, 0).toISOString();
  const earlierTodayAfterSlot = new Date(2026, 11, 22, 9, 5, 0).toISOString();

  assert.equal(isDailyCheckDue('', '09:00', true, now), true);
  assert.equal(isDailyCheckDue(yesterday, '09:00', true, now), true);
  assert.equal(isDailyCheckDue(earlierTodayAfterSlot, '09:00', true, now), false);
  assert.equal(isDailyCheckDue(yesterday, '09:00', false, now), false);
  assert.equal(getNextReminderLabel('09:00', '', now), 'Due now');
  assert.equal(getNextReminderLabel('09:00', earlierTodayAfterSlot, now), 'Tomorrow at 09:00');
});

test('isSafeHttpUrl rejects non-http schemes and invalid inputs', () => {
  assert.equal(isSafeHttpUrl('https://boards.greenhouse.io/stripe'), true);
  assert.equal(isSafeHttpUrl('http://example.edu/careers'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeHttpUrl('not a url'), false);
});

test('parseCsvInput trims, deduplicates, and caps items', () => {
  const parsed = parseCsvInput('React, react\nTypeScript, Python, SQL', 3);
  assert.deepEqual(parsed, ['React', 'TypeScript', 'Python']);
});

test('buildOpportunityId emits Firestore-safe alphanumeric/hyphen identifiers', () => {
  const id = buildOpportunityId('Acme Corp!', 'SWE Intern (2027) / ML', 'https://acme.com/jobs/123');
  assert.match(id, /^[a-zA-Z0-9_-]{1,128}$/);
});

test('buildDailyReminderIcs generates recurring daily VEVENT calendar invite', () => {
  const ics = buildDailyReminderIcs(baseReq);
  assert.ok(ics.includes('BEGIN:VCALENDAR'));
  assert.ok(ics.includes('RRULE:FREQ=DAILY'));
  assert.ok(ics.includes('Beacon Daily Job & Internship Check'));
});
