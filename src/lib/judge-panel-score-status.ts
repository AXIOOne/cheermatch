export interface JudgePanelScoreStatus {
  submission_id: string;
  panel_id: string | null;
  status: string;
  judge_user_id: string;
}

// Keep reading even after a short page: the service's row cap may be lower
// than our requested page size. Stable ordering prevents rows shifting pages.
export async function fetchJudgePanelScoreStatuses(client: any, submissionId?: string): Promise<JudgePanelScoreStatus[]> {
  const rows: JudgePanelScoreStatus[] = [];
  for (;;) {
    let query = client.rpc('judge_panel_score_status');
    if (submissionId) query = query.eq('submission_id', submissionId);
    const { data, error } = await query
      .order('submission_id')
      .order('judge_user_id')
      .order('panel_id', { nullsFirst: true })
      .range(rows.length, rows.length + 499);
    if (error) throw error;
    if (!data?.length) return rows;
    rows.push(...data);
  }
}