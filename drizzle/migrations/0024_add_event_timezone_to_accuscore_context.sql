CREATE OR REPLACE FUNCTION public.get_accuscore_context(review_token text)
 RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE r json;
BEGIN
  SELECT json_build_object(
    'token_id', srt.id,
    'coach_email', coalesce(nullif(srt.coach_email,''), t.coach_email),
    'coach_name', coalesce(nullif(srt.coach_name,''), t.coach_name),
    'submission_id', vs.id, 'event_id', e.id, 'event_name', e.name,
    'event_time_zone', e.time_zone,
    'team_name', t.name, 'gym_name', t.gym_name, 'division_name', d.name,
    'level_name', coalesce(l.name, dl.name),
    'cutoff_at', coalesce(e.accuscore_end_at, srt.expires_at),
    'accuscore_enabled', e.accuscore_enabled,
    'is_open', e.accuscore_enabled AND (coalesce(e.accuscore_end_at, srt.expires_at) > now()) AND e.status::text <> 'archived',
    'forms', coalesce((SELECT json_agg(json_build_object('id', f.id, 'name', f.name, 'description', f.description, 'fields', f.fields) ORDER BY f.display_order, f.name)
      FROM public.event_accuscore_forms ef JOIN public.accuscore_forms f ON f.id = ef.form_id WHERE ef.event_id = e.id AND f.is_active), '[]'::json),
    'requests', coalesce((SELECT json_agg(json_build_object('id', ar.id, 'form_name', af.name, 'status', ar.status, 'created_at', ar.created_at, 'admin_response', ar.admin_response) ORDER BY ar.created_at DESC)
      FROM public.accuscore_requests ar LEFT JOIN public.accuscore_forms af ON af.id = ar.form_id WHERE ar.submission_id = vs.id), '[]'::json)
  ) INTO r
  FROM public.scoring_review_tokens srt
  JOIN public.video_submissions vs ON vs.id = srt.submission_id
  JOIN public.events e ON e.id = vs.event_id
  LEFT JOIN public.teams t ON t.id = vs.team_id
  LEFT JOIN public.divisions d ON d.id = t.division_id
  LEFT JOIN public.levels l ON l.id = t.level_id
  LEFT JOIN public.levels dl ON dl.id = d.level_id
  WHERE srt.token = review_token;
  RETURN r;
END; $function$;