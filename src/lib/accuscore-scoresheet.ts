import type { DeliveryStatus } from '../../supabase/functions/_shared/scoresheet-delivery';

export function canSendAccuscoreScoresheet(reviewed: boolean, deliveryLoaded: boolean, status: DeliveryStatus | undefined, busy: boolean) {
  return reviewed && deliveryLoaded && !busy && status !== 'sending' && status !== 'unknown';
}