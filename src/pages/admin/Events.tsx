import { useState, useMemo } from 'react';
import { localInputToIso, isoToLocalInput, timeZoneAbbr } from "@/lib/datetime-local";
import { Switch } from '@/components/ui/switch';
import { EventAccuScoreForms } from '@/components/admin/EventAccuScoreForms';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, Calendar, Loader2, Pencil, Trash2, Search, BarChart3, Users, Trophy, ChevronLeft, ChevronRight } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { eventStatusBadgeClass, eventStatusChartColor, eventStatusLabel } from '@/lib/event-status-colors';
import { DEFAULT_EVENT_TYPE, EVENT_TYPES, EVENT_TYPE_VALUES } from '@/lib/event-types';

const DISCIPLINES = [
  { value: 'allstar_cheer', label: 'All-Star Cheer' },
  { value: 'allstar_dance', label: 'All-Star Dance' },
  { value: 'nca_cheer', label: 'NCA Cheer' },
  { value: 'nca_dance', label: 'NDA Dance' },
  { value: 'uca_cheer', label: 'UCA Cheer' },
  { value: 'uca_dance', label: 'UDA Dance' },
  { value: 'usa_cheer', label: 'USA Cheer' },
  { value: 'usa_dance', label: 'USA Dance' },
] as const;

const disciplineLabel = (v: string | null | undefined) =>
  DISCIPLINES.find((d) => d.value === v)?.label ?? '—';

const TIME_ZONES: string[] = (() => {
  try {
    // @ts-ignore - supportedValuesOf is in modern runtimes
    const list = (Intl as any).supportedValuesOf?.('timeZone');
    if (Array.isArray(list) && list.length) return list as string[];
  } catch {}
  return [
    'America/New_York',
    'America/Chicago',
    'America/Denver',
    'America/Los_Angeles',
    'America/Anchorage',
    'Pacific/Honolulu',
    'UTC',
  ];
})();

const eventSchema = z.object({
  name: z.string().min(2, 'Event name must be at least 2 characters'),
  description: z.string().optional(),
  start_date: z.string().min(1, 'Start date is required'),
  end_date: z.string().min(1, 'End date is required'),
  time_zone: z.string().min(1, 'Time zone is required'),
  discipline: z.enum(['allstar_cheer','allstar_dance','nca_cheer','nca_dance','uca_cheer','uca_dance','usa_cheer','usa_dance']),
  event_type: z.enum(EVENT_TYPE_VALUES),
  accuscore_end_at: z.string().optional(),
  accuscore_enabled: z.boolean().default(true),
  score_tracking_enabled: z.boolean().default(false),
  verbal_critiques_enabled: z.boolean().default(false),
  status: z.enum(['draft', 'registration_open', 'registration_closed', 'open_for_capture', 'open_for_scoring', 'in_progress', 'completed', 'archived']),
  duration_of_capture: z.coerce.number().int().min(15, 'Must be at least 15 seconds').max(900, 'Must be 900 seconds or less'),
  screen_capture_cnt: z.coerce.number().int().min(1, 'At least 1 attempt').max(5, 'At most 5 attempts'),
  registration_open_at: z.string().optional(),
  registration_close_at: z.string().optional(),
  submission_open_at: z.string().optional(),
  submission_close_at: z.string().optional(),
  scoring_open_at: z.string().optional(),
  scoring_close_at: z.string().optional(),
});


type EventFormData = z.infer<typeof eventSchema>;

const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: 'registration_open', label: 'Registration Open' },
  { value: 'open_for_capture', label: 'Open for Capture' },
  { value: 'open_for_scoring', label: 'Open for Scoring' },
  { value: 'completed', label: 'Completed' },
  { value: 'archived', label: 'Archived' },
];

// Registered teams per event, read from the nested count returned by the events query
const teamCount = (event: any): number => {
  const t = event?.teams;
  if (Array.isArray(t) && t.length > 0 && typeof t[0]?.count === 'number') return t[0].count;
  return 0;
};


export default function Events() {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<any>(null);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const form = useForm<EventFormData>({
    resolver: zodResolver(eventSchema),
    defaultValues: {
      name: '',
      description: '',
      start_date: '',
      end_date: '',
      time_zone: 'America/New_York',
      discipline: 'allstar_cheer',
      event_type: DEFAULT_EVENT_TYPE,
      accuscore_end_at: '',
      accuscore_enabled: true,
      score_tracking_enabled: false,
      verbal_critiques_enabled: false,
      status: 'registration_open',
      duration_of_capture: 150,
      screen_capture_cnt: 2,
      registration_open_at: '',
      registration_close_at: '',
      submission_open_at: '',
      submission_close_at: '',
      scoring_open_at: '',
      scoring_close_at: '',
    },
  });


  const { data: events, isLoading } = useQuery({
    queryKey: ['events'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('events')
        .select('*, teams(count)')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  // Filter and search events
  const filteredEvents = useMemo(() => {
    if (!events) return [];
    
    return events.filter((event) => {
      const matchesStatus = statusFilter === 'all' || event.status === statusFilter;
      const matchesSearch = searchQuery === '' || 
        event.name.toLowerCase().includes(searchQuery.toLowerCase());
      return matchesStatus && matchesSearch;
    });
  }, [events, statusFilter, searchQuery]);

  // Pagination
  const paginatedEvents = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredEvents.slice(start, start + pageSize);
  }, [filteredEvents, currentPage, pageSize]);

  const totalPages = Math.ceil(filteredEvents.length / pageSize);
  const startEntry = filteredEvents.length === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endEntry = Math.min(currentPage * pageSize, filteredEvents.length);

  // Reset to page 1 when filters change
  const handleStatusFilterChange = (value: string) => {
    setStatusFilter(value);
    setCurrentPage(1);
  };

  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    setCurrentPage(1);
  };

  const handlePageSizeChange = (value: string) => {
    setPageSize(Number(value));
    setCurrentPage(1);
  };

  const createMutation = useMutation({
    mutationFn: async (data: EventFormData) => {
      const { data: newEvent, error } = await supabase.from('events').insert([{
        name: data.name,
        description: data.description || null,
        start_date: data.start_date,
        end_date: data.end_date,
        time_zone: data.time_zone,
        discipline: data.discipline,
        event_type: data.event_type,
        accuscore_end_at: localInputToIso(data.accuscore_end_at, data.time_zone),
        accuscore_enabled: data.accuscore_enabled,
        score_tracking_enabled: data.score_tracking_enabled,
        verbal_critiques_enabled: data.verbal_critiques_enabled,
        status: data.status,
        duration_of_capture: data.duration_of_capture,
        screen_capture_cnt: data.screen_capture_cnt,
        registration_open_at: localInputToIso(data.registration_open_at, data.time_zone),
        registration_close_at: localInputToIso(data.registration_close_at, data.time_zone),
        submission_open_at: localInputToIso(data.submission_open_at, data.time_zone),
        submission_close_at: localInputToIso(data.submission_close_at, data.time_zone),
        scoring_open_at: localInputToIso(data.scoring_open_at, data.time_zone),
        scoring_close_at: localInputToIso(data.scoring_close_at, data.time_zone),
        created_by: user!.id,
      } as any]).select('id').single();
      if (error) throw error;

      // Every event gets a Safety & Deductions (SD) panel by default
      if (newEvent?.id) {
        const { error: panelError } = await supabase.from('judge_panels').insert({
          event_id: newEvent.id,
          name: 'Safety & Deductions',
          abbreviation: 'SD',
          display_order: 0,
        } as any);
        if (panelError) throw panelError;
        // Enable all active AccuScore forms by default (adjust when editing the event)
        const { data: forms } = await (supabase as any).from('accuscore_forms').select('id').eq('is_active', true);
        if (forms?.length) {
          await (supabase as any).from('event_accuscore_forms').insert(forms.map((f: any) => ({ event_id: newEvent.id, form_id: f.id })));
        }
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
      toast({ title: 'Event created successfully!' });
      setIsDialogOpen(false);
      form.reset();
    },
    onError: (error: any) => {
      toast({ variant: 'destructive', title: 'Error', description: error.message });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: EventFormData }) => {
      // Update event
      const { error } = await supabase.from('events').update({
        name: data.name,
        description: data.description || null,
        start_date: data.start_date,
        end_date: data.end_date,
        time_zone: data.time_zone,
        discipline: data.discipline,
        event_type: data.event_type,
        accuscore_end_at: localInputToIso(data.accuscore_end_at, data.time_zone),
        accuscore_enabled: data.accuscore_enabled,
        score_tracking_enabled: data.score_tracking_enabled,
        verbal_critiques_enabled: data.verbal_critiques_enabled,
        status: data.status,
        duration_of_capture: data.duration_of_capture,
        screen_capture_cnt: data.screen_capture_cnt,
        registration_open_at: localInputToIso(data.registration_open_at, data.time_zone),
        registration_close_at: localInputToIso(data.registration_close_at, data.time_zone),
        submission_open_at: localInputToIso(data.submission_open_at, data.time_zone),
        submission_close_at: localInputToIso(data.submission_close_at, data.time_zone),
        scoring_open_at: localInputToIso(data.scoring_open_at, data.time_zone),
        scoring_close_at: localInputToIso(data.scoring_close_at, data.time_zone),
      } as any).eq('id', id);
      if (error) throw error;

    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
      queryClient.invalidateQueries({ queryKey: ['all-scoring-templates'] });
      toast({ title: 'Event updated successfully!' });
      setIsDialogOpen(false);
      setEditingEvent(null);
      form.reset();
    },
    onError: (error: any) => {
      toast({ variant: 'destructive', title: 'Error', description: error.message });
    },
  });

  const updateStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const { error } = await supabase.from('events').update({ status } as any).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
      toast({ title: 'Status updated!' });
    },
    onError: (error: any) => {
      toast({ variant: 'destructive', title: 'Error', description: error.message });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('events').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['events'] });
      toast({ title: 'Event deleted successfully!' });
    },
    onError: (error: any) => {
      toast({ variant: 'destructive', title: 'Error', description: error.message });
    },
  });

  const handleSubmit = (data: EventFormData) => {
    if (editingEvent) {
      updateMutation.mutate({ id: editingEvent.id, data });
    } else {
      createMutation.mutate(data);
    }
  };

  const handleEdit = (event: any) => {
    setEditingEvent(event);
    form.reset({
      name: event.name,
      description: event.description || '',
      start_date: event.start_date,
      end_date: event.end_date,
      time_zone: event.time_zone || 'America/New_York',
      discipline: event.discipline || 'allstar_cheer',
      event_type: event.event_type || DEFAULT_EVENT_TYPE,
      accuscore_end_at: isoToLocalInput(event.accuscore_end_at, event.time_zone || 'America/New_York'),
      accuscore_enabled: (event as any).accuscore_enabled ?? true,
      score_tracking_enabled: (event as any).score_tracking_enabled ?? false,
      verbal_critiques_enabled: (event as any).verbal_critiques_enabled ?? false,
      status: event.status,
      duration_of_capture: event.duration_of_capture ?? 150,
      screen_capture_cnt: event.screen_capture_cnt ?? 2,
      registration_open_at: isoToLocalInput(event.registration_open_at, event.time_zone || 'America/New_York'),
      registration_close_at: isoToLocalInput(event.registration_close_at, event.time_zone || 'America/New_York'),
      submission_open_at: isoToLocalInput(event.submission_open_at, event.time_zone || 'America/New_York'),
      submission_close_at: isoToLocalInput(event.submission_close_at, event.time_zone || 'America/New_York'),
      scoring_open_at: isoToLocalInput(event.scoring_open_at, event.time_zone || 'America/New_York'),
      scoring_close_at: isoToLocalInput(event.scoring_close_at, event.time_zone || 'America/New_York'),
    });
    setIsDialogOpen(true);
  };

  const handleNewEvent = () => {
    setEditingEvent(null);
    form.reset();
    setIsDialogOpen(true);
  };



  return (
    <div className="p-8">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-3xl font-bold text-foreground">Events</h1>
          <p className="text-muted-foreground mt-1">Manage your cheerleading competitions</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" asChild>
            <Link to="/admin/events/summary">
              <BarChart3 className="w-4 h-4 mr-2" />
              Summary Report
            </Link>
          </Button>
          <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
            <DialogTrigger asChild>
              <Button onClick={handleNewEvent}>
                <Plus className="w-4 h-4 mr-2" />
                New Event
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>{editingEvent ? 'Edit Event' : 'Create New Event'}</DialogTitle>
              </DialogHeader>
              <Form {...form}>
                <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
                  <FormField
                    control={form.control}
                    name="name"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Event Name</FormLabel>
                        <FormControl>
                          <Input placeholder="Spring Championship 2026" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="description"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Description</FormLabel>
                        <FormControl>
                          <Textarea placeholder="Event description..." {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <div className="grid grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="start_date"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Start Date</FormLabel>
                          <FormControl>
                            <Input type="date" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="end_date"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>End Date</FormLabel>
                          <FormControl>
                            <Input type="date" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                  <FormField
                    control={form.control}
                    name="event_type"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Event Type</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Select an event type" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {EVENT_TYPES.map((t) => (
                              <SelectItem key={t.value} value={t.value}>
                                {t.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <div className="grid grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="discipline"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Discipline</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder="Select a discipline" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {DISCIPLINES.map((d) => (
                                <SelectItem key={d.value} value={d.value}>
                                  {d.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="time_zone"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Time Zone</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder="Select a time zone" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent className="max-h-80">
                              {TIME_ZONES.map((tz) => (
                                <SelectItem key={tz} value={tz}>
                                  {tz}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                  <FormField
                    control={form.control}
                    name="score_tracking_enabled"
                    render={({ field }) => (
                      <FormItem className="flex items-center justify-between rounded-md border p-3">
                        <div>
                          <FormLabel>Score tracking</FormLabel>
                          <p className="text-xs text-muted-foreground">Show judges a table of their own scores for every assigned team at the bottom of the scoring screen.</p>
                        </div>
                        <FormControl>
                          <Switch checked={!!field.value} onCheckedChange={field.onChange} />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="verbal_critiques_enabled"
                    render={({ field }) => (
                      <FormItem className="flex items-center justify-between rounded-md border p-3">
                        <div>
                          <FormLabel>Verbal judge critiques</FormLabel>
                          <p className="text-xs text-muted-foreground">Let each judge record an audio critique per team. Coaches listen from their scoresheet link.</p>
                        </div>
                        <FormControl>
                          <Switch checked={!!field.value} onCheckedChange={field.onChange} />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="accuscore_enabled"
                    render={({ field }) => (
                      <FormItem className="flex items-center justify-between rounded-md border p-3">
                        <div>
                          <FormLabel>Enable AccuScore</FormLabel>
                          <p className="text-xs text-muted-foreground">Include the AccuScore request link in scoresheet emails.</p>
                        </div>
                        <FormControl>
                          <Switch checked={field.value !== false} onCheckedChange={field.onChange} />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                  {form.watch('accuscore_enabled') !== false && (<>
                  <FormField
                    control={form.control}
                    name="accuscore_end_at"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>AccuScore Review Cutoff ({timeZoneAbbr(form.watch('time_zone'))})</FormLabel>
                        <FormControl>
                          <Input type="datetime-local" {...field} />
                        </FormControl>
                        <p className="text-xs text-muted-foreground">When coaches can no longer request a scoresheet review. Shown next to the link in scoresheet emails.</p>
                        {!field.value && <p className="text-xs text-destructive">No cutoff set — emails will say "No cutoff set".</p>}
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <div className="rounded-md border p-3 space-y-2">
                    <p className="text-sm font-medium">AccuScore forms available to coaches</p>
                    {editingEvent ? (
                      <EventAccuScoreForms eventId={editingEvent.id} />
                    ) : (
                      <p className="text-xs text-muted-foreground">All forms are turned on for new events. Edit the event afterward to change them.</p>
                    )}
                  </div>
                  </>)}
                  <div className="grid grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="duration_of_capture"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Capture Duration (seconds)</FormLabel>
                          <FormControl>
                            <Input type="number" min={15} max={900} {...field} />
                          </FormControl>
                          <p className="text-xs text-muted-foreground">
                            Recording auto-stops after this many seconds. Default 150 (2:30).
                          </p>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="screen_capture_cnt"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Capture Attempts</FormLabel>
                          <FormControl>
                            <Input type="number" min={1} max={5} {...field} />
                          </FormControl>
                          <p className="text-xs text-muted-foreground">
                            Number of takes each team can record before choosing one to submit.
                          </p>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  {/* Lifecycle windows */}
                  <div className="border-t pt-4 space-y-4">
                    <div>
                      <h3 className="text-sm font-semibold">Lifecycle Windows</h3>
                      <p className="text-xs text-muted-foreground">
                        Optional. Times are in the event's time zone. When set, these gate the registration / submission / scoring phases independently of Status.
                      </p>
                    </div>
                    {([
                      ['Registration', 'registration_open_at', 'registration_close_at'],
                      ['Submission', 'submission_open_at', 'submission_close_at'],
                      ['Scoring', 'scoring_open_at', 'scoring_close_at'],
                    ] as const).map(([label, openKey, closeKey]) => (
                      <div key={label} className="grid grid-cols-2 gap-4">
                        <FormField
                          control={form.control}
                          name={openKey as any}
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>{label} opens ({timeZoneAbbr(form.watch('time_zone'))})</FormLabel>
                              <FormControl><Input type="datetime-local" {...field} /></FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={form.control}
                          name={closeKey as any}
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>{label} closes ({timeZoneAbbr(form.watch('time_zone'))})</FormLabel>
                              <FormControl><Input type="datetime-local" {...field} /></FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </div>
                    ))}
                  </div>
                  <FormField
                    control={form.control}
                    name="status"

                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Status</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {STATUS_OPTIONS.map(({ value, label }) => (
                              <SelectItem key={value} value={value}>
                                <span
                                  className="mr-2 inline-block h-2 w-2 rounded-full align-middle"
                                  style={{ backgroundColor: eventStatusChartColor(value) }}
                                />
                                {label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <div className="flex justify-end gap-2 pt-4">
                    <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)}>
                      Cancel
                    </Button>
                    <Button type="submit" disabled={createMutation.isPending || updateMutation.isPending}>
                      {(createMutation.isPending || updateMutation.isPending) && (
                        <Loader2 className="w-4 h-4 animate-spin mr-2" />
                      )}
                      {editingEvent ? 'Update' : 'Create'} Event
                    </Button>
                  </div>
                </form>
              </Form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Filter Bar */}
      <Card className="mb-4">
        <CardContent className="p-4">
          <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between">
            <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center">
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground whitespace-nowrap">Status:</span>
                <Select value={statusFilter} onValueChange={handleStatusFilterChange}>
                  <SelectTrigger className="w-[180px]">
                    <SelectValue placeholder="All Statuses" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Statuses</SelectItem>
                    {STATUS_OPTIONS.map(({ value, label }) => (
                      <SelectItem key={value} value={value}>
                        <span
                          className="mr-2 inline-block h-2 w-2 rounded-full align-middle"
                          style={{ backgroundColor: eventStatusChartColor(value) }}
                        />
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground whitespace-nowrap">Show:</span>
                <Select value={pageSize.toString()} onValueChange={handlePageSizeChange}>
                  <SelectTrigger className="w-[80px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="10">10</SelectItem>
                    <SelectItem value="25">25</SelectItem>
                    <SelectItem value="50">50</SelectItem>
                    <SelectItem value="100">100</SelectItem>
                  </SelectContent>
                </Select>
                <span className="text-sm text-muted-foreground">entries</span>
              </div>
            </div>
            <div className="relative w-full sm:w-auto">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search events..."
                value={searchQuery}
                onChange={(e) => handleSearchChange(e.target.value)}
                className="pl-9 w-full sm:w-[250px]"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
            </div>
          ) : paginatedEvents && paginatedEvents.length > 0 ? (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Event Name</TableHead>
                    <TableHead>Dates</TableHead>
                    <TableHead className="text-right">Teams</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginatedEvents.map((event) => (
                    <TableRow key={event.id}>
                      <TableCell className="font-medium">
                        <Link to={`/admin/events/${event.id}/registrations`} className="text-primary hover:underline">
                          {event.name}
                        </Link>
                      </TableCell>
                      <TableCell>
                        {format(parseISO(event.start_date), 'MMM d')} - {format(parseISO(event.end_date), 'MMM d, yyyy')}
                      </TableCell>
                      <TableCell className="text-right">
                        <Badge
                          variant={teamCount(event) > 0 ? 'secondary' : 'outline'}
                          className="tabular-nums justify-center min-w-[2.25rem]"
                        >
                          {teamCount(event)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Badge
                              variant="outline"
                              className={`whitespace-nowrap cursor-pointer hover:opacity-80 ${eventStatusBadgeClass(event.status)}`}
                            >
                              {eventStatusLabel(event.status)}
                            </Badge>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="start">
                            {STATUS_OPTIONS.map(({ value, label }) => (
                              <DropdownMenuItem
                                key={value}
                                onClick={() => updateStatusMutation.mutate({ id: event.id, status: value })}
                              className={value === event.status ? 'bg-accent' : ''}
                            >
                              <span
                                className="mr-2 h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: eventStatusChartColor(value) }}
                              />
                              {label}
                              </DropdownMenuItem>
                            ))}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1">
                          <Button variant="ghost" size="icon" asChild title="Scoring Control Panel">
                            <Link to={`/admin/events/${event.id}/scoring`}>
                              <BarChart3 className="w-4 h-4" />
                            </Link>
                          </Button>
                          <Button variant="ghost" size="icon" asChild title="Registrations">
                            <Link to={`/admin/events/${event.id}/registrations`}>
                              <Users className="w-4 h-4" />
                            </Link>
                          </Button>
                          <Button variant="ghost" size="icon" asChild title="Results">
                            <Link to={`/admin/events/${event.id}/results`}>
                              <Trophy className="w-4 h-4" />
                            </Link>
                          </Button>
                          <Button variant="ghost" size="icon" onClick={() => handleEdit(event)} title="Edit Event">
                            <Pencil className="w-4 h-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => {
                              if (confirm('Are you sure you want to delete this event?')) {
                                deleteMutation.mutate(event.id);
                              }
                            }}
                            title="Delete Event"
                          >
                            <Trash2 className="w-4 h-4 text-destructive" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              
              {/* Pagination */}
              <div className="flex items-center justify-between px-4 py-3 border-t">
                <p className="text-sm text-muted-foreground">
                  Showing {startEntry} to {endEntry} of {filteredEvents.length} entries
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                  >
                    <ChevronLeft className="w-4 h-4 mr-1" />
                    Previous
                  </Button>
                  <span className="text-sm text-muted-foreground">
                    Page {currentPage} of {totalPages || 1}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    disabled={currentPage >= totalPages}
                  >
                    Next
                    <ChevronRight className="w-4 h-4 ml-1" />
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <div className="text-center py-12 text-muted-foreground">
              <Calendar className="w-12 h-12 mx-auto mb-4 opacity-50" />
              <p>
                {searchQuery || statusFilter !== 'all' 
                  ? 'No events match your filters.'
                  : 'No events yet. Create your first event to get started.'}
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
