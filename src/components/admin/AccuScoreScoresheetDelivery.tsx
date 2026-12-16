import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from '@/components/ui/alert-dialog';
import { Download, Eye, Loader2, Send } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { generateSubmissionScoresheetBytes, downloadSubmissionScoresheet } from '@/lib/download-submission-scoresheet';
import { downloadPdf } from '@/lib/scoresheet-pdf';
import { canSendAccuscoreScoresheet } from '@/lib/accuscore-scoresheet';
import { canRetryInterruptedSend, type DeliveryStatus } from '../../../supabase/functions/_shared/scoresheet-delivery';

const labels: Record<DeliveryStatus, string> = { sending: 'SENDING', sent: 'SENT', delivered: 'DELIVERED', delayed: 'DELAYED', failed: 'FAILED', bounced: 'FAILED · BOUNCED', complained: 'COMPLAINT', unknown: 'UNCONFIRMED' };

export default function AccuScoreScoresheetDelivery({ submissionId, eventId, teamName, reviewed, reviewMessage, busy, onAvailabilityChange }: {
  submissionId: string; eventId: string; teamName: string; reviewed: boolean; reviewMessage: string;
  busy: boolean; onAvailabilityChange: (available: boolean) => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [confirm, setConfirm] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [preview, setPreview] = useState<{ bytes: Uint8Array; fileName: string; url: string } | null>(null);
  const [statusWarning, setStatusWarning] = useState<string | null>(null);
  const { data, isSuccess, error } = useQuery({
    queryKey: ['accuscore-delivery', submissionId],
    refetchInterval: 5000,
    queryFn: async () => {
      const [delivery, receipt, submission] = await Promise.all([
        supabase.from('scoresheet_email_deliveries').select('*').eq('submission_id', submissionId).maybeSingle(),
        supabase.from('scoresheet_email_receipts').select('sent_at').eq('submission_id', submissionId).maybeSingle(),
        supabase.from('video_submissions').select('team:teams(coach_user_id, name, gym_name)').eq('id', submissionId).single(),
      ]);
      if (delivery.error || receipt.error || submission.error) throw delivery.error || receipt.error || submission.error;
      const team = submission.data?.team;
      const coachId = team?.coach_user_id;
      if (!coachId) throw new Error('Coach account is not linked.');
      const profile = await supabase.from('profiles').select('email').eq('user_id', coachId).single();
      if (profile.error || !profile.data?.email) throw new Error('Coach email not found.');
      return { delivery: delivery.data, receipt: receipt.data, email: profile.data.email, teamName: team?.name || team?.gym_name || teamName };
    },
  });
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      const result = await supabase.functions.invoke('scoresheet-email-status', { body: { eventId } });
      if (cancelled) return;
      setStatusWarning(result.error || result.data?.error ? 'Delivery status could not be checked. Last confirmed status is shown.' : result.data?.checkError || null);
      void qc.invalidateQueries({ queryKey: ['accuscore-delivery', submissionId] });
      timer = setTimeout(refresh, 15000);
    };
    void refresh();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [eventId, submissionId, qc]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);
  const status = data?.delivery?.status as DeliveryStatus | undefined;
  const interrupted = canRetryInterruptedSend(data?.delivery as any);
  const mutation = useMutation({
    mutationFn: async () => {
      const { data: result, error: sendError } = await supabase.functions.invoke('send-scoresheet-email', { body: { submissionId, ...(interrupted ? { retryInterrupted: true } : {}) } });
      if (sendError) {
        const details = sendError instanceof FunctionsHttpError ? await sendError.context.json().catch(() => null) : null;
        throw new Error(details?.error || sendError.message);
      }
      if (!result?.success) throw new Error(result?.error || 'Email was not accepted.');
    },
    onSuccess: () => toast({ title: 'Scoresheet accepted for sending' }),
    onError: (e: Error) => toast({ variant: 'destructive', title: 'Scoresheet not sent', description: e.message }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['accuscore-delivery', submissionId] });
      void qc.invalidateQueries({ queryKey: ['scoresheet-deliveries', eventId] });
      void qc.invalidateQueries({ queryKey: ['scoresheet-sent'] });
    },
  });
  const available = canSendAccuscoreScoresheet(reviewed, isSuccess && !error, status, busy || mutation.isPending, interrupted);
  useEffect(() => { onAvailabilityChange(available); }, [available, onAvailabilityChange]);
  const showPdf = async (download: boolean) => {
    setPdfBusy(true);
    try {
      if (download) await downloadSubmissionScoresheet(submissionId);
      else {
        const pdf = await generateSubmissionScoresheetBytes(submissionId);
        setPreview({ ...pdf, url: URL.createObjectURL(new Blob([pdf.bytes as BlobPart], { type: 'application/pdf' })) });
        setPreviewOpen(true);
      }
    } catch (e) {
      toast({ variant: 'destructive', title: 'PDF unavailable', description: e instanceof Error ? e.message : 'Could not generate scoresheet.' });
    } finally { setPdfBusy(false); }
  };
  return <>
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant={['failed', 'bounced', 'complained'].includes(status || '') ? 'destructive' : 'outline'}>
        {error ? 'STATUS UNAVAILABLE' : !isSuccess ? 'CHECKING' : status ? labels[status] : data?.receipt ? 'SENT' : 'NOT SENT'}
      </Badge>
      <Badge variant="outline">{reviewed ? 'REVIEWED' : 'AWAITING REVIEW'}</Badge>
      {data?.email && <span className="text-sm text-muted-foreground break-all">{data.email}</span>}
    </div>
    {reviewMessage && <p className="text-sm text-muted-foreground">{reviewMessage}</p>}
    {(error || data?.delivery?.error || statusWarning) && <p role="alert" className="text-sm text-destructive break-words">{error?.message || data?.delivery?.error || statusWarning}</p>}
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" disabled={pdfBusy || busy} onClick={() => void showPdf(false)}><Eye className="w-4 h-4 mr-2" />Preview PDF</Button>
      <Button variant="outline" disabled={pdfBusy || busy} onClick={() => void showPdf(true)}><Download className="w-4 h-4 mr-2" />Download PDF</Button>
      <Button disabled={!available} onClick={() => setConfirm(true)}>{mutation.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Send className="w-4 h-4 mr-2" />}Send Scoresheet</Button>
      {pdfBusy && <Loader2 className="w-4 h-4 animate-spin self-center" />}
    </div>
    <AlertDialog open={confirm} onOpenChange={setConfirm}>
      <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Send updated scoresheet?</AlertDialogTitle><AlertDialogDescription>The current reviewed scoresheet for {data?.teamName || teamName} will be emailed to {data?.email}. This does not send or change the AccuScore response. Sending again emails the coach again.{interrupted && ' The earlier send was interrupted before the email service confirmed it, so the coach may already have it.'}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction disabled={!available} onClick={() => mutation.mutate()}>Send Scoresheet</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
    </AlertDialog>
    <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
      <DialogContent className="max-w-5xl"><DialogHeader><DialogTitle>Scoresheet Preview — {data?.teamName || teamName}</DialogTitle></DialogHeader>
        <div className="h-[65vh] bg-muted">{preview && <iframe src={preview.url} title="Scoresheet preview" className="w-full h-full bg-background" />}</div>
        <DialogFooter><Button variant="outline" onClick={() => setPreviewOpen(false)}>Close</Button><Button disabled={!preview} onClick={() => { if (preview) downloadPdf(preview.bytes, preview.fileName); }}><Download className="w-4 h-4 mr-2" />Download PDF</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}