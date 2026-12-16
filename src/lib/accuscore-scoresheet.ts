import type { DeliveryStatus } from '../../supabase/functions/_shared/scoresheet-delivery';

/** `interrupted` releases a send that stopped before the email service confirmed it. */
export function canSendAccuscoreScoresheet(reviewed: boolean, deliveryLoaded: boolean, status: DeliveryStatus | undefined, busy: boolean, interrupted = false) {
  return reviewed && deliveryLoaded && !busy && ((status !== 'sending' && status !== 'unknown') || interrupted);
}