import { useEffect, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import {
  LIMITS,
  type OpportunityType,
  type UserRequirements,
  type WorkMode,
} from '../types';
import { isSafeHttpUrl, parseCsvInput } from '../utils/matcher';

interface RequirementsViewProps {
  requirements: UserRequirements;
  onSave: (next: UserRequirements) => void;
}

const ALL_TYPES: Array<{ id: OpportunityType; label: string }> = [
  { id: 'internship', label: 'Internship' },
  { id: 'new-grad', label: 'New grad' },
  { id: 'co-op', label: 'Co-op' },
  { id: 'fellowship', label: 'Fellowship' },
  { id: 'part-time', label: 'Part-time' },
];

const ALL_WORK_MODES: Array<{ id: WorkMode; label: string }> = [
  { id: 'remote', label: 'Remote' },
  { id: 'hybrid', label: 'Hybrid' },
  { id: 'onsite', label: 'On-site' },
];

export function RequirementsView({ requirements, onSave }: RequirementsViewProps) {
  const [rolesText, setRolesText] = useState(requirements.roles.join(', '));
  const [skillsText, setSkillsText] = useState(requirements.skills.join(', '));
  const [excludedText, setExcludedText] = useState(requirements.excludedKeywords.join(', '));
  const [locationsText, setLocationsText] = useState(requirements.locations.join(', '));
  const [major, setMajor] = useState(requirements.major);
  const [graduationYear, setGraduationYear] = useState(requirements.graduationYear);
  const [minStipend, setMinStipend] = useState(requirements.minStipend);
  const [types, setTypes] = useState<OpportunityType[]>(requirements.opportunityTypes);
  const [workModes, setWorkModes] = useState<WorkMode[]>(requirements.workModes);
  const [watchUrls, setWatchUrls] = useState<string[]>(requirements.watchUrls);
  const [newUrl, setNewUrl] = useState('');
  const [urlError, setUrlError] = useState('');
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    setRolesText(requirements.roles.join(', '));
    setSkillsText(requirements.skills.join(', '));
    setExcludedText(requirements.excludedKeywords.join(', '));
    setLocationsText(requirements.locations.join(', '));
    setMajor(requirements.major);
    setGraduationYear(requirements.graduationYear);
    setMinStipend(requirements.minStipend);
    setTypes(requirements.opportunityTypes);
    setWorkModes(requirements.workModes);
    setWatchUrls(requirements.watchUrls);
  }, [requirements]);

  const toggleType = (id: OpportunityType) => {
    setTypes((prev) => (prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]));
  };

  const toggleWorkMode = (id: WorkMode) => {
    setWorkModes((prev) => (prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]));
  };

  const handleAddUrl = () => {
    const trimmed = newUrl.trim();
    if (!trimmed) return;
    if (!isSafeHttpUrl(trimmed)) {
      setUrlError('Enter a valid URL starting with https:// or http://');
      return;
    }
    if (watchUrls.length >= LIMITS.watchUrls) {
      setUrlError(`You can watch up to ${LIMITS.watchUrls} career pages.`);
      return;
    }
    if (watchUrls.includes(trimmed)) {
      setUrlError('That career page is already on your watchlist.');
      return;
    }
    setWatchUrls((prev) => [...prev, trimmed]);
    setNewUrl('');
    setUrlError('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const next: UserRequirements = {
      ...requirements,
      roles: parseCsvInput(rolesText, LIMITS.roles),
      skills: parseCsvInput(skillsText, LIMITS.skills),
      excludedKeywords: parseCsvInput(excludedText, LIMITS.excludedKeywords),
      locations: parseCsvInput(locationsText, LIMITS.locations),
      major: major.trim().slice(0, LIMITS.major),
      graduationYear: graduationYear.trim().slice(0, LIMITS.graduationYear),
      minStipend: minStipend.trim().slice(0, LIMITS.minStipend),
      opportunityTypes: types.length ? types : ['internship'],
      workModes: workModes.length ? workModes : ['remote'],
      watchUrls,
    };
    onSave(next);
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2600);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Requirements Profile
          </h1>
          <p className="text-sm text-slate-600">
            Define what the agent looks for during web searches, page crawls, and daily checks. Match scores recalculate automatically.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {savedToast && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Saved & rescored
            </span>
          )}
          <button
            type="submit"
            className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
          >
            Save requirements
          </button>
        </div>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <h2 className="font-display text-base font-semibold text-slate-900">Target Roles & Track</h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label htmlFor="req-roles" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Target roles (comma separated)
            </label>
            <textarea
              id="req-roles"
              rows={2}
              value={rolesText}
              onChange={(e) => setRolesText(e.target.value)}
              placeholder="Software Engineer Intern, Data Science Intern"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label htmlFor="req-skills" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Required or preferred skills (comma separated)
            </label>
            <textarea
              id="req-skills"
              rows={2}
              value={skillsText}
              onChange={(e) => setSkillsText(e.target.value)}
              placeholder="TypeScript, Python, React, SQL"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2 border-t border-slate-100">
          <div>
            <p className="text-xs font-semibold text-slate-700 mb-2">Opportunity types</p>
            <div className="flex flex-wrap gap-2">
              {ALL_TYPES.map((t) => {
                const active = types.includes(t.id);
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleType(t.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-slate-700 mb-2">Work modes</p>
            <div className="flex flex-wrap gap-2">
              {ALL_WORK_MODES.map((m) => {
                const active = workModes.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleWorkMode(m.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <h2 className="font-display text-base font-semibold text-slate-900">Student Profile & Filters</h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label htmlFor="req-major" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Major or field of study
            </label>
            <input
              id="req-major"
              type="text"
              value={major}
              onChange={(e) => setMajor(e.target.value)}
              placeholder="Computer Science"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div>
            <label htmlFor="req-grad" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Graduation year
            </label>
            <input
              id="req-grad"
              type="text"
              value={graduationYear}
              onChange={(e) => setGraduationYear(e.target.value)}
              placeholder="2027"
              className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div>
            <label htmlFor="req-stipend" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Minimum stipend / salary
            </label>
            <input
              id="req-stipend"
              type="text"
              value={minStipend}
              onChange={(e) => setMinStipend(e.target.value)}
              placeholder="$35/hr"
              className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="req-locations" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Preferred locations (comma separated)
            </label>
            <input
              id="req-locations"
              type="text"
              value={locationsText}
              onChange={(e) => setLocationsText(e.target.value)}
              placeholder="San Francisco, Seattle, Remote"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div>
            <label htmlFor="req-excluded" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Excluded keywords (scored 0%)
            </label>
            <input
              id="req-excluded"
              type="text"
              value={excludedText}
              onChange={(e) => setExcludedText(e.target.value)}
              placeholder="PhD only, senior, unpaid"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-base font-semibold text-slate-900">Watched Career Pages</h2>
          <p className="text-xs text-slate-500">
            These URLs are crawled automatically during your daily check when the HTML Crawler or Headless Browser channel is enabled.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <label htmlFor="watch-url-input" className="sr-only">
            Add career page URL
          </label>
          <input
            id="watch-url-input"
            type="url"
            value={newUrl}
            onChange={(e) => {
              setNewUrl(e.target.value);
              if (urlError) setUrlError('');
            }}
            placeholder="https://boards.greenhouse.io/company"
            className="flex-1 px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <button
            type="button"
            onClick={handleAddUrl}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add URL
          </button>
        </div>

        {urlError && <p className="text-xs text-red-700">{urlError}</p>}

        {watchUrls.length > 0 ? (
          <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
            {watchUrls.map((url) => (
              <li key={url} className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-slate-50/50">
                <span className="text-xs font-mono text-slate-700 truncate">{url}</span>
                <button
                  type="button"
                  onClick={() => setWatchUrls((prev) => prev.filter((u) => u !== url))}
                  aria-label={`Remove ${url} from watched career pages`}
                  className="p-1 text-slate-400 hover:text-red-700 rounded transition-colors shrink-0"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-slate-400">No watched career URLs added yet.</p>
        )}
      </section>
    </form>
  );
}
