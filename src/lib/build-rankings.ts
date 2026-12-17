import { supabase } from '@/integrations/supabase/client';
import { buildScoresheet, type RawField, type ScoreType } from '@/lib/build-scoresheet';
import { currentTemplateId, currentTemplateDetails, currentTemplateDeductions } from '../../supabase/functions/_shared/current-template-scores';
import { fetchAllRows, fetchAllRowsForIds } from '@/lib/fetch-all-rows';
import { formatTeamLabel, disambiguateLabels } from '@/lib/utils';

const sb = supabase as any;

export type RankingMode = 'overall' | 'level' | 'division';

export interface RankingRow {
  submission_id: string;
  team_id: string;
  team_name: string;
  gym_name: string | null;
  division_id: string | null;
  division_name: string;
  level_id: string | null;
  level_name: string;
  max: number;
  raw_score: number;
  deductions: number;
  perfection: number;
  rank: number;
  display_label?: string;
}

export interface RankingSection {
  key: string;
  title: string;
  rows: RankingRow[];
}

export interface RankingsData {
  event_name: string;
  start_date?: string | null;
  end_date?: string | null;
  sections: RankingSection[];
}

function applyRanks(rows: RankingRow[]): RankingRow[] {
  const sorted = [...rows].sort((a, b) => b.perfection - a.perfection);
  let lastValue: number | null = null;
  let lastRank = 0;
  sorted.forEach((r, i) => {
    const v = Math.round(r.perfection * 10000) / 10000;
    if (lastValue !== null && v === lastValue) {
      r.rank = lastRank;
    } else {
      r.rank = i + 1;
      lastRank = r.rank;
      lastValue = v;
    }
  });
  return sorted;
}

export interface EventScoringData {
  submissions: any[];
  scoresBySubmission: Map<string, any[]>;
  overrideLookup: Record<string, Record<string, number>>;
  templateBySubmission: Map<string, string | null>;
  fieldsByTemplate: Map<string, RawField[]>;
  catalogByTemplate: Map<string, Array<{ id: string; name: string; points: number; display_order: number }>>;
  /** field id -> abbreviation of the section it belongs to */
  sectionAbbrByField: Map<string, string>;
}

/**
 * Shared fetch for every event-level report: submissions, submitted scores,
 * admin overrides, and the scoring template (fields + deduction catalog) in
 * play for each submission.
 */
export async function fetchEventScoringData(eventId: string): Promise<EventScoringData> {
  const empty: EventScoringData = {
    submissions: [],
    scoresBySubmission: new Map(),
    overrideLookup: {},
    templateBySubmission: new Map(),
    fieldsByTemplate: new Map(),
    catalogByTemplate: new Map(),
    sectionAbbrByField: new Map(),
  };

  const { data: eventRow } = await sb
    .from('events')
    .select('discipline')
    .eq('id', eventId)
    .maybeSingle();
  const eventDiscipline: string | null = eventRow?.discipline ?? null;

  // Large events exceed one response (UCA has 1,400+ submitted scores), so
  // every list here is read to its last page; a partial read would drop teams'
  // panel scores from the standings without any error.
  const submissions = await fetchAllRows<any>((from, to) => sb
    .from('video_submissions')
    .select(`
      id,
      team:teams!inner(id, name, gym_name,
        division:divisions(id, name, scoring_template_id, discipline_links:division_disciplines(discipline, scoring_template_id)),
        level:levels(id, name))
    `)
    .eq('event_id', eventId)
    .is('archived_at', null)
    .order('id')
    .range(from, to));
  if (!submissions?.length) return empty;

  const submissionIds = submissions.map((s: any) => s.id);

  const scores = await fetchAllRowsForIds<any>(submissionIds, (group, from, to) => sb
    .from('scores')
    .select(`
      id, submission_id, deductions, status, template_id,
      panel:judge_panels(name, abbreviation),
      details:score_details(points, field:scoring_fields(id, name, score_type, section:scoring_sections(name))),
      deduction_items:score_deductions(deduction_type_id, count, warnings, deduction_type:deduction_types(name))
    `)
    .in('submission_id', group)
    .eq('status', 'submitted')
    .order('id')
    .range(from, to));

  const scoresBySubmission = new Map<string, any[]>();
  (scores || []).forEach((s: any) => {
    const list = scoresBySubmission.get(s.submission_id) || [];
    list.push(s);
    scoresBySubmission.set(s.submission_id, list);
  });

  // Admin overrides
  const scoreIds = (scores || []).map((s: any) => s.id);
  const overrideLookup: Record<string, Record<string, number>> = {};
  if (scoreIds.length) {
    const ovs = await fetchAllRowsForIds<any>(scoreIds, (group, from, to) => sb
      .from('score_field_overrides')
      .select('score_id, field_id, new_points')
      .in('score_id', group)
      .order('created_at')
      .order('id')
      .range(from, to));
    (ovs || []).forEach((o: any) => {
      if (!overrideLookup[o.score_id]) overrideLookup[o.score_id] = {};
      overrideLookup[o.score_id][o.field_id] = Number(o.new_points || 0);
    });
  }

  // Resolve the current division template, then event/global defaults (never a historical score template).
  let eventTemplateId: string | null = null;
  {
    const { data: tpls } = await sb
      .from('scoring_templates')
      .select('id, is_default')
      .eq('event_id', eventId)
      .order('is_default', { ascending: false })
      .limit(1);
    eventTemplateId = tpls?.[0]?.id ?? null;
  }
  let globalTemplateId: string | null = null;
  if (!eventTemplateId) {
    const { data: tpls } = await sb
      .from('scoring_templates')
      .select('id')
      .eq('is_default', true)
      .order('created_at')
      .limit(1);
    globalTemplateId = tpls?.[0]?.id ?? null;
  }

  const templateBySubmission = new Map<string, string | null>();
  submissions.forEach((sub: any) => {
    const tid =
      currentTemplateId(sub.team?.division, eventDiscipline) ??
      eventTemplateId ??
      globalTemplateId ??
      null;
    templateBySubmission.set(sub.id, tid);
  });

  const templateIds = Array.from(
    new Set(Array.from(templateBySubmission.values()).filter(Boolean) as string[])
  );

  // Bulk load fields + deduction catalogs for all templates in play
  const fieldsByTemplate = new Map<string, RawField[]>();
  const catalogByTemplate = new Map<string, Array<{ id: string; name: string; points: number; display_order: number }>>();
  const sectionAbbrByField = new Map<string, string>();
  if (templateIds.length) {
    const { data: tplFields } = await sb
      .from('scoring_fields')
      .select(`id, name, max_points, section_id, score_type, display_order,
               section:scoring_sections!inner(id, name, abbreviation, display_order, template_id)`)
      .in('section.template_id', templateIds);
    (tplFields || []).forEach((f: any) => {
      const section = Array.isArray(f.section) ? f.section[0] : f.section;
      const tid = section?.template_id;
      if (!tid) return;
      const list = fieldsByTemplate.get(tid) || [];
      list.push({
        id: f.id,
        name: f.name,
        max_points: Number(f.max_points || 0),
        score_type: ((f.score_type as ScoreType) || 'difficulty'),
        section_id: f.section_id,
        section_name: section?.name || '',
        section_order: section?.display_order ?? 0,
        field_order: f.display_order ?? 0,
      });
      fieldsByTemplate.set(tid, list);
      if (section?.abbreviation) sectionAbbrByField.set(f.id, String(section.abbreviation));
    });

    const { data: dts } = await sb
      .from('deduction_types')
      .select('id, name, points, display_order, template_id')
      .in('template_id', templateIds);
    (dts || []).forEach((d: any) => {
      const list = catalogByTemplate.get(d.template_id) || [];
      list.push({
        id: d.id,
        name: d.name,
        points: Number(d.points || 0),
        display_order: Number(d.display_order ?? 0),
      });
      catalogByTemplate.set(d.template_id, list);
    });
  }

  return {
    submissions,
    scoresBySubmission,
    overrideLookup,
    templateBySubmission,
    fieldsByTemplate,
    catalogByTemplate,
    sectionAbbrByField,
  };
}

/** Map a raw score row's details into field/points pairs with overrides applied. */
export function scoreDetailPoints(
  score: any,
  overrideLookup: Record<string, Record<string, number>>,
  fields?: RawField[]
): Array<{ field_id: string; points: number }> {
  if (fields) return currentTemplateDetails(score.details || [], fields, overrideLookup[score.id]);
  return (score.details || []).map((d: any) => {
    const fid = (Array.isArray(d.field) ? d.field[0] : d.field)?.id;
    const ov = overrideLookup[score.id]?.[fid];
    return { field_id: fid, points: ov !== undefined ? ov : Number(d.points || 0) };
  });
}

/** Fetch every scored team at an event and compute its standings row. */
export async function fetchEventRankingRows(eventId: string): Promise<RankingRow[]> {
  const data = await fetchEventScoringData(eventId);
  return buildRankingRows(data);
}

export function buildRankingRows(ctx: EventScoringData): RankingRow[] {
  const rows: RankingRow[] = [];
  for (const sub of ctx.submissions as any[]) {
    const subScores = ctx.scoresBySubmission.get(sub.id) || [];
    if (!subScores.length) continue;
    const tid = ctx.templateBySubmission.get(sub.id);
    const fields = (tid && ctx.fieldsByTemplate.get(tid)) || [];
    if (!fields.length) continue;

    const data = buildScoresheet({
      team_name: (sub.team?.name || '').trim(),
      gym_name: sub.team?.gym_name,
      division_name: sub.team?.division?.name,
      level_name: sub.team?.level?.name,
      event_name: '',
      fields,
      deduction_catalog: (tid && ctx.catalogByTemplate.get(tid)) || [],
      submitted_scores: subScores.map((s: any) => {
        const panel = Array.isArray(s.panel) ? s.panel[0] : s.panel;
        return {
          deductions: Number(s.deductions || 0),
          panel_name: panel?.name || null,
          panel_abbreviation: panel?.abbreviation || null,
          deduction_items: currentTemplateDeductions(s.deduction_items || [], (tid && ctx.catalogByTemplate.get(tid)) || []),
          details: scoreDetailPoints(s, ctx.overrideLookup, fields),
        };
      }),
    });

    rows.push({
      submission_id: sub.id,
      team_id: sub.team?.id,
      team_name: (sub.team?.name || '').trim(),
      gym_name: sub.team?.gym_name ?? null,
      division_id: sub.team?.division?.id ?? null,
      division_name: sub.team?.division?.name || 'No Division',
      level_id: sub.team?.level?.id ?? null,
      level_name: sub.team?.level?.name || 'No Level',
      max: data.total_max,
      raw_score: data.raw_score,
      deductions: data.deductions,
      perfection: data.perfection,
      rank: 0,
    });
  }

  return rows;
}

export function displayTeamName(row: RankingRow): string {
  return row.display_label ?? formatTeamLabel(row.team_name, row.gym_name);
}

function labelSection(rows: RankingRow[], mode: RankingMode): RankingRow[] {
  disambiguateLabels(
    rows,
    (r) => formatTeamLabel(r.team_name, r.gym_name),
    (r) => (mode === 'division' ? r.level_name : r.division_name),
    (r, l) => { r.display_label = l; },
  );
  return rows;
}

/** Group ranked rows into report sections. */
export function buildRankingSections(rows: RankingRow[], mode: RankingMode): RankingSection[] {
  if (mode === 'overall') {
    return [{ key: 'overall', title: 'Overall Standings', rows: labelSection(applyRanks(rows.map((r) => ({ ...r }))), mode) }];
  }

  const groups = new Map<string, { title: string; rows: RankingRow[] }>();
  for (const r of rows) {
    const key = (mode === 'level' ? r.level_id : r.division_id) || `none-${mode}`;
    const title = mode === 'level' ? r.level_name : r.division_name;
    const g = groups.get(key) || { title, rows: [] };
    g.rows.push(r);
    groups.set(key, g);
  }

  return Array.from(groups.entries())
    .map(([key, g]) => ({ key, title: g.title, rows: labelSection(applyRanks(g.rows.map((r) => ({ ...r }))), mode) }))
    .sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }));
}
