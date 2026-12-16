// Runtime-neutral projection: never changes persisted judge entries.
type Field = { id: string; name: string; score_type: string; section_name?: string };
type JoinedField = { id: string; name?: string; score_type?: string; section?: { name?: string } | { name?: string }[] };
type Detail = { points: number; field: JoinedField | JoinedField[] | null };
const normalize = (value?: string) => (value || '').trim().toLowerCase();
const one = <T>(value: T | T[]) => Array.isArray(value) ? value[0] : value;

export function currentTemplateId(
  division: { scoring_template_id?: string | null; discipline_links?: { discipline: string; scoring_template_id: string | null }[] } | null,
  discipline?: string | null,
): string | null {
  const links = division?.discipline_links || [];
  return links.find(l => l.discipline === discipline)?.scoring_template_id ??
    (links.length === 1 ? links[0].scoring_template_id : null) ?? division?.scoring_template_id ?? null;
}

export function currentTemplateDetails(details: Detail[], fields: Field[], overrides: Record<string, number> = {}) {
  const result = new Map<string, { field_id: string; points: number; exact: boolean }>();
  // Exact current-template entries always win over their historical copies.
  const currentIds = new Set(fields.map(f => f.id));
  const ordered = [...details].sort((a, b) => {
    const af = a.field && one(a.field);
    const bf = b.field && one(b.field);
    return Number(!!bf && currentIds.has(bf.id)) - Number(!!af && currentIds.has(af.id));
  });
  for (const detail of ordered) {
    const source = detail.field && one(detail.field);
    if (!source) continue;
    let target = fields.find(f => f.id === source.id);
    const exact = !!target;
    if (!target) {
      let matches = fields.filter(f => normalize(f.name) === normalize(source.name) && f.score_type === source.score_type);
      if (matches.length > 1) {
        const section = source.section && one(source.section);
        matches = matches.filter(f => normalize(f.section_name) === normalize(section?.name));
      }
      if (matches.length > 1) throw new Error(`Cannot match saved criterion "${source.name}" to the current template unambiguously.`);
      target = matches[0];
    }
    // Historical-only criteria must not add rows or maximums to the current sheet.
    if (!target) continue;
    const existing = result.get(target.id);
    const points = overrides[source.id] ?? Number(detail.points || 0);
    if (existing && !exact && existing.exact) continue;
    if (existing && !exact && existing.points !== points) throw new Error(`Conflicting historical scores for "${target.name}"; review this panel before generating its scoresheet.`);
    result.set(target.id, { field_id: target.id, points, exact });
  }
  return Array.from(result.values(), ({ field_id, points }) => ({ field_id, points }));
}

export function currentTemplateDeductions(
  items: { deduction_type_id: string; count: number; warnings: number; deduction_type?: { name: string } | { name: string }[] }[],
  catalog: { id: string; name: string }[],
) {
  return items.flatMap(item => {
    const source = item.deduction_type && one(item.deduction_type);
    const matches = catalog.filter(c => c.id === item.deduction_type_id || (source && normalize(c.name) === normalize(source.name)));
    if (matches.length > 1) throw new Error('Cannot match saved deduction to the current template unambiguously.');
    if (!matches.length && (item.count || item.warnings)) throw new Error('A saved deduction is missing from the current template; review it before generating the scoresheet.');
    return matches.map(c => ({ deduction_type_id: c.id, count: Number(item.count || 0), warnings: Number(item.warnings || 0) }));
  });
}