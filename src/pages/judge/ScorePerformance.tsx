import { useState, useEffect, useMemo, useRef } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useScoreFormInitialization } from '@/hooks/useScoreFormInitialization';
import { useScoreDraftGuard } from '@/hooks/useScoreDraftGuard';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { ScoreSaveStatus } from '@/components/judge/ScoreSaveStatus';
import {
  scoreBackupKey, readScoreBackup, clearScoreBackup, shouldRestoreScoreBackup,
  shouldRetrySave, saveRetryDelay, scoreSaveErrorMessage, unconfirmedSaveError,
} from '@/lib/score-save-safety';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useSidebar } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FormattedCommentField } from '@/components/ui/formatted-comment-field';
import { ScoreInput } from '@/components/ui/score-input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ArrowLeft, Save, Send, Loader2, Play, RotateCcw, Flag, ChevronLeft, ChevronRight } from 'lucide-react';
import { calculateStructuredDeductions, sortByDisplayOrder, isFieldVisibleToJudge, pickDivisionTemplateId } from '@/lib/scoring';
import { dropdownOptionPoints, resolveSelectedDropdownOption } from '@/lib/dropdown-options';
import { fetchJudgePanelScoreStatuses } from '@/lib/judge-panel-score-status';
import { ScoreTrackingTable } from '@/components/judge/ScoreTrackingTable';
import { RubricReferenceSheet } from '@/components/judge/RubricReferenceSheet';
import VideoPlayer from '@/components/video/VideoPlayer';
import VerbalCritiqueRecorder, { type VerbalCritiqueHandle } from '@/components/judge/VerbalCritiqueRecorder';

interface FieldScore { field_id: string; points: number; notes: string; dropdown_option_id?: string | null; }
const sb = supabase as any;

const single = (value: any) => Array.isArray(value) ? value[0] : value;

const getAssignmentPanelAbbrev = (assignment: any): string | null => {
  const panel = single(assignment?.panel);
  const section = single(assignment?.section);
  const abbreviation = panel?.abbreviation || section?.default_panel_abbreviation || section?.abbreviation;
  return abbreviation ? String(abbreviation).toUpperCase() : null;
};

const getAssignmentPanelLabel = (assignment: any): string | null => {
  const panel = single(assignment?.panel);
  const section = single(assignment?.section);
  return panel?.name || section?.name || null;
};

const isAllPanelsAssignment = (assignment: any): boolean => !assignment?.panel_id && !assignment?.section_id;

export default function ScorePerformance() {
  const { submissionId } = useParams<{ submissionId: string }>();
  const [searchParams] = useSearchParams();
  const panelParam = searchParams.get('panel');
  const navigate = useNavigate();
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [fieldScores, setFieldScores] = useState<Record<string, FieldScore>>({});
  const [skillSelections, setSkillSelections] = useState<Record<string, string>>({}); // skill_id -> option_id
  const [deductionCounts, setDeductionCounts] = useState<Record<string, number>>({});
  const [deductionWarnings, setDeductionWarnings] = useState<Record<string, number>>({});
  const [comments, setComments] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [flagDialogOpen, setFlagDialogOpen] = useState(false);
  const [flagReason, setFlagReason] = useState('');
  const [invalidFields, setInvalidFields] = useState<Set<string>>(new Set());
  const [trackingOpen, setTrackingOpen] = useState(false);
  const headerRef = useRef<HTMLDivElement>(null);
  const critiqueRef = useRef<VerbalCritiqueHandle>(null);
  const [drawerTop, setDrawerTop] = useState(124);
  useSidebar();

  const { data: submission, isLoading: submissionLoading } = useQuery({
    queryKey: ['submission', submissionId],
    queryFn: async () => {
      const { data, error } = await supabase.from('video_submissions').select(`
        *, team:teams(id, name, gym_name, athletes_female, athletes_male, division_id, level_id,
          division:divisions(id, name, scoring_template_id, discipline_links:division_disciplines(discipline, scoring_template_id)), level:levels(name, level_number)),
        event:events(id, name, status, discipline, scoring_open_at, scoring_close_at, score_tracking_enabled, verbal_critiques_enabled)
      `).eq('id', submissionId!).maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: !!submissionId,
  });

  const OPEN_STATUSES = new Set(['open_for_capture', 'open_for_scoring']);
  const eventRow: any = (submission as any)?.event;
  const now = Date.now();
  const openAt = eventRow?.scoring_open_at ? new Date(eventRow.scoring_open_at).getTime() : null;
  const closeAt = eventRow?.scoring_close_at ? new Date(eventRow.scoring_close_at).getTime() : null;
  const withinWindow = (openAt == null || now >= openAt) && (closeAt == null || now <= closeAt);
  const eventOpenForScoring = OPEN_STATUSES.has(eventRow?.status) && withinWindow;

  // The judge's assignment for this submission determines which fields they see.
  const { data: allJudgeAssignments, isSuccess: assignmentsReady } = useQuery({
    queryKey: ['judge-assignments-for-submission', submission?.event_id, submission?.team_id, user?.id],
    enabled: !!submission?.event_id && !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('judge_assignments')
        .select(`
          panel_id,
          section_id,
          division_id,
          level_id,
          panel:judge_panels(id, abbreviation, name),
          section:scoring_sections(id, name, abbreviation, default_panel_abbreviation)
        `)
        .eq('event_id', submission!.event_id!)
        .eq('judge_user_id', user!.id);
      if (error) throw error;

      const team = (submission as any)?.team;
      return (data || []).filter((assignment: any) =>
        (!assignment.division_id || assignment.division_id === team?.division_id)
        && (!assignment.level_id || assignment.level_id === team?.level_id)
      );
    },
  });

  // When a judge holds several panel assignments for the same team, each panel
  // is scored separately: the queue links here with ?panel=<panel_id> and the
  // scoresheet is scoped to just that panel.
  const judgeAssignments = useMemo(() => {
    const all = allJudgeAssignments || [];
    if (!panelParam) return all;
    const scoped = all.filter((assignment: any) => assignment.panel_id === panelParam);
    return scoped.length > 0 ? scoped : all;
  }, [allJudgeAssignments, panelParam]);

  const assignedPanelId = useMemo(() => {
    const ids = [...new Set((judgeAssignments || []).map((assignment: any) => assignment.panel_id).filter(Boolean))];
    return ids.length === 1 ? ids[0] : null;
  }, [judgeAssignments]);

  const assignedPanelBadges = useMemo(() => {
    return [...new Map(
      (judgeAssignments || [])
        .map((assignment: any) => {
          if (isAllPanelsAssignment(assignment)) return ['all', 'All panels'];
          const abbreviation = getAssignmentPanelAbbrev(assignment);
          if (!abbreviation) return null;
          const label = getAssignmentPanelLabel(assignment);
          return [abbreviation, label ? `${abbreviation} · ${label}` : abbreviation];
        })
        .filter(Boolean) as [string, string][]
    ).values()];
  }, [judgeAssignments]);

  const divisionTemplateId: string | null = pickDivisionTemplateId(
    (submission as any)?.team?.division,
    (submission as any)?.event?.discipline
  );
  const { data: template, isLoading: templateLoading } = useQuery({
    queryKey: ['scoring-template-v2', divisionTemplateId, submission?.id],
    queryFn: async () => {
      const baseSelect = `
        *,
        sections:scoring_sections(*,
          fields:scoring_fields(*, options:scoring_field_options(*), panel_links:scoring_field_panels(*),
            skills:scoring_field_skills(*, options:scoring_field_skill_options(*))
          )),
        deduction_types:deduction_types(*)
      `;
      if (divisionTemplateId) {
        const { data, error } = await sb.from('scoring_templates').select(baseSelect).eq('id', divisionTemplateId).maybeSingle();
        if (error) throw error;
        if (data) return data;
      }
      const { data, error } = await sb.from('scoring_templates').select(baseSelect)
        .eq('is_default', true).order('created_at').limit(1).maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: !!submission,
  });

  const { data: existingScore, isSuccess: scoreReady, isFetching: scoreFetching } = useQuery({
    queryKey: ['existing-score', submissionId, user?.id, assignedPanelId],
    queryFn: async () => {
      let q = sb.from('scores').select(`*, details:score_details(*), deduction_items:score_deductions(*), skill_selections:score_skill_selections(*)`)
        .eq('submission_id', submissionId!).eq('judge_user_id', user!.id);
      if (assignedPanelId) q = q.eq('panel_id', assignedPanelId);
      const { data, error } = await q.order('created_at', { ascending: true });
      if (error) throw error;
      const rows = (data || []) as any[];
      if (assignedPanelId) return rows[0] || null;
      return rows.find((r: any) => !r.panel_id) || rows[0] || null;
    },
    enabled: !!submissionId && !!user && assignmentsReady,
  });

  const assignedPanelAbbrevs = useMemo(() => {
    return new Set(
      (judgeAssignments || [])
        .filter((assignment: any) => !assignment.section_id)
        .map((assignment: any) => getAssignmentPanelAbbrev(assignment))
        .filter(Boolean) as string[]
    );
  }, [judgeAssignments]);

  // Every panel the judge holds for this team, including panels reached through
  // a section assignment, so shared criteria tagged with the panel still appear.
  const fieldPanelScope = useMemo(() => {
    return new Set(
      (judgeAssignments || [])
        .map((assignment: any) => getAssignmentPanelAbbrev(assignment))
        .filter(Boolean) as string[]
    );
  }, [judgeAssignments]);

  const assignedSectionIds = useMemo(() => {
    return new Set(
      (judgeAssignments || [])
        .map((assignment: any) => assignment.section_id)
        .filter(Boolean) as string[]
    );
  }, [judgeAssignments]);

  const hasAllPanelsAssignment = useMemo(
    () => (judgeAssignments || []).some((assignment: any) => isAllPanelsAssignment(assignment)),
    [judgeAssignments]
  );

  const isSdAssigned = useMemo(
    () => assignedPanelAbbrevs.has('SD') && !hasAllPanelsAssignment,
    [assignedPanelAbbrevs, hasAllPanelsAssignment]
  );

  const visibleSections = useMemo(() => {
    if (!template?.sections) return [] as any[];
    // SD (Deductions) judges only enter deductions — no scoring criteria rows.
    if (isSdAssigned) return [] as any[];
    return [...(template.sections as any[])]
      .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0))
      .map((s: any) => {
        const fields = ((s.fields as any[]) || [])
          .filter((f: any) => isFieldVisibleToJudge(f, s.id, {
            allPanels: hasAllPanelsAssignment,
            sectionIds: assignedSectionIds,
            panelAbbrevs: fieldPanelScope,
          }))
          .sort((a: any, b: any) => (a.display_order ?? 0) - (b.display_order ?? 0));
        return { ...s, visibleFields: fields };
      }).filter((s: any) => s.visibleFields.length > 0);
  }, [template, fieldPanelScope, assignedSectionIds, hasAllPanelsAssignment, isSdAssigned]);

  const scoringScope = JSON.stringify([user?.id, submissionId, panelParam, assignedPanelId, template?.id,
    visibleSections.flatMap((s: any) => s.visibleFields.map((f: any) => f.id)),
    (template?.deduction_types || []).map((d: any) => d.id)]);
  const formReady = !!template && assignmentsReady && scoreReady;
  const hydrateFromServer = () => {
    if (!template) return;
    const allFields = visibleSections.flatMap((s: any) => s.visibleFields);
    if (existingScore) {
      const loaded: Record<string, FieldScore> = {};
      (existingScore.details || []).forEach((d: any) => {
        loaded[d.field_id] = { field_id: d.field_id, points: Number(d.points), notes: d.notes || '', dropdown_option_id: d.dropdown_option_id || null };
      });
      setFieldScores(loaded);
      const sel: Record<string, string> = {};
      (existingScore.skill_selections || []).forEach((s: any) => {
        sel[s.skill_id] = s.option_id;
      });
      setSkillSelections(sel);
      const dc: Record<string, number> = {};
      const dw: Record<string, number> = {};
      (existingScore.deduction_items || []).forEach((it: any) => {
        dc[it.deduction_type_id] = it.count || 0;
        dw[it.deduction_type_id] = it.warnings || 0;
      });
      setDeductionCounts(dc);
      setDeductionWarnings(dw);
      setComments(existingScore.comments || '');
    } else {
      const init: Record<string, FieldScore> = {};
      allFields.forEach((f: any) => { init[f.id] = { field_id: f.id, points: 0, notes: '' }; });
      setFieldScores(init);
      setSkillSelections({});
      const dc: Record<string, number> = {};
      const dw: Record<string, number> = {};
      (sortByDisplayOrder((template.deduction_types || []) as any[])).forEach((dt: any) => {
        dc[dt.id] = 0; dw[dt.id] = 0;
      });
      setDeductionCounts(dc);
      setDeductionWarnings(dw);
      setComments('');
    }
  };

  // Unsaved entries are mirrored to this device as they are typed, so a
  // reload, crash or outage never costs the judge their work.
  const draftState = useMemo(
    () => ({ fieldScores, skillSelections, deductionCounts, deductionWarnings, comments }),
    [fieldScores, skillSelections, deductionCounts, deductionWarnings, comments]
  );
  const backupKey = user?.id && submissionId ? scoreBackupKey(user.id, submissionId, assignedPanelId || panelParam) : null;
  const scoreEditable = eventOpenForScoring && existingScore?.status !== 'submitted' && existingScore?.status !== 'locked';
  const draftGuard = useScoreDraftGuard({
    storageKey: backupKey,
    enabled: formReady && scoreEditable,
    state: draftState,
    templateId: template?.id ?? null,
    baseUpdatedAt: existingScore?.updated_at ?? null,
  });
  const [restoredAt, setRestoredAt] = useState<string | null>(null);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const online = useOnlineStatus();

  const formHydrated = useScoreFormInitialization(scoringScope, formReady && !scoreFetching, () => {
    if (!template) return;
    hydrateFromServer();
    const backup = backupKey ? readScoreBackup(backupKey) : null;
    const restore = eventOpenForScoring && shouldRestoreScoreBackup(backup, {
      templateId: template.id,
      status: existingScore?.status ?? null,
      updatedAt: existingScore?.updated_at ?? null,
    });
    if (restore && backup) {
      setFieldScores(backup.state.fieldScores || {});
      setSkillSelections(backup.state.skillSelections || {});
      setDeductionCounts(backup.state.deductionCounts || {});
      setDeductionWarnings(backup.state.deductionWarnings || {});
      setComments(backup.state.comments || '');
      setRestoredAt(backup.savedAt);
      draftGuard.begin(true);
    } else {
      if (backup && backupKey && eventOpenForScoring) clearScoreBackup(backupKey);
      setRestoredAt(null);
      draftGuard.begin(false);
    }
  });

  const discardRestored = () => {
    draftGuard.clearBackup();
    hydrateFromServer();
    setRestoredAt(null);
    draftGuard.begin(false);
  };

  // Clear field-level validation errors when the visible scoring form changes.
  useEffect(() => {
    setInvalidFields(new Set());
  }, [scoringScope]);

  // Track the sticky header's bottom edge so the Score Tracking drawer starts
  // below it (layout top bar + scoring header).
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      setDrawerTop(Math.round(rect.top + rect.height));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);


  // For driver fields (difficulty_driver / execution_driver), derive field points from selected radio options
  const driverFieldsById = useMemo(() => {
    const map: Record<string, any> = {};
    visibleSections.forEach((s: any) => s.visibleFields.forEach((f: any) => {
      if (f.field_type === 'difficulty_driver' || f.field_type === 'execution_driver') map[f.id] = f;
    }));
    return map;
  }, [visibleSections]);

  // Fields whose current value is below the template minimum. This includes
  // untouched fields (they sit at 0), so submit is blocked until the judge
  // deliberately scores every field that has a minimum.
  const belowMinFields = useMemo(() => {
    const list: any[] = [];
    visibleSections.forEach((s: any) => s.visibleFields.forEach((f: any) => {
      if (f.field_type === 'dropdown') return;
      const min = Number(f.min_value ?? 0);
      if (!(min > 0)) return;
      const val = Number(fieldScores[f.id]?.points ?? 0);
      if (val < min) list.push(f);
    }));
    return list;
  }, [visibleSections, fieldScores]);

  useEffect(() => {
    const updates: Record<string, number> = {};
    Object.values(driverFieldsById).forEach((f: any) => {
      const sum = (f.skills || []).reduce((acc: number, sk: any) => {
        const optId = skillSelections[sk.id];
        if (!optId) return acc;
        const opt = (sk.options || []).find((o: any) => o.id === optId);
        return acc + (opt ? Number(opt.value) : 0);
      }, 0);
      if (f.field_type === 'execution_driver') {
        const start = Number(f.start_value ?? 0);
        updates[f.id] = Math.max(0, start - sum);
      } else {
        updates[f.id] = sum;
      }
    });
    if (Object.keys(updates).length === 0) return;
    setFieldScores(prev => {
      let changed = false;
      const next = { ...prev };
      for (const [fid, pts] of Object.entries(updates)) {
        const cur = prev[fid];
        if (!cur || Number(cur.points) !== pts) {
          next[fid] = { field_id: fid, points: pts, notes: cur?.notes || '' };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [skillSelections, driverFieldsById]);

  // Auto-generate a comments block from execution_driver selections.
  // Tracks the previously injected auto-text via a ref so it can be replaced
  // cleanly without leaving a visible marker in the textarea.
  const autoCommentsRef = useRef('');
  const playerWrapRef = useRef<HTMLDivElement>(null);
  const [replayKey, setReplayKey] = useState(0);
  useEffect(() => {
    const execFields = Object.values(driverFieldsById).filter(
      (f: any) => f.field_type === 'execution_driver'
    );
    const blocks: string[] = [];
    execFields.forEach((f: any) => {
      const lines: string[] = [];
      (f.skills || [])
        .slice()
        .sort((a: any, b: any) => (a.display_order ?? 0) - (b.display_order ?? 0))
        .forEach((sk: any) => {
          const optId = skillSelections[sk.id];
          if (!optId) return;
          const opt = (sk.options || []).find((o: any) => o.id === optId);
          if (!opt) return;
          const val = Number(opt.value);
          if (!val) return;
          lines.push(`${sk.name}: -${val}`);
        });
      if (lines.length > 0) {
        blocks.push(`${f.name}\n${lines.join('\n')}`);
      }
    });
    const newAuto = blocks.length > 0 ? blocks.join('\n\n') : '';
    setComments(prev => {
      const prevAuto = autoCommentsRef.current;
      let userPart = prev;
      if (prevAuto && prev.endsWith(prevAuto)) {
        userPart = prev.slice(0, prev.length - prevAuto.length).replace(/\n+$/, '');
      }
      const next = newAuto
        ? (userPart ? `${userPart}\n\n${newAuto}` : newAuto)
        : userPart;
      autoCommentsRef.current = newAuto;
      return next === prev ? prev : next;
    });
  }, [skillSelections, driverFieldsById]);

  const updateFieldScore = (id: string, points: number, dropdownOptionId: string | null = null) =>
    setFieldScores(prev => ({ ...prev, [id]: { ...prev[id], field_id: id, points, notes: prev[id]?.notes || '', dropdown_option_id: dropdownOptionId } }));
  const updateFieldNotes = (id: string, notes: string) =>
    setFieldScores(prev => ({ ...prev, [id]: { ...prev[id], field_id: id, points: prev[id]?.points || 0, notes } }));

  const calculateRawScore = () => {
    let total = 0;
    visibleSections.forEach((s: any) => s.visibleFields.forEach((f: any) => {
      total += Number(fieldScores[f.id]?.points || 0);
    }));
    return total;
  };
  const calculateTotalMax = () => {
    let total = 0;
    visibleSections.forEach((s: any) => s.visibleFields.forEach((f: any) => {
      total += Number(f.max_points || 0);
    }));
    return total;
  };
  const calculateTotalScore = () => {
    const dedTotal = calculateStructuredDeductions((template?.deduction_types || []) as any[], deductionCounts);
    const raw = calculateRawScore();
    const max = calculateTotalMax();
    const perfection = max > 0 ? (raw / max) * 100 - dedTotal : 0;
    return Math.max(0, perfection);
  };

  // Saving is written so it can be repeated safely: the score is looked up
  // fresh each attempt, every step is checked, and the score is only marked
  // submitted (and then read back) after all of its parts are stored.
  const saveAttempt = useRef(0);
  const performSave = async (args: { status: 'in_progress' | 'submitted'; needsReview?: boolean; reviewReason?: string | null }) => {
    const { status, needsReview = false, reviewReason = null } = args;
    if (!eventOpenForScoring) {
      throw new Error('This event is not open for scoring yet. The admin must release it before scores can be saved.');
    }
    if (status === 'submitted' && belowMinFields.length > 0) {
      throw new Error(`These fields are below their required minimum and must be scored before submitting: ${belowMinFields.map((f: any) => f.name).join(', ')}.`);
    }
    const attempt = saveAttempt.current++;
    const savedSerialized = draftGuard.serialized.current;
    setIsSaving(true);
    const must = async (request: PromiseLike<{ error: any }>) => {
      const { error } = await request;
      if (error) throw error;
    };

    let lookup = sb.from('scores').select('id, status, panel_id')
      .eq('submission_id', submissionId!).eq('judge_user_id', user!.id);
    if (assignedPanelId) lookup = lookup.eq('panel_id', assignedPanelId);
    const { data: found, error: findErr } = await lookup.order('created_at', { ascending: true });
    if (findErr) throw findErr;
    const foundRows = (found || []) as any[];
    const current = assignedPanelId
      ? foundRows[0] || null
      : foundRows.find((r: any) => !r.panel_id) || foundRows[0] || null;
    const alreadyFinal = !!current && (current.status === 'submitted' || current.status === 'locked');
    // A repeated attempt can find the submission already stored when only the
    // confirmation was lost; anything else that is final must not be changed.
    const finishedByEarlierAttempt = alreadyFinal && attempt > 0 && status === 'submitted' && current.status === 'submitted';
    if (alreadyFinal && !finishedByEarlierAttempt) {
      throw new Error('This score has already been submitted. Contact an admin to make changes.');
    }

    let scoreId: string | null = current?.id ?? null;
    if (!alreadyFinal) {
      const totalScore = calculateTotalScore();
      const dedTotal = calculateStructuredDeductions((template?.deduction_types || []) as any[], deductionCounts);
      if (scoreId) {
        await must(sb.from('scores').update({ total_score: totalScore, deductions: dedTotal, comments }).eq('id', scoreId));
      } else {
        const { data: newScore, error } = await sb.from('scores').insert([{
          submission_id: submissionId, judge_user_id: user!.id, template_id: template!.id,
          panel_id: assignedPanelId || null,
          total_score: totalScore, deductions: dedTotal, comments,
          status: 'in_progress', submitted_at: null,
        }]).select('id').single();
        if (error) throw error;
        scoreId = newScore.id;
      }

      const details = visibleSections.flatMap((s: any) => s.visibleFields)
        .map((field: any) => fieldScores[field.id])
        .filter(Boolean)
        .map((fs: FieldScore) => ({ score_id: scoreId, field_id: fs.field_id, points: fs.points, notes: fs.notes || null, dropdown_option_id: fs.dropdown_option_id || null }));
      await must(sb.from('score_details').delete().eq('score_id', scoreId));
      if (details.length) await must(sb.from('score_details').insert(details));

      const deds = Array.from(new Set<string>([...Object.keys(deductionCounts), ...Object.keys(deductionWarnings)]))
        .map((deduction_type_id) => ({
          score_id: scoreId,
          deduction_type_id,
          count: deductionCounts[deduction_type_id] || 0,
          warnings: deductionWarnings[deduction_type_id] || 0,
        }))
        .filter((d) => (d.count || 0) > 0 || (d.warnings || 0) > 0);
      await must(sb.from('score_deductions').delete().eq('score_id', scoreId));
      if (deds.length) await must(sb.from('score_deductions').insert(deds));

      const skSel = Object.entries(skillSelections)
        .filter(([, optId]) => !!optId)
        .map(([skill_id, option_id]) => ({ score_id: scoreId, skill_id, option_id }));
      await must(sb.from('score_skill_selections').delete().eq('score_id', scoreId));
      if (skSel.length) await must(sb.from('score_skill_selections').insert(skSel));

      // Last step: set the status, then read back what the portal stored.
      const reviewFields = status === 'submitted'
        ? { needs_review: needsReview, review_reason: needsReview ? reviewReason : null, reviewed_at: null, reviewed_by: null }
        : {};
      const { data: confirmed, error: statusErr } = await sb.from('scores').update({
        status,
        submitted_at: status === 'submitted' ? new Date().toISOString() : null,
        ...reviewFields,
      }).eq('id', scoreId).select('id, status').maybeSingle();
      if (statusErr) throw statusErr;
      if (!confirmed || confirmed.status !== status) throw unconfirmedSaveError();
      const { count, error: countErr } = await sb.from('score_details')
        .select('field_id', { count: 'exact', head: true }).eq('score_id', scoreId);
      if (countErr) throw countErr;
      if ((count ?? 0) !== details.length) throw unconfirmedSaveError();
    }

    if (scoreId && eventRow?.verbal_critiques_enabled) {
      await critiqueRef.current?.persist(scoreId, submissionId!);
    }
    return savedSerialized;
  };
  const performSaveRef = useRef(performSave);
  performSaveRef.current = performSave;

  const saveMutation = useMutation({
    mutationFn: (args: { status: 'in_progress' | 'submitted'; needsReview?: boolean; reviewReason?: string | null }) =>
      performSaveRef.current(args),
    // Connection problems are retried automatically; rule errors are not.
    retry: shouldRetrySave,
    retryDelay: saveRetryDelay,
    onSuccess: (savedSerialized, args) => {
      draftGuard.markSaved(savedSerialized);
      setRestoredAt(null);
      queryClient.invalidateQueries({ queryKey: ['existing-score'] });
      queryClient.invalidateQueries({ queryKey: ['judge-scores'] });
      queryClient.invalidateQueries({ queryKey: ['score-tracking'] });
      queryClient.invalidateQueries({ queryKey: ['judge-existing-scores'] });
      if (args.status === 'submitted') {
        draftGuard.clearBackup();
        toast({ title: args.needsReview ? 'Score submitted & flagged for review' : 'Score submitted!' });
        navigate('/judge/queue');
      } else toast({ title: 'Progress saved' });
    },
    onError: (e: any) => toast({ variant: 'destructive', title: 'Not saved', description: `${scoreSaveErrorMessage(e)} Your scores are kept on this device.` }),
    onSettled: () => setIsSaving(false),
  });
  const startSave = (args: { status: 'in_progress' | 'submitted'; needsReview?: boolean; reviewReason?: string | null }) => {
    saveAttempt.current = 0;
    saveMutation.mutate(args);
  };
  const resetSave = saveMutation.reset;
  useEffect(() => { resetSave(); }, [scoringScope, resetSave]);
  const saveState = saveMutation.isPaused ? 'paused'
    : saveMutation.isPending && saveMutation.failureCount > 0 ? 'retrying'
    : saveMutation.isError ? 'failed' : 'idle';

  // Detect a panel already completed by someone else (e.g. an admin in the Scoring Control Panel).
  const { data: scoredByOther } = useQuery({
    queryKey: ['panel-scored-by-other', submissionId, assignedPanelId, user?.id],
    enabled: !!submissionId && !!assignedPanelId && !!user,
    queryFn: async () => {
      const data = await fetchJudgePanelScoreStatuses(supabase, submissionId);
      return data.some((r) => r.submission_id === submissionId && r.panel_id === assignedPanelId
        && r.judge_user_id !== user?.id && (r.status === 'submitted' || r.status === 'locked'));
    },
  });

  const isLoading = submissionLoading || templateLoading || !formReady || !formHydrated;
  const isLocked = existingScore?.status === 'locked' || existingScore?.status === 'submitted' || !eventOpenForScoring || (existingScore?.status !== 'submitted' && !!scoredByOther);

  useEffect(() => {
    if (existingScore && (existingScore.status === 'submitted' || existingScore.status === 'locked')) {
      toast({
        title: 'Score already submitted',
        description: 'This score has already been submitted. Contact an admin to make changes.',
      });
      navigate('/judge/queue');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existingScore?.status]);

  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;
  }
  if (!submission) {
    return (
      <div className="p-8 text-center">
        <h1 className="text-2xl font-bold text-destructive">Submission not found</h1>
        <Button className="mt-4" onClick={() => navigate('/judge/queue')}>Back to Queue</Button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-muted/30">
      <div ref={headerRef} className="bg-background border-b sticky top-0 z-10">
        <div className="container mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Button variant="ghost" size="icon" aria-label="Back to queue" onClick={() => {
              if (draftGuard.dirty && !isLocked) setLeaveConfirmOpen(true);
              else navigate('/judge/queue');
            }}>
              <ArrowLeft className="w-5 h-5" />
            </Button>
            <div>
              <h1 className="font-bold text-lg">{submission.team?.name}</h1>
              <p className="text-sm text-muted-foreground">
                {submission.team?.gym_name} • {submission.team?.division?.name} • Level {submission.team?.level?.level_number}
              </p>
            </div>
            {assignedPanelBadges.map((panel) => (
              <Badge key={panel} variant="outline" className="ml-2">Panel: {panel}</Badge>
            ))}
            {existingScore?.status === 'in_progress' && (
              <Badge variant="outline" className="ml-2 bg-primary/10 text-primary border-primary/20">
                Draft saved{existingScore?.updated_at ? ` • ${new Date(existingScore.updated_at).toLocaleString()}` : ''}
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-2">
            <RubricReferenceSheet eventId={submission.event_id}
              divisionId={(submission.team as any)?.division_id}
              levelId={(submission.team as any)?.level_id} />
            {!isLocked && (
              <>
                <Button variant="outline" onClick={() => startSave({ status: 'in_progress' })} disabled={isSaving || invalidFields.size > 0}>
                  {isSaving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}
                  Save Draft
                </Button>
                <Button onClick={() => startSave({ status: 'submitted' })} disabled={isSaving || invalidFields.size > 0 || belowMinFields.length > 0}>
                  {isSaving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Send className="w-4 h-4 mr-2" />}
                  Submit Score
                </Button>
                <Button
                  variant="outline"
                  className="border-warning text-warning hover:bg-warning/10 hover:text-warning"
                  onClick={() => { setFlagReason(''); setFlagDialogOpen(true); }}
                  disabled={isSaving || invalidFields.size > 0 || belowMinFields.length > 0}
                >
                  <Flag className="w-4 h-4 mr-2" />
                  Submit & Flag
                </Button>
                {(invalidFields.size > 0 || belowMinFields.length > 0) && (
                  <span className="text-xs text-destructive font-medium">
                    {invalidFields.size > 0 && `${invalidFields.size} score${invalidFields.size === 1 ? '' : 's'} out of range — fix before submitting.`}
                    {invalidFields.size > 0 && belowMinFields.length > 0 && ' '}
                    {belowMinFields.length > 0 && `${belowMinFields.length} field${belowMinFields.length === 1 ? '' : 's'} below required minimum — score ${belowMinFields.length === 1 ? 'it' : 'them'} before submitting.`}
                  </span>
                )}
              </>
            )}
            {existingScore?.status !== 'submitted' && existingScore?.status !== 'locked' && scoredByOther && <span className="px-3 py-1 bg-muted rounded-full text-sm font-medium">Already scored by an admin</span>}
            {existingScore?.status === 'locked' && <span className="px-3 py-1 bg-muted rounded-full text-sm font-medium">Score Locked</span>}
            {!eventOpenForScoring && existingScore?.status !== 'locked' && (
              <span className="px-3 py-1 bg-warning/10 text-warning rounded-full text-sm font-medium">Event not open for scoring</span>
            )}
          </div>
        </div>
        {!isLocked && (
          <ScoreSaveStatus
            className="container mx-auto px-4 pb-3"
            state={saveState}
            online={online}
            dirty={draftGuard.dirty}
            deviceBackup
            errorMessage={saveMutation.isError ? scoreSaveErrorMessage(saveMutation.error) : null}
            restoredAt={restoredAt}
            onRetry={() => { if (saveMutation.variables) startSave(saveMutation.variables); }}
            onDiscardRestored={discardRestored}
          />
        )}
      </div>

      {/* Score Tracking: collapsible left drawer that overlays the scoring window */}
      {eventRow?.score_tracking_enabled && submission?.event_id && !isSdAssigned && (
        <>
          {!trackingOpen && (
            <button
              type="button"
              onClick={() => setTrackingOpen(true)}
              aria-label="Open score tracking"
              className="fixed z-20 flex flex-col items-center gap-1.5 rounded-l-md border border-r-0 bg-background px-1.5 py-3 shadow-sm hover:bg-muted"
              style={{ top: drawerTop + 16, right: 0 }}
            >
              <ChevronLeft className="h-4 w-4 text-muted-foreground" />
              <span
                className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground"
                style={{ writingMode: 'vertical-rl' }}
              >
                Score Tracking
              </span>
            </button>
          )}
          {trackingOpen && (
            <div
              className="fixed z-20 flex w-[1100px] max-w-[96vw] flex-col overflow-hidden border-l bg-background shadow-xl"
              style={{ top: drawerTop, bottom: 0, right: 0 }}
            >
              <div className="flex-1 overflow-y-auto p-4">
                <ScoreTrackingTable
                  embedded
                  onClose={() => setTrackingOpen(false)}
                  eventId={submission.event_id}
                  discipline={eventRow?.discipline}
                  panelId={assignedPanelId}
                  currentSubmissionId={submissionId!}
                />
              </div>
            </div>
          )}
        </>
      )}

      <div className="container mx-auto px-4 py-6 space-y-6">
        {/* Team info band */}
        <Card>
          <CardContent className="py-4 flex flex-wrap gap-x-10 gap-y-3 text-sm">
            <div><span className="text-muted-foreground">Team</span><p className="font-medium">{submission.team?.name}</p></div>
            <div><span className="text-muted-foreground">Gym</span><p className="font-medium">{submission.team?.gym_name}</p></div>
            <div><span className="text-muted-foreground">Event</span><p className="font-medium">{submission.event?.name}</p></div>
            <div><span className="text-muted-foreground">Division</span><p className="font-medium">{submission.team?.division?.name}</p></div>
            <div><span className="text-muted-foreground">Level</span><p className="font-medium">Level {submission.team?.level?.level_number}</p></div>
            <div><span className="text-muted-foreground">Athletes</span><p className="font-medium">{(submission.team?.athletes_female ?? 0) + (submission.team?.athletes_male ?? 0)} <span className="text-muted-foreground font-normal">({submission.team?.athletes_female ?? 0}F / {submission.team?.athletes_male ?? 0}M)</span></p></div>
          </CardContent>
        </Card>

        {/* Video (left) + scores (right column) */}
        <div className="grid gap-6 lg:grid-cols-[11fr_9fr] lg:items-stretch">
          <div className="min-w-0">
            <Card>
            <CardContent className="p-0">
              <div className="aspect-video bg-black rounded-t-lg flex items-center justify-center">
                {submission.video_url ? (
                  <div className="w-full h-full" ref={playerWrapRef}>
                    <VideoPlayer key={replayKey} url={submission.video_url} thumbnailUrl={submission.thumbnail_url} status={submission.status} submissionId={submission.id} />
                  </div>
                ) : (
                  <div className="text-white/50 text-center">
                    <Play className="w-16 h-16 mx-auto mb-2" /><p>Video not available</p>
                  </div>
                )}
              </div>
              <div className="p-4 flex items-center justify-between">
                <div className="text-sm text-muted-foreground">
                  {submission.duration_seconds
                    ? `${Math.floor(submission.duration_seconds / 60)}:${(submission.duration_seconds % 60).toString().padStart(2, '0')}`
                    : 'Duration unknown'}
                </div>
                <Button variant="outline" size="sm" disabled={!submission.video_url} onClick={() => {
                  const v = playerWrapRef.current?.querySelector('video');
                  if (v) { v.currentTime = 0; void v.play().catch(() => {}); }
                  else setReplayKey((k) => k + 1);
                }}><RotateCcw className="w-4 h-4 mr-1" /> Replay</Button>
              </div>
            </CardContent>
          </Card>
          </div>

          {/* Scores column */}
          <div className="relative min-w-0 lg:min-h-0" aria-label="Current team scoring">
            <div className="space-y-4 lg:absolute lg:inset-0 lg:overflow-y-auto lg:pr-1">

            {visibleSections.length === 0 && !isSdAssigned ? (
              <Card>
                <CardContent className="py-12 text-center text-muted-foreground">
                  <p>No scoring fields available for your panel.</p>
                </CardContent>
              </Card>
            ) : (
              <>
                {visibleSections.map((section: any) => (
                  <Card key={section.id}>
                    <CardHeader className="py-3 pb-2">
                      <CardTitle className="text-base flex items-center gap-2">
                        <Badge variant="outline">{section.abbreviation}</Badge>
                        {section.name}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {section.visibleFields.map((f: any) => (
                        <div key={f.id} className="space-y-2 border-b last:border-0 pb-3 last:pb-0">
                          <div className="flex justify-between items-baseline">
                            <div>
                              <p className="font-medium text-sm flex items-center gap-2">
                                {f.name}
                                {template?.show_score_type_tags !== false && f.score_type && (
                                  <Badge
                                    variant="outline"
                                    className={`text-[10px] px-1.5 py-0 font-normal ${f.score_type === 'difficulty' ? 'border-primary/50 text-primary' : 'border-amber-500/50 text-amber-600 dark:text-amber-400'}`}
                                  >
                                    {f.score_type === 'difficulty' ? 'Difficulty' : 'Execution'}
                                  </Badge>
                                )}
                              </p>
                              {f.description && <p className="text-xs text-muted-foreground">{f.description}</p>}
                              {f.field_type === 'execution_driver' && (
                                <p className="text-xs text-muted-foreground">
                                  Start: {Number(f.start_value ?? 0).toFixed(2)}
                                </p>
                              )}
                            </div>
                            <div className="text-right">
                              {(f.field_type === 'difficulty_driver' || f.field_type === 'execution_driver') && (
                                <span className="text-sm font-semibold mr-2">{Number(fieldScores[f.id]?.points || 0).toFixed(2)}</span>
                              )}
                              <span className="text-xs text-muted-foreground">
                                {Number(f.min_value ?? 0) > 0
                                  ? `range ${Number(f.min_value).toFixed(2)} – ${Number(f.max_points).toFixed(2)}`
                                  : `max ${Number(f.max_points).toFixed(2)}`}
                              </span>
                            </div>
                          </div>
                          {f.field_type === 'dropdown' ? (() => {
                            const opts = (f.options || [])
                              .slice()
                              .sort((a: any, b: any) => (a.display_order ?? 0) - (b.display_order ?? 0));
                            const currentPoints = fieldScores[f.id]?.points;
                            const selectedOpt = resolveSelectedDropdownOption(opts, currentPoints, fieldScores[f.id]?.dropdown_option_id);
                            const hasUnmatchedSavedPoints = currentPoints !== undefined && currentPoints !== null && !selectedOpt;
                            return (
                              <Select
                                value={selectedOpt?.id ?? undefined}
                                onValueChange={(optId) => {
                                  const picked = opts.find((o: any) => o.id === optId);
                                  if (picked) updateFieldScore(f.id, dropdownOptionPoints(picked), picked.id);
                                }}
                                disabled={isLocked}
                              >
                                <SelectTrigger><SelectValue placeholder={hasUnmatchedSavedPoints ? `Saved score: ${Number(currentPoints).toFixed(2)}` : "Choose..."} /></SelectTrigger>
                                <SelectContent>
                                  {opts.map((opt: any) => (
                                    <SelectItem key={opt.id} value={opt.id}>
                                      {opt.label} ({dropdownOptionPoints(opt)})
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            );
                          })() : (f.field_type === 'difficulty_driver' || f.field_type === 'execution_driver') ? (
                            <div className="space-y-3">
                              {(f.skills || [])
                                .slice()
                                .sort((a: any, b: any) => (a.display_order ?? 0) - (b.display_order ?? 0))
                                .map((sk: any) => {
                                  const opts = (sk.options || [])
                                    .slice()
                                    .sort((a: any, b: any) => (a.display_order ?? 0) - (b.display_order ?? 0));
                                  const selected = skillSelections[sk.id];
                                  const isExec = f.field_type === 'execution_driver';
                                  return (
                                    <div key={sk.id} className="rounded-md border p-2">
                                      <p className="text-xs font-medium mb-2">{sk.name}</p>
                                      <RadioGroup
                                        value={selected || '__none__'}
                                        onValueChange={(val) => setSkillSelections(prev => {
                                          const next = { ...prev };
                                          if (val === '__none__') delete next[sk.id];
                                          else next[sk.id] = val;
                                          return next;
                                        })}
                                        disabled={isLocked}
                                        className="flex flex-wrap gap-3"
                                      >
                                        {isExec && (
                                          <label
                                            htmlFor={`sk-${sk.id}-none`}
                                            className="flex items-center gap-1.5 text-xs cursor-pointer"
                                          >
                                            <RadioGroupItem id={`sk-${sk.id}-none`} value="__none__" />
                                            <span>None</span>
                                          </label>
                                        )}
                                        {opts.map((opt: any) => (
                                          <label
                                            key={opt.id}
                                            htmlFor={`sk-${sk.id}-${opt.id}`}
                                            className="flex items-center gap-1.5 text-xs cursor-pointer"
                                          >
                                            <RadioGroupItem id={`sk-${sk.id}-${opt.id}`} value={opt.id} />
                                            <span>{opt.label}</span>
                                            <span className="text-muted-foreground">
                                              ({isExec ? '−' : ''}{Number(opt.value)})
                                            </span>
                                          </label>
                                        ))}
                                      </RadioGroup>
                                    </div>
                                  );
                                })}
                            </div>
                          ) : (
                            <ScoreInput
                              value={fieldScores[f.id]?.points || 0}
                              onChange={(v) => updateFieldScore(f.id, v)}
                              min={Number(f.min_value ?? 0)}
                              max={Number(f.max_value)}
                              step={Number(f.step) || 0.25}
                              disabled={isLocked}
                              label={f.name || 'Score'}
                              onError={(hasError) => {
                                setInvalidFields(prev => {
                                  const next = new Set(prev);
                                  if (hasError) next.add(f.id);
                                  else next.delete(f.id);
                                  return next;
                                });
                              }}
                            />
                          )}
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                ))}

                {isSdAssigned && template?.deduction_types && template.deduction_types.length > 0 && (
                  <Card>
                    <CardHeader className="pb-2"><CardTitle className="text-base text-destructive">Deductions</CardTitle></CardHeader>
                    <CardContent className="space-y-2">
                      {sortByDisplayOrder(template.deduction_types as any[]).map((dt: any) => (
                        <div key={dt.id} className="flex items-center justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium truncate">{dt.name}</p>
                            <p className="text-xs text-muted-foreground">{Number(dt.points).toFixed(2)} each</p>
                          </div>
                          <div className="flex items-end gap-2">
                            <div className="flex flex-col items-center">
                              <span className="text-[10px] uppercase text-muted-foreground">Count</span>
                              <Input type="number" min={0} step={1}
                                value={deductionCounts[dt.id] || 0}
                                onChange={(e) => setDeductionCounts(prev => ({ ...prev, [dt.id]: Math.max(0, parseInt(e.target.value || '0', 10) || 0) }))}
                                className="w-16" disabled={isLocked} />
                            </div>
                            <div className="flex flex-col items-center">
                              <span className="text-[10px] uppercase text-muted-foreground">Warnings</span>
                              <Input type="number" min={0} step={1}
                                value={deductionWarnings[dt.id] || 0}
                                onChange={(e) => setDeductionWarnings(prev => ({ ...prev, [dt.id]: Math.max(0, parseInt(e.target.value || '0', 10) || 0) }))}
                                className="w-16" disabled={isLocked} />
                            </div>
                          </div>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                )}

                <Card className="border-2 border-primary">
                  <CardContent className="py-4 space-y-2">
                    {isSdAssigned && (
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-lg">Total Deductions</span>
                        <span className="text-3xl font-bold text-destructive">
                          {calculateStructuredDeductions((template?.deduction_types || []) as any[], deductionCounts).toFixed(2)}
                        </span>
                      </div>
                    )}
                    {!isSdAssigned && (
                      <div className="flex items-center justify-between pt-2 border-t">
                        <span className="font-semibold text-lg">Total Points</span>
                        <span className="text-3xl font-bold text-primary">{calculateRawScore().toFixed(2)} / {calculateTotalMax().toFixed(2)}</span>
                      </div>
                    )}
                  </CardContent>
                </Card>

              </>
            )}
            </div>
          </div>
        </div>

        {/* Comments full width */}
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Judge Comments</CardTitle></CardHeader>
          <CardContent>
            <FormattedCommentField
              placeholder="Overall feedback..."
              value={comments}
              onChange={setComments}
              rows={6}
              disabled={isLocked}
            />
          </CardContent>
        </Card>
        {eventRow?.verbal_critiques_enabled && (
          <VerbalCritiqueRecorder ref={critiqueRef} scoreId={existingScore?.id ?? null} disabled={isLocked} />
        )}
      </div>

      <AlertDialog open={leaveConfirmOpen} onOpenChange={setLeaveConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
            <AlertDialogDescription>
              These scores are not saved to the portal yet. They are kept on this device and will be restored when you
              reopen this team here, but nobody else can see them until you save.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Stay and save</AlertDialogCancel>
            <AlertDialogAction onClick={() => navigate('/judge/queue')}>Leave</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={flagDialogOpen} onOpenChange={setFlagDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Flag className="w-4 h-4 text-warning" /> Flag score for review</DialogTitle>
            <DialogDescription>
              Submit this score and flag it for admin review. Please explain why this score needs a second look.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="flag-reason">Reason for flag</Label>
            <Textarea
              id="flag-reason"
              value={flagReason}
              onChange={(e) => setFlagReason(e.target.value)}
              placeholder="e.g. Unclear performance, possible deduction, scoring uncertainty..."
              rows={4}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFlagDialogOpen(false)} disabled={isSaving}>Cancel</Button>
            <Button
              onClick={() => {
                if (!flagReason.trim()) {
                  toast({ variant: 'destructive', title: 'Reason required', description: 'Please describe why this score needs review.' });
                  return;
                }
                if (invalidFields.size > 0) {
                  toast({ variant: 'destructive', title: 'Scores out of range', description: 'Please fix all scores outside the allowed range before submitting.' });
                  return;
                }
                if (belowMinFields.length > 0) {
                  toast({ variant: 'destructive', title: 'Fields below minimum', description: `Score these fields before submitting: ${belowMinFields.map((f: any) => f.name).join(', ')}.` });
                  return;
                }
                setFlagDialogOpen(false);
                startSave({ status: 'submitted', needsReview: true, reviewReason: flagReason.trim() });
              }}
              disabled={isSaving || !flagReason.trim() || invalidFields.size > 0 || belowMinFields.length > 0}
              className="bg-warning text-warning-foreground hover:bg-warning/90"
            >
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Flag className="w-4 h-4 mr-2" />}
              Submit & Flag
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );

}
