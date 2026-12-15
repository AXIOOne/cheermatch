CREATE OR REPLACE FUNCTION public.revenue_report_events()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH first_submission AS (
    SELECT vs.event_id, vs.team_id, min(vs.submitted_at) AS first_at
    FROM public.video_submissions vs
    WHERE vs.team_id IS NOT NULL
      AND vs.submitted_at IS NOT NULL
      AND (nullif(vs.brightcove_video_id, '') IS NOT NULL OR nullif(vs.video_url, '') IS NOT NULL)
      AND vs.status NOT IN ('pending', 'failed')
    GROUP BY vs.event_id, vs.team_id
  ),
  monthly AS (
    SELECT event_id, to_char(first_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month, count(*)::int AS n
    FROM first_submission
    GROUP BY event_id, to_char(first_at AT TIME ZONE 'UTC', 'YYYY-MM')
  ),
  per_event AS (
    SELECT event_id, sum(n)::int AS total,
           jsonb_agg(jsonb_build_object('month', month, 'count', n) ORDER BY month) AS months
    FROM monthly
    GROUP BY event_id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', e.id::text,
           'name', e.name,
           'startDate', to_char(e.start_date, 'YYYY-MM-DD'),
           'season', e.season_id::text,
           'eventType', e.event_type,
           'submittedTeams', coalesce(p.total, 0),
           'monthlyCounts', coalesce(p.months, '[]'::jsonb)
         ) ORDER BY e.start_date, e.id), '[]'::jsonb)
  FROM public.events e
  LEFT JOIN per_event p ON p.event_id = e.id;
$$;

REVOKE ALL ON FUNCTION public.revenue_report_events() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revenue_report_events() TO service_role;