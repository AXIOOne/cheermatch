import { useEffect, useMemo, useState } from 'react';
import { buildDivisionReports } from '@/lib/division-reports';
import { useParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { DropboxExportDialog } from '@/components/admin/DropboxExportDialog';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger } from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { ArrowLeft, Loader2, BarChart3, CheckCircle, Clock, Settings, Send, AlertCircle, ClipboardList, Eye, Download, MoreHorizontal, Link2, CloudUpload } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import AssignPanelsDialog from '@/components/admin/AssignPanelsDialog';
import { GenerateReviewLink } from '@/components/admin/GenerateReviewLink';
import SubmissionScoringDialog from '@/components/admin/SubmissionScoringDialog';
import { downloadSubmissionScoresheet, generateSubmissionScoresheetBytes } from '@/lib/download-submission-scoresheet';
import { downloadPdf } from '@/lib/scoresheet-pdf';
import { panelsForTemplate, pickDivisionTemplateId } from '@/lib/scoring';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { canSendAll, canRetryInterruptedSend, scoresheetReviewed, shouldSendUnsent, sendUnsentSequentially, type Delivery } from '../../../supabase/functions/_shared/scoresheet-delivery';


interface JudgePanel {
  id: string;
  name: string;
  abbreviation: string;
  display_order: number;
}

interface Score {
  id: string;
  status: string;
  total_score: number | null;
  panel_id: string | null;
  judge_user_id: string;
  needs_review?: boolean;
  reviewed_at?: string | null;
  review_reason?: string | null;
}

interface Submission {
  id: string;
  status: string;
  team: {
    id: string;
    name: string;
    gym_name: string;
    coach_user_id: string;
    division: {
      id: string;
      name: string;
      scoring_template_id?: string | null;
      discipline_links?: { discipline: string; scoring_template_id: string | null }[] | null;
    } | null;
    level: { id: string; name: string } | null;
  } | null;
  scores: Score[];
}

export default function EventScoring() {
  const { eventId } = useParams<{ eventId: string }>();
  const [isPanelsDialogOpen, setIsPanelsDialogOpen] = useState(false);
  const [sendingScoreFor, setSendingScoreFor] = useState<string | null>(null);
  const [downloadingPdfFor, setDownloadingPdfFor] = useState<string | null>(null);
  const [scoringSubmissionId, setScoringSubmissionId] = useState<string | null>(null);
  const [scoringPanelId, setScoringPanelId] = useState<string | null>(null);
  const [linkFor, setLinkFor] = useState<{ id: string; teamName: string } | null>(null);
  const [confirmSendFor, setConfirmSendFor] = useState<{ id: string; teamName: string; retry: boolean } | null>(null);
  const [previewFor, setPreviewFor] = useState<{ id: string; teamName: string } | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewBytes, setPreviewBytes] = useState<Uint8Array | null>(null);
  const [previewFileName, setPreviewFileName] = useState<string>('scoresheet.pdf');
  const [previewLoading, setPreviewLoading] = useState(false);
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [dropboxOpen, setDropboxOpen] = useState(false);
  const [confirmBulkSend, setConfirmBulkSend] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number; failed: number } | null>(null);
  const [bulkSending, setBulkSending] = useState(false);
  const [confirmReports, setConfirmReports] = useState<false | 'send' | 'sample'>(false);
  const [reportsProgress, setReportsProgress] = useState<string | null>(null);
  const [emailStatusError, setEmailStatusError] = useState<string | null>(null);

  const { data: event, isLoading: eventLoading } = useQuery({
    queryKey: ['event', eventId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('events')
        .select('*')
        .eq('id', eventId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const { data: panels, isLoading: panelsLoading } = useQuery({
    queryKey: ['judge-panels', eventId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('judge_panels')
        .select('*')
        .eq('event_id', eventId)
        .order('display_order');
      if (error) throw error;
      return data as JudgePanel[];
    },
  });

  const { data: submissions, isLoading: submissionsLoading } = useQuery({
    queryKey: ['event-submissions-scoring', eventId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('video_submissions')
        .select(`
          id,
          status,
          team:teams(
            id, 
            name, 
            gym_name,
            coach_user_id,
            division:divisions(id, name, scoring_template_id, discipline_links:division_disciplines(discipline, scoring_template_id)),
            level:levels(id, name)
          ),
          scores:scores(id, status, total_score, panel_id, judge_user_id, needs_review, reviewed_at, review_reason)
        `)
        .eq('event_id', eventId)
        .is('archived_at', null)
        .not('team_id', 'is', null)
        .order('created_at', { ascending: false });
      if (error) throw error;
      // A deleted registration leaves its video submission intact, but the
      // joined team is null. Never expose those detached videos for scoring.
      return (data || []).filter((submission) => submission.team !== null) as Submission[];
    },
  });

  // Map judge_user_id -> panel_id for this event so we can resolve scores whose
  // panel_id is null (older rows from before section assignments were panel-linked).
  const { data: judgePanelByUser } = useQuery({
    queryKey: ['event-judge-panel-map', eventId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('judge_assignments')
        .select('judge_user_id, panel_id')
        .eq('event_id', eventId)
        .not('panel_id', 'is', null);
      if (error) throw error;
      const map: Record<string, string> = {};
      (data || []).forEach((a: any) => {
        if (a.judge_user_id && a.panel_id) map[a.judge_user_id] = a.panel_id;
      });
      return map;
    },
    enabled: !!eventId,
  });

  const resolveScorePanelId = (score: Score): string | null =>
    score.panel_id ?? judgePanelByUser?.[score.judge_user_id] ?? null;

  // Templates used by the event's submissions, with each field's panel tags, so
  // panels that have nothing to score in a submission's template can be hidden.
  const submissionTemplateIds = useMemo(() => {
    const ids = new Set<string>();
    (submissions || []).forEach((s) => {
      const tid = pickDivisionTemplateId(s.team?.division, event?.discipline);
      if (tid) ids.add(tid);
    });
    return [...ids];
  }, [submissions, event?.discipline]);

  const { data: templates } = useQuery({
    queryKey: ['event-scoring-templates', submissionTemplateIds.join(',')],
    enabled: submissionTemplateIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('scoring_templates')
        .select('id, sections:scoring_sections(id, fields:scoring_fields(id, panel_links:scoring_field_panels(panel_abbreviation)))')
        .in('id', submissionTemplateIds);
      if (error) throw error;
      return data || [];
    },
  });

  const templateById = useMemo(
    () => new Map((templates || []).map((t: any) => [t.id, t])),
    [templates]
  );

  // Panels relevant to a submission: only those with fields in its template
  // (SD is always kept). Falls back to all panels while templates load.
  const relevantPanels = (submission: Submission): JudgePanel[] => {
    if (!panels) return [];
    const tid = pickDivisionTemplateId(submission.team?.division, event?.discipline);
    const template = tid ? templateById.get(tid) : null;
    return panelsForTemplate(template, panels);
  };

  const { data: coachProfiles } = useQuery({
    queryKey: ['coach-profiles', eventId],
    queryFn: async () => {
      if (!submissions) return {};
      const coachIds = [...new Set(submissions.map(s => s.team?.coach_user_id).filter(Boolean))];
      if (coachIds.length === 0) return {};
      
      const { data, error } = await supabase
        .from('profiles')
        .select('user_id, email, full_name')
        .in('user_id', coachIds);
      if (error) throw error;
      
      return data.reduce((acc, p) => {
        acc[p.user_id] = p;
        return acc;
      }, {} as Record<string, { email: string; full_name: string | null }>);
    },
    enabled: !!submissions && submissions.length > 0,
  });

  // Submission numbers stay fixed to creation order; the table itself is always
  // grouped by division so teams in the same division appear together.
  const { sortedSubmissions, subNumberById } = useMemo(() => {
    const list = submissions || [];
    const numbers = new Map<string, number>();
    list.forEach((s, i) => numbers.set(s.id, i + 1));
    const sorted = [...list].sort((a, b) => {
      const divA = a.team?.division?.name || '—';
      const divB = b.team?.division?.name || '—';
      if (divA !== divB) return divA.localeCompare(divB);
      return (numbers.get(a.id) || 0) - (numbers.get(b.id) || 0);
    });
    return { sortedSubmissions: sorted, subNumberById: numbers };
  }, [submissions]);

  const sendScoresheet = async (submissionId: string, onlyUnsent = false, retryInterrupted = false) => {
    const { data, error } = await supabase.functions.invoke('send-scoresheet-email', {
      body: { submissionId, appUrl: window.location.origin, ...(onlyUnsent ? { onlyUnsent: true, bulkEventId: eventId } : {}), ...(retryInterrupted ? { retryInterrupted: true } : {}) },
    });
    if (error) {
      let message = error.message;
      if (error instanceof FunctionsHttpError) {
        const details = await error.context.json().catch(() => null);
        message = details?.error || message;
      }
      throw new Error(message);
    }
    if (!data?.success) throw new Error(data?.error || 'Email was not accepted');
    return data;
  };

  const sendScoreSheetMutation = useMutation({
    mutationFn: async ({ id, retry }: { id: string; retry: boolean }) => {
      return sendScoresheet(id, false, retry);
    },
    onSuccess: () => {
      toast({ title: 'Scoresheet accepted for sending' });
      queryClient.invalidateQueries({ queryKey: ['scoresheet-sent'] });
      setSendingScoreFor(null);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['scoresheet-deliveries', eventId] });
      queryClient.invalidateQueries({ queryKey: ['scoresheet-sent'] });
    },
    onError: (error: any) => {
      toast({ 
        variant: 'destructive', 
        title: 'Failed to send score sheet', 
        description: error.message 
      });
      setSendingScoreFor(null);
    },
  });

  const handleConfirmSend = () => {
    if (!confirmSendFor) return;
    const { id, retry } = confirmSendFor;
    setSendingScoreFor(id);
    setConfirmSendFor(null);
    sendScoreSheetMutation.mutate({ id, retry });
  };

  const handleDownloadPdf = async (submissionId: string) => {
    setDownloadingPdfFor(submissionId);
    try {
      await downloadSubmissionScoresheet(submissionId);
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'PDF failed', description: err.message });
    } finally {
      setDownloadingPdfFor(null);
    }
  };

  // Generate preview PDF when previewFor changes
  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;
    if (!previewFor) {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
      setPreviewBytes(null);
      return;
    }
    setPreviewLoading(true);
    setPreviewUrl(null);
    setPreviewBytes(null);
    generateSubmissionScoresheetBytes(previewFor.id, { includeAllScores: true })
      .then(({ bytes, fileName }) => {
        if (cancelled) return;
        const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
        createdUrl = URL.createObjectURL(blob);
        setPreviewBytes(bytes);
        setPreviewFileName(fileName);
        setPreviewUrl(createdUrl);
      })
      .catch((err: any) => {
        if (cancelled) return;
        toast({ variant: 'destructive', title: 'Preview failed', description: err.message });
        setPreviewFor(null);
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });
    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewFor?.id]);


  const isLoading = eventLoading || panelsLoading || submissionsLoading;

  // Find the score for a submission belonging to a given panel, resolving by
  // judge_assignment when the score row has no panel_id of its own.
  const findScoreForPanel = (submission: Submission, panelId: string): Score | undefined =>
    submission.scores.find(s => resolveScorePanelId(s) === panelId);

  // Calculate stats
  const stats = {
    total: submissions?.length || 0,
    fullyScored: submissions?.filter(s => {
      const rp = relevantPanels(s);
      if (rp.length === 0) return false;
      return rp.every(p => {
        const sc = findScoreForPanel(s, p.id);
        return sc?.status === 'submitted';
      });
    }).length || 0,
    needsReview: submissions?.filter(s =>
      s.scores.some(sc => sc.needs_review && !sc.reviewed_at)
    ).length || 0,
    pending: submissions?.filter(s => {
      const rp = relevantPanels(s);
      if (rp.length === 0) return s.scores.length === 0;
      return !rp.every(p => {
        const sc = findScoreForPanel(s, p.id);
        return sc?.status === 'submitted';
      });
    }).length || 0,
  };

  // Only a successful scoresheet send creates a receipt; review links are unrelated.
  const { data: sentSubmissionIds } = useQuery({
    queryKey: ['scoresheet-sent', eventId, (submissions || []).map(s => s.id).join(',')],
    enabled: !!submissions && submissions.length > 0,
    queryFn: async () => {
      const ids = (submissions || []).map(s => s.id);
      const { data, error } = await supabase
        .from('scoresheet_email_receipts')
        .select('submission_id')
        .in('submission_id', ids);
      if (error) throw error;
      return new Set((data || []).map(r => r.submission_id as string));
    },
  });

  const { data: deliveries, isSuccess: deliveryReady, error: deliveryLoadError } = useQuery({
    queryKey: ['scoresheet-deliveries', eventId, (submissions || []).map(s => s.id).join(',')],
    enabled: !!submissions?.length,
    refetchInterval: 5000,
    queryFn: async () => {
      const { data, error } = await supabase.from('scoresheet_email_deliveries').select('*')
        .in('submission_id', (submissions || []).map(s => s.id));
      if (error) throw error;
      return new Map((data || []).map(row => [row.submission_id, row as Delivery]));
    },
  });

  useEffect(() => {
    if (!eventId || !submissions?.length) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      const { data, error } = await supabase.functions.invoke('scoresheet-email-status', { body: { eventId } });
      if (cancelled) return;
      setEmailStatusError(error ? 'Email delivery status could not be checked. Last confirmed statuses are shown.' : data?.checkError || null);
      queryClient.invalidateQueries({ queryKey: ['scoresheet-deliveries', eventId] });
      timer = setTimeout(refresh, 15000);
    };
    void refresh();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [eventId, submissions?.length, queryClient]);

  // Get panel scoring status for a submission
  const getPanelStatus = (
    submission: Submission,
    panelId: string
  ): 'pending' | 'in_progress' | 'submitted' | 'needs_review' | 'reviewed' => {
    const score = findScoreForPanel(submission, panelId);
    if (!score) return 'pending';
    if (score.reviewed_at) return 'reviewed';
    if (score.needs_review) return 'needs_review';
    return score.status as 'pending' | 'in_progress' | 'submitted';
  };

  // Get overall scoring status text
  const getOverallStatus = (
    submission: Submission,
  ): { text: string; allComplete: boolean; allReviewed: boolean; needsReview: boolean; hasDraft: boolean } => {
    const needsReview = submission.scores.some(s => s.needs_review && !s.reviewed_at);
    const hasDraft = submission.scores.some(s => s.status === 'in_progress');
    const subPanels = relevantPanels(submission);
    if (subPanels.length === 0) {
      const hasSubmitted = submission.scores.some(s => s.status === 'submitted');
      const hasReviewed = hasSubmitted && submission.scores.every(s => s.status !== 'submitted' || s.reviewed_at);
      const text = needsReview ? 'NEEDS REVIEW' : hasReviewed ? 'REVIEWED' : hasSubmitted ? 'SCORED' : hasDraft ? 'DRAFT SAVED' : 'PENDING';
      return { text, allComplete: hasSubmitted, allReviewed: hasReviewed, needsReview, hasDraft };
    }

    const completedPanels = subPanels.filter(p => {
      const sc = findScoreForPanel(submission, p.id);
      return sc?.status === 'submitted';
    }).length;
    const allComplete = completedPanels === subPanels.length;
    const allReviewed = scoresheetReviewed(submission.scores, subPanels.map(p => p.id), score => resolveScorePanelId(score as Score));
    if (needsReview) return { text: 'NEEDS REVIEW', allComplete, allReviewed, needsReview, hasDraft };
    if (allReviewed) return { text: 'REVIEWED', allComplete, allReviewed, needsReview, hasDraft };
    if (allComplete) return { text: 'COMPLETE', allComplete, allReviewed, needsReview, hasDraft };
    if (hasDraft) return { text: 'DRAFT SAVED', allComplete, allReviewed, needsReview, hasDraft };
    return { text: 'PENDING', allComplete, allReviewed, needsReview, hasDraft };
  };

  const unsentSubmissions = sortedSubmissions.filter(s => shouldSendUnsent(deliveries?.get(s.id), !!sentSubmissionIds?.has(s.id)));
  const allReviewed = sortedSubmissions.map(s => getOverallStatus(s).allReviewed && !getOverallStatus(s).needsReview);
  const bulkEnabled = canSendAll(allReviewed, !isLoading && !!templates && deliveryReady && !!sentSubmissionIds, unsentSubmissions.length);
  const handleBulkSend = async () => {
    if (!bulkEnabled || bulkSending) return;
    setConfirmBulkSend(false);
    setBulkSending(true);
    const pending = [...unsentSubmissions];
    setBulkProgress({ done: 0, total: pending.length, failed: 0 });
    try {
      const result = await sendUnsentSequentially(pending, async submission => {
        setSendingScoreFor(submission.id);
        try { await sendScoresheet(submission.id, true); }
        finally {
          await queryClient.invalidateQueries({ queryKey: ['scoresheet-deliveries', eventId] });
          await queryClient.invalidateQueries({ queryKey: ['scoresheet-sent'] });
        }
      }, (done, failed) => setBulkProgress({ done, total: pending.length, failed }));
      toast({ title: `${result.sent} scoresheets processed${result.failed ? `; ${result.failed} need attention` : ''}`,
        variant: result.failed ? 'destructive' : 'default' });
    } finally { setSendingScoreFor(null); setBulkSending(false); }
  };


  const reportsEnabled = !isLoading && !!templates && allReviewed.length > 0 && allReviewed.every(Boolean);
  const handleSendReports = async (sample: boolean) => {
    setConfirmReports(false);
    if (!reportsEnabled || !event || !eventId) return;
    setReportsProgress('Building reports…');
    let sent = 0; const failed: string[] = [];
    try {
      const divisions = await buildDivisionReports(eventId, event as any);
      const list = sample ? divisions.slice(0, 1) : divisions;
      for (let i = 0; i < list.length; i++) {
        const d = list[i];
        setReportsProgress(`Sending ${i + 1} of ${list.length}: ${d.divisionName}`);
        const { data, error } = await supabase.functions.invoke('send-division-reports', { body: { eventId, ...d, sample } });
        if (error || data?.error) { failed.push(d.divisionName); continue; }
        sent += data.sent || 0;
        if (data.failed) failed.push(`${d.divisionName} (${data.failed} coach${data.failed > 1 ? 'es' : ''})`);
      }
      toast({
        title: sample ? `Sample sent to your email (${list[0]?.divisionName ?? 'no divisions'})` : `Division reports sent to ${sent} coach emails`,
        description: failed.length ? `Needs attention: ${failed.join(', ')}` : undefined,
        variant: failed.length ? 'destructive' : 'default',
      });
    } catch (e: any) {
      toast({ title: 'Could not send division reports', description: e?.message, variant: 'destructive' });
    } finally { setReportsProgress(null); }
  };

  const StatusIndicator = ({
    status,
    onClick,
    label,
  }: {
    status: 'pending' | 'in_progress' | 'submitted' | 'needs_review' | 'reviewed';
    onClick?: () => void;
    label?: string;
  }) => {
    const colors = {
      pending: 'bg-destructive hover:bg-destructive/80',
      in_progress: 'bg-primary hover:bg-primary/80',
      submitted: 'bg-success hover:bg-success/80',
      needs_review: 'bg-warning hover:bg-warning/80',
      reviewed: 'bg-success hover:bg-success/80',
    };
    const titles = {
      pending: 'Not started — click to score',
      in_progress: 'Draft saved by judge (not submitted) — click to preview',
      submitted: 'Complete — click to view/edit',
      needs_review: 'Needs review — click to view/edit',
      reviewed: 'Complete — click to view/edit',
    };
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={label ? `${label}: ${titles[status]}` : titles[status]}
        title={titles[status]}
        className={`w-5 h-5 rounded-sm transition-colors cursor-pointer flex items-center justify-center text-success-foreground ${colors[status]}`}
      >
        {status === 'reviewed' && <CheckCircle className="w-3.5 h-3.5" />}
      </button>
    );
  };

  return (
    <div className="p-8">
      <div className="mb-6">
        <Link to="/admin/events" className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm mb-4">
          <ArrowLeft className="w-4 h-4" />
          Back to Events
        </Link>
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-3xl font-bold text-foreground">
              {eventLoading ? 'Loading...' : `Match: ${event?.name || 'Event'}`}
            </h1>
            <p className="text-muted-foreground mt-1">Scoring Control Panel</p>
          </div>
          <div className="flex gap-2 flex-wrap">
          <Button disabled={!bulkEnabled || bulkSending || !!sendingScoreFor} onClick={() => setConfirmBulkSend(true)}>
            {bulkSending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Send className="w-4 h-4 mr-2" />}
            Send all unsent ({unsentSubmissions.length})
          </Button>
          <Button variant="outline" disabled={!reportsEnabled || !!reportsProgress} title={reportsEnabled ? undefined : 'Available once every scoresheet is reviewed'} onClick={() => setConfirmReports('send')}>
            {reportsProgress ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <BarChart3 className="w-4 h-4 mr-2" />}
            {reportsProgress ?? 'Send division reports'}
          </Button>
          <Button variant="outline" onClick={() => setDropboxOpen(true)}>
            <CloudUpload className="w-4 h-4 mr-2" />
            Export to Dropbox
          </Button>
          <DropboxExportDialog
            open={dropboxOpen}
            onOpenChange={setDropboxOpen}
            eventId={eventId!}
            eventName={event?.name ?? 'Event'}
            submissions={(submissions ?? []) as any}
          />
          <Dialog open={isPanelsDialogOpen} onOpenChange={setIsPanelsDialogOpen}>
            <DialogTrigger asChild>
              <Button variant="outline">
                <Settings className="w-4 h-4 mr-2" />
                Assign Panels
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>Assign Panels</DialogTitle>
              </DialogHeader>
              <AssignPanelsDialog
                eventId={eventId!}
                onClose={() => {
                  setIsPanelsDialogOpen(false);
                  queryClient.invalidateQueries({ queryKey: ['judge-panels', eventId] });
                }}
              />
            </DialogContent>
          </Dialog>
          </div>
        </div>
      </div>

      {bulkProgress && <p role="status" className="text-sm text-muted-foreground mb-3">
        {bulkSending ? 'Sending' : 'Finished'}: {bulkProgress.done} of {bulkProgress.total} processed
        {bulkProgress.failed > 0 && ` · ${bulkProgress.failed} need attention`}
      </p>}
      {(emailStatusError || deliveryLoadError) && <p role="alert" className="text-sm text-destructive mb-3">
        {emailStatusError || 'Email statuses could not be loaded.'}
      </p>}

      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        <Card>
          <CardContent className="p-3">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-primary/10 rounded-full">
                <BarChart3 className="w-4 h-4 text-primary" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Total Submissions</p>
                <p className="text-lg font-bold leading-tight">{stats.total}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-success/10 rounded-full">
                <CheckCircle className="w-4 h-4 text-success" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Fully Scored</p>
                <p className="text-lg font-bold leading-tight">{stats.fullyScored}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-warning/10 rounded-full">
                <Clock className="w-4 h-4 text-warning" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Pending</p>
                <p className="text-lg font-bold leading-tight">{stats.pending}</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-3">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-warning/10 rounded-full">
                <AlertCircle className="w-4 h-4 text-warning" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Needs Review</p>
                <p className="text-lg font-bold leading-tight">{stats.needsReview}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Panel Legend */}
      {panels && panels.length > 0 && (
        <Card className="mb-3">
          <CardContent className="py-2.5 px-4">
            <div className="flex items-center gap-6 flex-wrap">
              <span className="text-sm font-medium text-muted-foreground">Status Legend:</span>
              <div className="flex items-center gap-2">
                <div className="w-4 h-4 rounded-sm bg-success" />
                <span className="text-sm">Complete</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-4 h-4 rounded-sm bg-success flex items-center justify-center text-success-foreground">
                  <CheckCircle className="w-3 h-3" />
                </div>
                <span className="text-sm">Reviewed</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-4 h-4 rounded-sm bg-warning" />
                <span className="text-sm">Needs Review</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-4 h-4 rounded-sm bg-primary" />
                <span className="text-sm">Draft Saved (Not Submitted)</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-4 h-4 rounded-sm bg-destructive" />
                <span className="text-sm">Not Started</span>
              </div>
              <span className="text-xs text-muted-foreground ml-auto">
                Click any panel cell to view and edit that judge's scoresheet.
              </span>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Submissions</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
            </div>
          ) : submissions && submissions.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="h-8 px-3 w-16 text-xs">Sub #</TableHead>
                  <TableHead className="h-8 px-3 text-xs">Team</TableHead>
                  <TableHead className="h-8 px-3 text-xs">Team Division</TableHead>
                  <TableHead className="h-8 px-3 text-xs">Coach</TableHead>
                  <TableHead className="h-8 px-3 text-xs">Status</TableHead>
                  <TableHead className="h-8 px-3 w-[120px] text-xs">Action</TableHead>
                  {panels?.map((panel) => (
                    <TableHead key={panel.id} className="h-8 px-2 text-center w-10 text-xs">
                      {panel.abbreviation}
                    </TableHead>
                  ))}

                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedSubmissions.map((submission) => {
                  const coach = submission.team?.coach_user_id 
                    ? coachProfiles?.[submission.team.coach_user_id] 
                    : null;
                  const overallStatus = getOverallStatus(submission);
                  
                  return (
                    <TableRow key={submission.id} className="hover:bg-muted/40">
                      <TableCell className="py-1.5 px-3 font-mono text-xs text-muted-foreground">
                        {(subNumberById.get(submission.id) || 0).toString().padStart(4, '0')}
                      </TableCell>
                      <TableCell className="py-1.5 px-3">
                        <p className="font-medium text-sm leading-tight">
                          {submission.team?.name || submission.team?.gym_name || 'Unknown Team'}
                          {submission.team?.name && (
                            <span className="font-normal text-muted-foreground"> · {submission.team?.gym_name || '—'}</span>
                          )}
                        </p>
                      </TableCell>
                      <TableCell className="py-1.5 px-3 text-sm">
                        {submission.team?.division?.name || '—'}
                      </TableCell>
                      <TableCell className="py-1.5 px-3 text-sm text-muted-foreground">
                        {coach?.full_name || coach?.email || '—'}
                      </TableCell>
                      <TableCell className="py-1.5 px-3">
                        <div className="flex items-center gap-1">
                          <Badge
                            variant="outline"
                            className={'text-[11px] px-2 py-0 ' + (
                              overallStatus.needsReview
                                ? 'bg-warning/10 text-warning border-warning/20'
                                : overallStatus.allReviewed
                                ? 'bg-success/10 text-success border-success/20'
                                : overallStatus.allComplete
                                ? 'bg-warning/10 text-warning border-warning/20'
                                : overallStatus.hasDraft
                                ? 'bg-primary/10 text-primary border-primary/20'
                                : 'bg-muted text-muted-foreground border-transparent'
                            )}
                          >
                            {overallStatus.text}
                          </Badge>
                          {(deliveries?.get(submission.id) || sentSubmissionIds?.has(submission.id)) && (
                            <Badge
                              variant="outline"
                              title={deliveries?.get(submission.id)?.error || (deliveries?.get(submission.id)?.status === 'delivered' ? 'Confirmed delivered by the email service' : 'Sent means accepted by the email service, not yet confirmed delivered')}
                              className={'text-[11px] px-2 py-0 ' + (['failed', 'bounced', 'complained'].includes(deliveries?.get(submission.id)?.status || '') ? 'bg-destructive/10 text-destructive border-destructive/20' : 'bg-primary/10 text-primary border-primary/20')}
                            >
                              {{ sending: 'SENDING', sent: 'SENT', delivered: 'DELIVERED', delayed: 'DELAYED', failed: 'FAILED', bounced: 'FAILED · BOUNCED', complained: 'COMPLAINT', unknown: 'UNCONFIRMED' }[deliveries?.get(submission.id)?.status || 'sent']}
                            </Badge>
                          )}
                        </div>
                        {deliveries?.get(submission.id)?.error && <p className="text-xs text-destructive mt-1 max-w-56 break-words">{deliveries.get(submission.id)?.error}</p>}
                      </TableCell>
                      <TableCell className="py-1.5 px-3">
                        <div className="flex items-center gap-1">
                          <Button
                            variant="default"
                            size="sm"
                            className="h-7 px-2.5 text-xs bg-success text-success-foreground hover:bg-success/90"
                            disabled={!!sendingScoreFor || bulkSending || !overallStatus.allReviewed || overallStatus.needsReview || (['sending', 'unknown'].includes(deliveries?.get(submission.id)?.status || '') && !canRetryInterruptedSend(deliveries?.get(submission.id)))}
                            onClick={() =>
                              setConfirmSendFor({ id: submission.id, teamName: submission.team?.name || submission.team?.gym_name || 'this team', retry: canRetryInterruptedSend(deliveries?.get(submission.id)) })
                            }
                          >
                            {sendingScoreFor === submission.id ? (
                              <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                            ) : (
                              <Send className="w-3.5 h-3.5 mr-1" />
                            )}
                            Send
                          </Button>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                aria-label="More actions"
                              >
                                <MoreHorizontal className="w-4 h-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-52">
                              <DropdownMenuItem
                                onClick={() =>
                                  setPreviewFor({ id: submission.id, teamName: submission.team?.name || submission.team?.gym_name || 'Team' })
                                }
                              >
                                <Eye className="w-4 h-4 mr-2" />
                                Preview
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => handleDownloadPdf(submission.id)}
                                disabled={downloadingPdfFor === submission.id}
                              >
                                {downloadingPdfFor === submission.id ? (
                                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                                ) : (
                                  <Download className="w-4 h-4 mr-2" />
                                )}
                                Download PDF
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() =>
                                  setLinkFor({ id: submission.id, teamName: submission.team?.name || submission.team?.gym_name || 'Team' })
                                }
                              >
                                <Link2 className="w-4 h-4 mr-2" />
                                Get coach review link
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </TableCell>


                      {panels?.map((panel) => {
                        const relevant = relevantPanels(submission).some(p => p.id === panel.id);
                        return (
                          <TableCell key={panel.id} className="py-1.5 px-2 text-center">
                            <div className="flex justify-center">
                              {relevant ? (
                                <StatusIndicator
                                  status={getPanelStatus(submission, panel.id)}
                                  label={`${submission.team?.name || submission.team?.gym_name || 'Team'} ${panel.abbreviation}`}
                                  onClick={() => {
                                    setScoringPanelId(panel.id);
                                    setScoringSubmissionId(submission.id);
                                  }}
                                />
                              ) : (
                                <span className="text-muted-foreground/40 text-xs" title={`${panel.abbreviation} has no fields in this template`}>—</span>
                              )}
                            </div>
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          ) : (
            <div className="text-center py-12 text-muted-foreground">
              <BarChart3 className="w-12 h-12 mx-auto mb-4 opacity-50" />
              <p>No submissions for this event yet.</p>
              {(!panels || panels.length === 0) && (
                <p className="mt-2 text-sm">
                  <AlertCircle className="w-4 h-4 inline mr-1" />
                  Configure judge panels to track scoring progress.
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Scoring Dialog */}
      <SubmissionScoringDialog
        open={!!scoringSubmissionId}
        onOpenChange={(open) => {
          if (!open) {
            setScoringSubmissionId(null);
            setScoringPanelId(null);
          }
        }}
        submissionId={scoringSubmissionId}
        eventId={eventId!}
        panels={(() => {
          const openSub = (submissions || []).find(s => s.id === scoringSubmissionId);
          return openSub ? relevantPanels(openSub) : (panels || []);
        })()}
        initialPanelId={scoringPanelId}
      />

      {/* Confirm send score sheet */}
      {linkFor && (
        <GenerateReviewLink
          key={linkFor.id}
          submissionId={linkFor.id}
          teamName={linkFor.teamName}
          hideTrigger
          open
          onOpenChange={(o) => { if (!o) setLinkFor(null); }}
        />
      )}

      <AlertDialog open={!!confirmSendFor} onOpenChange={(open) => !open && setConfirmSendFor(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Send score sheet?</AlertDialogTitle>
            <AlertDialogDescription>
              This will immediately email the finalized score sheet to the coach for{' '}
              <strong>{confirmSendFor?.teamName}</strong>. This action cannot be undone.
              {confirmSendFor?.retry && ' The earlier send was interrupted before the email service confirmed it, so the coach may already have this email and could receive it twice.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmSend}>
              <Send className="w-4 h-4 mr-2" /> Send
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmBulkSend} onOpenChange={setConfirmBulkSend}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Send all unsent scoresheets?</AlertDialogTitle>
            <AlertDialogDescription>
              Email {unsentSubmissions.length} reviewed scoresheets to their coaches for {event?.name}.
              Previously sent emails are skipped; failed emails are retried. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={!bulkEnabled} onClick={() => void handleBulkSend()}>
              <Send className="w-4 h-4 mr-2" /> Send all unsent
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!confirmReports} onOpenChange={(o) => !o && setConfirmReports(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Send division reports to coaches?</AlertDialogTitle>
            <AlertDialogDescription>
              Each coach gets a separate email for each division they have teams in, with that division's rankings and averages reports attached.
              Coaches only receive reports for their own divisions. Sending again will send the emails again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button variant="outline" onClick={() => void handleSendReports(true)}>Send me a sample</Button>
            <AlertDialogAction disabled={!reportsEnabled} onClick={() => void handleSendReports(false)}>
              <Send className="w-4 h-4 mr-2" /> Send to coaches
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Scoresheet PDF preview */}
      <Dialog open={!!previewFor} onOpenChange={(open) => !open && setPreviewFor(null)}>
        <DialogContent className="max-w-5xl">
          <DialogHeader>
            <DialogTitle>Scoresheet Preview — {previewFor?.teamName}</DialogTitle>
          </DialogHeader>
          <div className="w-full h-[70vh] bg-muted rounded-md overflow-hidden flex items-center justify-center">
            {previewLoading || !previewUrl ? (
              <div className="flex flex-col items-center gap-2 text-muted-foreground">
                <Loader2 className="w-6 h-6 animate-spin" />
                <span className="text-sm">Generating preview…</span>
              </div>
            ) : (
              <iframe src={previewUrl} title="Scoresheet preview" className="w-full h-full bg-white" />
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPreviewFor(null)}>Close</Button>
            <Button
              disabled={!previewBytes}
              onClick={() => previewBytes && downloadPdf(previewBytes, previewFileName)}
            >
              <Download className="w-4 h-4 mr-2" /> Download PDF
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
