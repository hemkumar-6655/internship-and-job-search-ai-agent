import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDeterministicOpportunitiesFromPage,
  isRateLimitError,
  isTransientAiError,
} from './agent';
import { DEFAULT_REQUIREMENTS } from '../src/data/seed';

test('isRateLimitError identifies 429 status codes and quota messages', () => {
  assert.equal(isRateLimitError({ status: 429 }), true);
  assert.equal(isRateLimitError(new Error('429 You exceeded your current quota')), true);
  assert.equal(isRateLimitError(new Error('RESOURCE_EXHAUSTED')), true);
  assert.equal(isRateLimitError(new Error('Network timeout')), false);
});

test('isTransientAiError identifies 429, 503, high demand, and timeout errors', () => {
  assert.equal(isTransientAiError({ status: 503 }), true);
  assert.equal(isTransientAiError({ status: 429 }), true);
  assert.equal(isTransientAiError(new Error('currently experiencing high demand')), true);
  assert.equal(isTransientAiError(new Error('Request timed out')), true);
  assert.equal(isTransientAiError(new Error('Invalid JSON syntax')), false);
});

test('buildDeterministicOpportunitiesFromPage extracts structured JSON-LD jobs without AI', () => {
  const opps = buildDeterministicOpportunitiesFromPage(
    {
      url: 'https://careers.acme.com/students',
      pageTitle: 'Acme Student Careers',
      description: 'Internships at Acme',
      jsonLdJobs: [
        {
          title: 'Software Engineer Intern',
          company: 'Acme',
          location: 'Remote',
          description: 'Build TypeScript web apps.',
          url: 'https://careers.acme.com/jobs/swe-intern',
          validThrough: '2027-02-01',
        },
      ],
      discoveredLinks: [],
      textExcerpt: '',
      engine: 'cheerio',
      warnings: [],
    },
    DEFAULT_REQUIREMENTS,
    'crawl'
  );

  assert.equal(opps.length, 1);
  assert.equal(opps[0].company, 'Acme');
  assert.equal(opps[0].type, 'internship');
  assert.equal(opps[0].workMode, 'remote');
  assert.equal(opps[0].sourceUrl, 'https://careers.acme.com/jobs/swe-intern');
});
