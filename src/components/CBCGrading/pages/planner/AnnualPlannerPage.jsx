import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import api from '../../../../services/api';
import CalendarView from './CalendarView';
import EventAudiencePicker from './EventAudiencePicker';
import AcademicYearSetup from './AcademicYearSetup';
import PlannerDashboard from './PlannerDashboard';
import { getDynamicAcademicYears } from '../../utils/academicYear';
import { usePermissions } from '../../../../hooks/usePermissions';
import { 
  Plus, 
  Printer, 
  Filter,
  Lock,
  Users,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../ui/dialog';
import { Button } from '../../../ui/button';
import { Input } from '../../../ui/input';
import { Label } from '../../../ui/label';
import { Textarea } from '../../../ui/textarea';
import { toLocalDateTimeInput, toDateKey } from '../../../../utils/plannerDate';

const EVENT_TYPES = {
  GENERAL: { label: 'General', bg: 'bg-slate-50 text-slate-700 border-slate-200', dot: 'bg-slate-500', bar: 'bg-slate-500' },
  ACADEMIC: { label: 'Academic', bg: 'bg-blue-50 text-blue-700 border-blue-200', dot: 'bg-blue-500', bar: 'bg-blue-500' },
  ASSESSMENT: { label: 'Assessment', bg: 'bg-purple-50 text-purple-700 border-purple-200', dot: 'bg-purple-500', bar: 'bg-purple-500' },
  EXAM: { label: 'Examination', bg: 'bg-indigo-50 text-indigo-700 border-indigo-200', dot: 'bg-indigo-500', bar: 'bg-indigo-500' },
  EXAM_WEEK: { label: 'Exam week', bg: 'bg-indigo-50 text-indigo-700 border-indigo-200', dot: 'bg-indigo-500', bar: 'bg-indigo-500' },
  TERM_OPENING: { label: 'Term opening', bg: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: 'bg-emerald-500', bar: 'bg-emerald-500' },
  TERM_CLOSING: { label: 'Term closing', bg: 'bg-amber-50 text-amber-700 border-amber-200', dot: 'bg-amber-500', bar: 'bg-amber-500' },
  MIDTERM_BREAK: { label: 'Mid-term break', bg: 'bg-orange-50 text-orange-700 border-orange-200', dot: 'bg-orange-500', bar: 'bg-orange-500' },
  HOLIDAY: { label: 'Holiday', bg: 'bg-red-50 text-red-700 border-red-200', dot: 'bg-red-500', bar: 'bg-red-500' },
  FINANCE: { label: 'Finance', bg: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: 'bg-emerald-500', bar: 'bg-emerald-500' },
  SPORTS: { label: 'Sports', bg: 'bg-orange-50 text-orange-700 border-orange-200', dot: 'bg-orange-500', bar: 'bg-orange-500' },
  TRIP: { label: 'Trip', bg: 'bg-cyan-50 text-cyan-700 border-cyan-200', dot: 'bg-cyan-500', bar: 'bg-cyan-500' },
  MEETING: { label: 'Meeting', bg: 'bg-violet-50 text-violet-700 border-violet-200', dot: 'bg-violet-500', bar: 'bg-violet-500' },
  STAFF_EVENT: { label: 'Staff Event', bg: 'bg-rose-50 text-rose-700 border-rose-200', dot: 'bg-rose-500', bar: 'bg-rose-500' },
  PARENT_EVENT: { label: 'Parent Event', bg: 'bg-amber-50 text-amber-700 border-amber-200', dot: 'bg-amber-500', bar: 'bg-amber-500' },
  NATIONAL_EVENT: { label: 'National Event', bg: 'bg-pink-50 text-pink-700 border-pink-200', dot: 'bg-pink-500', bar: 'bg-pink-500' },
  OTHER: { label: 'Other', bg: 'bg-slate-50 text-slate-700 border-slate-200', dot: 'bg-slate-500', bar: 'bg-slate-500' },
};

const TERMS = [
  { id: 'TERM_1', label: 'Term 1' },
  { id: 'TERM_2', label: 'Term 2' },
  { id: 'TERM_3', label: 'Term 3' },
];

const AUDIENCE_LABELS = {
  STAFF: 'All staff',
  TEACHERS: 'Teachers',
  PARENTS: 'Parents',
  STUDENTS: 'Students',
  DRIVERS: 'Drivers',
};

/** Plain-language audience for tooltips, e.g. "Parents, 2 classes". */
const describeAudience = (event) => {
  const audience = Array.isArray(event.audience) ? event.audience : [];
  const classCount = Array.isArray(event.classIds) ? event.classIds.length : 0;
  const who = audience.length ? audience.map((a) => AUDIENCE_LABELS[a] || a).join(', ') : 'Everyone';
  return classCount ? `${who}, ${classCount} class${classCount === 1 ? '' : 'es'}` : who;
};

export default function AnnualPlannerPage({ initialTab = 'dashboard', onNavigate, user } = {}) {
  // Term dates are term settings, which only school admins may change.
  const { isAnyRole } = usePermissions();
  const canSetUpYear = isAnyRole(['ADMIN', 'SUPER_ADMIN']);
  const canManageEvents = isAnyRole(['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER']);
  const canDeleteEvents = isAnyRole(['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER']);
  const [academicYear, setAcademicYear] = useState(new Date().getFullYear());
  const [activeTab, setActiveTab] = useState(initialTab === 'terms' && canSetUpYear ? 'terms' : initialTab === 'events' ? 'events' : 'dashboard');
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [setupDirty, setSetupDirty] = useState(false);
  const eventRequestSequence = useRef(0);

  // Modal event for Custom Add/Edit
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalEvent, setModalEvent] = useState(null); // null for create, event object for edit
  const [eventForm, setEventForm] = useState({
    title: '',
    description: '',
    startDate: '',
    endDate: '',
    allDay: false,
    type: 'GENERAL',
    location: '',
    meetingLink: '',
    audience: [],
    classIds: [],
    academicYear: '',
    term: '',
  });

  // Filters for Events Manager
  const [managerFilters, setManagerFilters] = useState({
    term: 'ALL',
    type: 'ALL',
  });

  const fetchActiveYear = async () => {
    try {
      const response = await api.config.getActiveTermConfig();
      const active = response?.data ?? response ?? null;
      if (active && active.academicYear) {
        setAcademicYear(active.academicYear);
      }
    } catch (error) {
      console.error('Failed to get active term config', error);
    }
  };

  const fetchEvents = useCallback(async () => {
    const requestId = ++eventRequestSequence.current;
    setLoading(true);
    try {
      const response = await api.planner.getEvents({ academicYear });
      const data = response?.data ?? response ?? [];
      if (requestId !== eventRequestSequence.current) return;
      setEvents(data);
    } catch (error) {
      if (requestId === eventRequestSequence.current) {
        console.error('Failed to fetch events', error);
        toast.error('Failed to load academic events');
      }
    } finally {
      if (requestId === eventRequestSequence.current) setLoading(false);
    }
  }, [academicYear]);

  useEffect(() => {
    fetchActiveYear();
  }, []);

  useEffect(() => {
    if (initialTab === 'terms' && canSetUpYear) {
      setActiveTab('terms');
    } else if (initialTab === 'events') {
      setActiveTab('events');
    } else if (initialTab === 'dashboard' || !initialTab) {
      setActiveTab('dashboard');
    }
  }, [initialTab, canSetUpYear]);

  useEffect(() => {
    fetchEvents();
  }, [fetchEvents]);

  const handleOpenAddModal = (type = 'GENERAL', term = '') => {
    if (!canManageEvents) return;
    setModalEvent(null);
    setEventForm({
      title: '',
      description: '',
      startDate: '',
      endDate: '',
      allDay: false,
      type,
      location: '',
      meetingLink: '',
      audience: [],
      classIds: [],
      academicYear: academicYear.toString(),
      term,
    });
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (event) => {
    if (!canManageEvents) return;
    setModalEvent(event);
    const isAllDay = Boolean(event.allDay);
    // An all-day event is a calendar day, not an instant, so it is read back
    // as a plain day. A timed event is read in local wall-clock time. Using
    // toISOString() for either one shifted the day for anyone not on UTC.
    const toInputValue = (value) => {
      if (!value) return '';
      if (isAllDay) {
        const key = toDateKey(value);
        return key ? `${key}T00:00` : '';
      }
      return toLocalDateTimeInput(value);
    };
    setEventForm({
      title: event.title || '',
      description: event.description || '',
      startDate: toInputValue(event.startDate),
      endDate: toInputValue(event.endDate),
      allDay: isAllDay,
      type: event.type || 'GENERAL',
      location: event.location || '',
      meetingLink: event.meetingLink || '',
      audience: Array.isArray(event.audience) ? event.audience : [],
      classIds: Array.isArray(event.classIds) ? event.classIds : [],
      academicYear: event.academicYear ? event.academicYear.toString() : academicYear.toString(),
      term: event.term || '',
    });
    setIsModalOpen(true);
  };

  const handleDeleteEvent = async (id) => {
    if (!canDeleteEvents) return;
    if (!window.confirm('Are you sure you want to delete this event?')) return;
    setLoading(true);
    try {
      await api.planner.deleteEvent(id);
      toast.success('Event deleted successfully');
      fetchEvents();
    } catch (error) {
      console.error(error);
      toast.error('Failed to delete event');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveCustomEvent = async (e) => {
    e.preventDefault();
    if (!canManageEvents) return;
    if (!eventForm.title || !eventForm.startDate || !eventForm.endDate) {
      toast.error('Title, start, and end dates are required');
      return;
    }

    // An all-day event has no meaningful time of day, so it is stored at the
    // start of the local calendar day. A timed event keeps its wall-clock time.
    const toStoredInstant = (value) => {
      if (!value) return null;
      if (eventForm.allDay) {
        const [y, m, d] = value.slice(0, 10).split('-').map(Number);
        if (!y || !m || !d) return new Date(value).toISOString();
        return new Date(y, m - 1, d, 0, 0, 0, 0).toISOString();
      }
      return new Date(value).toISOString();
    };

    const payload = {
      ...eventForm,
      // The form holds local wall-clock strings. Converting them with
      // toISOString() turns midnight local into the previous day in UTC
      // terms, so an all-day event drifted a day every time it was saved.
      // Reading them back as local time keeps the round trip stable.
      startDate: toStoredInstant(eventForm.startDate),
      endDate: toStoredInstant(eventForm.endDate),
      academicYear: eventForm.academicYear ? parseInt(eventForm.academicYear, 10) : null,
      term: eventForm.term || null,
    };

    setLoading(true);
    try {
      if (modalEvent) {
        await api.planner.updateEvent(modalEvent.id, payload);
        toast.success('Event updated successfully');
      } else {
        await api.planner.createEvent(payload);
        toast.success('Event scheduled successfully');
      }
      setIsModalOpen(false);
      fetchEvents();
    } catch (error) {
      console.error(error);
      toast.error('Failed to save event');
    } finally {
      setLoading(false);
    }
  };

  // Group events by month. Drives the Events tab's month cards.
  const monthsData = useMemo(() => {
    const months = Array.from({ length: 12 }, (_, i) => {
      const d = new Date(academicYear, i, 1);
      return {
        index: i,
        name: d.toLocaleString('default', { month: 'short' }),
        fullName: d.toLocaleString('default', { month: 'long' }),
        events: []
      };
    });

    events.forEach(event => {
      // Bucket by the calendar day the event belongs to, not by the raw
      // timestamp. An event stored at UTC midnight (term dates do this) read
      // back as the previous day in any timezone west of UTC, which put it in
      // the wrong month - and the wrong year on 1 January.
      const key = toDateKey(event.startDate);
      if (!key) return;
      const [year, month] = key.split('-').map(Number);
      if (year !== academicYear) return;
      months[month - 1].events.push({
        ...event,
        day: Number(key.slice(-2))
      });
    });

    return months;
  }, [events, academicYear]);

  // Unsaved term-setup edits are lost when the year changes, so ask first.
  const confirmDiscardSetup = () =>
    !(activeTab === 'terms' && setupDirty) ||
    window.confirm('You have unsaved changes to the academic year. Discard them?');

  const handleYearChange = (e) => {
    if (!confirmDiscardSetup()) return;
    setAcademicYear(parseInt(e.target.value, 10));
  };

  return (
    <div className="min-h-screen bg-[var(--app-page-bg)] text-slate-800 print:bg-white pb-24">
      <div className="p-6 lg:p-8 print:p-0">
      {activeTab !== 'dashboard' && (
      <div className="mb-6 flex flex-col gap-3 print:hidden sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <h1 className="text-slate-900 text-heading font-semibold">Annual Planner</h1>
          </div>
          <div className="flex items-center gap-3 bg-white p-2 rounded-2xl shadow-sm border border-slate-200">
            <label htmlFor="year-select" className="text-xs font-bold text-slate-400 uppercase tracking-wider pl-2">Academic Year</label>
            <select 
              id="year-select"
              value={academicYear} 
              onChange={handleYearChange}
              className="font-extrabold text-slate-800 bg-transparent border-0 focus:ring-0 focus:outline-none cursor-pointer pr-8 text-sm"
            >
              {getDynamicAcademicYears({ minPast: 4, minFuture: 6, extraYears: [academicYear], order: 'desc' }).map(yr => (
                <option key={yr} value={yr}>{yr}</option>
              ))}
            </select>
            <Button type="button" variant="outline" onClick={() => window.print()} className="gap-2"><Printer size={15} /> Print report</Button>
          </div>
      </div>
      )}

      {/* Active Tab Container. Content stays mounted while events reload, so unsaved forms survive. */}
      {loading && (
        <div
          className="fixed top-0 inset-x-0 h-1 bg-blue-600/70 animate-pulse z-50 print:hidden"
          role="status"
          aria-label="Loading"
        />
      )}
      {(
        <div>

          {/* TAB 1: DASHBOARD
              The dashboard owns its own page header (title, academic year,
              current-term indicator, refresh) and its own data, so it is
              rendered as a self-contained view rather than inline JSX here.
              The page header above is suppressed while it is active to avoid
              two titles and two academic-year selectors on one screen. */}
          {activeTab === 'dashboard' && (
            <PlannerDashboard
              onNavigate={onNavigate}
              user={user}
              onOpenEvent={canManageEvents ? handleOpenEditModal : undefined}
            />
          )}

          {/* TAB 3: CALENDAR VIEW */}
          {activeTab === 'calendar' && (
            <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm overflow-hidden min-h-[500px]">
              <CalendarView />
            </div>
          )}

          {/* TAB 4: ACADEMIC YEAR SETUP (terms, breaks and exam weeks in one save) */}
          {activeTab === 'terms' && canSetUpYear && (
            <AcademicYearSetup academicYear={academicYear} onSaved={fetchEvents} onDirtyChange={setSetupDirty} onNavigate={onNavigate} />
          )}

          {/* TAB 5: EVENTS MANAGER TAB */}
          {activeTab === 'events' && (
            <div className="bg-white border border-slate-200 rounded-3xl shadow-sm overflow-hidden">
              
              <div className="p-5 border-b border-slate-200 flex flex-col md:flex-row gap-4 justify-between items-stretch md:items-center">
                <div className="flex flex-wrap gap-4 items-center">
                  <div className="flex items-center gap-2 border rounded-2xl px-3.5 py-1.5 bg-slate-50 text-xs">
                    <span className="text-slate-400"><Filter className="h-4 w-4" /></span>
                    <label htmlFor="filter-term" className="sr-only">Filter by Term</label>
                    <select 
                      id="filter-term"
                      value={managerFilters.term} 
                      onChange={(e) => setManagerFilters(prev => ({ ...prev, term: e.target.value }))}
                      className="bg-transparent border-0 font-bold text-slate-700 focus:ring-0 focus:outline-none pr-8 cursor-pointer"
                    >
                      <option value="ALL">All Terms</option>
                      {TERMS.map(t => (
                        <option key={t.id} value={t.id}>{t.label}</option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-2 border rounded-2xl px-3.5 py-1.5 bg-slate-50 text-xs">
                    <label htmlFor="filter-type" className="sr-only">Filter by Type</label>
                    <select 
                      id="filter-type"
                      value={managerFilters.type} 
                      onChange={(e) => setManagerFilters(prev => ({ ...prev, type: e.target.value }))}
                      className="bg-transparent border-0 font-bold text-slate-700 focus:ring-0 focus:outline-none pr-8 cursor-pointer"
                    >
                      <option value="ALL">All Event Types</option>
                      {Object.keys(EVENT_TYPES).map(typeKey => (
                        <option key={typeKey} value={typeKey}>{EVENT_TYPES[typeKey].label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {canManageEvents && <Button onClick={() => handleOpenAddModal('GENERAL')} className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white">
                  <Plus className="h-4 w-4" />
                  Add Event Custom
                </Button>}
              </div>

              {/* Grid month cards */}
              <div className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                {monthsData.map(month => {
                  const monthEvents = month.events.filter(e => {
                    const matchesTerm = managerFilters.term === 'ALL' || e.term === managerFilters.term;
                    const matchesType = managerFilters.type === 'ALL' || e.type === managerFilters.type;
                    return matchesTerm && matchesType;
                  });

                  return (
                    <div 
                      key={month.index} 
                      className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col min-h-[220px]"
                    >
                      <div className="bg-slate-50 border-b border-slate-200 px-4 py-3 font-extrabold text-slate-800 flex justify-between items-center text-sm">
                        <span>{month.fullName}</span>
                        <span className="text-xs bg-slate-200 text-slate-600 px-2 py-0.5 rounded-full font-bold">
                          {monthEvents.length}
                        </span>
                      </div>
                      <div className="p-4 flex-1 flex flex-col gap-2 overflow-y-auto max-h-[240px]">
                        {monthEvents.length === 0 ? (
                          <div 
                            onClick={canManageEvents ? () => handleOpenAddModal('GENERAL') : undefined}
                            className={`text-slate-400 text-xs italic my-auto text-center ${canManageEvents ? 'cursor-pointer hover:text-blue-500' : ''}`}
                          >
                            No Scheduled Events{canManageEvents && <><br /><span className="font-bold text-[10px] uppercase text-blue-600">+ Add Event</span></>}
                          </div>
                        ) : (
                          monthEvents.map(event => {
                            const conf = EVENT_TYPES[event.type] || EVENT_TYPES.OTHER;
                            return (
                              <div 
                                key={event.id}
                                onClick={canManageEvents ? () => handleOpenEditModal(event) : undefined}
                                className={`group text-xs border rounded-xl p-2.5 transition-all flex justify-between items-start gap-2 ${conf.bg} ${canManageEvents ? 'cursor-pointer hover:shadow-md' : ''}`}
                              >
                                <div className="flex flex-col gap-1">
                                  <span className="font-extrabold line-clamp-1 group-hover:text-blue-900 transition-colors">
                                    {event.title}
                                  </span>
                                  <span className="text-[9px] text-slate-500 font-bold uppercase">
                                    {new Date(event.startDate).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                                  </span>
                                </div>
                                {(event.audience?.length > 0 || event.classIds?.length > 0) && (
                                  <span className="text-slate-400 shrink-0" title={`Visible to: ${describeAudience(event)}`}>
                                    {event.isParentVisible ? <Users className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                                  </span>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

            </div>
          )}

        </div>
      )}

      {/* Modal Dialog for Add/Edit Custom Event */}
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent className="sm:max-w-[540px] max-h-[90vh] overflow-y-auto">
          <form onSubmit={handleSaveCustomEvent}>
            <DialogHeader>
              <DialogTitle className="text-xl font-bold text-slate-900">
                {modalEvent ? 'Edit Event details' : 'Schedule Annual Event'}
              </DialogTitle>
              <DialogDescription>
                Configure dates, location coordinates, meeting URLs and visibility constraints.
              </DialogDescription>
            </DialogHeader>

            <div className="flex flex-col gap-4 py-4">
              
              <div className="flex flex-col gap-1.5">
                <Label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Event Title</Label>
                <Input
                  type="text"
                  placeholder="e.g. Assessment Week"
                  value={eventForm.title}
                  onChange={(e) => setEventForm(prev => ({ ...prev, title: e.target.value }))}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Description</Label>
                <Textarea
                  placeholder="Add schedules, classes and instructions..."
                  value={eventForm.description}
                  onChange={(e) => setEventForm(prev => ({ ...prev, description: e.target.value }))}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Start Date</Label>
                  <Input
                    type="datetime-local"
                    value={eventForm.startDate}
                    onChange={(e) => setEventForm(prev => ({ ...prev, startDate: e.target.value }))}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">End Date</Label>
                  <Input
                    type="datetime-local"
                    value={eventForm.endDate}
                    onChange={(e) => setEventForm(prev => ({ ...prev, endDate: e.target.value }))}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Event Category</Label>
                  <select
                    value={eventForm.type}
                    onChange={(e) => setEventForm(prev => ({ ...prev, type: e.target.value }))}
                    className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {Object.keys(EVENT_TYPES).map(typeKey => (
                      <option key={typeKey} value={typeKey}>{EVENT_TYPES[typeKey].label}</option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Scope Term</Label>
                  <select
                    value={eventForm.term}
                    onChange={(e) => setEventForm(prev => ({ ...prev, term: e.target.value }))}
                    className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">General (No Term)</option>
                    {TERMS.map(t => (
                      <option key={t.id} value={t.id}>{t.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Location / Venue</Label>
                  <Input
                    type="text"
                    placeholder="e.g. Science Lab"
                    value={eventForm.location}
                    onChange={(e) => setEventForm(prev => ({ ...prev, location: e.target.value }))}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Video URL</Label>
                  <Input
                    type="text"
                    placeholder="e.g. Google Meet link"
                    value={eventForm.meetingLink}
                    onChange={(e) => setEventForm(prev => ({ ...prev, meetingLink: e.target.value }))}
                  />
                </div>
              </div>

              <EventAudiencePicker
                audience={eventForm.audience}
                classIds={eventForm.classIds}
                onChange={({ audience, classIds }) => setEventForm(prev => ({ ...prev, audience, classIds }))}
              />

            </div>

            <DialogFooter className="gap-2">
              <Button type="button" onClick={() => setIsModalOpen(false)} variant="outline">
                Cancel
              </Button>
              {modalEvent && canDeleteEvents && (
                <Button 
                  type="button" 
                  onClick={() => {
                    if (window.confirm('Delete this event?')) {
                      setIsModalOpen(false);
                      handleDeleteEvent(modalEvent.id);
                    }
                  }} 
                  variant="outline" 
                  className="border-rose-200 text-rose-600 hover:bg-rose-50 hover:border-rose-300"
                >
                  Delete Event
                </Button>
              )}
              <Button type="submit" className="bg-blue-600 hover:bg-blue-700 text-white">
                {modalEvent ? 'Save Changes' : 'Schedule Event'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

    </div>
  </div>
  );
}
