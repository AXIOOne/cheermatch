import { fetchAllRows } from '@/lib/fetch-all-rows';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

const sb = supabase as any;

export interface Organization {
  id: string;
  name: string;
  code: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  city: string | null;
  state: string | null;
  logo_url: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export function useOrganizations(options?: { activeOnly?: boolean }) {
  const activeOnly = options?.activeOnly ?? false;
  return useQuery({
    queryKey: ['organizations', activeOnly],
    queryFn: async () => {
      return fetchAllRows<Organization>((from, to) => {
        let query = sb.from('organizations').select('*', { count: 'exact' }).order('name').order('id');
        if (activeOnly) query = query.eq('is_active', true);
        return query.range(from, to);
      });
    },
  });
}
