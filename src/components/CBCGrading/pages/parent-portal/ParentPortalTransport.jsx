/**
 * Parent Portal Transport Screen
 * Shows each child's school transport route, vehicle and driver info.
 * Data: dashboardAPI.getParentMetrics() for children, then
 *       api.transport.getLearnerAssignments(childId) per child for route detail.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  ArrowLeft, MapPin, Bus, Phone, RefreshCw, AlertCircle, Navigation, Users,
  Activity, CheckCircle2, Clock,
} from 'lucide-react';
import api, { dashboardAPI } from '../../../../services/api';
import { Skeleton } from '../../../ui';

function fmtMoney(n) {
  const v = Number(n || 0);
  return `KES ${v.toLocaleString()}`;
}

function fmtTime(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit', hour12: true });
}

const getChildPhoto = (child) => child?.photoUrl || child?.profilePicture || child?.photo || child?.imageUrl || null;

// ── Today's boarding events (from Presence Platform) ─────────────────────────
function TodayBoardingEvents({ learnerId }) {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!learnerId) return;
    const today = new Date().toISOString().slice(0, 10);
    api.presence.getLearnerTimeline(learnerId, today)
      .then(res => {
        const busEvents = (res?.data?.events ?? []).filter(e =>
          e.eventType === 'BUS_BOARDED' || e.eventType === 'BUS_ALIGHTED'
        );
        setEvents(busEvents);
      })
      .catch(() => setEvents([]))
      .finally(() => setLoading(false));
  }, [learnerId]);

  if (loading) return null;
  if (events.length === 0) return (
    <div className="mt-3 rounded-xl bg-gray-50 border border-gray-100 p-3 text-center">
      <p className="text-[11px] text-gray-400">No bus boarding recorded today</p>
    </div>
  );

  return (
    <div className="mt-3 rounded-xl bg-amber-50 border border-amber-100 overflow-hidden">
      <div className="flex items-center gap-1.5 px-3 py-2 border-b border-amber-100">
        <Activity size={12} className="text-amber-600" />
        <span className="text-[11px] font-bold text-amber-700">Today's Bus Journey</span>
      </div>
      {events.map(ev => (
        <div key={ev.id} className="flex items-center gap-2.5 px-3 py-2.5 border-b border-amber-50 last:border-0">
          <div className="w-6 h-6 rounded-lg bg-amber-100 flex items-center justify-center flex-shrink-0">
            {ev.eventType === 'BUS_BOARDED'
              ? <CheckCircle2 size={12} className="text-amber-600" />
              : <Clock size={12} className="text-amber-500" />}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[11px] font-semibold text-amber-800">{ev.description}</p>
          </div>
          <span className="text-[10px] text-amber-500">{fmtTime(ev.timestamp)}</span>
        </div>
      ))}
    </div>
  );
}

// ─── Child transport card ───────────────────────────────────────────────────

function LiveBusMap({ learnerId }) {
  const [run, setRun] = useState(null);
  const [state, setState] = useState('loading');

  useEffect(() => {
    if (!learnerId) return undefined;
    let active = true;
    const poll = () => api.transport.getLearnerLiveLocation(learnerId)
      .then(res => {
        if (!active) return;
        setRun(res?.data ?? null);
        setState('ready');
      })
      // Don't leave an old position on screen as if it were current.
      .catch(() => { if (active) setState('failed'); });
    poll();
    const timer = window.setInterval(poll, 10000);
    return () => { active = false; window.clearInterval(timer); };
  }, [learnerId]);

  if (state === 'loading') return null;
  if (state === 'failed') return <p className="text-[11px] text-gray-500 text-center">Live location is unavailable right now.</p>;
  if (!run) return <p className="text-[11px] text-gray-500 text-center">The bus is not on a trip right now.</p>;

  const { location } = run;
  let mapSrc = null;
  let status = 'Waiting for GPS';
  if (location) {
    const lat = Number(location.latitude);
    const lon = Number(location.longitude);
    const padLon = 0.008 / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
    const bbox = [lon - padLon, lat - 0.008, lon + padLon, lat + 0.008].join(',');
    mapSrc = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat},${lon}`;
    const age = location.ageSeconds < 60 ? `${location.ageSeconds}s` : `${Math.floor(location.ageSeconds / 60)} min`;
    status = location.status === 'LIVE' ? 'Live' : `Last seen ${age} ago`;
  }

  return (
    <div className="border border-gray-200 rounded-xl overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <p className="text-xs font-bold text-gray-900">
          {run.direction === 'OUTBOUND' ? 'Morning trip' : 'Afternoon trip'} in progress
        </p>
        <p className={`text-[11px] font-semibold ${location?.status === 'LIVE' ? 'text-emerald-700' : 'text-amber-700'}`}>
          {status}
        </p>
      </div>
      {mapSrc && (
        <iframe title="Bus location" src={mapSrc} className="h-56 w-full border-0" referrerPolicy="no-referrer" />
      )}
    </div>
  );
}

function ChildTransportCard({ child }) {
  const assignment = child.transport;
  const route = assignment?.route;
  const vehicle = route?.vehicle;
  const photoSrc = getChildPhoto(child);

  return (
    <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
      <div className="h-2 w-full" style={{ background: 'linear-gradient(90deg, #7c3aed, #a78bfa)' }} />
      <div className="p-4">
        {/* Child header */}
        <div className="flex items-center gap-3 mb-3">
          {photoSrc ? (
            <img
              src={photoSrc}
              alt={child.name}
              className="w-10 h-10 rounded-full object-cover border border-blue-500 shadow-sm flex-shrink-0"
              onError={(e) => { e.currentTarget.style.display = 'none'; e.currentTarget.nextSibling.style.display = 'flex'; }}
            />
          ) : null}
          <div
            style={{ display: photoSrc ? 'none' : 'flex' }}
            className="w-10 h-10 rounded-full bg-purple-50 border border-blue-500 text-purple-700 font-bold text-sm items-center justify-center flex-shrink-0"
          >
            {child.name?.[0] || '?'}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold text-gray-900 truncate">{child.name}</p>
            <p className="text-xs text-gray-500">{child.grade}</p>
          </div>
          {route && (
            <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 flex-shrink-0">
              On Transport
            </span>
          )}
        </div>

        {!route ? (
          <div className="bg-gray-50 border border-dashed border-gray-200 rounded-xl p-5 text-center">
            <MapPin size={28} className="mx-auto mb-2 text-gray-300" />
            <p className="text-xs font-semibold text-gray-600">Not using school transport</p>
            <p className="text-[11px] text-gray-400 mt-0.5">Contact the school office to enrol this child on a route.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Route info */}
            <div className="bg-purple-50 rounded-xl p-3">
              <div className="flex items-center gap-2 mb-1">
                <Bus size={14} className="text-purple-700" />
                <p className="text-sm font-bold text-purple-900">{route.name}</p>
              </div>
              {route.description && (
                <p className="text-xs text-purple-700/80 mb-1">{route.description}</p>
              )}
              {Number(route.amount) > 0 && (
                <p className="text-[11px] text-purple-700/70">Fee: {fmtMoney(route.amount)} / term</p>
              )}
            </div>

            {/* Pickup / dropoff */}
            {(assignment.pickupPoint || assignment.dropoffPoint) && (
              <div className="grid grid-cols-2 gap-2">
                <div className="bg-gray-50 rounded-xl p-3">
                  <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">Pickup</p>
                  <p className="text-xs font-semibold text-gray-800">{assignment.pickupPoint || '—'}</p>
                </div>
                <div className="bg-gray-50 rounded-xl p-3">
                  <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">Drop-off</p>
                  <p className="text-xs font-semibold text-gray-800">{assignment.dropoffPoint || '—'}</p>
                </div>
              </div>
            )}

            {/* Vehicle / driver */}
            {vehicle && (
              <div className="flex items-center gap-3 border border-gray-100 rounded-xl p-3">
                <div className="p-2 rounded-lg bg-gray-100 text-gray-600 flex-shrink-0">
                  <Navigation size={16} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-bold text-gray-900">{vehicle.registrationNumber}</p>
                  <p className="text-[11px] text-gray-500 truncate">Driver: {vehicle.driverName}</p>
                </div>
                {vehicle.driverPhone && (
                  <a
                    href={`tel:${vehicle.driverPhone}`}
                    className="p-2 rounded-lg bg-emerald-50 text-emerald-700 flex-shrink-0"
                    aria-label={`Call driver ${vehicle.driverName}`}
                  >
                    <Phone size={15} />
                  </a>
                )}
              </div>
            )}

            <LiveBusMap learnerId={child.id} />

            {/* Today's bus journey from Presence Platform */}
            <TodayBoardingEvents learnerId={child.id} />
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Main Component ─────────────────────────────────────────────────────────

const ParentPortalTransport = ({ onNavigate }) => {
  const [children, setChildren] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await dashboardAPI.getParentMetrics();
      if (!res?.success) {
        setError(res?.message || 'Failed to load children');
        setChildren([]);
        return;
      }
      const kids = res.data?.children || [];

      const withTransport = await Promise.all(
        kids.map(async (child) => {
          try {
            const r = await api.transport.getLearnerAssignments(child.id);
            const assignments = r?.data || [];
            return { ...child, transport: assignments[0] || null };
          } catch {
            return { ...child, transport: null };
          }
        })
      );

      setChildren(withTransport);
    } catch (e) {
      setError(e?.message || 'Could not reach the server');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="min-h-screen bg-[var(--app-page-bg)] pb-24">
      {/* Header */}
      <div className="bg-white border-b border-gray-100 sticky top-0 z-10">
        <div className="flex items-center gap-3 px-4 py-3">
          <button
            type="button"
            onClick={() => onNavigate('parent-portal-more')}
            className="w-8 h-8 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-600 transition-colors"
          >
            <ArrowLeft size={18} />
          </button>
          <div className="flex-1">
            <h1 className="text-base font-bold text-gray-900">Transport</h1>
            <p className="text-[10px] text-gray-500">Bus routes & schedules</p>
          </div>
          <button
            type="button"
            onClick={load}
            className="w-8 h-8 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-400 transition-colors"
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="px-4 pt-4 space-y-3">
        {error && (
          <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 flex items-center gap-2">
            <AlertCircle size={14} className="text-rose-600 flex-shrink-0" />
            <p className="text-xs text-rose-700 flex-1">{error}</p>
            <button type="button" onClick={load} className="text-[10px] text-rose-600 font-bold underline">Retry</button>
          </div>
        )}

        {loading ? (
          [1, 2].map((i) => (
            <div key={i} className="bg-white rounded-2xl border border-gray-100 p-4 space-y-3">
              <div className="flex items-center gap-3">
                <Skeleton className="h-10 w-10 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-3 w-16" />
                </div>
              </div>
              <Skeleton className="h-16 w-full rounded-xl" />
            </div>
          ))
        ) : children.length > 0 ? (
          children.map((child) => <ChildTransportCard key={child.id} child={child} />)
        ) : (
          <div className="bg-white border border-dashed border-gray-200 rounded-2xl p-10 text-center">
            <Users size={36} className="mx-auto mb-3 text-gray-300" />
            <p className="text-sm font-semibold text-gray-700 mb-1">No children linked</p>
            <p className="text-xs text-gray-400">Contact your school to link your children to this account.</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default ParentPortalTransport;
